/** Turns what happens in the simulation into smoke, dust, fire and flashes. */
import * as THREE from 'three';
import { airDensity, airPressure, localFrame } from '../core/bodies';
import { PART } from '../core/parts';
import { Sim, SimEvent } from '../core/sim';
import { V3, add, dot, len, qrot, scale, sub, v3 } from '../core/vec';
import { Vessel, partRot, partUp } from '../core/vessel';
import { Flashes, Puffs, ReentryGlow } from '../render/effects';

const DUST: Record<string, [number, number]> = { tessel: [0xd9cdb8, 0xb9ab92], cinder: [0xa07a64, 0x6d5145], wisp: [0xeef4f4, 0xc3d6dc], crumb: [0xe2c79a, 0xa8794a], fen: [0xc98c48, 0x8a5a2e], marl: [0xd08a62, 0x94522f] };
const T = (a: V3): THREE.Vector3 => new THREE.Vector3(a.x, a.y, a.z);
const jit = (k: number): THREE.Vector3 => new THREE.Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k);

export class FlightFx {
  readonly group = new THREE.Group();
  readonly smoke = new Puffs(900);
  readonly fire = new Puffs(260, true);
  readonly flashes = new Flashes();
  readonly glow = new ReentryGlow();
  private debt = new Map<number, number>();
  /** 0..1 strength of the reentry shock layer, also used by the sound mixer */
  plasma = 0;
  shake = 0;

  constructor() { this.group.add(this.smoke.mesh, this.fire.mesh, this.flashes.group, this.glow.mesh); }

  dispose(): void { this.group.removeFromParent(); this.smoke.dispose(); this.fire.dispose(); this.flashes.dispose(); this.glow.dispose(); }

  event(e: SimEvent, sim: Sim, origin: V3): void {
    const up = T(localFrame(origin).up);
    if (e.kind === 'explode') {
      const p = T(sub(e.pos, origin));
      const drift = T(sub(e.vel, sim.body.atmo ? sub(sim.ship.vel, sim.surfaceVelocity()) : v3()));
      const near = Math.max(0, 1 - p.length() / 900);
      // Only air can hold the fire back; in vacuum it flies on with the ship.
      const thin = 1 - Math.min(1, airPressure(sim.body, sim.altitude) * 20);
      const hold = (k: number): number => k + (1 - k) * thin;
      this.shake = Math.min(1, this.shake + 0.5 * e.size * near);
      const air = airPressure(sim.body, sim.altitude);
      const s = 0.8 + e.size;
      this.flashes.add(p.clone(), 16 * s, 0.5);
      for (let i = 0; i < 12 + 12 * s; i++) {
        this.fire.spawn({ p: p.clone().add(jit(1.4)), v: drift.clone().multiplyScalar(hold(0.7)).add(jit(13 * s)), life: 0.35 + Math.random() * 0.6, r0: 0.35 * s, r1: (0.5 + Math.random() * 0.9) * s, c0: 0xfff0b8, c1: 0xe04a18, drag: 1.8 * (1 - thin), glow: 1 });
      }
      for (let i = 0; i < 7 * s; i++) {
        this.smoke.spawn({ p: p.clone().add(jit(2)), v: drift.clone().multiplyScalar(hold(0.6)).add(jit(8 * s)), life: 1.6 + Math.random() * 2.2, r0: 0.4 * s, r1: (1.1 + Math.random() * 1.5) * s, c0: 0x6b564b, c1: 0xb9a894, drag: 1.7 * (1 - thin), fall: -0.6 * air });
      }
      const g = sim.body.g;
      for (let i = 0; i < 9 * s; i++) {
        this.smoke.spawn({ p: p.clone(), v: drift.clone().add(jit(30)), life: 1.6 + Math.random() * 2, r0: 0.1 + Math.random() * 0.16, r1: 0.1, c0: [0x2d2a2e, 0xe0642f, 0xf3e4c8][i % 3], drag: 0.15 * air, fall: g });
      }
    } else if (e.kind === 'touchdown' || e.kind === 'splash') {
      const col = e.kind === 'splash' ? [0xf4fbfa, 0xa8dcd9] : DUST[sim.ship.body];
      const low = up.clone().multiplyScalar(-Math.min(sim.ship.size, 6) * 0.8);
      for (let i = 0; i < 26; i++) {
        const d = jit(2);
        d.addScaledVector(up, -d.dot(up)).normalize();
        this.smoke.spawn({ p: low.clone().addScaledVector(d, 0.8), v: d.multiplyScalar(3 + Math.random() * 5).addScaledVector(up, e.kind === 'splash' ? 5 + Math.random() * 6 : 1 + Math.random() * 2), life: 1.4 + Math.random() * 1.4, r0: 0.25, r1: 0.7 + Math.random() * 0.9, c0: col[0], c1: col[1], drag: 1.1, fall: sim.body.g * (e.kind === 'splash' ? 0.8 : 0.35) });
      }
    } else if (e.kind === 'dock' || e.kind === 'undock') {
      this.flashes.add(T(sub(e.pos, origin)), 1.6, 0.25);
    } else if (e.kind === 'flag') {
      const c = DUST[sim.ship.body];
      const p = T(sub(e.pos, origin)).addScaledVector(up, -0.7);
      for (let i = 0; i < 9; i++) this.smoke.spawn({ p: p.clone().add(jit(0.2)), v: jit(1.4).addScaledVector(up, 0.8), life: 0.9, r0: 0.05, r1: 0.22, c0: c[0], c1: c[1], drag: 0.6, fall: sim.body.g * 0.4 });
    } else if (e.kind === 'decouple') {
      const p = T(sub(e.pos, origin));
      const air = T(sim.surfaceVelocity());
      this.flashes.add(p.clone(), 3 * e.size, 0.18);
      for (let i = 0; i < 12; i++) this.smoke.spawn({ p: p.clone().add(jit(e.size * 1.6)), v: air.clone().add(jit(9)), life: 0.5 + Math.random() * 0.7, r0: 0.12, r1: 0.4 + Math.random() * 0.4, c0: 0xf3e4c8, c1: 0xc9b9a0, drag: 2 * Math.min(1, airPressure(sim.body, sim.altitude) * 20) });
    } else if (e.kind === 'chuteLost') {
      const p = T(sub(e.pos, origin));
      for (let i = 0; i < 10; i++) this.smoke.spawn({ p: p.clone(), v: T(sim.surfaceVelocity()).multiplyScalar(0.8).add(jit(14)), life: 1.2, r0: 0.3, r1: 0.2, c0: 0xe0642f, c1: 0xf3e4c8, drag: 0.8 });
    }
  }

  /**
   * @param ships every vessel with its interpolated position relative to the origin
   * @param dt simulated seconds since the last frame
   */
  update(sim: Sim, ships: { v: Vessel; at: V3; q: { x: number; y: number; z: number; w: number } }[], origin: V3, moved: V3, dt: number, time: number, warping: boolean): void {
    const b = sim.body;
    const up = localFrame(origin).up;
    const alt = len(origin) - b.radius;
    if (warping) { this.smoke.clear(); this.fire.clear(); this.debt.clear(); }
    const height = sim.groundHeight() + this.reach(sim.ship);
    const air = sub(sim.ship.vel, sim.surfaceVelocity());
    // Things that belong to the air slide past the ship.
    const shift = T(sub(scale(air, dt), moved));
    const press = airPressure(b, alt);
    if (!warping && dt > 0) for (const s of ships) this.exhaust(sim, s, press, height, dt);
    if (!warping && dt > 0) { this.pack(sim, ships[0], dt, up); this.tracks(sim, ships[0], dt, up); }
    if (!warping && dt > 0 && sim.puffing()) this.puffs(sim, ships[0], dt);
    this.smoke.update(dt, shift, T(up), -height);
    this.fire.update(dt, shift, T(up), -height);
    this.flashes.update(dt, shift);
    this.shake = Math.max(0, this.shake - dt * 1.6);

    const vel = sim.surfaceVelocity();
    const sp = len(vel);
    const flux = Math.sqrt(airDensity(b, alt)) * sp ** 3;
    const goal = sim.ship.parts.length ? THREE.MathUtils.smoothstep(flux, 1.9e8, 5e8) : 0;
    this.plasma += (goal - this.plasma) * Math.min(1, dt * 4);
    if (this.plasma > 0.01 && sp > 100) {
      const dir = scale(vel, 1 / sp);
      const v = sim.ship;
      let front = 0;
      let rad = 0.6;
      for (const p of v.parts) {
        const d = PART[p.type];
        const r = qrot(v.q, sub(p.pos, v.com));
        const nose = Math.abs(dot(qrot(v.q, v3(0, 1, 0)), dir));
        const along = dot(r, dir) + (d.h / 2) * nose + d.r * (1 - nose);
        front = Math.max(front, along);
        rad = Math.max(rad, len(sub(r, scale(dir, dot(r, dir)))) + d.r * 0.9);
      }
      this.glow.update(this.plasma, T(dir), front, Math.min(rad, 5), time);
    } else this.glow.mesh.visible = false;
  }

  /** Distance from the balance point down to the lowest point, along the vertical. */
  private reach(v: Vessel): number {
    const up = localFrame(v.pos).up;
    let low = 0;
    for (const a of v.aero) for (const p of a.points) low = Math.max(low, -dot(qrot(v.q, sub(p, v.com)), up));
    return low;
  }

  /** The Bolt's jetpack. */
  private pack(sim: Sim, s: { v: Vessel; at: V3 }, dt: number, up: V3): void {
    if (!s || sim.puff < 0.05) return;
    const a = add(sim.ctl.walk ?? v3(), scale(up, sim.ctl.lift ?? 0));
    const L = len(a);
    if (L < 0.05) return;
    const back = T(scale(a, -1 / L));
    const from = T(s.at).addScaledVector(T(sim.facing()), -0.22);
    const drift = T(sim.surfaceVelocity());
    let n = (this.debt.get(-1) ?? 0) + 40 * sim.puff * dt;
    for (; n >= 1; n--) this.smoke.spawn({ p: from.clone().add(jit(0.08)), v: drift.clone().addScaledVector(back, 4 + 2 * Math.random()).add(jit(0.8)), life: 0.25 + Math.random() * 0.2, r0: 0.03, r1: 0.13, c0: 0xffffff, c1: 0xdfeceb, drag: 0 });
    this.debt.set(-1, n);
  }
  /** Dust behind the wheels of a rover. */
  private tracks(sim: Sim, s: { v: Vessel; at: V3; q: { x: number; y: number; z: number; w: number } }, dt: number, up: V3): void {
    const sp = len(sim.drive);
    if (!s || !sim.wheeling || sp < 1.5) return;
    const c = DUST[sim.ship.body];
    for (const p of s.v.parts) {
      const w = PART[p.type].wheel;
      if (!w || Math.random() > dt * sp * 0.9) continue;
      const at = add(s.at, qrot(s.q, sub(add(p.pos, partRot(p, v3(w.out, -w.drop, 0))), s.v.com)));
      this.smoke.spawn({ p: T(at).add(jit(0.15)), v: T(scale(sim.drive, 0.35)).addScaledVector(T(up), 0.5 + Math.random()).add(jit(0.8)), life: 0.4 + Math.random() * 0.4, r0: 0.05, r1: 0.12 + Math.random() * 0.14, c0: c[0], c1: c[1], drag: 0.8, fall: sim.body.g * 0.3 });
    }
  }

  /** Little jets from the small thrusters, opposite to the way the ship is pushed. */
  private puffs(sim: Sim, s: { v: Vessel; at: V3; q: { x: number; y: number; z: number; w: number } }, dt: number): void {
    const push = sim.ctl.slide;
    const L = len(push);
    if (L < 0.05) return;
    const back = T(qrot(s.q, scale(push, -1 / L)));
    const drift = T(sim.surfaceVelocity());
    for (const p of s.v.parts) {
      if (!PART[p.type].rcs) continue;
      let n = (this.debt.get(p.id) ?? 0) + 26 * Math.min(1, L) * dt;
      const from = T(add(s.at, qrot(s.q, sub(p.pos, s.v.com))));
      while (n >= 1) {
        n--;
        this.smoke.spawn({ p: from.clone().addScaledVector(back, 0.15), v: drift.clone().addScaledVector(back, 7 + 3 * Math.random()).add(jit(1.4)), life: 0.22 + Math.random() * 0.16, r0: 0.05, r1: 0.2, c0: 0xffffff, c1: 0xdfeceb, drag: 0 });
      }
      this.debt.set(p.id, n);
    }
  }

  private exhaust(sim: Sim, s: { v: Vessel; at: V3; q: { x: number; y: number; z: number; w: number } }, press: number, height: number, dt: number): void {
    const v = s.v;
    const mine = v === sim.ship;
    const lit = v.parts.filter((p) => p.lit && !p.off && PART[p.type].engine && sim.hasFuel(v, p) && (PART[p.type].engine!.solid || (mine && sim.ctl.throttle > 0)));
    if (!lit.length) return;
    const surf = sub(v.vel, sub(sim.ship.vel, sim.surfaceVelocity()));
    const gap = height;
    for (const p of lit) {
      const d = PART[p.type];
      const e = d.engine!;
      const k = e.solid ? 1 : sim.ctl.throttle;
      const back = qrot(s.q, scale(partUp(p), -1));
      const nozzle = add(s.at, qrot(s.q, sub(add(p.pos, scale(partUp(p), -d.h / 2)), v.com)));
      // Lay the trail by distance flown, so it stays a ribbon at speed instead of thinning into dots.
      const thick = Math.min(1, press * 5);
      const pace = len(surf);
      const rate = (Math.min(70, 16 + pace / 9) * (e.solid ? 1.25 : 1) * k * thick) / Math.sqrt(lit.length);
      let n = (this.debt.get(p.id) ?? 0) + rate * dt;
      while (n >= 1) {
        n--;
        const f = Math.random();
        const pos = T(nozzle).addScaledVector(T(back), e.exit * 9).addScaledVector(T(surf), -f * dt);
        const big = (e.solid ? 1.3 : 1) * (0.75 + 0.5 * Math.random());
        this.smoke.spawn({
          p: pos.add(jit(e.exit * 1.5)), v: T(surf).multiplyScalar(0.06).addScaledVector(T(back), 22 + 14 * Math.random()).add(jit(5)), life: (e.solid ? 4.2 : 2.8) + Math.random() * 2,
          r0: e.exit * 1.3 * big, r1: e.exit * 9 * big, c0: e.solid ? 0xffdca6 : 0xfff3df, c1: e.solid ? 0xc4b29b : 0xe4dacb, drag: 1.7, fall: -0.4,
        });
      }
      this.debt.set(p.id, n);
      // Dust and spray kicked up by the jet.
      const down = -dot(back, localFrame(sim.ship.pos).up);
      const reach = 14 + e.exit * 55;
      if (gap < reach && down < -0.4 && mine) {
        const wet = sim.body.hasOcean && len(sim.ship.pos) - sim.body.radius - sim.groundHeight() < 0.5;
        const c = wet ? [0xf4fbfa, 0xa8dcd9] : DUST[sim.ship.body];
        const up = T(localFrame(sim.ship.pos).up);
        let m = (this.debt.get(-p.id) ?? 0) + (press > 0.01 ? 85 : 45) * k * (1 - gap / reach) * dt;
        while (m >= 1) {
          m--;
          const dir = jit(2);
          dir.addScaledVector(up, -dir.dot(up)).normalize();
          const ground = T(nozzle).addScaledVector(up, -(T(nozzle).dot(up) + height) + 0.3);
          this.smoke.spawn({ p: ground.addScaledVector(dir, e.exit * 2), v: dir.multiplyScalar(press > 0.01 ? 16 + 20 * Math.random() : 9 + 14 * Math.random()).addScaledVector(up, 1 + Math.random() * 3), life: (press > 0.01 ? 2.6 : 1.3) + Math.random() * 1.8, r0: 0.4, r1: (press > 0.01 ? 1.6 : 0.5) + e.exit * (press > 0.01 ? 7 : 1.6) * Math.random(), c0: c[0], c1: c[1], drag: press > 0.01 ? 1.6 : 0.25, fall: press > 0.01 ? 0 : sim.body.g });
        }
        this.debt.set(-p.id, m);
      }
    }
  }

  clear(): void { this.smoke.clear(); this.fire.clear(); this.debt.clear(); this.plasma = 0; this.shake = 0; this.glow.mesh.visible = false; }
}
