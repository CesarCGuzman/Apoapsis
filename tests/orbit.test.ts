import { describe, expect, test } from 'vitest';
import { BODIES, MOONS, bodyState, changeFrame } from '../src/core/bodies';
import { Orbit, circularState, elements, propagate } from '../src/core/orbit';
import { DT, Sim } from '../src/core/sim';
import { orbital } from '../src/core/stock';
import { findEncounter, predict } from '../src/core/trajectory';
import { V3, add, addS, dist, len, scale, sub, v3 } from '../src/core/vec';

const T = BODIES.tessel;

/** Put a stock ship on an arbitrary orbit. */
function shipAt(r: V3, v: V3, body: 'tessel' | 'cinder' | 'wisp' = 'tessel'): Sim {
  const s = Sim.launch(orbital());
  s.ship.rest = null;
  s.launched = 0;
  s.ship.pos = r;
  s.ship.vel = v;
  s.ship.body = body;
  s.ship.w = v3();
  return s;
}

describe('Kepler propagation', () => {
  test('fast, steep passes stay finite and keep their energy', () => {
    let seed = 7;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const b of [BODIES.tessel, BODIES.cinder, BODIES.wisp]) for (let i = 0; i < 6000; i++) {
      const d = b.radius * (1 + rnd() ** 2 * 20);
      const speed = Math.sqrt((2 * b.mu) / d) * (1.001 + rnd() * 3);
      const a = Math.PI * (1 - rnd() ** 3 * 0.5);
      const o = propagate(b.mu, v3(d, 0, 0), v3(Math.cos(a) * speed, Math.sin(a) * speed, 0), (3 * rnd() * d) / speed);
      const E = speed ** 2 / 2 - b.mu / d;
      const miss = Math.abs(len(o.v) ** 2 / 2 - b.mu / len(o.r) - E) / (E + b.mu / Math.min(d, len(o.r)));
      expect(miss).toBeLessThan(1e-3);
    }
  });
  test('a circular orbit stays stable for 100 laps in the running simulation', () => {
    const c = circularState(T.mu, T.radius + 100_000);
    const s = shipAt(c.r, c.v);
    const P = s.orbit().el.period;
    const r0 = len(c.r);
    const end = 100 * P;
    let worst = 0;
    // The first lap runs at normal speed, the rest under time warp, all through the real stepping code.
    while (s.time < P) { s.tick(DT); worst = Math.max(worst, Math.abs(len(s.ship.pos) - r0)); }
    s.setWarp(6);
    while (s.time < end) { s.tick(DT); worst = Math.max(worst, Math.abs(len(s.ship.pos) - r0)); }
    expect(worst).toBeLessThan(0.01);
    expect(Math.abs(s.orbit().el.a - r0)).toBeLessThan(0.01);
    // Exactly 100 laps after the start the ship is back where it began.
    const back = s.orbit().stateAt(end);
    expect(dist(back.r, c.r)).toBeLessThan(1);
    expect(dist(back.v, c.v)).toBeLessThan(0.01);
  });

  test('the powered integrator holds a circular orbit when thrust is negligible', () => {
    const c = circularState(T.mu, T.radius + 100_000);
    const s = shipAt(c.r, c.v);
    const step = (s as unknown as { powered(v: unknown, dt: number, a: boolean): void }).powered.bind(s);
    const P = s.orbit().el.period;
    for (let t = 0; t < P; t += DT) { step(s.ship, DT, true); s.time += DT; }
    expect(Math.abs(len(s.ship.pos) - len(c.r))).toBeLessThan(1);
  });

  test.each([
    ['ellipse', 1.25], ['near-parabola', Math.SQRT2], ['hyperbola', 1.9], ['fast hyperbola', 6], ['dropping ellipse', 0.6],
  ])('%s conserves energy and momentum and runs backwards exactly', (_n, k) => {
    const c = circularState(T.mu, 9e5, 0.4);
    const v0 = add(scale(c.v, k), v3(20, 35, -10));
    const e0 = elements(T.mu, c.r, v0);
    for (const dt of [1, 60, 900, 7200, 80_000, -500, -20_000]) {
      const s = propagate(T.mu, c.r, v0, dt);
      const e = elements(T.mu, s.r, s.v);
      expect(Math.abs(e.h / e0.h - 1)).toBeLessThan(1e-9);
      expect(Math.abs((1 / e.a) * 1e6 - (1 / e0.a) * 1e6)).toBeLessThan(1e-6);
      const b = propagate(T.mu, s.r, s.v, -dt);
      expect(dist(b.r, c.r)).toBeLessThan(0.05);
    }
  });

  test('propagation agrees with brute-force integration', () => {
    const c = circularState(T.mu, 8e5);
    let r = c.r;
    let v = scale(c.v, 1.5);
    const o = new Orbit(T.mu, r, v, 0);
    const h = 0.05;
    const acc = (p: V3): V3 => scale(p, -T.mu / len(p) ** 3);
    for (let i = 0; i < 40_000; i++) {
      const half = addS(v, acc(r), h / 2);
      r = addS(r, half, h);
      v = addS(half, acc(r), h / 2);
    }
    expect(dist(o.stateAt(2000).r, r)).toBeLessThan(2);
  });

  test('apsis and radius-crossing times are consistent with the path', () => {
    const c = circularState(T.mu, 7e5);
    const o = new Orbit(T.mu, c.r, scale(c.v, 1.2), 50);
    const ap = o.nextAp(60);
    expect(len(o.stateAt(ap).r)).toBeCloseTo(o.el.ra, 0);
    expect(len(o.stateAt(o.nextPe(60)).r)).toBeCloseTo(o.el.rp, 0);
    const mid = (o.el.ra + o.el.rp) / 2;
    const up = o.timeAtRadius(mid, 60, 1);
    const down = o.timeAtRadius(mid, 60, -1);
    expect(len(o.stateAt(up).r)).toBeCloseTo(mid, 1);
    expect(len(o.stateAt(down).r)).toBeCloseTo(mid, 1);
    expect(up).toBeLessThan(down);
  });
});

describe('spheres of influence', () => {
  // The moon sweeps past a ship near its apoapsis, so a transfer that tops out a little low makes a clean fly-by.
  function transfer(): Sim {
    const m = BODIES.cinder;
    const rp = 6e5;
    const a = (rp + m.orbitRadius - 6e5) / 2;
    const tof = Math.PI * Math.sqrt(a ** 3 / T.mu);
    const vp = Math.sqrt(T.mu * (2 / rp - 1 / a));
    for (let lead = -0.2; lead < 0.2; lead += 0.005) {
      const c = circularState(T.mu, rp, m.phase0 + m.rate * tof - Math.PI + lead);
      const s = shipAt(c.r, scale(c.v, vp / len(c.v)));
      const p = predict(s.state(), 'tessel', 0, []);
      if (p[1]?.body === 'cinder' && p[1].orbit.el.rp > m.radius + 40_000) return s;
    }
    throw new Error('no transfer found');
  }
  const absolute = (s: Sim): { r: V3; v: V3 } => {
    const b = bodyState(s.body, s.time);
    return { r: add(s.ship.pos, b.r), v: add(s.ship.vel, b.v) };
  };

  test('position and velocity stay continuous when entering and leaving a moon', () => {
    const s = transfer();
    const changes: { dr: number; dv: number; from: string; to: string }[] = [];
    let was = s.ship.body as string;
    let steps = 0;
    while (changes.length < 2 && s.time < 80_000) {
      if (s.warp === 0) {
        // Step down near the boundary the way the game does, and up again beyond it.
        for (let w = 7; w > 0; w--) if (!s.setWarp(w) && s.warp === w) break;
      }
      const before = absolute(s);
      const t0 = s.time;
      s.tick(DT);
      const after = absolute(s);
      if (s.ship.body !== was) {
        const dt = s.time - t0;
        // Remove the motion the step itself should have produced; what is left would be a jump.
        const expectR = addS(before.r, scale(add(before.v, after.v), 0.5), dt);
        changes.push({ dr: dist(after.r, expectR), dv: dist(after.v, before.v) / Math.max(dt, DT), from: was, to: s.ship.body });
        expect(dt).toBeLessThan(3);
        was = s.ship.body;
      }
      steps++;
    }
    expect(steps).toBeGreaterThan(100);
    expect(changes.map((c) => c.to)).toEqual(['cinder', 'tessel']);
    for (const c of changes) {
      expect(c.dr).toBeLessThan(0.1);
      // no more than a few cm/s of real gravity per second of flight
      expect(c.dv).toBeLessThan(0.1);
    }
  });

  test('re-expressing a state in another frame and back changes nothing', () => {
    for (const m of MOONS) {
      const st = { r: v3(1e6, 2e4, -3e5), v: v3(120, -5, 340) };
      const back = changeFrame(changeFrame(st, T, m, 12_345), m, T, 12_345);
      expect(dist(back.r, st.r)).toBeLessThan(1e-6);
      expect(dist(back.v, st.v)).toBeLessThan(1e-9);
    }
  });

  test('predicted encounter matches the flown one', () => {
    const s = transfer();
    const path = predict(s.state(), 'tessel', 0, []);
    expect(path.map((p) => p.body).slice(0, 3)).toEqual(['tessel', 'cinder', 'tessel']);
    const enc = findEncounter(s.orbit(), 0, 1e5)!;
    expect(enc.body).toBe('cinder');
    const m = BODIES.cinder;
    expect(dist(s.orbit().stateAt(enc.t).r, bodyState(m, enc.t).r)).toBeCloseTo(m.soi, 0);
    while (s.ship.body === 'tessel' && s.time < 8e4) { if (s.warp === 0) s.setWarp(7); s.tick(DT); }
    expect(Math.abs(s.time - enc.t)).toBeLessThan(5);
    expect(s.orbit().el.rp).toBeCloseTo(path[1].orbit.el.rp, 0);
  });

  test('time warp slows itself down before an encounter and never skips it', () => {
    const s = transfer();
    s.setWarp(9);
    let last = 0;
    while (s.ship.body === 'tessel' && s.time < 8e4) {
      last = s.time;
      s.tick(DT);
    }
    expect(s.ship.body).toBe('cinder');
    expect(s.time - last).toBeLessThan(0.1);
    expect(dist(sub(s.ship.pos, v3()), v3())).toBeLessThan(BODIES.cinder.soi + 1);
  });
});
