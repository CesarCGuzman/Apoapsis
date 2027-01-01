import { expect, test } from 'vitest';
import { BODIES, BodyId, bodyState, toFixed } from '../src/core/bodies';
import { Landing, lookAhead } from '../src/core/fall';
import { placeInOrbit, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { STOCK } from '../src/core/stock';
import { add, angleBetween, len, norm, scale, v3 } from '../src/core/vec';
import { vesselFromDesign } from '../src/core/vessel';

/** A Sunday Roast on its upper engine, high up, with a given speed over the ground and climb. */
function roast(alt: number, along: number, climb: number, body: BodyId = 'tessel'): Sim {
  const v = vesselFromDesign(STOCK.find((x) => x.id === 'supper')!.make());
  const s = simFor(v);
  placeInOrbit(v, body, alt, 0);
  const up = norm(s.ship.pos);
  s.ship.vel = add(scale(norm(s.ship.vel), along), scale(up, climb));
  for (let i = 0; i < 4 && !s.ship.parts.some((p) => p.type === 'cauldron' && p.lit); i++) s.stage();
  s.debris = [];
  return s;
}
const burn = (s: Sim, after: number, pro: number): void => { s.nodes = [{ t: s.time + after, pro, nrm: 0, rad: 0, rem: null, total: 0 }]; };
/** Fly on until the ship is down, looking at the forecast at the given moments. Errors in km. */
function fly(s: Sim, looks: number[]): { spot: Landing; miss: number }[] {
  const b = s.body;
  const t0 = s.time;
  const seen: Landing[] = [];
  while (!s.over && !s.ship.rest && s.time - t0 < 4000) {
    if (seen.length < looks.length && s.time - t0 >= looks[seen.length]) {
      const { spot } = lookAhead(s);
      expect(spot, `forecast ${looks[seen.length]} s in`).not.toBeNull();
      seen.push(spot!);
    }
    s.tick(DT);
  }
  const at = norm(toFixed(b, s.ship.pos, s.time));
  return seen.map((spot) => ({ spot, miss: (angleBetween(spot.at, at) * b.radius) / 1000 }));
}

test('a burn that starts too late is seen to end on the ground, before and while it runs', () => {
  const s = roast(89_000, 807, -327);
  burn(s, 60, 1305);
  const before = lookAhead(s);
  expect(before.spot?.when).toBe('late');
  // Nothing is drawn beyond the ground, but the burn itself can still be picked and changed.
  expect(before.patches.at(-1)?.end).toBe('maneuver');
  s.startAuto('node');
  const seen = fly(s, [40, 60, 100, 120]);
  expect(seen.map((q) => q.spot.when)).toEqual(['late', 'late', 'late', 'late']);
  for (const q of seen) expect(q.miss).toBeLessThan(15);
  expect(s.over).toBeTruthy();
}, 60_000);

test('a planned burn that has the time is followed to where the ship comes down', () => {
  const s = roast(89_000, 1500, 300);
  burn(s, 250, 700);
  expect(lookAhead(s).spot?.when).toBe('burn');
  s.startAuto('node');
  for (const q of fly(s, [0, 150, 230])) expect(q.miss).toBeLessThan(25);
}, 60_000);

test('in the air it counts the whole ship, not only the part with the parachutes', () => {
  const seen = fly(roast(89_000, 871, -327), [100, 120, 140]);
  for (const q of seen) { expect(q.spot.when).toBe('now'); expect(q.miss).toBeLessThan(2); }
}, 60_000);

test('without air it finds the slope the ship really hits, on a world that turns', () => {
  const s = roast(30_000, 250, 0, 'cinder');
  const [q] = fly(s, [0]);
  expect(q.spot.body.id).toBe('cinder');
  expect(q.miss).toBeLessThan(0.5);
}, 60_000);

test('the drawn way ends at the marker, and a safe orbit has none', () => {
  const { spot } = lookAhead(roast(89_000, 1500, 0));
  const end = norm(toFixed(BODIES.tessel, spot!.way.pts.at(-1)!, spot!.way.t.at(-1)!));
  expect(angleBetween(end, spot!.at) * 500_000).toBeLessThan(1);
  for (let i = 1; i < spot!.way.t.length; i++) expect(spot!.way.t[i]).toBeGreaterThanOrEqual(spot!.way.t[i - 1]);
  const up = roast(89_000, 2150, 0);
  expect(lookAhead(up).spot).toBeNull();
  // A burn that has room goes on as an orbit.
  burn(up, 600, 200);
  expect(lookAhead(up).spot).toBeNull();
  expect(lookAhead(up).patches).toHaveLength(2);
});

test('a small burn in front of the late one does not hide the ground', () => {
  const s = roast(89_000, 807, -327);
  s.nodes = [3, 60].map((after, i) => ({ t: s.time + after, pro: i ? 1305 : 0.5, nrm: 0, rad: 0, rem: null, total: 0 }));
  const { spot, patches } = lookAhead(s);
  expect(spot?.when).toBe('late');
  expect(patches).toHaveLength(2);
});

test('a burn the tanks cannot finish is followed to the ground', () => {
  const s = roast(90_000, 1700, 150);
  for (const p of s.ship.parts) p.fuel *= 0.03;
  burn(s, 100, 600);
  s.ship.stages = [];
  expect(lookAhead(s).spot?.when).toBe('burn');
  s.startAuto('node');
  for (const q of fly(s, [0, 60])) expect(q.miss).toBeLessThan(40);
}, 60_000);

test('a burn begun early by hand counts from the moment the engine is lit', () => {
  const s = roast(89_000, 1500, 300);
  burn(s, 90, 400);
  s.ctl.hold = 'maneuver';
  const begin = s.nodeStart(s.nodes[0]) - 35;
  while (s.time < begin) s.tick(DT);
  s.ctl.throttle = 1;
  const seen: Landing[] = [];
  const t0 = s.time;
  while (len(s.nodes[0]?.rem ?? s.ship.vel) > 1 && s.nodes.length) {
    s.tick(DT);
    // The engine is eased off, so that nearly nothing is left over.
    if (len(s.nodes[0]?.rem ?? s.ship.vel) < 20) s.ctl.throttle = 0.1;
    if (s.time - t0 > 2 + seen.length * 8) seen.push(lookAhead(s).spot!);
  }
  s.ctl.throttle = 0;
  s.nodes = [];
  const real = lookAhead(s).spot!;
  expect(seen.length).toBeGreaterThan(2);
  for (const q of seen) expect((angleBetween(q.at, real.at) * 500)).toBeLessThan(8);
}, 60_000);

test('a hop that starts between the hills is followed up and down again', () => {
  for (const [body, alt, climb] of [['cinder', 1560, 80], ['wisp', 900, 30], ['crumb', 1500, 20]] as const) {
    const s = roast(alt, 40, climb, body);
    const [q] = fly(s, [0]);
    // On Crumb a ship bounces and rolls for a minute and a half after it first touches.
    expect(q.miss, body).toBeLessThan(body === 'crumb' ? 20 : 1);
  }
}, 60_000);

test('a burn at another world is cut short there', () => {
  const s = roast(600_000, 1000, 0);
  const b = BODIES.cinder;
  // Straight at Cinder from outside its reach, with a burn just before the ground.
  const c = bodyState(b, s.time);
  s.ship.pos = add(c.r, v3(b.soi * 1.05, 0, 0));
  s.ship.vel = add(c.v, v3(-600, 4, 0));
  const hit = lookAhead(s).spot!;
  expect(hit.body.id).toBe('cinder');
  s.nodes = [{ t: hit.t - 10, pro: 2000, nrm: 0, rad: 0, rem: null, total: 0 }];
  const { spot, after, patches } = lookAhead(s);
  expect(spot).toMatchObject({ when: 'late', leg: -1 });
  expect(patches[after].body).toBe('cinder');
});

test('it is quick enough to be worked out for every picture', () => {
  for (const [body, alt, along] of [['cinder', 2400, 0], ['wisp', 1100, 0], ['tessel', 89_000, 1500]] as const) {
    const s = roast(alt, 1, 0, body);
    s.ship.vel = scale(norm(s.ship.vel), along || Math.sqrt(s.body.mu / (s.body.radius + alt)));
    // The best of many: the average would also count whatever else the computer is doing.
    let best = Infinity;
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      lookAhead(s);
      best = Math.min(best, performance.now() - t);
    }
    expect(best).toBeLessThan(20);
  }
});
