import { describe, expect, test } from 'vitest';
import { BODIES, G0, PAD_TOP, airDensity, localFrame, surfaceVel, toFixed, toInertial } from '../src/core/bodies';
import { attach, autoStage, detach, moveToStage, parseDesign, shiftStage, singlePart } from '../src/core/design';
import { PARTS } from '../src/core/parts';
import { DT, Sim, WARPS } from '../src/core/sim';
import { liteParts, stageParts, stageStats } from '../src/core/staging';
import { Builder, STOCK, cinderLander, orbital, suborbital } from '../src/core/stock';
import { groundAt, gridSize, faceDir, gridHeight } from '../src/core/terrain';
import { add, addS, angleBetween, dist, dot, len, norm, qbasis, neg, scale, sub, v3 } from '../src/core/vec';
import { noseOf, run } from './pilots';

/** A ship floating far from everything, so gravity barely matters. */
function deepSpace(make: () => ReturnType<typeof orbital>): Sim {
  const s = Sim.launch(make());
  s.ship.rest = null;
  s.launched = 0;
  s.ship.pos = v3(4e9, 0, 0);
  s.ship.vel = v3(0, 0, -30);
  s.ship.w = v3();
  s.setHold('stability');
  return s;
}

describe('rocket performance', () => {
  // The one with side boosters burns two kinds of engine at once; the next test covers that.
  test.each(STOCK.map((r) => r.id).filter((id) => id !== 'supper'))('%s rocket: flown delta-v matches the rocket equation', (id) => {
    const make = STOCK.find((r) => r.id === id)!.make;
    const s = deepSpace(make);
    const { stats } = stageStats(liteParts(s.design!.parts), s.design!.stages, G0, 0);
    let measured = 0;
    const flown: number[] = [];
    s.ctl.throttle = 1;
    while (s.ship.stages.length) {
      s.stage();
      const v0 = s.ship.vel;
      run(s, () => !s.thrusting(), 600);
      const dv = len(sub(s.ship.vel, v0));
      flown.push(dv);
      measured += dv;
    }
    stats.forEach((st, i) => {
      if (st.dv > 1) expect(Math.abs(flown[i] / st.dv - 1)).toBeLessThan(0.01);
      // Independent check straight from the formula for these single-engine stages.
      if (st.dv > 1) {
        const type = s.design!.parts.find((p) => s.design!.stages[i].includes(p.id) && PARTS.find((d) => d.id === p.type)!.engine)!.type;
        const e = PARTS.find((d) => d.id === type)!.engine!;
        expect(Math.abs(st.dv / (e.ispVac * G0 * Math.log(st.mass / st.massEnd)) - 1)).toBeLessThan(1e-9);
      }
    });
    expect(measured).toBeGreaterThan(1500);
  });

  test('parallel boosters and core drain and stage correctly', () => {
    const b = new Builder('Boosted', 'probe');
    const t = b.under(b.root, 'tankS3');
    b.under(t, 'ember');
    const d = b.around(t, 'decR', 2, 0);
    b.around(d, 'srbS', 1, 0);
    expect(b.d.parts.filter((p) => p.type === 'srbS')).toHaveLength(2);
    expect(b.d.stages).toHaveLength(2);
    const { stats } = stageStats(liteParts(b.d.parts), b.d.stages, G0, 0);
    const s = deepSpace(() => b.d);
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => !s.ship.parts.some((p) => p.type === 'srbS' && p.fuel > 0), 100);
    const v1 = s.ship.vel;
    s.stage();
    expect(s.ship.parts.some((p) => p.type === 'srbS')).toBe(false);
    run(s, () => !s.thrusting(), 300);
    expect(Math.abs(len(sub(s.ship.vel, v1)) / stats[1].dv - 1)).toBeLessThan(0.02);
  });

  test('engines are weaker and thirstier in thick air', () => {
    const { stats: sea } = stageStats(liteParts(orbital().parts), orbital().stages, G0, 1);
    const { stats: vac } = stageStats(liteParts(orbital().parts), orbital().stages, G0, 0);
    expect(sea[0].thrust).toBeLessThan(vac[0].thrust);
    expect(sea[1].dvAt).toBeLessThan(vac[1].dvAt * 0.5);
  });

  test('mass, balance point and inertia follow the propellant', () => {
    const s = deepSpace(suborbital);
    const m0 = s.ship.mass;
    const c0 = s.ship.com.y;
    const i0 = s.ship.inertia.xx;
    expect(m0).toBeCloseTo(s.design!.parts.reduce((a, p) => { const d = PARTS.find((q) => q.id === p.type)!; return a + d.mass + d.fuel; }, 0), 6);
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => !s.thrusting(), 300);
    expect(s.ship.mass).toBeCloseTo(m0 - 3500, 0);
    expect(s.ship.com.y).not.toBeCloseTo(c0, 2);
    expect(s.ship.inertia.xx).toBeLessThan(i0);
  });

  test('staging conserves momentum and keeps the pieces where they were', () => {
    const s = deepSpace(orbital);
    s.stage();
    const p0 = scale(s.ship.vel, s.ship.mass);
    const x0 = scale(s.ship.pos, s.ship.mass);
    s.stage();
    const all = [s.ship, ...s.debris];
    const p1 = all.reduce((a, v) => addS(a, v.vel, v.mass), v3());
    const x1 = all.reduce((a, v) => addS(a, v.pos, v.mass), v3());
    expect(all).toHaveLength(2);
    expect(dist(p0, p1) / len(p0)).toBeLessThan(1e-9);
    expect(dist(x0, x1) / len(x0)).toBeLessThan(1e-12);
  });
});

describe('attitude and air', () => {
  test('autopilot holds point the nose where they say', () => {
    const s = deepSpace(orbital);
    const c = BODIES.tessel;
    s.ship.pos = v3(c.radius + 2e5, 0, 0);
    s.ship.vel = v3(100, 50, -1850);
    s.speedFrame = 'orbit';
    for (const h of ['prograde', 'normal', 'radialOut', 'retrograde', 'antinormal', 'radialIn'] as const) {
      s.setHold(h);
      run(s, () => false, 40);
      expect(angleBetween(noseOf(s), s.holdVector()!)).toBeLessThan(0.02);
      expect(len(s.ship.w)).toBeLessThan(0.02);
    }
    expect(s.holdVector('prograde')).toEqual(norm(s.ship.vel));
  });

  test('the maneuver hold stays put when the burn is over instead of chasing the leftovers', () => {
    const s = deepSpace(orbital);
    s.ship.pos = v3(BODIES.tessel.radius + 2e5, 0, 0);
    s.ship.vel = v3(100, 50, -1850);
    s.stage();
    s.nodes = [{ t: s.time + 40, pro: 200, nrm: 0, rad: 0, rem: null, total: 0 }];
    s.setHold('maneuver');
    run(s, () => false, 30);
    const n = s.nodes[0];
    s.ctl.throttle = 1;
    let prev = Infinity;
    // Cut the engine a little late, as a player would.
    expect(run(s, () => { const left = n.rem ? len(n.rem) : Infinity; const past = left > prev; prev = left; return past; }, 60)).toBe(true);
    s.ctl.throttle = 0;
    const nose = noseOf(s);
    expect(len(n.rem!)).toBeLessThan(4);
    for (let i = 0; i < 30; i++) {
      run(s, () => false, 1);
      expect(angleBetween(noseOf(s), nose)).toBeLessThan(0.05);
    }
  });

  test('fins keep an unguided rocket pointing into the wind; without them it swaps ends', () => {
    const fly = (fins: boolean): number => {
      const b = new Builder('Dart', 'pod');
      b.over(b.root, 'nose');
      const t = b.under(b.root, 'tankS3');
      b.under(t, 'ember');
      if (fins) b.around(t, 'fin', 4, b.low(t, 'fin'));
      const s = Sim.launch(b.d);
      s.wake();
      s.launched = 0;
      for (const p of s.ship.parts) p.fuel *= 0.8;
      s.refreshShape();
      const { up, east, north } = localFrame(s.ship.pos);
      s.ship.pos = addS(s.ship.pos, up, 9000);
      s.setHold('off');
      // Nose 6 degrees away from the direction of flight.
      const tilt = add(scale(up, Math.cos(0.1)), scale(east, Math.sin(0.1)));
      s.ship.q = qbasis(sub(scale(east, Math.cos(0.1)), scale(up, Math.sin(0.1))), tilt, neg(north));
      s.ship.vel = add(s.ship.vel, scale(up, 300));
      let worst = 0;
      run(s, () => false, 6, () => { worst = Math.max(worst, angleBetween(noseOf(s), s.surfaceVelocity())); });
      return worst;
    };
    expect(fly(true)).toBeLessThan(0.35);
    expect(fly(false)).toBeGreaterThan(0.8);
  });

  test('the atmosphere matches its specification', () => {
    const T = BODIES.tessel;
    expect(airDensity(T, 0)).toBeCloseTo(1.225, 6);
    expect(airDensity(T, 7000) / 1.225).toBeCloseTo(Math.exp(-1), 3);
    expect(airDensity(T, 60_000)).toBe(0);
    expect(airDensity(BODIES.cinder, 0)).toBe(0);
  });
});

describe('ground', () => {
  test('a ship on the pad rests perfectly still', () => {
    const s = Sim.launch(cinderLander());
    const p0 = toFixed(s.body, s.ship.pos, s.time);
    run(s, () => false, 60);
    expect(dist(toFixed(s.body, s.ship.pos, s.time), p0)).toBeLessThan(1e-6);
    expect(s.groundHeight()).toBeCloseTo(0, 6);
  });

  test('a lander set down on a Cinder slope stops without sliding or shaking', () => {
    const b = new Builder('Hopper', 'pod');
    const t = b.under(b.root, 'tankS2');
    b.under(t, 'wick');
    b.around(t, 'leg', 4, b.low(t, 'leg', -0.1));
    const s = Sim.launch(b.d);
    const m = BODIES.cinder;
    // Find a noticeable but fair slope.
    let dir = v3(1, 0, 0);
    let slope = 0;
    for (let i = 0; i < 4000; i++) {
      const d = norm(v3(Math.cos(i * 0.37), 0.3 * Math.sin(i * 1.7), Math.sin(i * 0.37)));
      const g = groundAt(m, d);
      const a = angleBetween(g.normal, d);
      if (a > 0.12 && a < 0.16) { dir = d; slope = a; break; }
    }
    expect(slope).toBeGreaterThan(0);
    s.ship.rest = null;
    s.launched = 0;
    s.ship.body = 'cinder';
    s.ship.legsDown = true;
    for (const p of s.ship.parts) p.leg = p.type === 'leg' ? 1 : 0;
    const here = toInertial(m, dir, 0);
    const f = localFrame(here);
    s.ship.q = qbasis(f.east, f.up, neg(f.north));
    s.ship.pos = scale(here, m.radius + groundAt(m, dir).height + 8);
    s.ship.vel = surfaceVel(m, s.ship.pos);
    s.setHold('stability');
    expect(run(s, () => !!s.ship.rest, 60)).toBe(true);
    expect(s.over).toBeNull();
    s.tick(DT);
    const p0 = toFixed(m, s.ship.pos, s.time);
    const n0 = noseOf(s);
    run(s, () => false, 120);
    expect(dist(toFixed(m, s.ship.pos, s.time), p0)).toBeLessThan(1e-6);
    expect(angleBetween(noseOf(s), n0)).toBeLessThan(0.02);
  });

  test('a hard impact destroys the ship and a gentle one does not', () => {
    const drop = (speed: number): Sim => {
      const s = Sim.launch(suborbital());
      s.wake();
      s.launched = 0;
      const up = norm(s.ship.pos);
      s.ship.pos = addS(s.ship.pos, up, 1);
      s.ship.vel = addS(s.ship.vel, up, -speed);
      run(s, () => !!s.ship.rest, 20);
      return s;
    };
    expect(drop(2).ship.parts).toHaveLength(suborbital().parts.length);
    const bad = drop(60);
    expect(bad.over).toMatch(/ground/);
  });

  test('collision height lies exactly on the finest mesh triangles', () => {
    for (const id of ['tessel', 'cinder', 'wisp'] as const) {
      const b = BODIES[id];
      const N = gridSize(b);
      for (let k = 0; k < 40; k++) {
        const face = k % 6;
        const i = Math.floor(N * (0.1 + 0.02 * k));
        const j = Math.floor(N * (0.9 - 0.019 * k));
        const p = (a: number, c: number): ReturnType<typeof v3> => {
          const h = gridHeight(b, face, a, c);
          return scale(faceDir(face, (2 * a) / N - 1, (2 * c) / N - 1), b.radius + (b.hasOcean ? Math.max(0, h) : h));
        };
        const tri = [p(i, j), p(i + 1, j), p(i, j + 1)];
        const c = scale(add(add(tri[0], tri[1]), tri[2]), 1 / 3);
        const g = groundAt(b, norm(c));
        expect(Math.abs(b.radius + g.height - len(c))).toBeLessThan(2e-3);
        if (!g.water) expect(Math.abs(dot(sub(tri[1], tri[0]), g.normal))).toBeLessThan(1e-3);
      }
    }
    expect(groundAt(BODIES.tessel, Sim.launch(suborbital()).ship.rest!.pos).height).toBe(PAD_TOP);
  });
});

describe('time warp rules', () => {
  test('warp is limited on the ground and refused in the air and under thrust', () => {
    const s = Sim.launch(orbital());
    expect(s.setWarp(10)).toBeNull();
    expect(WARPS[s.warp]).toBe(50000);
    s.setWarp(0);
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => s.altitude > 3000, 60);
    expect(s.setWarp(3)).toMatch(/atmosphere/);
    const d = deepSpace(orbital);
    d.stage();
    d.ctl.throttle = 1;
    expect(d.setWarp(3)).toMatch(/thrust/);
    d.ctl.throttle = 0;
    expect(d.setWarp(9)).toBeNull();
    const t = d.time;
    d.tick(DT);
    expect(d.time - t).toBeCloseTo(200, 6);
  });

  test('warp drops out before the atmosphere', () => {
    const s = deepSpace(orbital);
    const T = BODIES.tessel;
    s.ship.pos = v3(T.radius + 3e6, 0, 0);
    s.ship.vel = v3(0, 0, -300);
    s.setWarp(9);
    run(s, () => s.altitude < 60_000, 50_000, () => { if (s.altitude > 200_000 && s.warp === 0) s.setWarp(9); });
    expect(s.altitude).toBeGreaterThan(59_000);
    expect(s.warp).toBe(0);
  });
});

describe('design editing', () => {
  test('symmetry, removal and re-attachment', () => {
    const b = new Builder('Sym', 'pod');
    const t = b.under(b.root, 'tankS3');
    for (const n of [2, 3, 4, 6]) {
      const id = b.around(t, 'decR', n, 0);
      b.around(id, 'tankS2', 1, 0);
      expect(b.d.parts.filter((p) => p.type === 'tankS2')).toHaveLength(n);
      const frag = detach(b.d, id)!;
      expect(frag.copies).toBe(n);
      expect(frag.parts).toHaveLength(2);
      expect(b.d.parts).toHaveLength(2);
      attach(b.d, frag, { kind: 'side', parent: t, y: 0.2, angle: 0.3, count: n });
      expect(b.d.parts.filter((p) => p.type === 'tankS2')).toHaveLength(n);
      const again = b.d.parts.find((p) => p.type === 'decR')!;
      detach(b.d, again.id);
    }
  });

  test('hand-ordered stages survive adding parts', () => {
    const d = orbital();
    d.stages.reverse();
    d.custom = true;
    const order = d.stages.map((s) => [...s]);
    attach(d, singlePart('chuteR'), { kind: 'side', parent: d.parts[0].id, y: 0, angle: 0, count: 2 });
    expect(d.stages[0].slice(0, order[0].length)).toEqual(order[0]);
    expect(d.stages.flat()).toHaveLength(order.flat().length + 2);
    autoStage(d);
    expect(d.stages[0]).not.toEqual(order[0]);
  });

  test('stage breakdown adds up to the whole rocket, and stages can be rearranged', () => {
    const d = cinderLander();
    const rows = stageParts(liteParts(d.parts), d.stages);
    expect(rows.flat().sort((a, b) => a - b)).toEqual(d.parts.map((p) => p.id).sort((a, b) => a - b));
    // First the heavy booster goes, last of all the pod comes home.
    expect(rows[0].map((id) => d.parts.find((p) => p.id === id)!.type)).toContain('kiln');
    expect(rows[rows.length - 1].map((id) => d.parts.find((p) => p.id === id)!.type)).toContain('pod');
    const chute = d.parts.find((p) => p.type === 'chute')!.id;
    const n = d.stages.length;
    moveToStage(d, [chute], 0, true);
    expect(d.stages[0]).toEqual([chute]);
    expect(d.stages).toHaveLength(n);
    shiftStage(d, 0, 1);
    expect(d.stages[1]).toEqual([chute]);
    moveToStage(d, [chute], 0);
    expect(d.stages).toHaveLength(n - 1);
    expect(d.stages[0]).toContain(chute);
    expect(d.custom).toBe(true);
  });

  test('damaged saves are rejected instead of crashing', () => {
    const good = JSON.parse(JSON.stringify(orbital()));
    expect(parseDesign(good)!.parts).toHaveLength(good.parts.length);
    for (const bad of [null, 5, 'x', {}, { parts: [], stages: 3 }, { ...good, parts: [{ id: 1 }] }, { ...good, parts: [{ ...good.parts[0], type: 'constructor' }] },
      { ...good, parts: good.parts.map((p: { pos: unknown }) => ({ ...p, pos: { x: 'NaN' } })) }]) {
      expect(parseDesign(bad)).toBeNull();
    }
  });
});
