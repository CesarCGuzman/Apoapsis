/**
 * The flight simulation. Advances in fixed steps and knows nothing about rendering:
 * the game reads its state and drains `events` for effects and sound.
 */
import {
  BODIES, Body, BodyId, G0, MOONS, PAD_TOP, RINGS, RING_N, SITE_DIR, SOUND_SPEED, waveDrag, airDensity, airPressure, bodyState, changeFrame,
  localFrame, spinQuat, surfaceVel, toFixed, toInertial,
} from './bodies';
import { AutoMode, AutoState, autoBlock, runAuto, trips } from './auto';
import { canSteer, crewList, isBolt, isFlag, reseat, seatCrew, seats, walk } from './crew';
import { Design, severs } from './design';
import { Orbit, StateVec } from './orbit';
import { PART, opensIn } from './parts';
import { burnTime, ispAt, stageStats } from './staging';
import { brew } from './ground';
import { groundAt } from './terrain';
import { wallAt } from './yard';
import { ManeuverNode, PathEvent, nextSoiChange, nodeSize, nodeVector, orbitAxes } from './trajectory';
import {
  Quat, V3, add, addS, clamp, cross, dot, len, neg, norm, qaxis, qbasis, qconj, qmul, qnorm, qrot, qrotInv, reject, scale, sub, symMul, v3,
} from './vec';
import { DockFace, ShipMeta, VPart, Vessel, dockFaces, dockLinks, joinVessels, legFoot, partMass, partRot, pdef, reviveVessel, soundVessel, splitVessel, totalFuel, updateMass, updateShape, vesselFromDesign } from './vessel';

/** Physics step, seconds. */
export const DT = 0.02;
/** metres of leg shock absorber travel */
export const LEG_TRAVEL = 0.4;
/** top speed of a rover, m/s */
const ROVE = 11;
export const WARPS = [1, 2, 5, 10, 50, 100, 500, 1000, 5000, 10000, 50000];

/** The fastest warp while standing on the ground, where days fly past the window. A day on Marl lasts eight weeks. */
const STILL = WARPS.length - 1;

export type Hold =
  | 'off' | 'stability' | 'prograde' | 'retrograde' | 'normal' | 'antinormal' | 'radialOut' | 'radialIn' | 'maneuver'
  /** scripted pilots steer with this one */
  | 'custom'
  /** toward and away from the target; `pose` holds a full attitude chosen by the docking pilot */
  | 'target' | 'antitarget' | 'pose';

export type SpeedFrame = 'auto' | 'surface' | 'orbit' | 'target';
/** A world, or the id of another ship. */
export type Target = BodyId | number;

/** Everything in space that is not being flown: the clock and the parked ships. */
export interface World { time: number; ships: SavedVessel[]; ids: number }
export const newWorld = (): World => ({ time: 0, ships: [], ids: 1000 });
/** One launch window a day, first light at the pad. */
const DAY = 21_600;

export type SimEvent =
  | { kind: 'ignite' | 'flameout' | 'decouple' | 'chute' | 'chuteOpen' | 'chuteLost' | 'legs' | 'touchdown' | 'splash'; pos: V3; size: number }
  | { kind: 'explode'; pos: V3; vel: V3; size: number; part: string; cause: string; /** part of the ship being flown, not of something it dropped */ own: boolean }
  | { kind: 'soi'; from: BodyId; to: BodyId }
  | { kind: 'warpDown'; why: string }
  | { kind: 'landed'; body: BodyId; water: boolean }
  | { kind: 'lost'; why: string }
  | { kind: 'broke' }
  /** something worth telling the player */
  | { kind: 'note'; text: string }
  | { kind: 'dock'; pos: V3; a: string; b: string }
  | { kind: 'undock'; pos: V3; name: string }
  | { kind: 'flag'; pos: V3 }
  | { kind: 'bump'; pos: V3; size: number };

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
  /** everything else worth remembering, counted by name: `dock`, `dock.cinder`, `flag.wisp`... */
  did: Record<string, number>;
}

export const newLog = (): FlightLog => ({ maxAlt: 0, space: false, orbited: false, passed: {}, landed: {}, home: false, homeFromCinder: false, maxSpeed: 0, maxG: 0, did: {} });

/** Two ships that joined up share what they have been through. */
export function mergeLogs(a: FlightLog, b: FlightLog): FlightLog {
  const out: FlightLog = {
    ...a, maxAlt: Math.max(a.maxAlt, b.maxAlt), space: a.space || b.space, orbited: a.orbited || b.orbited, landed: { ...b.landed, ...a.landed }, passed: { ...a.passed },
    home: a.home || b.home, homeFromCinder: a.homeFromCinder || b.homeFromCinder, maxSpeed: Math.max(a.maxSpeed, b.maxSpeed), maxG: Math.max(a.maxG, b.maxG), did: { ...a.did },
  };
  for (const [k, v] of Object.entries(b.passed) as [BodyId, number][]) out.passed[k] = Math.min(v, out.passed[k] ?? Infinity);
  for (const [k, v] of Object.entries(b.did)) out.did[k] = Math.max(v, out.did[k] ?? 0);
  return out;
}

export interface Control {
  pitch: number;
  yaw: number;
  roll: number;
  throttle: number;
  hold: Hold;
  /** small-thruster push along the ship's own axes, -1..1 */
  slide: V3;
  /** where a Bolt walks or a rover rolls, inertial axes, length up to 1 */
  walk?: V3;
  /** a Bolt hopping or puffing up (1) or down (-1) */
  lift?: number;
}

export type SavedVessel = Parameters<typeof reviveVessel>[0];
export interface SimSave {
  version: 1; time: number; ship: SavedVessel; debris: SavedVessel[]; ctl: Control; speedFrame: SpeedFrame; nodes: ManeuverNode[];
  target: Target | null; odd?: string | null; log: FlightLog; over: string | null; launched: number | null; design: Design | null; cost: number;
  holdQ: Quat; holdDir: V3; rails: { mu: number; r0: V3; v0: V3; t0: number } | null;
  ids: number; extTau: V3; steering: boolean; restClock: number; grounded: boolean;
  fleet?: SavedVessel[]; flight?: number; auto?: AutoState | null; shy?: number[];
}

interface Forces { f: V3; tau: V3 }

export const strip = (v: Vessel): SavedVessel => ({
  id: v.id, name: v.name, parts: v.parts, stages: v.stages, body: v.body, pos: v.pos, vel: v.vel, q: v.q, w: v.w,
  legsDown: v.legsDown, rest: v.rest, debris: v.debris, age: v.age, ctl: v.ctl, meta: v.meta, at: v.at, stood: v.stood, was: v.was, from: v.from,
});

/** Parked where the next rocket has to stand. */
const onPad = (v: { body: BodyId; rest: Vessel['rest'] }): boolean =>
  v.body === 'tessel' && !!v.rest && len(sub(v.rest.pos, scale(SITE_DIR, len(v.rest.pos)))) < 60;

/** Spheres that stand in for a ship's shape in a collision, inertial axes about the current body. */
function balls(v: Vessel): { p: V3; r: number; part: VPart }[] {
  const out: { p: V3; r: number; part: VPart }[] = [];
  for (const p of v.parts) {
    const d = pdef(p);
    if (d.fin || d.strut && !d.nodes.length || d.dock || d.wheel || d.gauge) continue;
    const r = Math.max(0.12, Math.min(d.r, Math.max(d.r * 0.5, d.h / 2)));
    const n = Math.max(1, Math.ceil(d.h / (r * 1.4)));
    const wide = d.r > r * 1.3;
    for (let i = 0; i < n; i++) {
      const y = n === 1 ? 0 : -d.h / 2 + r * 0.8 + ((d.h - r * 1.6) * i) / (n - 1);
      if (wide) for (let k = 0; k < 6; k++) out.push({ p: at(v, p, v3(Math.cos(k * 1.0472) * (d.r - r), y, Math.sin(k * 1.0472) * (d.r - r))), r, part: p });
      out.push({ p: at(v, p, v3(0, y, 0)), r, part: p });
    }
  }
  return out;
}
const at = (v: Vessel, p: VPart, o: V3): V3 => add(v.pos, qrot(v.q, sub(add(p.pos, partRot(p, o)), v.com)));

export class Sim {
  time = 0;
  ship: Vessel;
  debris: Vessel[] = [];
  /** Trees are drawn, so a Bolt cannot walk through them. Not saved: it follows the graphics setting. */
  woods = false;
  ctl: Control = { pitch: 0, yaw: 0, roll: 0, throttle: 0, hold: 'stability', slide: v3() };
  speedFrame: SpeedFrame = 'auto';
  warp = 0;
  /** Bolts nobody can hire before launch, wherever they are */
  absent: string[] = [];
  nodes: ManeuverNode[] = [];
  target: Target | null = null;
  /** the oddity picked on the map: the picture points at it, and Land here aims for it */
  odd: string | null = null;
  /** ships that are parked while this one is flown */
  fleet: Vessel[] = [];
  /** number of the launch this ship came from */
  flight = 0;
  auto: AutoState | null = null;
  /** ships just let go of: their ports stay shut until there is some distance */
  private shy = new Set<number>();
  private tracks = new WeakMap<Vessel, { o: Orbit; ev: PathEvent | null; until: number }>();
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
  private wait: { t: number; why: string } | null = null;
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
  /** a Bolt has solid ground underfoot, or stands on a hull */
  walkGround = false;
  /** the ship a Bolt's jetpack is on its way to */
  floating: number | null = null;
  standing = false;
  /** jetpack push, 0..1 */
  puff = 0;
  /** how fast the wheels are turning the ground past, relative to it */
  drive: V3 = v3();
  wheeling = false;

  constructor(ship: Vessel) {
    this.ship = ship;
    this.holdQ = { ...ship.q };
  }

  /** Put a design on the pad, resting on its lowest parts and facing east. */
  /** `absent`: Bolts who are waiting to be fetched, and so cannot be hired. */
  static launch(d: Design, world: World = newWorld(), absent: string[] = []): Sim {
    const v = vesselFromDesign(d);
    const s = new Sim(v);
    s.time = Math.ceil(world.time / DAY - 1e-9) * DAY;
    s.ids = Math.max(world.ids, 1000, ...d.parts.map((p) => p.id));
    v.id = s.nextId();
    s.fleet = world.ships.map(reviveVessel).filter((x) => !onPad(x));
    s.absent = absent;
    const away = [...absent, ...s.fleet.flatMap((x) => (isBolt(x) ? [x.name] : crewList(x.parts)))];
    if (d.crew) reseat(v.parts, d.crew, away); else seatCrew(v.parts, away, world.ids % 30);
    s.moveFleet(s.time);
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

  /** Carry on with a ship that was left in space or on the ground. */
  static board(world: World, id: number): Sim | null {
    const list = world.ships.map(reviveVessel);
    const v = list.find((x) => x.id === id);
    if (!v || !v.parts.some(canSteer)) return null;
    const s = new Sim(v);
    s.time = world.time;
    s.ids = world.ids;
    s.fleet = list.filter((x) => x !== v);
    s.adopt(v);
    if (v.rest) s.applyRest(v);
    return s;
  }

  /** The world as it is now, with the ship being flown parked among the others. */
  world(keepShip = true): World {
    // Set copies down, so that looking at the world does not change the flight.
    const near = this.debris.filter((d) => d.meta && d.body === this.ship.body && this.height(d) < 40).map((d) => {
      const c = reviveVessel(JSON.parse(JSON.stringify(strip(d))));
      if (!c.rest) this.lock(c, BODIES[c.body], false);
      return Object.assign(c, { debris: false, at: this.time, w: v3() });
    });
    const ships = [...this.fleet, ...near].map(strip);
    if (keepShip && this.ship.parts.length && !this.over && !this.unsafe()) ships.push({ ...strip(this.ship), at: this.time, w: v3(), meta: this.meta() });
    return JSON.parse(JSON.stringify({ time: this.time, ships, ids: this.ids })) as World;
  }

  private meta(): ShipMeta { return { log: this.log, launched: this.launched, flight: this.flight, nodes: this.nodes }; }

  /** Take the controls of a ship: its log, plans and history come with it. */
  private adopt(v: Vessel): void {
    this.ship = v;
    const m = v.meta;
    this.log = m ? m.log : newLog();
    this.log.did ??= {};
    this.launched = m ? m.launched : this.time;
    this.flight = m ? m.flight : 0;
    this.nodes = m ? m.nodes.filter((n) => n.t > this.time) : [];
    delete v.meta;
    delete v.at;
    this.ctl = { pitch: 0, yaw: 0, roll: 0, throttle: 0, hold: 'stability', slide: v3() };
    this.auto = null;
    this.over = null;
    this.warp = 0;
    this.rails = null;
    this.stop = null;
    this.side = null;
    this.speedFrame = 'auto';
    this.steering = false;
    this.grounded = false;
    this.restClock = 0;
    this.extTau = v3();
    this.holdQ = { ...v.q };
    if (this.target === v.id) this.target = null;
  }

  /** Why the ship being flown cannot be left alone right now, or null when it can. */
  unsafe(): string | null {
    const v = this.ship;
    if (v.rest) return null;
    const b = this.body;
    if (this.thrusting()) return 'Shut the engine down first';
    if (b.atmo && this.altitude < b.atmo.top) return 'Not while the ship is in the air';
    const el = this.orbit().el;
    if (el.rp < b.radius + (b.atmo ? b.atmo.top : b.maxTerrain)) return `This ship is still falling toward ${b.name}`;
    return null;
  }

  /** Fly another ship. Returns why not, or null on success. */
  switchTo(id: number): string | null {
    const v = this.fleet.find((x) => x.id === id);
    if (!v) return 'That ship is gone';
    if (!v.parts.some(canSteer)) return `Nobody is aboard ${v.name} to fly it`;
    const old = this.ship;
    if (old.parts.length && !this.over) {
      const why = this.unsafe();
      if (why) return why;
      old.meta = this.meta();
      old.at = this.time;
      old.w = v3();
      this.fleet.push(old);
    }
    this.fleet = this.fleet.filter((x) => x !== v);
    const away = v.body !== old.body || len(sub(v.pos, old.pos)) > 20_000;
    if (away) this.debris = [];
    this.adopt(v);
    if (v.rest) this.applyRest(v);
    return null;
  }

  /** Leave the ship parked and carry on as the Bolt that stepped out of it. */
  leaveFor(bolt: Vessel): void {
    const old = this.ship;
    old.meta = this.meta();
    old.at = this.time;
    old.w = v3();
    this.fleet.push(old);
    bolt.meta = JSON.parse(JSON.stringify({ ...old.meta, nodes: [] })) as ShipMeta;
    this.adopt(bolt);
    // Mark the way home, unless the player is already on the way to another ship.
    if (typeof this.target !== 'number') this.target = old.id;
  }
  /** The Bolt is back aboard; what it did outside goes in the ship's log. */
  enter(ship: Vessel): void {
    const did = this.log;
    this.fleet = this.fleet.filter((x) => x !== ship);
    this.adopt(ship);
    this.log = mergeLogs(this.log, did);
  }
  /** Pin something to the ground where it stands. */
  fix(v: Vessel): void { this.lock(v, BODIES[v.body], false); }
  /** Called in the middle of a step, once the Bolt has moved but before the clock has. */
  settleBolt(water: boolean, dt: number): void {
    const v = this.ship;
    this.lock(v, this.body, water, this.time + dt);
    if (!this.log.landed[v.body]) this.onLanded(this.body, water);
    else if (v.body === 'tessel' && this.log.orbited && !this.log.home) this.onLanded(this.body, water);
  }
  fail(why: string): void {
    this.events.push({ kind: 'explode', pos: this.ship.pos, vel: this.ship.vel, size: 0.4, part: this.ship.name, cause: 'a very hard landing', own: false });
    this.ship.parts = [];
    this.lose(why);
  }
  free(v: Vessel, dt: number): boolean { return this.canCoast(v, dt); }
  /** Which way the front of the ship (or the Bolt) looks. */
  facing(): V3 { return qrot(this.ship.q, v3(1, 0, 0)); }
  /** Closest bit of a ship's hull to a point: the gap, and the way out. */
  nearestHull(v: Vessel, p: V3): { gap: number; n: V3 } {
    let gap = Infinity;
    let n = v3(0, 1, 0);
    for (const b of balls(v)) {
      const d = sub(p, b.p);
      const l = len(d);
      if (l - b.r < gap) { gap = l - b.r; n = l > 1e-6 ? scale(d, 1 / l) : n; }
    }
    return { gap, n };
  }
  gapTo(v: Vessel, p: V3): number { return this.nearestHull(v, p).gap; }

  /** Can the wheels be driven now? They need the ground, and the ship the right way up. Once rolling, a hop over a bump is part of the drive. */
  canDrive(): boolean {
    const v = this.ship;
    return this.controllable() && v.parts.some((p) => PART[p.type].wheel) && !v.rest?.water && this.ctl.throttle === 0 && !this.auto
      && dot(qrot(v.q, v3(0, 1, 0)), norm(v.pos)) > 0.4 && (!!v.rest || this.groundHeight() < (this.wheeling ? 40 : 1.2)) && this.onWheels(v);
  }
  /** until when it is being rolled back onto its wheels */
  private righting = 0;
  /** A rover lying on its side or its back, and not moving much. */
  private toppled(v: Vessel): boolean {
    return v === this.ship && !v.rest && this.controllable() && this.ctl.throttle === 0 && !this.auto && v.parts.filter((p) => PART[p.type].wheel).length > 1
      && dot(qrot(v.q, v3(0, 1, 0)), norm(v.pos)) <= 0.4 && this.groundHeight() < 1.2 && len(this.surfaceVelocity(v)) < 4;
  }
  /** Are the wheels what it stands on, rather than cargo further up? */
  private onWheels(v: Vessel): boolean {
    const up = norm(v.pos);
    let low = Infinity;
    const wheels: number[] = [];
    for (const t of this.touchPoints(v)) {
      const h = dot(t.arm, up);
      low = Math.min(low, h);
      if (PART[t.part.type].wheel) wheels.push(h);
    }
    return wheels.filter((h) => h < low + 0.7).length >= 2;
  }

  /** Move every parked ship to where it is at time `t`. */
  private moveFleet(t: number): void {
    let gone: Vessel[] | null = null;
    for (const v of this.fleet) {
      if (v.rest) {
        const b = BODIES[v.body];
        v.pos = toInertial(b, v.rest.pos, t);
        v.vel = surfaceVel(b, v.pos);
        v.q = qnorm(qmul(spinQuat(b, t), v.rest.q));
        v.at = t;
        continue;
      }
      for (let i = 0; i < 500; i++) {
        const b = BODIES[v.body];
        let k = this.tracks.get(v);
        if (!k || t > k.until) {
          const o = k?.o ?? new Orbit(b.mu, v.pos, v.vel, v.at ?? this.time);
          const horizon = Math.max(Number.isFinite(o.el.period) ? o.el.period : 2e6, 60_000);
          const from = k ? k.until : o.t0;
          const safe = b.parent ? o.el.ra < b.soi : MOONS.every((m) => o.el.ra < m.orbitRadius - m.soi);
          k = safe ? { o, ev: null, until: Infinity } : { o, ev: nextSoiChange(o, b, from, horizon), until: from + horizon * 0.9 };
          this.tracks.set(v, k);
          if (t > k.until && !(k.ev && k.ev.t <= k.until)) continue;
        }
        if (k.ev && k.ev.t <= t) {
          const s = changeFrame(k.o.stateAt(k.ev.t), b, BODIES[k.ev.body], k.ev.t);
          const to = BODIES[k.ev.body];
          v.pos = s.r;
          v.vel = s.v;
          v.body = to.id;
          v.at = k.ev.t;
          this.tracks.delete(v);
          if (new Orbit(to.mu, s.r, s.v, v.at).el.rp < to.radius + (to.atmo ? to.atmo.top * 0.7 : to.maxTerrain)) { (gone ??= []).push(v); break; }
          continue;
        }
        const s = k.o.stateAt(t);
        v.pos = s.r;
        v.vel = s.v;
        v.at = t;
        break;
      }
    }
    if (gone) {
      this.fleet = this.fleet.filter((v) => !gone!.includes(v));
      for (const v of gone) this.events.push({ kind: 'note', text: `${v.name} drifted into ${BODIES[v.body].name} and was lost.` });
    }
  }
  /** Something pushed a parked ship: follow its new path from here. */
  private nudged(v: Vessel): void { this.tracks.delete(v); v.at = this.time; }

  targetShip(): Vessel | null {
    return typeof this.target === 'number' ? this.fleet.find((v) => v.id === this.target) ?? null : null;
  }
  /** The target ship when it is around the same world, near enough for relative speed to mean something. */
  nearTarget(range = 60_000): Vessel | null {
    const t = this.targetShip();
    return t && t.body === this.ship.body && len(sub(t.pos, this.ship.pos)) < range ? t : null;
  }

  // ---- small thrusters and docking -------------------------------------------------------------

  /** Newtons the small thrusters can give, zero without propellant. */
  rcsForce(): number {
    let F = 0;
    let fuel = false;
    for (const p of this.ship.parts) {
      const d = PART[p.type];
      F += d.rcs ?? 0;
      if (p.fuel > 1e-6 && !d.engine?.solid) fuel = true;
    }
    return fuel ? F : 0;
  }
  puffing(): boolean {
    const s = this.ctl.slide;
    return (s.x !== 0 || s.y !== 0 || s.z !== 0) && this.controllable() && this.rcsForce() > 0;
  }

  startAuto(mode: AutoMode): string | null {
    const why = autoBlock(this, mode);
    if (why) return why;
    this.warp = 0;
    this.count('auto');
    this.auto = { mode, say: '' };
    if (mode !== 'node' && !trips(mode)) this.speedFrame = 'target';
    return null;
  }
  stopAuto(): void {
    if (!this.auto) return;
    this.auto = null;
    this.ctl.throttle = 0;
    this.ctl.slide = v3();
    this.setHold('stability');
  }

  /** Join up when two open ports meet gently and face to face. */
  private tryDock(): void {
    const v = this.ship;
    let mine: DockFace[] | null = null;
    for (const t of this.fleet) {
      if (t.body !== v.body) continue;
      const d = len(sub(t.pos, v.pos));
      if (this.shy.has(t.id)) {
        if (d > v.size + t.size + 3) this.shy.delete(t.id);
        else if (!this.portsApart(t, 1.6)) continue;
        else this.shy.delete(t.id);
      }
      if (d > v.size + t.size + 3) continue;
      mine ??= dockFaces(v);
      if (!mine.length) return;
      for (const b of dockFaces(t)) {
        const bp = add(t.pos, qrot(t.q, sub(b.pos, t.com)));
        const bd = qrot(t.q, b.dir);
        for (const a of mine) {
          const ap = add(v.pos, qrot(v.q, sub(a.pos, v.com)));
          const gap = sub(ap, bp);
          if (len(gap) > 0.45 || dot(qrot(v.q, a.dir), bd) > -0.94) continue;
          if (len(sub(v.vel, t.vel)) > 2) continue;
          return this.dock(t, a, b, ap);
        }
      }
    }
  }
  private portsApart(t: Vessel, min: number): boolean {
    for (const b of dockFaces(t)) for (const a of dockFaces(this.ship)) {
      if (len(sub(add(this.ship.pos, qrot(this.ship.q, sub(a.pos, this.ship.com))), add(t.pos, qrot(t.q, sub(b.pos, t.com))))) < min) return false;
    }
    return true;
  }

  private dock(t: Vessel, a: DockFace, b: DockFace, at: V3): void {
    const v = this.ship;
    const names = [v.name, t.name];
    const theirs = t.meta;
    this.fleet = this.fleet.filter((x) => x !== t);
    // The bigger ship keeps its name, so a station stays a station.
    const bigger = t.mass > v.mass;
    joinVessels(v, a, t, b, this.nextId);
    v.was = [...(v.was ?? []), t.id, ...(t.was ?? [])];
    // A ship somebody paid for stays that ship, whichever of the two was being flown.
    if (!this.flight && theirs?.flight) { this.flight = theirs.flight; v.was = [...v.was.filter((i) => i !== t.id), v.id]; v.id = t.id; }
    if (bigger) v.name = names[1];
    if (theirs) {
      theirs.log.did ??= {};
      this.log = mergeLogs(this.log, theirs.log);
    }
    this.count('dock');
    this.count(`dock.${v.body}`);
    if (!v.rest && dockLinks(v).length >= 2 && v.parts.reduce((n, p) => n + seats(p), 0) >= 5) { this.count('station'); this.count(`station.${v.body}`); }
    if (this.target === t.id) this.target = null;
    this.auto = null;
    this.ctl.slide = v3();
    this.ctl.throttle = 0;
    this.speedFrame = 'auto';
    this.rails = null;
    this.stop = null;
    this.setHold('stability');
    this.events.push({ kind: 'dock', pos: at, a: names[0], b: names[1] });
  }

  /** Let go of whatever is docked at the joint of part `child`. */
  undock(child: number): Vessel | null {
    const v = this.ship;
    const p = v.parts.find((x) => x.id === child);
    if (!p || p.parent === null || this.over) return null;
    const j = p.joint;
    const up = v.parts.find((x) => x.id === p.parent)!;
    const out = partRot(p, j.kind === 'dock' && j.cn === 'side' ? v3(1, 0, 0) : v3(0, (j.kind === 'dock' || j.kind === 'stack') && j.cn === 'top' ? 1 : -1, 0));
    const face = add(p.pos, scale(out, j.kind === 'dock' && j.cn === 'side' ? pdef(p).r : pdef(p).h / 2));
    const at = add(v.pos, qrot(v.q, sub(face, v.com)));
    const dir = qrot(v.q, out);
    const names = j.kind === 'dock' ? [j.a, j.b] : [v.name, v.name];
    const drops = !!v.rest || this.falling(v);
    const rows = v.stages;
    const { main, pieces } = splitVessel(v, new Set([child]), this.nextId);
    this.ship = main;
    const other = pieces[0];
    if (!other) return null;
    const mineIsParent = main.parts.some((x) => x.id === up.id);
    main.name = names[mineIsParent ? 0 : 1];
    other.name = names[mineIsParent ? 1 : 0];
    if (other.name === main.name) other.name = this.freeName(main.name);
    other.debris = false;
    // Each ship takes its own part of the stage list along.
    other.stages = rows.map((r) => r.filter((id) => other.parts.some((x) => x.id === id))).filter((r) => r.length);
    // Springs in the port push the two apart.
    const push = Math.min(main.mass, other.mass) * 0.35;
    const sg = mineIsParent ? 1 : -1;
    main.vel = addS(main.vel, dir, (push * sg) / main.mass);
    other.vel = addS(other.vel, dir, (-push * sg) / other.mass);
    main.rest = other.rest = null;
    other.meta = JSON.parse(JSON.stringify({ ...this.meta(), nodes: [] })) as ShipMeta;
    other.at = this.time;
    other.w = v3();
    // Near the ground it has to come down and stand by itself before it counts as parked.
    if (drops) { other.debris = true; this.debris.push(other); } else this.fleet.push(other);
    this.shy.add(other.id);
    this.rails = null;
    this.stop = null;
    this.warp = 0;
    this.holdQ = { ...main.q };
    this.target = drops ? null : other.id;
    this.count('undock');
    this.events.push({ kind: 'undock', pos: at, name: other.name });
    return other;
  }
  /** Would it hit the air or the ground if nothing was done? */
  private falling(v: Vessel): boolean {
    const b = BODIES[v.body];
    const low = b.radius + (b.atmo ? b.atmo.top : b.maxTerrain);
    return len(v.pos) < low || new Orbit(b.mu, v.pos, v.vel, this.time).el.rp < low;
  }
  private height(v: Vessel): number { const b = BODIES[v.body]; return len(v.pos) - b.radius - Math.max(b.atmo ? 0 : -Infinity, groundAt(b, toFixed(b, norm(v.pos), this.time)).height); }
  private freeName(base: string): string {
    const root = base.replace(/ \d+$/, '');
    const used = new Set([this.ship.name, ...this.fleet.map((v) => v.name)]);
    let n = 2;
    while (used.has(`${root} ${n}`)) n++;
    return `${root} ${n}`;
  }
  count(key: string, by = 1): void { this.log.did[key] = (this.log.did[key] ?? 0) + by; }

  /** Ships are made of balls strung along their parts, which is close enough for a bump. */
  private bumps(dt: number): void {
    const v = this.ship;
    for (const t of this.fleet) {
      if (t.body !== v.body || isBolt(t) || isFlag(t) || len(sub(t.pos, v.pos)) > v.size + t.size + 2) continue;
      let deep = 0;
      let best = -Infinity;
      const drift = sub(v.vel, t.vel);
      let hit: { n: V3; p: V3; a: VPart; b: VPart } | null = null;
      const A = balls(v);
      const B = balls(t);
      for (const x of A) for (const y of B) {
        const d = sub(x.p, y.p);
        const l = len(d);
        const over = x.r + y.r - l;
        if (over <= 0 || l < 1e-6) continue;
        const n = scale(d, 1 / l);
        // The pair that is closing fastest met first; depth settles it for ships that just lean on each other.
        const score = over + Math.max(0, -dot(drift, n)) * 0.2;
        if (score <= best) continue;
        best = score;
        deep = over;
        hit = { n, p: addS(y.p, n, y.r - over / 2), a: x.part, b: y.part };
      }
      if (!hit || deep < 0.02) continue;
      const { n, p } = hit;
      const ra = sub(p, v.pos);
      const rel = sub(add(v.vel, cross(qrot(v.q, v.w), ra)), t.vel);
      const vn = dot(rel, n);
      const wa = cross(qrot(v.q, symMul(v.invInertia, qrotInv(v.q, cross(ra, n)))), ra);
      const heavy = t.rest ? 0 : 1 / t.mass;
      if (vn < 0) {
        const speed = -vn;
        const j = (speed * 1.15) / (1 / v.mass + heavy + dot(wa, n));
        v.vel = addS(v.vel, n, j / v.mass);
        v.w = addS(v.w, symMul(v.invInertia, qrotInv(v.q, cross(ra, n))), j);
        t.vel = addS(t.vel, n, -j * heavy);
        this.nudged(t);
        if (speed > 0.25) this.events.push({ kind: 'bump', pos: p, size: speed });
        const strong = Math.min(pdef(hit.a).tol, pdef(hit.b).tol);
        if (speed > strong) {
          this.destroy(v, [hit.a], 'hit another ship');
          this.wreck(t, hit.b);
          return;
        }
      }
      const slip = Math.min(deep, 2 * dt);
      v.pos = addS(v.pos, n, slip);
      this.rails = null;
    }
  }
  /** Damage to a parked ship. */
  private wreck(t: Vessel, p: VPart): void {
    this.fleet = this.fleet.filter((x) => x !== t);
    this.destroy(t, [p], 'was hit');
    if (t.parts.length) this.fleet.push(t);
    this.nudged(t);
  }

  nextId = (): number => ++this.ids;
  /** the highest number given to a ship or part so far */
  get newest(): number { return this.ids; }
  set newest(n: number) { this.ids = n; }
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
    if (this.speedFrame !== 'auto') return this.speedFrame === 'surface' || (this.speedFrame === 'target' && !this.nearTarget() && this.altitude < (this.body.atmo ? 36_000 : 9_000));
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
        const dir = partRot(p, radial ? v3(1, 0, 0) : v3(0, -1, 0));
        const face = radial ? p.pos : add(p.pos, partRot(p, v3(0, d.h / 2, 0)));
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
      this.addDebris(pieces, true);
      this.wake();
    }
    this.rails = null;
    return true;
  }

  private addDebris(list: Vessel[], whole = false): void {
    for (const v of list) {
      // Anything that can still be flown becomes a ship of its own.
      const b = BODIES[v.body];
      if (v.parts.some(canSteer) && this.launched !== null && (!b.atmo || len(v.pos) - b.radius > b.atmo.top)) {
        const o = new Orbit(b.mu, v.pos, v.vel, this.time);
        if (v.rest || o.el.rp > b.radius + (b.atmo ? b.atmo.top : b.maxTerrain)) {
          v.name = this.freeName(this.ship.name);
          v.debris = false;
          v.at = this.time;
          v.w = v3();
          v.meta = JSON.parse(JSON.stringify({ ...this.meta(), nodes: [] })) as ShipMeta;
          this.fleet.push(v);
          this.shy.add(v.id);
          continue;
        }
      }
      if (whole && v.parts.some(canSteer) && this.launched !== null) {
        // It may still come down in one piece and wait there.
        v.name = this.freeName(this.ship.name);
        v.meta = JSON.parse(JSON.stringify({ ...this.meta(), nodes: [] })) as ShipMeta;
      }
      this.debris.push(v);
    }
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
    if (v.rest) {
      const c = this.ctl;
      if (this.thrusting() || c.pitch || c.yaw || c.roll || c.lift || len(c.walk ?? v3()) > 0 || (this.puffing() && this.launched !== null)) return 'No time warp while moving';
      if (this.debris.some((d) => d.meta && !d.rest)) return 'No time warp while a piece with somebody or something at the controls is still coming down';
      return this.auto && !this.auto.idle ? 'No time warp while the autopilot is working' : null;
    }
    if (this.body.atmo && this.altitude < this.body.atmo.top) return 'No time warp inside the atmosphere';
    if (this.thrusting() || this.puffing() || (isBolt(v) && (this.floating !== null || len(this.ctl.walk ?? v3()) > 0 || this.ctl.lift))) return 'No time warp under thrust';
    if (this.auto && !this.auto.idle) return 'No time warp while the autopilot is working';
    if (!this.canCoast(v, DT * 2)) return 'Too close to the ground for time warp';
    return null;
  }

  setWarp(i: number): string | null {
    const idx = clamp(i, 0, WARPS.length - 1);
    if (idx > 0) {
      const why = this.warpBlock();
      if (why) { this.warp = 0; return why; }
    }
    this.warp = this.ship.rest ? Math.min(idx, STILL) : idx;
    if (!idx) this.wait = null;
    return null;
  }

  thrusting(): boolean {
    return this.ship.parts.some((p) => p.lit && !p.off && (PART[p.type].engine!.solid ? p.fuel > 0 : this.ctl.throttle > 0 && this.hasFuel(this.ship, p)));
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
    if (this.auto?.at !== undefined) consider({ t: this.auto.at, kind: 'maneuver', body: b.id });
    const n = this.nodes.find((x) => x.t > t);
    if (n) {
      const start = this.nodeStart(n);
      for (const at of [start - 20, start, n.t]) consider({ t: at, kind: 'maneuver', body: b.id });
    }
    return best;
  }

  /** Forget burns that are over: flown by hand, or missed with another one planned after it. */
  private tidyNodes(): void {
    const n = this.nodes[0];
    if (!n || this.auto || this.ship.rest || this.time < n.t + 60 || this.thrusting()) return;
    const bt = this.nodeBurnTime(n);
    if (this.time < Math.max(n.t, n.last ?? n.t) + 60 + (Number.isNaN(bt) ? 0 : bt)) return;
    const flown = !!n.rem && len(n.rem) < Math.max(2, n.total * 0.02);
    if (!flown && this.nodes.length < 2) return;
    this.nodes.shift();
    if (!flown) this.events.push({ kind: 'note', text: `${n.rem ? 'The rest of a burn was' : 'A burn was'} missed and is off the plan. Check the next one on the map.` });
  }
  /** A planned burn whose moment has gone by without the engine being lit. */
  missed(n: ManeuverNode): boolean { return this.time > Math.max(n.t, n.last ?? n.t) + 60 && this.time > 2 * n.t - this.nodeStart(n) + 30; }

  /** Will the ship or Bolt meet the hull of another one within so many seconds? Warp would go right through it. */
  private hullAhead(secs: number): boolean {
    const v = this.ship;
    return this.fleet.some((t) => {
      if (t.body !== v.body || t.rest || !t.parts.length || isBolt(t) || isFlag(t)) return false;
      const d = sub(t.pos, v.pos);
      const rel = sub(v.vel, t.vel);
      const closing = dot(d, rel);
      const sp = len(rel);
      if (closing <= 0 || sp < 0.01) return false;
      return len(addS(d, rel, -Math.min(secs, closing / sp ** 2))) < v.size + t.size + 3;
    });
  }

  private allowedWarp(): number {
    this.tidyNodes();
    if (this.warp === 0) { this.wait = null; return 1; }
    if (this.warpBlock()) { this.warp = 0; this.wait = null; return 1; }
    if (this.ship.rest) {
      if (this.wait) while (this.warp > 0 && this.wait.t - this.time < WARPS[this.warp] * 1.2) this.warp--;
      if (this.wait && !this.warp) { this.events.push({ kind: 'warpDown', why: this.wait.why }); this.wait = null; }
      return WARPS[this.warp];
    }
    const e = this.nextEvent();
    const before = this.warp;
    const why = { encounter: 'sphere of influence ahead', escape: 'leaving sphere of influence', atmosphere: 'atmosphere ahead', ground: 'terrain ahead', maneuver: 'maneuver ahead' };
    if (e) {
      const left = e.t - this.time;
      while (this.warp > 0 && left < WARPS[this.warp] * 1.2) this.warp--;
      if (this.warp < before && this.warp === 0) this.events.push({ kind: 'warpDown', why: why[e.kind] });
    }
    if (this.warp > 0 && this.fleet.length) {
      while (this.warp > 0 && this.hullAhead(WARPS[this.warp] * 1.2)) this.warp--;
      if (this.warp === 0) this.events.push({ kind: 'warpDown', why: 'another ship close ahead' });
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
    const from = v.body;
    const falling = dot(v.pos, v.vel) < 0;
    if (v.rest) { this.cook(dt); this.applyRest(v, dt); this.rails = null; } else this.coast(v, dt);
    if (!v.rest && v.body === from) this.closest(falling, dt);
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
    this.moveFleet(this.time + dt);
    for (const p of v.parts) p.temp += (290 - p.temp) * (1 - Math.exp(-dt / 240));
    this.time += dt;
    if (!v.rest && this.ctl.hold !== 'off' && this.ctl.hold !== 'stability') this.snapToHold();
    this.gForce = v.rest ? this.body.g / G0 : 0;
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
    if (this.auto) runAuto(this, dt);
    const v = this.ship;
    if (v.rest && (this.thrusting() || (this.puffing() && this.launched !== null) || (!this.over && !this.wheeling && (this.ctl.pitch || this.ctl.yaw || this.ctl.roll) && this.launched !== null && v.rest.water === false && this.controllable()))) this.wake();
    this.advanceMechanisms(v, dt);
    this.steerWheels(v, dt);
    if (isBolt(v)) {
      this.gForce = this.thrustNow = this.airLoad = this.q = this.mach = 0;
      if (walk(this, dt)) this.rails = null;
      else { this.puff = 0; this.coast(v, dt); }
      if (v.rest) { this.applyRest(v, dt); this.puff = 0; }
      this.checkSoi(v);
    } else if (v.rest) {
      this.cook(dt);
      this.applyRest(v, dt);
      this.gForce = 1 * (this.body.g / G0);
      this.thrustNow = 0;
      this.airLoad = 0;
      this.q = 0;
      this.mach = 0;
      this.coolDown(v, dt);
      this.rails = null;
    } else if (!this.thrusting() && !this.puffing() && this.canCoast(v, dt)) {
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
      if (d.meta && d.rest && d.parts.length) {
        d.debris = false;
        d.at = this.time;
        this.fleet.push(d);
        continue;
      }
      if (d.parts.length && d.body === this.ship.body && len(sub(d.pos, this.ship.pos)) < 25_000 && d.age < 600 && !(d.rest && d.age > 120)) keep.push(d);
    }
    this.debris = keep.slice(-16);
    this.time += dt;
    if (this.fleet.length) {
      this.moveFleet(this.time);
      if (!this.over && this.ship.parts.length && !isBolt(this.ship)) {
        this.tryDock();
        this.bumps(dt);
      }
    }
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

  private cook(dt: number): void {
    if (!brew(this, dt)) return;
    this.warp = 0;
    this.wait = null;
    this.events.push({ kind: 'note', text: 'The tanks are full' });
  }

  /** Let time pass on the ground until a certain moment. */
  waitUntil(t: number, why: string): string | null {
    const no = this.setWarp(STILL);
    if (!no) this.wait = { t, why };
    return no;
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
    return !this.over && !isBolt(this.ship) && this.ship.parts.some(canSteer);
  }

  /** Work out how fast the wheels should be going. They speed up and slow down gently, so the rover stays on its feet. */
  private steerWheels(v: Vessel, dt: number): void {
    const want = this.ctl.walk;
    this.wheeling = !!want && this.canDrive();
    // On its side it cannot drive, so any push on the stick rolls it back onto its wheels first, all the way.
    if (!this.wheeling && (this.ctl.pitch || this.ctl.yaw) && this.toppled(v)) this.righting = this.time + 5;
    if (this.time < this.righting) {
      const up = norm(v.pos);
      const lean = cross(qrot(v.q, v3(0, 1, 0)), up);
      if (this.wheeling || v.rest || this.ctl.throttle > 0 || this.auto || this.groundHeight() > 3 || (len(lean) < 0.1 && dot(qrot(v.q, v3(0, 1, 0)), up) > 0)) this.righting = 0;
      const l = len(lean);
      const way = l > 0.05 ? scale(lean, dot(qrot(v.q, v3(0, 1, 0)), up) > 0.4 ? 1 : 1 / l) : qrot(v.q, v3(1, 0, 0));
      if (this.righting) v.w = addS(v.w, qrotInv(v.q, sub(scale(way, 14), scale(qrot(v.q, v.w), 5))), dt);
    }
    if (!this.wheeling || !want) { this.drive = v3(); return; }
    if (len(want) > 0.05 && v.rest) {
      this.wake();
      if (this.launched === null) this.launched = this.time;
    }
    const up = norm(v.pos);
    if (!len(this.drive)) this.drive = reject(this.surfaceVelocity(v), up);
    // Mixed wheels go at the pace of the smallest.
    const wheel = Math.min(...v.parts.flatMap((p) => PART[p.type].wheel?.r ?? []));
    const goal = scale(reject(want, up), ROVE * (wheel > 0.5 ? 1.5 : 1));
    const d = sub(goal, reject(this.drive, up));
    const most = clamp(this.body.g * 0.42, 0.35, 2.6) * dt * (len(want) > 0.05 ? 1 : 1.4);
    this.drive = add(reject(this.drive, up), scale(d, Math.min(1, most / Math.max(1e-6, len(d)))));
    if (len(this.drive) < 0.03 && len(want) < 0.05) this.drive = v3();
    if (!v.rest && len(this.drive)) this.count(`drive.${v.body}`, len(this.surfaceVelocity(v)) * dt);
    // Gyros in the wheels keep the rover the right way up, whatever its shape and however weak the pull.
    if (!v.rest) {
      const g = groundAt(this.body, toFixed(this.body, v.pos, this.time));
      const flat = g.water ? up : norm(add(up, toInertial(this.body, g.normal, this.time)));
      const lean = cross(qrot(v.q, v3(0, 1, 0)), flat);
      const spin = reject(qrot(v.q, v.w), up);
      v.w = addS(v.w, qrotInv(v.q, sub(scale(lean, 14), scale(spin, 5))), dt);
    }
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
    const near = this.speedFrame === 'target' ? this.nearTarget() : null;
    const vel = near ? sub(v.vel, near.vel) : this.usesSurfaceFrame() ? this.surfaceVelocity() : v.vel;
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
      case 'target':
      case 'antitarget': {
        const to = this.targetVector();
        return to ? norm(h === 'target' ? to : neg(to)) : null;
      }
      default: return null;
    }
  }

  /** From the ship to its target, inertial axes. */
  targetVector(): V3 | null {
    if (this.target === null) return null;
    const me = add(bodyState(this.body, this.time).r, this.ship.pos);
    if (typeof this.target === 'number') {
      const t = this.targetShip();
      return t && sub(add(bodyState(BODIES[t.body], this.time).r, t.pos), me);
    }
    return this.target === this.ship.body ? neg(this.ship.pos) : sub(bodyState(BODIES[this.target], this.time).r, me);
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
    const manual = this.wheeling ? v3(0, this.ctl.roll, 0) : v3(this.ctl.pitch, this.ctl.roll, this.ctl.yaw);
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
      } else if (this.ctl.hold === 'pose') {
        const e = qmul(qconj(v.q), this.holdQ);
        const sg = e.w < 0 ? -2 : 2;
        err = v3(e.x * sg, e.y * sg, e.z * sg);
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
      if (!e || !p.lit || p.off) continue;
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
    if (active && this.puffing()) {
      // The small thrusters sit all round the hull, so they push without turning the ship.
      const R = this.rcsForce();
      const s = this.ctl.slide;
      const p = v3(clamp(s.x, -1, 1) * R, clamp(s.y, -1, 1) * R, clamp(s.z, -1, 1) * R);
      F = add(F, p);
      const tanks = v.parts.filter((x) => x.fuel > 0 && !PART[x.type].engine?.solid);
      const have = tanks.reduce((n, x) => n + x.fuel, 0);
      const use = ((Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z)) / (240 * G0)) * dt;
      for (const x of tanks) x.fuel *= Math.max(0, 1 - use / have);
      burnt = true;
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
      // Turn the angular momentum with the ship instead of adding w x Iw to the spin: that feeds itself in a fast tumble.
      const w0 = len(v.w);
      const L = addS(symMul(v.inertia, v.w), tau, dt);
      v.w = symMul(v.invInertia, w0 > 1e-12 ? qrot(qaxis(scale(v.w, 1 / w0), -w0 * dt), L) : L);
      const turn = len(v.w);
      if (turn > 10) v.w = scale(v.w, 10 / turn);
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
    const at = toFixed(b, v.pos, this.time);
    const reach = v.size + 8 + speed * dt * 2;
    return alt - groundAt(b, at).height < reach || (wallAt(b, at)?.gap ?? Infinity) < reach;
  }

  private checkSoi(v: Vessel): void {
    const b = BODIES[v.body];
    const at = this.time;
    if (b.parent) {
      if (len(v.pos) > b.soi * 1.0002) this.switchBody(v, BODIES[b.parent], at);
    } else {
      for (const m of MOONS) {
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
    n.last = this.time;
  }

  private airForces(v: Vessel, air: V3, rho: number, speed: number, u: V3, finMax: number, steerable: boolean): Forces {
    let f = v3();
    let tau = v3();
    const wave = waveDrag(speed);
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
      if (p.chute === 'armed' && rho > opensIn(c) && speed < (c.early ? 640 : 330) && speed > 8 && this.groundHeight(v) < (c.early ? 14_000 : 3500)) {
        p.chute = 'reefed';
        p.open = 0;
        this.events.push({ kind: 'chute', pos: this.partPos(v, p), size: 1 });
      } else if (p.chute === 'reefed') {
        p.open = Math.min(1, p.open + dt / 1.2);
        if (speed > (c.early ? 900 : 520)) this.loseChute(v, p);
        else if (p.open >= 1 && (c.early || this.groundHeight(v) < 420)) {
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
    const hadControl = v.parts.some(canSteer);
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
      if (hadControl && !main.parts.some(canSteer)) this.lose(`The last pod or probe core ${cause}, so nobody is left to fly.`);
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
  touchPoints(v: Vessel): { arm: V3; part: VPart; foot: boolean }[] {
    const out: { arm: V3; part: VPart; foot: boolean }[] = [];
    for (const a of v.aero) {
      if (a.def.leg && a.part.leg > 0.05) {
        out.push({ arm: qrot(v.q, sub(add(a.part.pos, partRot(a.part, legFoot(a.def, a.part.leg))), v.com)), part: a.part, foot: a.part.leg > 0.9 });
      }
      for (const p of a.points) out.push({ arm: qrot(v.q, sub(p, v.com)), part: a.part, foot: !!a.def.wheel });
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
    const yard = !!wallAt(b, toFixed(b, v.pos, t));
    let bump: V3 | null = null;
    const Iw = (x: V3): V3 => qrot(v.q, symMul(v.invInertia, qrotInv(v.q, x)));
    const keff = (arm: V3, n: V3): number => 1 / (1 / v.mass + dot(cross(Iw(cross(arm, n)), arm), n));
    const crushed = new Map<number, VPart>();
    const burnsOff = active && !this.thrusting();
    const nLegs = Math.max(1, v.parts.filter((p) => (PART[p.type].leg && p.leg > 0.5) || PART[p.type].wheel).length);
    for (const p of v.parts) p.squash = 0;
    for (const tp of this.touchPoints(v)) {
      nPts++;
      if (yard) {
        const at = add(v.pos, tp.arm);
        const w = wallAt(b, toFixed(b, at, t));
        // Something that somehow starts deep inside a building is let out again.
        if (w && w.gap < 3 && w.gap > -3) {
          const n = toInertial(b, w.n, t);
          const vn = dot(sub(add(v.vel, cross(wW, tp.arm)), surfaceVel(b, at)), n);
          if (w.gap <= Math.max(0, -vn * dt) + 0.01) {
            const tol = pdef(tp.part).leg && tp.part.leg < 0.9 ? 6 : pdef(tp.part).tol;
            if (-vn > tol) { crushed.set(tp.part.id, tp.part); bump = n; }
            const t1 = norm(Math.abs(n.y) < 0.9 ? cross(n, v3(0, 1, 0)) : cross(n, v3(1, 0, 0)));
            const t2 = cross(n, t1);
            cs.push({ arm: tp.arm, n, t1, t2, part: tp.part, vn0: vn, bias: w.gap > 0 ? -w.gap / dt : Math.min(1.5, ((-w.gap - 0.01) * 0.2) / dt), soft: 0, jn: 0, j1: 0, j2: 0, mn: keff(tp.arm, n), m1: keff(tp.arm, t1), m2: keff(tp.arm, t2) });
          }
        }
      }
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
      v.vel = addS(v.vel, bump ?? up, Math.min(worst * 0.6, 4 + 12 * share));
      this.destroy(v, lost, bump ? 'hit a building' : wet && !cs.length ? 'hit the water too fast' : 'hit the ground too fast');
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
      const roll = this.wheeling && v === this.ship;
      let turn = v3();
      if (roll && len(this.drive) > 0.4) {
        // Bring the front round to the way it is going.
        const f = norm(reject(this.facing(), up));
        const g = norm(this.drive);
        turn = scale(up, clamp(Math.atan2(dot(cross(f, g), up), dot(f, g)) * 1.6, -0.9, 0.9));
      }
      const surf = cs.map((c) => {
        const s = surfaceVel(b, add(v.pos, c.arm));
        return roll && pdef(c.part).wheel ? add(s, reject(add(this.drive, cross(turn, c.arm)), c.n)) : s;
      });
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
    // Where nothing weighs much, a ship can stand quite still on two feet with the third a hair off the ground.
    const perched = !water && touching > 0 && touching < 3 && len(rel) < 0.01 && len(wr) < 0.004;
    const calm = !(active && this.wheeling && len(this.drive) > 0) && (perched || touching >= (water ? 1 : 3)) && len(rel) < (water ? 0.35 : 0.06) && len(wr) < (water ? 0.12 : 0.02);
    if (!active) {
      if (calm && !perched && v.age > 1) this.lock(v, b, water);
      return;
    }
    if (calm && !this.thrusting()) {
      this.restClock = Math.max(0, this.restClock) + dt;
      if (this.restClock > (perched ? 3 : water ? 1.5 : 0.6)) {
        this.lock(v, b, water);
        this.restClock = 0;
        for (const p of v.parts) if (p.chute === 'reefed' || p.chute === 'open') p.chute = 'gone';
        if (this.launched !== null && !this.over) this.onLanded(b, water);
      }
    } else if (this.restClock > 0) this.restClock = 0;
    else if (this.restClock < 0) this.restClock = Math.min(0, this.restClock + dt);
  }

  private lock(v: Vessel, b: Body, water: boolean, t = this.time): void {
    v.rest = { pos: toFixed(b, v.pos, t), q: qnorm(qmul(qconj(spinQuat(b, t)), v.q)), water };
  }

  private onLanded(b: Body, water: boolean): void {
    this.log.landed[b.id] = true;
    if (b.id === 'tessel') {
      if (this.log.orbited) this.log.home = true;
      if (this.log.landed.cinder) this.log.homeFromCinder = true;
      const been = MOONS.filter((m) => this.log.landed[m.id]);
      for (const m of been) this.count(`home.${m.id}`);
      if (['cinder', 'wisp', 'fen'].every((m) => this.log.landed[m as BodyId])) this.count('home.far');
      if (this.log.orbited && dot(norm(toFixed(b, this.ship.pos, this.time)), SITE_DIR) > Math.cos(15_000 / b.radius)) this.count('bullseye');
    }
    if (water) this.count(`sea.${b.id}`);
    if (!isBolt(this.ship) && this.fleet.some((t) => t.body === b.id && t.rest && !isBolt(t) && !isFlag(t) && len(sub(t.pos, this.ship.pos)) < 1000)) this.count(`near.${b.id}`);
    this.events.push({ kind: water ? 'splash' : 'touchdown', pos: this.ship.pos, size: 1 }, { kind: 'landed', body: b.id, water });
  }

  /** A step at high warp can jump right over the lowest point, so take that from the path. Runs before the clock moves on. */
  private closest(falling: boolean, dt: number): void {
    const v = this.ship;
    if (v.body === 'tessel' || !falling || dot(v.pos, v.vel) < 0) return;
    const b = BODIES[v.body];
    const low = new Orbit(b.mu, v.pos, v.vel, this.time + dt).el.rp - b.radius;
    this.log.passed[v.body] = Math.min(low, this.log.passed[v.body] ?? Infinity);
  }

  private side: { sign: number; t: number } | null = null;
  /** Count a pass through Marl's rings. */
  private hoop(): void {
    const above = (p: V3): number => Math.sign(dot(p, RING_N));
    const was = this.side;
    this.side = { sign: above(this.ship.pos), t: this.time };
    if (!was || was.sign === this.side.sign || this.log.did['ring.marl']) return;
    // Find where between the two looks it crossed. At high warp they are far apart.
    const o = this.orbit();
    let a = was.t;
    let b = this.time;
    for (let i = 0; i < 24 && b - a > 0.02; i++) {
      const m = (a + b) / 2;
      if (above(o.stateAt(m).r) === was.sign) a = m;
      else b = m;
    }
    const r = len(o.stateAt(b).r) / BODIES.marl.radius;
    if (r > RINGS.inner && r < RINGS.outer) this.count('ring.marl');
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
    if (this.ship.body !== 'marl') this.side = null;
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
      if (this.ship.body === 'marl') this.hoop();
      // A Bolt going round a moon on a jetpack alone, clear of every hill.
      if (isBolt(this.ship) && !this.ship.rest && !this.puff && this.ship.stood === this.ship.body && !L.did[`solo.${this.ship.body}`]) {
        const el = this.orbit().el;
        const b = this.body;
        if (el.e < 1 && el.rp > b.radius + (b.atmo ? b.atmo.top : b.maxTerrain) && el.ra < b.soi) this.count(`solo.${this.ship.body}`);
      }
    }
    L.maxSpeed = Math.max(L.maxSpeed, len(this.ship.vel));
  }

  fuelLeft(): number { return totalFuel(this.ship); }

  /** Everything needed to carry on exactly where this flight is now, as plain JSON data. */
  snapshot(): SimSave {
    // Start both the live flight and the copy from the same internal clock so they stay in step.
    this.exposeTick = 0;
    this.burnCache.key = '';
    const o = this.rails;
    return JSON.parse(JSON.stringify({
      version: 1, time: this.time, ship: strip(this.ship), debris: this.debris.map(strip), ctl: this.ctl, speedFrame: this.speedFrame,
      nodes: this.nodes, target: this.target, log: this.log, over: this.over, launched: this.launched, design: this.design, cost: this.cost,
      holdQ: this.holdQ, holdDir: this.holdDir, rails: o ? { mu: o.mu, r0: o.r0, v0: o.v0, t0: o.t0 } : null,
      ids: this.ids, extTau: this.extTau, steering: this.steering, restClock: this.restClock, grounded: this.grounded,
      odd: this.odd, fleet: this.fleet.map(strip), flight: this.flight, auto: this.auto, shy: [...this.shy],
    })) as SimSave;
  }

  /** Rebuild a flight from `snapshot` data. Throws if the data is not usable. */
  static restore(raw: unknown): Sim {
    const d = raw as SimSave;
    const bad = (): never => { throw new Error('This save is damaged or from another version.'); };
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.time !== 'number' || !d.ship || !Array.isArray(d.ship.parts)) bad();
    if (![d.ship, ...(d.debris ?? []), ...(d.fleet ?? [])].every(soundVessel)) bad();
    const ctl = d.ctl as Control | undefined;
    if (!ctl || ![ctl.pitch, ctl.yaw, ctl.roll, ctl.throttle].every(Number.isFinite) || !Array.isArray(d.nodes) || !d.log) bad();
    const c = JSON.parse(JSON.stringify(d)) as SimSave;
    const s = new Sim(reviveVessel(c.ship));
    s.debris = c.debris.map(reviveVessel);
    s.time = c.time;
    s.ctl = { ...c.ctl, slide: c.ctl.slide ?? v3() };
    s.speedFrame = c.speedFrame;
    s.nodes = c.nodes;
    s.target = typeof c.target === 'number' || Object.hasOwn(BODIES, c.target ?? '') ? c.target : null;
    s.odd = typeof c.odd === 'string' ? c.odd : null;
    s.log = { ...newLog(), ...c.log };
    s.fleet = (c.fleet ?? []).map(reviveVessel);
    s.flight = c.flight ?? 0;
    s.auto = c.auto ?? null;
    s.shy = new Set(c.shy ?? []);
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
