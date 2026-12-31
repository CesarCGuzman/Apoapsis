import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/core/bodies';
import { Orbit } from '../src/core/orbit';
import { lambert, planCircle, planHome, planMeet, planMoon } from '../src/core/planner';
import { starship } from './fly';
import { predict } from '../src/core/trajectory';
import { dist, len, v3 } from '../src/core/vec';

const T = BODIES.tessel;
const R = T.radius;

describe('planner', () => {
  it('solves for the path between two places in a given time', () => {
    const o = new Orbit(T.mu, v3(R * 1.3, 0, 0), v3(0, 300, -2300), 0);
    const P = o.el.period;
    for (const k of [0.2, 0.45, 0.7, 0.9]) {
      const l = lambert(T.mu, o.stateAt(0).r, o.stateAt(P * k).r, P * k, o.el.n)!;
      expect(dist(l.v1, o.stateAt(0).v)).toBeLessThan(1e-3);
      expect(dist(l.v2, o.stateAt(P * k).v)).toBeLessThan(1e-3);
    }
    // After two extra laps one of the two answers is the same orbit again.
    const two = [false, true].map((slow) => lambert(T.mu, o.stateAt(0).r, o.stateAt(P * 0.3).r, P * 2.3, o.el.n, 2, slow)!);
    expect(Math.min(...two.map((l) => dist(l.v1, o.stateAt(0).v)))).toBeLessThan(1e-3);
  });

  for (const [name, h1, h2, ang, tilt] of [['ahead on the same orbit', 90, 90, 0.6, 0], ['higher and tilted', 80, 220, 2.5, 0.05], ['behind and lower', 300, 100, -1.2, 0.01]] as const) {
    it(`meets a ship ${name}`, () => {
      const s = starship(h1 * 1000);
      const r = R + h2 * 1000;
      const v = Math.sqrt(T.mu / r);
      const base = Math.atan2(-s.ship.pos.z, s.ship.pos.x) + ang;
      const other = starship(h2 * 1000).ship;
      other.id = 77;
      other.pos = v3(Math.cos(base) * r, 0, -Math.sin(base) * r);
      other.vel = v3(-Math.sin(base) * v * Math.cos(tilt), v * Math.sin(tilt), -Math.cos(base) * v * Math.cos(tilt));
      s.fleet = [other];
      s.target = 77;
      const p = planMeet(s);
      if ('why' in p) throw new Error(p.why);
      const [a, b] = p.nodes;
      const path = predict(s.state(), 'tessel', s.time, p.nodes, 5);
      const o = new Orbit(T.mu, other.pos, other.vel, s.time);
      const end = path.at(-1)!;
      expect(dist(end.orbit.stateAt(b.t).r, o.stateAt(b.t).r)).toBeLessThan(400);
      expect(dist(end.orbit.stateAt(b.t).v, o.stateAt(b.t).v)).toBeLessThan(1);
      const total = Math.hypot(a.pro, a.nrm, a.rad) + Math.hypot(b.pro, b.nrm, b.rad);
      expect(total).toBeLessThan(name.startsWith('ahead') ? 130 : 420);
    });
  }

  it('reaches both moons, settles there and comes back', () => {
    for (const id of ['cinder', 'wisp'] as const) {
      const m = BODIES[id];
      const s = starship(90_000);
      s.time = 40_000;
      const p = planMoon(s, id);
      if ('why' in p) throw new Error(p.why);
      const path = predict(s.state(), 'tessel', s.time, p.nodes, 6);
      const there = path.find((q) => q.body === id)!;
      expect(there.orbit.el.rp).toBeGreaterThan(m.radius + m.maxTerrain);
      expect(there.orbit.el.rp).toBeLessThan(m.radius * 1.6);
      expect(Math.hypot(p.nodes[0].pro, p.nodes[0].nrm, p.nodes[0].rad)).toBeLessThan(1150);
      const at = there.orbit.stateAt(there.t0 + 5);
      s.ship.body = id; s.ship.pos = at.r; s.ship.vel = at.v; s.time = there.t0 + 5; s.rails = null;
      const c = planCircle(s);
      if ('why' in c) throw new Error(c.why);
      const low = predict(s.state(), id, s.time, c.nodes, 3).at(-1)!;
      expect(low.orbit.el.e).toBeLessThan(0.01);
      const on = low.orbit.stateAt(low.t0 + 10);
      s.ship.pos = on.r; s.ship.vel = on.v; s.time = low.t0 + 10;
      const h = planHome(s);
      if ('why' in h) throw new Error(h.why);
      const back = predict(s.state(), id, s.time, h.nodes, 5).find((q) => q.body === 'tessel')!;
      expect(back.orbit.el.rp - R).toBeGreaterThan(22_000);
      expect(back.orbit.el.rp - R).toBeLessThan(32_000);
      expect(len(at.r)).toBeGreaterThan(0);
    }
  });

  it('finds a way home from the far moons that really arrives, whenever it is asked', () => {
    for (const id of ['fen', 'marl'] as const) for (const way of [1, -1]) for (let i = 0; i < 24; i++) {
      const m = BODIES[id];
      const s = starship(90_000);
      const r = m.radius + m.atmo!.top + 3000 + (i % 3) * 20_000;
      const v = Math.sqrt(m.mu / r) * way;
      const a = i * 1.7;
      s.time = 1000 + i * 7777;
      s.ship.body = id; s.ship.rest = null; s.rails = null;
      s.ship.pos = v3(Math.cos(a) * r, 0, -Math.sin(a) * r);
      s.ship.vel = v3(-Math.sin(a) * v, 0, -Math.cos(a) * v);
      const h = planHome(s);
      if ('why' in h) throw new Error(h.why);
      const back = predict(s.state(), id, s.time, h.nodes, 4).find((q, k) => k > 0 && q.body === 'tessel')!;
      expect(back.orbit.el.rp - R).toBeLessThan(32_000);
      expect((back.orbit.timeAtAnomaly(0, back.t0) - s.time) / 86_400).toBeLessThan(25);
    }
  });

  it('finds a straight way to the far moons whenever it is asked, even with another moon in the way', () => {
    for (const [id, days] of [['wisp', 1], ['crumb', 2], ['fen', 3], ['marl', 9]] as const) for (let i = 0; i < 18; i++) {
      const s = starship(95_000);
      const m = BODIES[id];
      s.time = 500 + (i * (2 * Math.PI / m.rate)) / 18 * 1.03;
      s.rails = null;
      const p = planMoon(s, id);
      if ('why' in p) throw new Error(`${id} ${i}: ${p.why}`);
      const path = predict(s.state(), 'tessel', s.time, p.nodes, 6);
      const there = path.find((q) => q.body !== 'tessel')!;
      expect(there.body).toBe(id);
      expect((there.t0 - s.time) / 86_400).toBeLessThan(days);
      expect(there.orbit.el.rp).toBeGreaterThan(m.radius + m.maxTerrain);
      expect(there.orbit.el.rp).toBeLessThan(m.radius + m.maxTerrain + 60_000);
    }
  });
});
