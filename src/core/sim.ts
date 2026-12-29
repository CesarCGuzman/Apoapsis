/**
 * The flight simulation. Advances in fixed steps and knows nothing about rendering:
 * the game reads its state and drains `events` for effects and sound.
 */
import {
  BODIES, Body, BodyId, G0, PAD_TOP, SITE_DIR, SOUND_SPEED, airDensity, airPressure, bodyState, changeFrame,
  localFrame, spinQuat, surfaceVel, toFixed, toInertial,
} from './bodies';
import { Design, severs } from './design';
import { Orbit, StateVec } from './orbit';
import { PART } from './parts';
import { burnTime, ispAt, stageStats } from './staging';
import { groundAt } from './terrain';
import { ManeuverNode, PathEvent, nextSoiChange, nodeSize, nodeVector, orbitAxes } from './trajectory';
import {
  Quat, V3, add, addS, clamp, cross, dot, len, neg, norm, qaxis, qbasis, qconj, qmul, qnorm, qrot, qrotInv, reject, scale, sub, symMul, v3,
} from './vec';
import { VPart, Vessel, legFoot, partMass, pdef, reviveVessel, splitVessel, totalFuel, updateMass, updateShape, vesselFromDesign } from './vessel';

/** Physics step, seconds. */
export const DT = 0.02;
/** metres of leg shock absorber travel */
export const LEG_TRAVEL = 0.4;
export const WARPS = [1, 2, 5, 10, 50, 100, 500, 1000, 5000, 10000];

export type Hold =
  | 'off' | 'stability' | 'prograde' | 'retrograde' | 'normal' | 'antinormal' | 'radialOut' | 'radialIn' | 'maneuver'
  /** scripted pilots steer with this one */
  | 'custom';

export type SpeedFrame = 'auto' | 'surface' | 'orbit';

export type SimEvent =
  | { kind: 'ignite' | 'flameout' | 'decouple' | 'chute' | 'chuteOpen' | 'chuteLost' | 'legs' | 'touchdown' | 'splash'; pos: V3; size: number }
  | { kind: 'explode'; pos: V3; vel: V3; size: number; part: string; cause: string; /** part of the ship being flown, not of something it dropped */ own: boolean }
  | { kind: 'soi'; from: BodyId; to: BodyId }
  | { kind: 'warpDown'; why: string }
  | { kind: 'landed'; body: BodyId; water: boolean }
  | { kind: 'lost'; why: string }
  | { kind: 'broke' };

export interface FlightLog {
  maxAlt: number;
  space: boolean;
  orbited: boolean;
  /** lowest pass over each moon, metres above its reference radius */
  passed: Partial<Record<BodyId, number>>;
  landed: Partial<Record<BodyId, boolean>>;
  /** landed on Tessel after orbiting it */
  home: boolean;
  /** landed on Tessel after landing on Cinder */
  homeFromCinder: boolean;
  maxSpeed: number;
  maxG: number;
}

const newLog = (): FlightLog => ({ maxAlt: 0, space: false, orbited: false, passed: {}, landed: {}, home: false, homeFromCinder: false, maxSpeed: 0, maxG: 0 });

export interface Control {
  pitch: number;
  yaw: number;
  roll: number;
  throttle: number;
  hold: Hold;
}

export type SavedVessel = Parameters<typeof reviveVessel>[0];
export interface SimSave {
  version: 1; time: number; ship: SavedVessel; debris: SavedVessel[]; ctl: Control; speedFrame: SpeedFrame; nodes: ManeuverNode[];
  target: BodyId | null; log: FlightLog; over: string | null; launched: number | null; design: Design | null; cost: number;
  holdQ: Quat; holdDir: V3; rails: { mu: number; r0: V3; v0: V3; t0: number } | null;
  ids: number; extTau: V3; steering: boolean; restClock: number; grounded: boolean;
}

interface Forces { f: V3; tau: V3 }

export class Sim {
  time = 0;
  ship: Vessel;
  debris: Vessel[] = [];
  ctl: Control = { pitch: 0, yaw: 0, roll: 0, throttle: 0, hold: 'stability' };
  speedFrame: SpeedFrame = 'auto';
  warp = 0;
  nodes: ManeuverNode[] = [];
  target: BodyId | null = null;
  log: FlightLog = newLog();
  events: SimEvent[] = [];
  over: string | null = null;
  /** liftoff time, or null while still on the pad */
  launched: number | null = null;
  design: Design | null = null;
  cost = 0;
  /** attitude being held by the stability assist */
  holdQ: Quat;
  /** direction for the 'custom' hold, inertial axes */
  holdDir: V3 = v3(0, 1, 0);
  /** the coast the active ship is on, when nothing but gravity acts on it */
  rails: Orbit | null = null;
  private ids = 1000;
  private stop: { orbit: Orbit; until: number; ev: PathEvent | null } | null = null;
  private exposeTick = 0;
  // ---- readouts for the HUD, refreshed every step
  gForce = 0;
  thrustNow = 0;
  airLoad = 0;
  heat = 0;
  mach = 0;
  q = 0;
  /** steering command after the assist, for control-surface animation and gauges */
  steer: V3 = v3();
  private extTau: V3 = v3();
  private steering = false;
  private restClock = 0;
  /** touching the ground with the engine off: the assist only damps, so it never pries the ship off its feet */
  private grounded = false;

  constructor(ship: Vessel) {
    this.ship = ship;
    this.holdQ = { ...ship.q };
  }

  /** Put a design on the pad, resting on its lowest parts and facing east. */
  static launch(d: Design): Sim {
    const v = vesselFromDesign(d);
    const s = new Sim(v);
    s.design = JSON.parse(JSON.stringify(d)) as Design;
    const b = BODIES.tessel;
    let low = Infinity;
    for (const a of v.aero) for (const p of a.points) low = Math.min(low, p.y);
    if (!Number.isFinite(low)) low = Math.min(...v.parts.map((p) => p.pos.y - pdef(p).h / 2));
    const up = SITE_DIR;
    const { east, north } = localFrame(up);
    // Nose up, local +X east, local +Z south: yaw right tips the ship east.
    v.rest = { pos: scale(up, b.radius + PAD_TOP + v.com.y - low), q: qbasis(east, up, neg(north)), water: false };
    s.applyRest(v);
    s.holdQ = { ...v.q };
    return s;
  }

  nextId = (): number => ++this.ids;
  get body(): Body { return BODIES[this.ship.body]; }
  get altitude(): number { return len(this.ship.pos) - this.body.radius; }

  /** Height of the lowest point above the ground or water directly below. */
  groundHeight(v = this.ship): number {
    const b = BODIES[v.body];
    const g = groundAt(b, toFixed(b, v.pos, this.time));
    const up = norm(v.pos);
    let low = 0;
    for (const p of this.touchPoints(v)) low = Math.min(low, dot(p.arm, up));
    return len(v.pos) - b.radius - g.height + low;
  }

  /** Velocity relative to the rotating surface and air. */
  surfaceVelocity(v = this.ship): V3 {
    return sub(v.vel, surfaceVel(BODIES[v.body], v.pos));
  }

  usesSurfaceFrame(): boolean {
    if (this.speedFrame !== 'auto') return this.speedFrame === 'surface';
    return this.altitude < (this.body.atmo ? 36_000 : 9_000);
  }

  state(): StateVec { return { r: this.ship.pos, v: this.ship.vel }; }
  orbit(): Orbit { return this.rails ?? new Orbit(this.body.mu, this.ship.pos, this.ship.vel, this.time); }

  // ---- controls --------------------------------------------------------------------------------

  setHold(h: Hold): void {
    this.ctl.hold = h;
    this.holdQ = { ...this.ship.q };
  }

  toggleLegs(): void {
    const legs = this.ship.parts.filter((p) => pdef(p).leg);
    if (!legs.length) return;
    this.ship.legsDown = !this.ship.legsDown;
    this.wake();
    this.events.push({ kind: 'legs', pos: this.ship.pos, size: 1 });
  }

  /** Fire the next stage. Returns false if none are left. */
  stage(): boolean {
    const v = this.ship;
    if (this.over) return false;
    while (v.stages.length && !v.stages[0].length) v.stages.shift();
    const ids = v.stages.shift();
    if (!ids) return false;
    this.warp = 0;
    const cut = new Set<number>();
    const kicks: { at: V3; dir: V3; imp: number; keepId: number }[] = [];
    for (const id of ids) {
      const p = v.parts.find((q) => q.id === id);
      if (!p) continue;
      const d = pdef(p);
      if (d.engine) {
        p.lit = true;
        this.events.push({ kind: 'ignite', pos: this.partPos(v, p), size: d.engine.exit });
      }
      if (d.chute && p.chute === 'stowed') {
        p.chute = 'armed';
        this.events.push({ kind: 'chute', pos: this.partPos(v, p), size: 1 });
      }
      if (d.decoupler) {
        const c = severs(v.parts, p);
        if (c === null) continue;
        cut.add(c);
        const radial = d.decoupler === 'radial';
        const dir = radial ? { x: Math.cos(p.yaw), y: 0, z: -Math.sin(p.yaw) } : v3(0, -1, 0);
        const face = radial ? p.pos : add(p.pos, v3(0, d.h / 2, 0));
        kicks.push({ at: addS(v.pos, qrot(v.q, sub(face, v.com)), 1), dir: qrot(v.q, dir), imp: d.eject ?? 0, keepId: p.id });
        this.events.push({ kind: 'decouple', pos: this.partPos(v, p), size: d.r });
      }
    }
    if (cut.size) {
      const { main, pieces } = splitVessel(v, cut, this.nextId);
      this.ship = main;
      for (const k of kicks) {
        const piece = pieces.find((w) => w.parts.some((p) => p.id === k.keepId));
        if (piece) {
          this.impulse(piece, k.at, scale(k.dir, k.imp));
          this.impulse(main, k.at, scale(k.dir, -k.imp));
        } else {
          // The decoupler stayed with us: push whatever sat above it.
          const other = pieces[0];
          if (other) this.impulse(other, k.at, scale(k.dir, -k.imp));
          this.impulse(main, k.at, scale(k.dir, k.imp));
        }
      }
      this.addDebris(pieces);
      this.wake();
    }
    this.rails = null;
    return true;
  }

  private addDebris(list: Vessel[]): void {
    this.debris.push(...list);
  }

  private impulse(v: Vessel, at: V3, j: V3): void {
    v.vel = addS(v.vel, j, 1 / v.mass);
    const dw = symMul(v.invInertia, qrotInv(v.q, cross(sub(at, v.pos), j)));
    v.w = addS(v.w, dw, 0.35);
    v.rest = null;
  }

  /** Release the ground lock so contact physics takes over. */
  wake(v = this.ship): void {
    if (v.rest) { v.rest = null; this.restClock = 0; }
  }

  partPos(v: Vessel, p: VPart): V3 {
    return add(v.pos, qrot(v.q, sub(p.pos, v.com)));
  }

  // ---- stepping --------------------------------------------------------------------------------

  /** Advance one fixed step of real time, honouring time warp when the ship is coasting. */
  tick(dt = DT): void {
    const rate = this.allowedWarp();
    if (rate > 1) this.warpStep(dt * rate);
    else this.step(dt);
  }

  /** Why warp is unavailable, or null when it can be used. */
  warpBlock(): string | null {
    const v = this.ship;
    if (this.over) return 'Flight has ended';
    if (v.rest) return 'Warp works only while coasting in space';
    if (this.body.atmo && this.altitude < this.body.atmo.top) return 'No time warp inside the atmosphere';
    if (this.thrusting()) return 'No time warp under thrust';
    if (!this.canCoast(v, DT * 2)) return 'Too close to the ground for time warp';
    return null;
  }

  setWarp(i: number): string | null {
    const idx = clamp(i, 0, WARPS.length - 1);
    if (idx > 0) {
      const why = this.warpBlock();
      if (why) { this.warp = 0; return why; }
    }
    this.warp = idx;
    return null;
  }

  thrusting(): boolean {
    return this.ship.parts.some((p) => p.lit && (PART[p.type].engine!.solid ? p.fuel > 0 : this.ctl.throttle > 0 && this.hasFuel(this.ship, p)));
  }

  hasFuel(v: Vessel, p: VPart): boolean {
    return (v.fuelGroups.get(p.id) ?? []).some((t) => t.fuel > 1e-6);
  }

  /** Upcoming moments that must be met at normal speed. */
  nextEvent(): PathEvent | null {
    const o = this.orbit();
    const b = this.body;
    const t = this.time;
    if (!this.stop || this.stop.orbit !== o || t > this.stop.until || (this.stop.ev && this.stop.ev.t < t)) {
      const horizon = Math.max(Number.isFinite(o.el.period) ? o.el.period : 2e6, 60_000);
      this.stop = { orbit: o, until: t + horizon * 0.9, ev: nextSoiChange(o, b, t, horizon) };
    }
    let best = this.stop.ev;
    const consider = (e: PathEvent): void => {
      if (!Number.isNaN(e.t) && e.t > t && (!best || e.t < best.t)) best = e;
    };
    if (b.atmo && o.el.rp < b.radius + b.atmo.top) consider({ t: o.timeAtRadius(b.radius + b.atmo.top, t, -1), kind: 'atmosphere', body: b.id });
    if (!b.atmo) {
      const floor = b.radius + b.maxTerrain + 1000;
      if (o.el.rp < floor) consider({ t: o.timeAtRadius(floor, t, -1), kind: 'ground', body: b.id });
    }
    const n = this.nodes[0];
    if (n) {
      const start = this.nodeStart(n);
      for (const at of [start - 20, start, n.t]) consider({ t: at, kind: 'maneuver', body: b.id });
    }
    return best;
  }

  private allowedWarp(): number {
    if (this.warp === 0) return 1;
    if (this.warpBlock()) { this.warp = 0; return 1; }
    const e = this.nextEvent();
    const before = this.warp;
    const why = { encounter: 'sphere of influence ahead', escape: 'leaving sphere of influence', atmosphere: 'atmosphere ahead', ground: 'terrain ahead', maneuver: 'maneuver ahead' };
    if (e) {
      const left = e.t - this.time;
      while (this.warp > 0 && left < WARPS[this.warp] * 1.2) this.warp--;
      if (this.warp < before && this.warp === 0) this.events.push({ kind: 'warpDown', why: why[e.kind] });
    }
    // Low over an airless moon: stay slow enough to react.
    if (!this.body.atmo && this.warp > 0 && this.altitude < this.body.maxTerrain + 1000) {
      const sink = Math.max(1, -dot(this.surfaceVelocity(), norm(this.ship.pos)));
      const room = (this.groundHeight() - 150) / sink;
      while (this.warp > 0 && (WARPS[this.warp] > 10 || room < WARPS[this.warp] * 3)) this.warp--;
      if (this.warp === 0 && before > 0) this.events.push({ kind: 'warpDown', why: 'terrain ahead' });
    }
    return WARPS[this.warp];
  }

  /** Coast exactly along the current conic, crossing spheres of influence on the way. */
  private warpStep(dt: number): void {
    const v = this.ship;
    v.w = v3();
    this.coast(v, dt);
    v.age += dt;
    this.debris = this.debris.filter((d) => {
      const b = BODIES[d.body];
      if (d.rest || (b.atmo && len(d.pos) - b.radius < b.atmo.top)) return false;
      const o = new Orbit(b.mu, d.pos, d.vel, this.time);
      if (o.el.rp < b.radius + b.maxTerrain) return false;
      const s = o.stateAt(this.time + dt);
      d.pos = s.r;
      d.vel = s.v;
      return d.body === v.body && len(sub(d.pos, v.pos)) < 60_000;
    });
    for (const p of v.parts) p.temp += (290 - p.temp) * (1 - Math.exp(-dt / 240));
    this.time += dt;
    if (this.ctl.hold !== 'off' && this.ctl.hold !== 'stability') this.snapToHold();
    this.gForce = 0;
    this.thrustNow = 0;
    this.heat = this.hottest();
    this.track();
  }

  /** While warping the ship keeps pointing where the autopilot was told to. */
  private snapToHold(): void {
    const dir = this.holdVector();
    if (!dir) return;
    const nose = qrot(this.ship.q, v3(0, 1, 0));
    const axis = cross(nose, dir);
    const s = len(axis);
    if (s > 1e-6) this.ship.q = qnorm(qmul(qaxis(scale(axis, 1 / s), Math.atan2(s, dot(nose, dir))), this.ship.q));
  }

  private coast(v: Vessel, dt: number): void {
    let t = this.time;
    const end = t + dt;
    let o = v === this.ship ? this.rails : null;
    for (let i = 0; i < 6; i++) {
      const b = BODIES[v.body];
      if (!o || o.mu !== b.mu) o = new Orbit(b.mu, v.pos, v.vel, t);
      let ev: PathEvent | null = null;
      if (v === this.ship) {
        if (!this.stop || this.stop.orbit !== o || end > this.stop.until || (this.stop.ev && this.stop.ev.t < t)) {
          const horizon = Math.max(Number.isFinite(o.el.period) ? o.el.period : 2e6, 60_000, dt * 2);
          this.stop = { orbit: o, until: t + horizon * 0.9, ev: nextSoiChange(o, b, t, horizon) };
        }
        ev = this.stop.ev;
      }
      if (ev && ev.t <= end) {
        const s = changeFrame(o.stateAt(ev.t), b, BODIES[ev.body], ev.t);
        v.pos = s.r;
        v.vel = s.v;
        v.body = ev.body;
        t = ev.t;
        o = null;
        if (v === this.ship) {
          this.warp = 0;
          this.speedFrame = 'auto';
          this.events.push({ kind: 'soi', from: b.id, to: ev.body });
        }
        continue;
      }
      const s = o.stateAt(end);
      v.pos = s.r;
      v.vel = s.v;
      break;
    }
    if (v === this.ship) this.rails = o;
  }

  /** Nothing but gravity acts for the next moment: safe to follow the exact conic. */
  private canCoast(v: Vessel, dt: number): boolean {
    const b = BODIES[v.body];
    const alt = len(v.pos) - b.radius;
    if (b.atmo) return alt >= b.atmo.top;
    if (alt > b.maxTerrain + v.size + 50) return true;
    const g = groundAt(b, toFixed(b, v.pos, this.time)).height;
    return alt - g > v.size + 15 + len(v.vel) * dt * 2;
  }

  step(dt = DT): void {
    const v = this.ship;
    if (v.rest && (this.thrusting() || (!this.over && (this.ctl.pitch || this.ctl.yaw || this.ctl.roll) && this.launched !== null && v.rest.water === false && this.controllable()))) this.wake();
    this.advanceMechanisms(v, dt);
    if (v.rest) {
      this.applyRest(v, dt);
      this.gForce = 1 * (this.body.g / G0);
      this.thrustNow = 0;
      this.airLoad = 0;
      this.q = 0;
      this.mach = 0;
      this.coolDown(v, dt);
      this.rails = null;
    } else if (!this.thrusting() && this.canCoast(v, dt)) {
      this.coast(v, dt);
      this.spin(v, dt, this.controlTorque(v, dt, 0, 0));
      this.gForce = 0;
      this.thrustNow = 0;
      this.airLoad = 0;
      this.q = 0;
      this.mach = 0;
      this.coolDown(v, dt);
    } else {
      this.rails = null;
      this.powered(v, dt, true);
    }
    v.age += dt;
    const keep: Vessel[] = [];
    for (const d of this.debris) {
      d.age += dt;
      this.stepDebris(d, dt);
      if (d.parts.length && d.body === this.ship.body && len(sub(d.pos, this.ship.pos)) < 25_000 && d.age < 600 && !(d.rest && d.age > 120)) keep.push(d);
    }
    this.debris = keep.slice(-16);
    this.time += dt;
    this.heat = this.hottest();
    this.track();
  }

  private stepDebris(d: Vessel, dt: number): void {
    if (d.rest) return this.applyRest(d, dt);
    const burning = d.parts.some((p) => p.lit && PART[p.type].engine?.solid && p.fuel > 0);
    if (!burning && this.canCoast(d, dt)) {
      this.coast(d, dt);
      this.spin(d, dt, v3());
    } else this.powered(d, dt, false);
  }

  private applyRest(v: Vessel, dt = 0): void {
    const b = BODIES[v.body];
    const t = this.time + dt;
    const r = v.rest!;
    v.pos = toInertial(b, r.pos, t);
    v.vel = surfaceVel(b, v.pos);
    v.q = qnorm(qmul(spinQuat(b, t), r.q));
    v.w = qrotInv(v.q, v3(0, b.spin, 0));
    if (v === this.ship) this.holdQ = { ...v.q };
  }

  private advanceMechanisms(v: Vessel, dt: number): void {
    let moved = false;
    for (const p of v.parts) {
      if (!PART[p.type].leg) continue;
      const goal = v.legsDown ? 1 : 0;
      if (p.leg !== goal) {
        p.leg = clamp(p.leg + Math.sign(goal - p.leg) * dt / 1.4, 0, 1);
        moved = true;
      }
    }
    if (moved && v.rest) this.wake(v);
  }

  controllable(): boolean {
    return !this.over && this.ship.parts.some((p) => PART[p.type].command);
  }

  private spin(v: Vessel, dt: number, tauLocal: V3): void {
    // Angular momentum is the conserved quantity, so step it in the inertial frame.
    const wW = qrot(v.q, v.w);
    const L = add(qrot(v.q, symMul(v.inertia, v.w)), scale(qrot(v.q, tauLocal), dt));
    const w = len(wW);
    if (w > 1e-12) v.q = qnorm(qmul(qaxis(scale(wW, 1 / w), w * dt), v.q));
    v.w = symMul(v.invInertia, qrotInv(v.q, L));
    const s = len(v.w);
    if (s > 10) v.w = scale(v.w, 10 / s);
  }

  // ---- attitude control ------------------------------------------------------------------------

  /** Direction the current hold wants the nose to point, inertial axes. */
  holdVector(h: Hold = this.ctl.hold): V3 | null {
    const v = this.ship;
    const s: StateVec = { r: v.pos, v: v.vel };
    const vel = this.usesSurfaceFrame() ? this.surfaceVelocity() : v.vel;
    const moving = len(vel) > 0.5;
    const ax = orbitAxes({ r: s.r, v: moving ? vel : v.vel });
    switch (h) {
      case 'prograde': return moving ? norm(vel) : null;
      case 'retrograde': return moving ? neg(norm(vel)) : norm(v.pos);
      case 'normal': return ax.nrm;
      case 'antinormal': return neg(ax.nrm);
      case 'radialOut': return moving ? ax.rad : norm(v.pos);
      case 'radialIn': return moving ? neg(ax.rad) : neg(norm(v.pos));
      case 'maneuver': {
        const n = this.nodes[0];
        if (!n) return null;
        const d = this.nodeDelta(n);
        // The last scrap of a burn can point anywhere. Hold steady instead of swinging round to chase it.
        const scrap = n.rem ? clamp(n.total * 0.02, 0.3, 5) : 0.01;
        return len(d) > scrap ? norm(d) : null;
      }
      case 'custom': return norm(this.holdDir);
      default: return null;
    }
  }

  /** Remaining burn vector of a node, inertial axes. */
  nodeDelta(n: ManeuverNode): V3 {
    if (n.rem) return n.rem;
    return nodeVector(n, this.orbit().stateAt(n.t));
  }

  /** When to light the engine so half the burn falls on each side of the node. */
  nodeStart(n: ManeuverNode): number {
    const bt = this.nodeBurnTime(n);
    return n.t - (Number.isNaN(bt) ? 0 : bt / 2);
  }

  private burnCache = { key: '', t: 0 };
  nodeBurnTime(n: ManeuverNode): number {
    const dv = n.rem ? len(n.rem) : nodeSize(n);
    const key = `${dv.toFixed(1)}|${Math.round(this.ship.mass)}|${this.ship.stages.length}`;
    if (this.burnCache.key !== key) this.burnCache = { key, t: burnTime(stageStats(this.ship.parts, this.ship.stages, 1, 0, true).phases, dv) };
    return this.burnCache.t;
  }

  private controlTorque(v: Vessel, dt: number, gimbalPitch: number, gimbalRoll: number, finAuth: V3 = v3()): V3 {
    if (v !== this.ship || !this.controllable()) { if (v === this.ship) this.steer = v3(); return v3(); }
    let wheel = 0;
    for (const p of v.parts) wheel += PART[p.type].torque ?? 0;
    const auth = v3(wheel + gimbalPitch + finAuth.x, wheel + gimbalRoll + finAuth.y, wheel + gimbalPitch + finAuth.z);
    const I = v.inertia;
    const manual = v3(this.ctl.pitch, this.ctl.roll, this.ctl.yaw);
    let u = v3();
    if (this.ctl.hold === 'off') u = manual;
    else {
      const acc = v3(auth.x / I.xx, auth.y / I.yy, auth.z / I.zz);
      const nose = v3(0, 1, 0);
      const busy = manual.x !== 0 || manual.y !== 0 || manual.z !== 0;
      let err = v3();
      const dir = this.holdVector();
      if (this.grounded && !busy) {
        this.holdQ = { ...v.q };
      } else if (dir && this.ctl.hold !== 'stability') {
        const d = qrotInv(v.q, dir);
        const ax = cross(nose, d);
        const s = len(ax);
        const ang = Math.atan2(s, d.y);
        err = s > 1e-9 ? scale(ax, ang / s) : ang > 1 ? v3(ang, 0, 0) : v3();
        this.holdQ = { ...v.q };
      } else {
        // Follow the pilot, then settle on whatever attitude the ship has once it stops turning.
        if (busy || this.steering) {
          this.steering = busy || len(v.w) > 0.03;
          this.holdQ = { ...v.q };
        }
        const e = qmul(qconj(v.q), this.holdQ);
        const sg = e.w < 0 ? -2 : 2;
        err = v3(e.x * sg, e.y * sg, e.z * sg);
      }
      if (busy) this.steering = true;
      const axis = (er: number, w: number, a: number, inertia: number, man: number, ext: number, au: number): number => {
        if (au <= 0) return 0;
        const cap = Math.min(0.9, a * 2.5);
        const want = man !== 0 ? man * cap * 0.7 : clamp(Math.sign(er) * Math.min(Math.abs(er) * 1.8, Math.sqrt(1.1 * a * Math.abs(er))), -cap, cap);
        const gain = Math.min(6, 0.5 / dt);
        return clamp((inertia * (want - w) * gain - ext) / au, -1, 1);
      };
      u = v3(
        axis(err.x, v.w.x, acc.x, I.xx, manual.x, this.extTau.x, auth.x),
        axis(err.y, v.w.y, acc.y, I.yy, manual.y, this.extTau.y, auth.y),
        axis(err.z, v.w.z, acc.z, I.zz, manual.z, this.extTau.z, auth.z),
      );
    }
    this.steer = u;
    return scale(u, wheel);
  }

  // ---- forces ----------------------------------------------------------------------------------

  private powered(v: Vessel, dt: number, active: boolean): void {
    const b = BODIES[v.body];
    const alt = len(v.pos) - b.radius;
    const rho = airDensity(b, alt);
    const pr = airPressure(b, alt);
    const throttle = active && this.controllable() ? this.ctl.throttle : 0;
    const airW = sub(v.vel, surfaceVel(b, v.pos));
    const air = qrotInv(v.q, airW);
    const speed = len(airW);
    const q = 0.5 * rho * speed * speed;

    // Thrust available this step, and how much steering it buys.
    interface Burn { p: VPart; T: number; arm: V3; g: number }
    const burns: Burn[] = [];
    const draw = new Map<VPart[], number>();
    let gp = 0;
    let gr = 0;
    for (const p of v.parts) {
      const e = PART[p.type].engine;
      if (!e || !p.lit) continue;
      const k = e.solid ? 1 : throttle;
      if (k <= 0) continue;
      const tanks = v.fuelGroups.get(p.id) ?? [];
      const have = tanks.reduce((s, t) => s + t.fuel, 0);
      if (have <= 0) continue;
      const mdot = (e.thrust / (e.ispVac * G0)) * k;
      draw.set(tanks, (draw.get(tanks) ?? 0) + mdot * dt);
      burns.push({ p, T: mdot * ispAt(p.type, pr) * G0, arm: sub(v3(p.pos.x, p.pos.y - PART[p.type].h * 0.3, p.pos.z), v.com), g: Math.sin((e.gimbal * Math.PI) / 180) });
    }
    let burnt = false;
    for (const [tanks, need] of draw) {
      const have = tanks.reduce((s, t) => s + t.fuel, 0);
      const f = Math.min(1, have / need);
      const left = Math.max(0, 1 - need / have);
      for (const t of tanks) t.fuel = left <= 0 ? 0 : t.fuel * left;
      burnt = true;
      if (f < 1) for (const x of burns) if (v.fuelGroups.get(x.p.id) === tanks) x.T *= f;
      if (left <= 0) {
        for (const x of burns) if (v.fuelGroups.get(x.p.id) === tanks) this.events.push({ kind: 'flameout', pos: this.partPos(v, x.p), size: 1 });
      }
    }
    for (const x of burns) {
      gp += x.T * x.g * Math.abs(x.arm.y);
      gr += x.T * x.g * Math.hypot(x.arm.x, x.arm.z);
    }

    // Fin steering authority for the assist's bookkeeping.
    const finAuth = v3();
    const FIN_MAX = 0.26;
    const steerable = active && speed > 5 && air.y > 0;
    if (steerable) {
      for (const a of v.aero) {
        if (!a.normal || !a.def.fin!.steer) continue;
        const t = cross(sub(a.centre, v.com), a.normal);
        const l = len(t) || 1;
        const F = q * a.def.fin!.area * 4 * FIN_MAX;
        finAuth.x += (F * t.x * t.x) / l;
        finAuth.y += (F * t.y * t.y) / l;
        finAuth.z += (F * t.z * t.z) / l;
      }
    }
    const wheelTau = active ? this.controlTorque(v, dt, gp, gr, finAuth) : v3();
    const u = active ? this.steer : v3();

    let F = v3();
    let tau = v3();
    let thrust = 0;
    for (const x of burns) {
      const rr = Math.hypot(x.arm.x, x.arm.z);
      const sy = x.arm.y < 0 ? 1 : -1;
      let lx = u.z * sy;
      let lz = -u.x * sy;
      if (rr > 0.2) { lx += (u.y * x.arm.z) / rr; lz -= (u.y * x.arm.x) / rr; }
      const m = Math.hypot(lx, lz);
      if (m > 1) { lx /= m; lz /= m; }
      const f = v3(lx * x.g * x.T, x.T * Math.sqrt(1 - Math.min(1, m) ** 2 * x.g * x.g), lz * x.g * x.T);
      F = add(F, f);
      tau = add(tau, cross(x.arm, f));
      thrust += x.T;
    }
    const thrustW = qrot(v.q, F);

    let ext = v3();
    let nonGrav = F;
    if (rho > 0 && speed > 0.01) {
      const a = this.airForces(v, air, rho, speed, u, FIN_MAX, steerable);
      nonGrav = add(nonGrav, a.f);
      ext = a.tau;
      tau = add(tau, a.tau);
      this.heating(v, air, rho, speed, dt, active);
      if (active && this.ship === v) this.airStress(v, air, q, speed);
      if (active && this.ship !== v) {
        // The airframe came apart; what is left of the ship drifts through this one step.
        this.ship.pos = addS(this.ship.pos, this.ship.vel, dt);
        return;
      }
    } else this.coolDown(v, dt);
    if (!v.parts.length) return;
    this.chutes(v, dt, rho, speed);

    const g = scale(v.pos, -b.mu / len(v.pos) ** 3);
    const acc = scale(qrot(v.q, nonGrav), 1 / v.mass);
    if (active) {
      this.extTau = ext;
      this.gForce = len(acc) / G0;
      this.thrustNow = thrust;
      this.q = q;
      this.mach = rho > 0 ? speed / SOUND_SPEED : 0;
      if (this.launched !== null) this.log.maxG = Math.max(this.log.maxG, this.gForce);
      this.trackBurn(scale(thrustW, dt / v.mass));
    }
    tau = add(tau, wheelTau);

    if (active) this.grounded = false;
    const near = alt - v.size < 40 || this.nearGround(v, b, alt, speed, dt);
    if (!near) {
      // Kick-drift-kick keeps powered arcs accurate to second order.
      const half = addS(v.vel, add(g, acc), dt / 2);
      v.pos = addS(v.pos, half, dt);
      const g2 = scale(v.pos, -b.mu / len(v.pos) ** 3);
      v.vel = addS(half, add(g2, acc), dt / 2);
      this.spin(v, dt, tau);
    } else {
      v.vel = addS(v.vel, add(g, acc), dt);
      v.w = add(v.w, scale(symMul(v.invInertia, sub(tau, cross(v.w, symMul(v.inertia, v.w)))), dt));
      if (!this.contacts(v, b, dt, active)) {
        const left = active ? this.ship : v;
        left.pos = addS(left.pos, left.vel, dt);
        return;
      }
      v.pos = addS(v.pos, v.vel, dt);
      const wW = qrot(v.q, v.w);
      const w = len(wW);
      if (w > 1e-12) v.q = qnorm(qmul(qaxis(scale(wW, 1 / w), w * dt), v.q));
    }
    if (burnt) updateMass(v);
    this.checkSoi(v);
  }

  private nearGround(v: Vessel, b: Body, alt: number, speed: number, dt: number): boolean {
    if (alt > b.maxTerrain + v.size + 20) return false;
    return alt - groundAt(b, toFixed(b, v.pos, this.time)).height < v.size + 8 + speed * dt * 2;
  }

  private checkSoi(v: Vessel): void {
    const b = BODIES[v.body];
    const at = this.time;
    if (b.parent) {
      if (len(v.pos) > b.soi * 1.0002) this.switchBody(v, BODIES[b.parent], at);
    } else {
      for (const m of [BODIES.cinder, BODIES.wisp]) {
        if (len(sub(v.pos, bodyState(m, at).r)) < m.soi * 0.9998) this.switchBody(v, m, at);
      }
    }
  }

  private switchBody(v: Vessel, to: Body, t: number): void {
    const from = BODIES[v.body];
    const s = changeFrame({ r: v.pos, v: v.vel }, from, to, t);
    v.pos = s.r;
    v.vel = s.v;
    v.body = to.id;
    if (v === this.ship) {
      this.speedFrame = 'auto';
      this.events.push({ kind: 'soi', from: from.id, to: to.id });
    }
  }

  /** Count burns against the active manoeuvre node. */
  private trackBurn(dv: V3): void {
    const n = this.nodes[0];
    if (!n || (dv.x === 0 && dv.y === 0 && dv.z === 0)) return;
    if (!n.rem) {
      const lead = this.nodeStart(n);
      if (this.time < lead - 45) return;
      n.rem = this.nodeDelta(n);
      n.total = len(n.rem);
    }
    n.rem = sub(n.rem, dv);
  }

  private airForces(v: Vessel, air: V3, rho: number, speed: number, u: V3, finMax: number, steerable: boolean): Forces {
    let f = v3();
    let tau = v3();
    const M = speed / SOUND_SPEED;
    const wave = M < 0.8 ? 1 : M < 1.15 ? 1 + ((M - 0.8) / 0.35) * 0.9 : 1 + 0.9 / (1 + (M - 1.15) * 0.9);
    let damp = 0;
    for (const a of v.aero) {
      const p = a.part;
      const arm = a.normal ? sub(a.centre, v.com) : sub(p.pos, v.com);
      const l = add(air, cross(v.w, arm));
      const s = len(l);
      if (s < 1e-3) continue;
      let fx = 0;
      let fy = 0;
      let fz = 0;
      const k = 0.5 * rho;
      if (a.normal) {
        const n = a.normal;
        const vn = dot(l, n);
        let al = -vn / s;
        if (steerable && a.def.fin!.steer) {
          const t = cross(arm, n);
          al += finMax * clamp(dot(u, t) / (len(t) || 1), -1, 1);
        }
        const cl = Math.abs(al) < 0.3 ? 4 * al : Math.sign(al) * 1.2;
        const L = k * s * s * a.def.fin!.area * cl;
        const D = k * Math.abs(l.y) * l.y * a.front * wave;
        fx = n.x * L;
        fy = n.y * L - D;
        fz = n.z * L;
      } else {
        const side = Math.hypot(l.x, l.z);
        const ax = l.y > 0 ? a.front : a.back;
        fy = -k * l.y * Math.abs(l.y) * ax * wave;
        const lat = k * (side * a.across + (l.y > 0 ? l.y * a.slope : -l.y * a.across * 0.25));
        fx = -lat * l.x;
        fz = -lat * l.z;
        damp += a.across * a.def.h * a.def.h;
      }
      f = v3(f.x + fx, f.y + fy, f.z + fz);
      tau = add(tau, cross(arm, v3(fx, fy, fz)));
    }
    tau = addS(tau, v.w, -0.25 * rho * speed * damp);
    for (const p of v.parts) {
      const c = PART[p.type].chute;
      if (!c || (p.chute !== 'reefed' && p.chute !== 'open')) continue;
      const area = p.chute === 'reefed' ? c.reefed * p.open : c.reefed + (c.area - c.reefed) * p.open * p.open;
      let D = 0.5 * rho * speed * area;
      D = Math.min(D, (v.mass * 0.4) / DT / 1);
      const fc = scale(air, -D);
      const arm = sub(add(p.pos, v3(0, PART[p.type].h / 2, 0)), v.com);
      f = add(f, fc);
      tau = add(tau, cross(arm, fc));
      const stiff = len(fc) * Math.max(0.5, len(arm));
      const I = Math.max(v.inertia.xx, v.inertia.zz);
      tau = addS(tau, v.w, -Math.min(1.1 * Math.sqrt(stiff * I), (0.4 * Math.min(v.inertia.xx, v.inertia.yy, v.inertia.zz)) / DT));
    }
    return { f, tau };
  }

  private chutes(v: Vessel, dt: number, rho: number, speed: number): void {
    for (const p of v.parts) {
      const c = PART[p.type].chute;
      if (!c) continue;
      if (p.chute === 'armed' && rho > 0.12 && speed < 330 && speed > 8 && this.groundHeight(v) < 3500) {
        p.chute = 'reefed';
        p.open = 0;
        this.events.push({ kind: 'chute', pos: this.partPos(v, p), size: 1 });
      } else if (p.chute === 'reefed') {
        p.open = Math.min(1, p.open + dt / 1.2);
        if (speed > 520) this.loseChute(v, p);
        else if (p.open >= 1 && this.groundHeight(v) < 420) {
          p.chute = 'open';
          p.open = 0;
          this.events.push({ kind: 'chuteOpen', pos: this.partPos(v, p), size: 1 });
        }
      } else if (p.chute === 'open') p.open = Math.min(1, p.open + dt / 4);
    }
  }

  private loseChute(v: Vessel, p: VPart): void {
    p.chute = 'gone';
    this.events.push({ kind: 'chuteLost', pos: this.partPos(v, p), size: 1 });
  }

  // ---- heat and stress -------------------------------------------------------------------------

  private heating(v: Vessel, air: V3, rho: number, speed: number, dt: number, active: boolean): void {
    if (this.exposeTick++ % 8 === 0 || !active) this.expose(v, scale(air, 1 / speed));
    // Sutton-Graves style stagnation heating, scaled so a return from orbit is warm and one from Cinder needs a shield.
    const flux = speed > 500 ? 4.2e-3 * Math.sqrt(rho) * speed ** 3 : 0;
    const conv = 25 * rho * speed;
    const SB = 5.67e-8 * 0.85;
    const lost: VPart[] = [];
    const dir = scale(air, 1 / speed);
    for (const a of v.aero) {
      const p = a.part;
      const d = a.def;
      const end = Math.PI * d.r * d.r;
      const sideA = d.fin ? d.fin.area : 2 * d.r * d.h;
      const face = Math.abs(dir.y) * (d.fin ? 0.08 : end) + Math.hypot(dir.x, dir.z) * sideA;
      const skin = Math.max(16, partMass(p) * 0.055) * 620;
      const wet = d.fin ? d.fin.area * 2 : end + Math.PI * 2 * d.r * d.h;
      // A tapered nose sheds much of the heat a blunt face would catch.
      const taper = dir.y > 0 && !d.fin ? 0.35 + (0.65 * d.rTop) / d.r : 1;
      let P = flux * taper * face * (0.04 + 0.96 * a.exposed);
      if (p.ablator > 0 && p.temp > 900 && P > 0) {
        // Ablator boils away and carries most of the heat with it.
        const take = P * 0.85;
        p.ablator = Math.max(0, p.ablator - (take * dt) / 3.5e6);
        P -= take;
      }
      P -= SB * wet * (p.temp ** 4 - 290 ** 4);
      P -= conv * wet * (p.temp - 290) * 0.4;
      p.temp = Math.max(200, p.temp + clamp((P * dt) / skin, -60, 60));
      if (p.temp > d.maxTemp) lost.push(p);
    }
    if (lost.length) this.destroy(v, lost, 'overheated');
  }

  private coolDown(v: Vessel, dt: number): void {
    const k = Math.exp(-dt / 90);
    for (const p of v.parts) p.temp = 290 + (p.temp - 290) * k;
  }

  /** Which parts face the oncoming air and which hide in another part's wake. */
  private expose(v: Vessel, dir: V3): void {
    for (const a of v.aero) {
      let open = 1;
      const ra = a.def.fin ? 0.2 : a.def.r;
      for (const o of v.aero) {
        if (o === a || o.def.fin || o.def.leg || o.def.strut) continue;
        const d = sub(o.part.pos, a.part.pos);
        const ahead = dot(d, dir);
        if (ahead <= 0.05) continue;
        const off = len(addS(d, dir, -ahead));
        const cover = clamp((o.def.r * 1.1 + 0.1 - off + ra * 0.2) / (ra * 1.2), 0, 1);
        open = Math.min(open, 1 - cover);
        if (open <= 0) break;
      }
      a.exposed = open;
    }
  }

  private hottest(): number {
    let h = 0;
    for (const p of this.ship.parts) h = Math.max(h, (p.temp - 290) / (PART[p.type].maxTemp - 290));
    return clamp(h, 0, 1);
  }

  /** Sideways air load. Long rockets snap when flown broadside into thick air; struts help. */
  private airStress(v: Vessel, air: V3, q: number, speed: number): void {
    const stack = v.parts.filter((p) => pdef(p).nodes.length > 0);
    let lo = Infinity;
    let hi = -Infinity;
    let struts = 0;
    for (const p of v.parts) {
      const d = pdef(p);
      lo = Math.min(lo, p.pos.y - d.h / 2);
      hi = Math.max(hi, p.pos.y + d.h / 2);
      if (d.strut) struts++;
    }
    const L = hi - lo;
    if (L < 7 || stack.length < 4) { this.airLoad = 0; return; }
    const sin = Math.hypot(air.x, air.z) / speed;
    const limit = 15_000 * Math.sqrt(12 / L) * (1 + 0.25 * struts);
    this.airLoad = (q * sin) / limit;
    if (this.airLoad <= 1) return;
    // Let go at the joint nearest the middle, where bending is worst.
    const mid = (lo + hi) / 2;
    const joints = v.parts.filter((p) => p.joint.kind === 'stack' && p.parent !== null);
    joints.sort((a, b2) => Math.abs(a.pos.y - mid) - Math.abs(b2.pos.y - mid));
    if (!joints.length) return;
    const { main, pieces } = splitVessel(v, new Set([joints[0].id]), this.nextId);
    this.events.push({ kind: 'explode', pos: this.partPos(v, joints[0]), vel: v.vel, size: 1.2, part: pdef(joints[0]).name, cause: 'air load', own: v === this.ship }, { kind: 'broke' });
    this.ship = main;
    this.addDebris(pieces);
    this.airLoad = 0;
  }

  /** Remove parts violently and split whatever is no longer joined. */
  private destroy(v: Vessel, lost: VPart[], cause: string): void {
    const ids = new Set(lost.map((p) => p.id));
    for (const p of lost) {
      const d = pdef(p);
      this.events.push({ kind: 'explode', pos: this.partPos(v, p), vel: v.vel, size: Math.cbrt((partMass(p) + p.fuel * 2) / 120), part: d.name, cause, own: v === this.ship });
    }
    const hadControl = v.parts.some((p) => PART[p.type].command);
    const rest = v.parts.filter((p) => !ids.has(p.id));
    const active = v === this.ship;
    if (!rest.length) {
      v.parts = [];
      if (active) this.lose(`The rocket ${cause}.`);
      return;
    }
    v.parts = rest;
    for (const p of rest) if (p.parent !== null && ids.has(p.parent)) { p.parent = null; p.joint = { kind: 'root' }; }
    v.stages = v.stages.map((s) => s.filter((i) => !ids.has(i)));
    updateMass(v, true);
    const { main, pieces } = splitVessel(v, new Set(), this.nextId);
    if (active) {
      this.ship = main;
      if (hadControl && !main.parts.some((p) => PART[p.type].command)) this.lose(`The last pod or probe core ${cause}, so nobody is left to fly.`);
    } else Object.assign(v, main);
    this.addDebris(pieces);
  }

  private lose(why: string): void {
    if (this.over) return;
    this.over = why;
    this.warp = 0;
    this.ctl.throttle = 0;
    this.events.push({ kind: 'lost', why });
  }

  // ---- ground contact --------------------------------------------------------------------------

  /** Offsets from the centre of mass (inertial axes) of every point that can touch down. */
  private touchPoints(v: Vessel): { arm: V3; part: VPart; foot: boolean }[] {
    const out: { arm: V3; part: VPart; foot: boolean }[] = [];
    for (const a of v.aero) {
      if (a.def.leg && a.part.leg > 0.05) {
        const f = legFoot(a.def, a.part.leg);
        const c = Math.cos(a.part.yaw);
        const s = Math.sin(a.part.yaw);
        out.push({ arm: qrot(v.q, sub(v3(a.part.pos.x + f.x * c, a.part.pos.y + f.y, a.part.pos.z - f.x * s), v.com)), part: a.part, foot: a.part.leg > 0.9 });
      }
      for (const p of a.points) out.push({ arm: qrot(v.q, sub(p, v.com)), part: a.part, foot: false });
    }
    return out;
  }

  /** Resolve contact with sequential impulses. Returns false when the vessel changed identity by breaking. */
  private contacts(v: Vessel, b: Body, dt: number, active: boolean): boolean {
    const t = this.time;
    const up = norm(v.pos);
    const sub0 = groundAt(b, toFixed(b, v.pos, t));
    const base = b.radius + sub0.height;
    const R = len(v.pos);
    const wW = qrot(v.q, v.w);
    interface C { arm: V3; n: V3; t1: V3; t2: V3; bias: number; jn: number; j1: number; j2: number; mn: number; m1: number; m2: number; part: VPart; vn0: number; soft: number }
    const cs: C[] = [];
    let wet = 0;
    let wetArm = v3();
    let nPts = 0;
    const speed = len(this.surfaceVelocity(v));
    const Iw = (x: V3): V3 => qrot(v.q, symMul(v.invInertia, qrotInv(v.q, x)));
    const keff = (arm: V3, n: V3): number => 1 / (1 / v.mass + dot(cross(Iw(cross(arm, n)), arm), n));
    const crushed = new Map<number, VPart>();
    const burnsOff = active && !this.thrusting();
    const nLegs = Math.max(1, v.parts.filter((p) => PART[p.type].leg && p.leg > 0.5).length);
    for (const p of v.parts) p.squash = 0;
    for (const tp of this.touchPoints(v)) {
      nPts++;
      const h = dot(tp.arm, up);
      const lat = len(reject(tp.arm, up));
      if (R + h - base > 2 + lat * 1.2 + speed * dt * 2) continue;
      const pos = add(v.pos, tp.arm);
      const fixed = toFixed(b, pos, t);
      const g = groundAt(b, fixed);
      const gap = len(pos) - b.radius - g.height;
      const vp = sub(add(v.vel, cross(wW, tp.arm)), surfaceVel(b, pos));
      const n = g.water ? norm(pos) : toInertial(b, g.normal, t);
      const clear = gap * dot(n, norm(pos));
      const vn = dot(vp, n);
      if (g.water) {
        if (clear < 0) {
          const k = Math.min(1, -clear / 0.7);
          wet += k;
          wetArm = addS(wetArm, tp.arm, k);
          if (-vn > pdef(tp.part).tol * 1.5 && clear > -1.5) crushed.set(tp.part.id, tp.part);
        }
        continue;
      }
      if (clear > Math.max(0, -vn * dt) + 0.01) continue;
      const tol = pdef(tp.part).leg && tp.part.leg < 0.9 ? 6 : pdef(tp.part).tol;
      if (-vn > tol) { crushed.set(tp.part.id, tp.part); }
      const t1 = norm(Math.abs(n.y) < 0.9 ? cross(n, v3(0, 1, 0)) : cross(n, v3(1, 0, 0)));
      const t2 = cross(n, t1);
      let bias = clear > 0 ? -clear / dt : Math.min(1.5, ((-clear - 0.01) * 0.2) / dt);
      let mn = keff(tp.arm, n);
      let soft = 0;
      if (tp.foot && clear < 0) {
        tp.part.squash = Math.min(LEG_TRAVEL, -clear);
        if (-clear < LEG_TRAVEL) {
          // Shock absorber: an implicit spring and damper instead of a hard stop.
          const k = (v.mass / nLegs) * 55;
          const c = (v.mass / nLegs) * 2 * Math.sqrt(55) * 0.95;
          soft = 1 / (dt * (c + dt * k));
          bias = -clear * dt * k * soft;
          mn = 1 / (1 / mn + soft);
        } else bias = Math.min(1.5, ((-clear - LEG_TRAVEL) * 0.2) / dt);
      }
      cs.push({ arm: tp.arm, n, t1, t2, part: tp.part, vn0: vn, bias, soft, jn: 0, j1: 0, j2: 0, mn, m1: keff(tp.arm, t1), m2: keff(tp.arm, t2) });
    }
    if (crushed.size) {
      const lost = [...crushed.values()];
      const worst = cs.reduce((m, c) => Math.max(m, -c.vn0), 0);
      // Crushing structure soaks up a little of the impact before the next part meets the ground.
      const share = lost.reduce((s, p) => s + partMass(p), 0) / v.mass;
      v.vel = addS(v.vel, up, Math.min(worst * 0.6, 4 + 12 * share));
      this.destroy(v, lost, wet && !cs.length ? 'hit the water too fast' : 'hit the ground too fast');
      return false;
    }
    if (cs.length) {
      if (active && burnsOff) this.grounded = true;
      if (active && this.restClock === 0 && cs.some((c) => c.vn0 < -0.7)) {
        this.events.push({ kind: 'touchdown', pos: v.pos, size: Math.min(3, -Math.min(...cs.map((c) => c.vn0))) });
        this.restClock = -0.6;
      }
      const mu = 0.95;
      let vel = v.vel;
      let w = wW;
      const surf = cs.map((c) => surfaceVel(b, add(v.pos, c.arm)));
      const push = (c: C, dir: V3, j: number): void => {
        vel = addS(vel, dir, j / v.mass);
        w = add(w, Iw(scale(cross(c.arm, dir), j)));
      };
      for (let it = 0; it < 18; it++) {
        for (let i = 0; i < cs.length; i++) {
          const c = cs[i];
          const rel = sub(add(vel, cross(w, c.arm)), surf[i]);
          const dj = Math.max(-c.jn, c.mn * (c.bias - dot(rel, c.n) - c.soft * c.jn));
          c.jn += dj;
          push(c, c.n, dj);
          const rel2 = sub(add(vel, cross(w, c.arm)), surf[i]);
          const lim = mu * c.jn;
          const a1 = clamp(c.j1 - c.m1 * dot(rel2, c.t1), -lim, lim);
          push(c, c.t1, a1 - c.j1);
          c.j1 = a1;
          const a2 = clamp(c.j2 - c.m2 * dot(rel2, c.t2), -lim, lim);
          push(c, c.t2, a2 - c.j2);
          c.j2 = a2;
        }
      }
      v.vel = vel;
      v.w = qrotInv(v.q, w);
      // Rolling resistance: round hulls must not trundle forever.
      const spinRel = sub(v.w, qrotInv(v.q, v3(0, b.spin, 0)));
      v.w = sub(v.w, scale(spinRel, Math.min(1, dt * 1.5)));
    }
    if (wet > 0) this.floatOn(v, b, dt, wet / Math.max(1, nPts), scale(wetArm, 1 / wet), up);
    this.settle(v, b, dt, cs.length + (wet > 0 ? 1 : 0), wet > 0 && !cs.length, active);
    return true;
  }

  /** Buoyancy and water drag, sized so every craft floats a little under half submerged. */
  private floatOn(v: Vessel, b: Body, dt: number, frac: number, arm: V3, up: V3): void {
    const g = b.mu / len(v.pos) ** 2;
    const rel = sub(v.vel, surfaceVel(b, v.pos));
    const lift = g * Math.min(2.2, 2.4 * frac);
    v.vel = addS(v.vel, up, lift * dt);
    const k = 1 - Math.exp(-dt * (0.6 + 2.2 * frac + 0.12 * len(rel)));
    v.vel = sub(v.vel, scale(rel, k));
    const wrel = sub(v.w, qrotInv(v.q, v3(0, b.spin, 0)));
    const tq = qrotInv(v.q, cross(arm, scale(up, v.mass * lift * 0.4)));
    v.w = add(sub(v.w, scale(wrel, 1 - Math.exp(-dt * 2.5))), scale(symMul(v.invInertia, tq), dt));
  }

  private settle(v: Vessel, b: Body, dt: number, touching: number, water: boolean, active: boolean): void {
    const rel = this.surfaceVelocity(v);
    const wr = sub(v.w, qrotInv(v.q, v3(0, b.spin, 0)));
    const calm = touching >= (water ? 1 : 3) && len(rel) < (water ? 0.35 : 0.06) && len(wr) < (water ? 0.12 : 0.02);
    if (!active) {
      if (calm && v.age > 1) this.lock(v, b, water);
      return;
    }
    if (calm && !this.thrusting()) {
      this.restClock = Math.max(0, this.restClock) + dt;
      if (this.restClock > (water ? 1.5 : 0.6)) {
        this.lock(v, b, water);
        this.restClock = 0;
        for (const p of v.parts) if (p.chute === 'reefed' || p.chute === 'open') p.chute = 'gone';
        if (this.launched !== null && !this.over) this.onLanded(b, water);
      }
    } else if (this.restClock > 0) this.restClock = 0;
    else if (this.restClock < 0) this.restClock = Math.min(0, this.restClock + dt);
  }

  private lock(v: Vessel, b: Body, water: boolean): void {
    v.rest = { pos: toFixed(b, v.pos, this.time), q: qnorm(qmul(qconj(spinQuat(b, this.time)), v.q)), water };
  }

  private onLanded(b: Body, water: boolean): void {
    this.log.landed[b.id] = true;
    if (b.id === 'tessel') {
      if (this.log.orbited) this.log.home = true;
      if (this.log.landed.cinder) this.log.homeFromCinder = true;
    }
    this.events.push({ kind: water ? 'splash' : 'touchdown', pos: this.ship.pos, size: 1 }, { kind: 'landed', body: b.id, water });
  }

  /** Update the flight record. */
  private track(): void {
    const alt = this.altitude;
    if (this.over) return;
    if (this.launched === null) {
      if (!this.ship.rest && this.groundHeight() > 3) this.launched = this.time;
      else return;
    }
    const L = this.log;
    if (this.ship.body === 'tessel') {
      L.maxAlt = Math.max(L.maxAlt, alt);
      if (alt > BODIES.tessel.atmo!.top) {
        L.space = true;
        if (!L.orbited) {
          const el = this.orbit().el;
          if (el.rp > BODIES.tessel.radius + BODIES.tessel.atmo!.top && el.e < 1) L.orbited = true;
        }
      }
    } else {
      L.space = true;
      const prev = L.passed[this.ship.body];
      if (prev === undefined || alt < prev) L.passed[this.ship.body] = alt;
    }
    L.maxSpeed = Math.max(L.maxSpeed, len(this.ship.vel));
  }

  fuelLeft(): number { return totalFuel(this.ship); }

  /** Everything needed to carry on exactly where this flight is now, as plain JSON data. */
  snapshot(): SimSave {
    // Start both the live flight and the copy from the same internal clock so they stay in step.
    this.exposeTick = 0;
    this.burnCache.key = '';
    const strip = (v: Vessel): SavedVessel => ({
      id: v.id, name: v.name, parts: v.parts, stages: v.stages, body: v.body, pos: v.pos, vel: v.vel, q: v.q, w: v.w,
      legsDown: v.legsDown, rest: v.rest, debris: v.debris, age: v.age,
    });
    const o = this.rails;
    return JSON.parse(JSON.stringify({
      version: 1, time: this.time, ship: strip(this.ship), debris: this.debris.map(strip), ctl: this.ctl, speedFrame: this.speedFrame,
      nodes: this.nodes, target: this.target, log: this.log, over: this.over, launched: this.launched, design: this.design, cost: this.cost,
      holdQ: this.holdQ, holdDir: this.holdDir, rails: o ? { mu: o.mu, r0: o.r0, v0: o.v0, t0: o.t0 } : null,
      ids: this.ids, extTau: this.extTau, steering: this.steering, restClock: this.restClock, grounded: this.grounded,
    })) as SimSave;
  }

  /** Rebuild a flight from `snapshot` data. Throws if the data is not usable. */
  static restore(raw: unknown): Sim {
    const d = raw as SimSave;
    const bad = (): never => { throw new Error('This save is damaged or from another version.'); };
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.time !== 'number' || !d.ship || !Array.isArray(d.ship.parts)) bad();
    const okVec = (v: V3): boolean => !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    for (const v of [d.ship, ...(d.debris ?? [])]) {
      if (!Object.hasOwn(BODIES, v.body) || !okVec(v.pos) || !okVec(v.vel) || !okVec(v.w) || !okVec(v.q)) bad();
      for (const p of v.parts) if (!Object.hasOwn(PART, p.type) || !okVec(p.pos) || !Number.isFinite(p.fuel)) bad();
    }
    if (!d.ship.parts.length || !d.ctl || !Array.isArray(d.nodes) || !d.log) bad();
    const c = JSON.parse(JSON.stringify(d)) as SimSave;
    const s = new Sim(reviveVessel(c.ship));
    s.debris = c.debris.map(reviveVessel);
    s.time = c.time;
    s.ctl = c.ctl;
    s.speedFrame = c.speedFrame;
    s.nodes = c.nodes;
    s.target = c.target;
    s.log = c.log;
    s.over = c.over;
    s.launched = c.launched;
    s.design = c.design;
    s.cost = c.cost;
    s.holdQ = c.holdQ;
    s.holdDir = c.holdDir;
    s.rails = c.rails ? new Orbit(c.rails.mu, c.rails.r0, c.rails.v0, c.rails.t0) : null;
    s.ids = c.ids;
    s.extTau = c.extTau;
    s.steering = c.steering;
    s.restClock = c.restClock;
    s.grounded = c.grounded;
    return s;
  }

  refreshShape(): void {
    updateMass(this.ship, false);
    updateShape(this.ship);
  }
}
