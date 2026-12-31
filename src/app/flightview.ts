/** Everything needed to draw a running simulation from outside: interpolation, camera, vessels and effects. */
import { BodyId, airPressure, localFrame } from '../core/bodies';
import { DT, Sim } from '../core/sim';
import { Quat, V3, add, addS, clamp, dot, len, lerp3, qnorm, qrot, qrotInv, qslerp, scale, sub, v3 } from '../core/vec';
import { isBolt } from '../core/crew';
import { Vessel } from '../core/vessel';
import { VesselView } from '../render/vesselview';
import { WorldView } from '../render/world';
import { FlightFx } from './fx';

interface Pose { pos: V3; q: Quat }

export class FlightView {
  readonly fx = new FlightFx();
  private views = new Map<number, VesselView>();
  private prev = new Map<number, Pose>();
  private prevTime: number;
  private prevBody: BodyId;
  private acc = 0;
  private clock = 0;
  // ---- interpolated state of the current frame
  origin: V3;
  q: Quat;
  time: number;
  // ---- camera, in the local east/north/up frame
  az = -Math.PI / 2 + 0.62;
  el = 0.14;
  dist = 26;
  private distNow = 26;
  /** stands further away when controls cover much of the screen */
  back = 1;
  private lag: V3 = v3();
  private canopy = 0;
  shakeScale = 1;

  constructor(private world: WorldView, public sim: Sim) {
    this.origin = sim.ship.pos;
    this.q = sim.ship.q;
    this.time = this.prevTime = sim.time;
    this.prevBody = sim.ship.body;
    this.mark();
    this.dist = this.distNow = Math.max(9, sim.ship.size * 2.5 + 5);
    world.scene.add(this.fx.group);
  }

  /** Parked ships close enough to see. */
  private near(): Vessel[] {
    const s = this.sim;
    return s.fleet.filter((v) => v.body === s.ship.body && len(sub(v.pos, s.ship.pos)) < 40_000);
  }
  /** A parked ship as drawn in the latest frame, relative to the picture's origin. */
  whereIs(v: Vessel): V3 | null {
    const g = this.views.get(v.id)?.group.position;
    return g ? v3(g.x, g.y, g.z) : len(sub(v.pos, this.origin)) < 1e6 ? sub(v.pos, this.origin) : null;
  }
  /** The view moves to another ship. */
  jump(): void {
    this.lag = v3();
    this.acc = 0;
    this.mark();
    this.fx.clear();
    this.origin = this.sim.ship.pos;
    this.q = this.sim.ship.q;
    if (isBolt(this.sim.ship)) { this.wide = this.dist; this.dist = 6.5; } else {
      if (this.wide) this.dist = this.wide;
      this.wide = 0;
      this.dist = clamp(this.dist, this.sim.ship.size * 1.2, Math.max(40, this.sim.ship.size * 5));
    }
  }
  /** camera distance to go back to when the Bolt is home */
  private wide = 0;
  /** Which way is ahead and right in the picture, along the ground or freely in space. */
  heading(free: boolean): { ahead: V3; right: V3 } {
    const f = localFrame(this.origin);
    const ce = free ? Math.cos(this.el) : 1;
    const ahead = add(add(scale(f.east, -Math.cos(this.az) * ce), scale(f.north, -Math.sin(this.az) * ce)), scale(f.up, free ? -Math.sin(this.el) : 0));
    return { ahead, right: add(scale(f.east, -Math.sin(this.az)), scale(f.north, Math.cos(this.az))) };
  }
  /** Swing round behind the way it is going, unless the player is looking about. */
  chase(dt: number): void {
    const s = this.sim;
    const f = localFrame(this.origin);
    const go = s.surfaceVelocity();
    const e = dot(go, f.east);
    const n = dot(go, f.north);
    if (performance.now() - this.looked < 2500 || Math.hypot(e, n) < 1) return;
    let off = Math.atan2(-n, -e) - this.az;
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
    // Leave it be when driving toward the camera, so reversing does not spin the picture.
    if (Math.abs(off) > 2.4) return;
    this.az += off * Math.min(1, dt * 0.7);
  }
  /** Swing round until something at `to`, seen from the ship, stands beside it in the picture. True when done, or when the player looks about. */
  turnTo(to: V3, dt: number): boolean {
    if (performance.now() - this.looked < 2500) return true;
    const f = localFrame(this.origin);
    let off = Math.atan2(-dot(to, f.north), -dot(to, f.east)) + 0.16 - this.az;
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
    const k = Math.min(1, dt * 1.6);
    this.az += off * k;
    if (this.el > 0.3) this.el += (0.3 - this.el) * k;
    return Math.abs(off) < 0.02;
  }
  private looked = -1e9;

  private mark(): void {
    const s = this.sim;
    this.prev.clear();
    for (const v of [s.ship, ...s.debris, ...this.near()]) this.prev.set(v.id, { pos: v.pos, q: v.q });
    this.prevTime = s.time;
    this.prevBody = s.ship.body;
  }

  /** Run a command that may split the ship, keeping the camera steady while its balance point jumps. */
  act<T2>(fn: () => T2): T2 {
    const before = this.sim.ship.pos;
    const r = fn();
    this.lag = add(this.lag, sub(before, this.sim.ship.pos));
    this.mark();
    return r;
  }

  /** Advance the simulation by real time. */
  step(dt: number, after: () => void): void {
    this.acc += dt;
    let n = 0;
    while (this.acc >= DT && n < 10) {
      this.acc -= DT;
      n++;
      this.mark();
      const parts = this.sim.ship.parts.length;
      const guess = addS(this.sim.ship.pos, this.sim.ship.vel, DT);
      const warp = this.sim.warp;
      this.sim.tick();
      if (this.sim.ship.parts.length !== parts && !warp) this.lag = add(this.lag, sub(guess, this.sim.ship.pos));
      after();
    }
    if (n === 10) this.acc = Math.min(this.acc, DT);
  }

  zoom(f: number): void { this.dist = clamp(this.dist * f, Math.max(isBolt(this.sim.ship) ? 2.4 : 3.5, this.sim.ship.size * 0.8), 4000); }
  orbit(dx: number, dy: number): void {
    this.looked = performance.now();
    this.az -= dx * 0.006;
    this.el = clamp(this.el + dy * 0.005, -1.45, 1.5);
  }

  private poseOf(v: Vessel, k: number): Pose {
    const p = this.prev.get(v.id);
    if (!p || this.prevBody !== v.body) return { pos: v.pos, q: v.q };
    return { pos: lerp3(p.pos, v.pos, k), q: qnorm(qslerp(p.q, v.q, k)) };
  }

  /** Work out where the ship is at this exact moment between two physics steps. */
  interpolate(dt: number): { moved: V3; simDt: number } {
    const s = this.sim;
    this.clock += dt;
    const k = clamp(this.acc / DT, 0, 1);
    const last = this.origin;
    const lastTime = this.time;
    this.time = this.prevTime + (s.time - this.prevTime) * k;
    const same = this.prevBody === s.ship.body;
    const pose = this.poseOf(s.ship, k);
    const o = s.rails;
    // On rails the exact orbit is known at every instant, so sample it rather than cutting corners.
    this.origin = o && same && this.time >= o.t0 - 1e-6 ? o.stateAt(this.time).r : pose.pos;
    this.q = pose.q;
    return { moved: same ? sub(this.origin, last) : v3(), simDt: clamp(this.time - lastTime, 0, 0.25) };
  }

  /** Hide or show the ship and its effects while the map is open. */
  show(on: boolean): void {
    for (const v of this.views.values()) v.group.visible = on;
    this.fx.group.visible = on;
    if (!on) this.fx.clear();
  }
  get wind(): number { return this.clock; }

  /** Place everything for this frame. `dt` is real time; `running` is false while paused. */
  draw(dt: number, running: boolean, budgetMs: number): void {
    const s = this.sim;
    const w = this.world;
    const { moved, simDt } = this.interpolate(dt);
    const k = clamp(this.acc / DT, 0, 1);
    const warping = s.warp > 0;

    const parked = new Set(this.near());
    const list = [s.ship, ...s.debris, ...parked];
    const was = this.prev.get(s.ship.id)?.pos;
    const alive = new Set(list.map((v) => v.id));
    for (const [id, view] of this.views) if (!alive.has(id)) { view.dispose(); this.views.delete(id); }
    const press = Math.min(1, airPressure(s.body, s.altitude));
    const ships: { v: Vessel; at: V3; q: Quat }[] = [];
    for (const v of list) {
      let view = this.views.get(v.id);
      if (!view) {
        view = new VesselView();
        this.views.set(v.id, view);
        w.scene.add(view.group);
      }
      const p = v === s.ship ? { pos: this.origin, q: this.q } : this.poseOf(v, k);
      const old = this.prev.get(v.id);
      // Two ships on nearly the same path: blend the gap between them, which changes slowly even at high warp.
      const at = v === s.ship ? v3() : parked.has(v) && old && was && this.prevBody === v.body ? lerp3(sub(old.pos, was), sub(v.pos, s.ship.pos), k) : sub(p.pos, this.origin);
      view.sync(v);
      view.group.position.set(at.x, at.y, at.z);
      view.group.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w);
      const mine = v === s.ship;
      const wind = v.rest ? null : qrotInv(p.q, s.surfaceVelocity(v));
      view.update(v, { throttle: mine ? s.ctl.throttle : 0, pressure: press, steer: mine ? s.steer : v3(), time: this.clock, wind, walk: mine && s.walkGround && wind ? Math.min(1, len(wind) / 2) : 0 }, (q) => s.hasFuel(v, q));
      ships.push({ v, at, q: p.q });
    }

    this.fx.update(s, ships, this.origin, moved, running ? simDt : 0, this.clock, warping);
    this.lag = scale(this.lag, Math.exp(-dt * 3.5));
    this.distNow += (this.dist * this.back - this.distNow) * Math.min(1, dt * 9);
    // Step back and look up a little to take in an open parachute.
    const canopy = s.ship.rest ? 0 : Math.max(0, ...s.ship.parts.map((p) => (p.chute === 'open' ? 5 + 12 * p.open : p.chute === 'reefed' ? 5 * p.open : 0)));
    this.canopy += (canopy - this.canopy) * Math.min(1, dt * 1.5);
    this.placeCamera(dt);
    w.fitShadow(Math.max(6, s.ship.size));
    w.setLamp(s.ship.parts.length && !s.over ? Math.max(0, s.groundHeight()) : 1e9);
    w.update(s.body, this.origin, this.time, budgetMs, this.clock);
  }

  private placeCamera(dt: number): void {
    const s = this.sim;
    const cam = this.world.camera;
    const f = localFrame(this.origin);
    const ce = Math.cos(this.el);
    const dir = add(add(scale(f.east, Math.cos(this.az) * ce), scale(f.north, Math.sin(this.az) * ce)), scale(f.up, Math.sin(this.el)));
    // Look at the middle of the hull rather than its balance point.
    const mid = this.middle(s.ship);
    let target = addS(add(this.lag, qrot(this.q, mid)), f.up, this.canopy * 0.42);
    const sh = this.fx.shake * this.shakeScale;
    if (sh > 0.01 && dt > 0) target = add(target, v3((Math.random() - 0.5) * sh * 0.5, (Math.random() - 0.5) * sh * 0.5, (Math.random() - 0.5) * sh * 0.5));
    let c = addS(target, dir, this.distNow + this.canopy * 1.25);
    const wp = add(this.origin, c);
    const floor = WorldView.floor(s.body, wp, this.time);
    const h = Math.sqrt(wp.x * wp.x + wp.y * wp.y + wp.z * wp.z) - floor;
    const least = isBolt(s.ship) ? 0.7 : 1.6;
    if (h < least) c = addS(c, f.up, least - h);
    cam.position.set(c.x, c.y, c.z);
    cam.up.set(f.up.x, f.up.y, f.up.z);
    cam.lookAt(target.x, target.y, target.z);
    cam.updateMatrixWorld();
  }

  private midKey = '';
  private mid: V3 = v3();
  private middle(v: Vessel): V3 {
    const key = `${v.id}:${v.parts.length}`;
    if (key !== this.midKey) {
      this.midKey = key;
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of v.parts) { lo = Math.min(lo, p.pos.y); hi = Math.max(hi, p.pos.y); }
      this.mid = v.parts.length ? v3(0, (lo + hi) / 2, 0) : v3();
    }
    return v.parts.length ? sub(this.mid, v.com) : v3();
  }

  dispose(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    this.fx.dispose();
  }

}
