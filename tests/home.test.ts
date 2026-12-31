/** The way home: the forecast of where a ship comes down, and the autopilot that uses it. */
import { expect, test } from 'vitest';
import { autoBlock } from '../src/core/auto';
import { BODIES, toFixed } from '../src/core/bodies';
import { fromHangar, landingSpot } from '../src/core/fall';
import { placeInOrbit, shipFrom, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { STOCK } from '../src/core/stock';
import { Builder } from '../src/core/stock';
import { capsuleDesign } from '../src/core/practice';
import { predict } from '../src/core/trajectory';
import { dockFaces, dockLinks, joinVessels } from '../src/core/vessel';
import { angleBetween, len, norm, scale } from '../src/core/vec';

function home(s: Sim, look?: () => void): string {
  expect(s.startAuto('home')).toBeNull();
  let said = '';
  const end = s.time + 200_000;
  while (s.auto && !s.over && s.time < end) {
    if (!s.warp && !s.warpBlock()) s.setWarp(5);
    s.tick(DT);
    look?.();
    for (const e of s.events.splice(0)) if (e.kind === 'note') said = e.text;
  }
  return said;
}
const inOrbit = (id: string, alt: number, angle: number, tilt: number): Sim => {
  const s = simFor(placeInOrbit(shipFrom(STOCK.find((k) => k.id === id)!.make()), 'tessel', alt, angle, tilt));
  // What has done its work on the way up.
  if (id === 'supper') for (let i = 0; i < 3; i++) s.stage();
  return s;
};
const CASES = ['orbital', 'lander', 'handyman', 'farewell', 'supper'].flatMap((id) => [[id, 80_000, 0, 0], [id, 250_000, 2, 0.5], [id, 900_000, 4, 1.2], [id, 2_500_000, 1, 0.1]] as const);

test.each(CASES)('%s comes home from %i m by itself, where the forecast said', (id, alt, angle, tilt) => {
  const s = inOrbit(id, alt, angle, tilt);
  let spot: ReturnType<typeof landingSpot> = null;
  const said = home(s, () => { if (!spot && s.auto?.step === 'fall') spot = landingSpot(s.ship, predict(s.state(), 'tessel', s.time, [], 2)); });
  expect(said).toMatch(/^Home again/);
  expect(s.over).toBeNull();
  expect(s.log.home).toBe(true);
  expect(s.log.maxG).toBeLessThan(9);
  const at = norm(toFixed(BODIES.tessel, s.ship.pos, s.time));
  expect(angleBetween(spot!.at, at) * 500_000).toBeLessThan(4000);
  expect(fromHangar(at)).toBeLessThan(alt > 1e6 ? 300_000 : 80_000);
}, 30_000);

test('a round orbit over the hangar ends beside the hangar', () => {
  for (const angle of [0, 1, 2, 3, 4, 5]) {
    const s = inOrbit('orbital', 80_000, angle, 0);
    home(s);
    expect(fromHangar(norm(toFixed(BODIES.tessel, s.ship.pos, s.time)))).toBeLessThan(8000);
  }
}, 30_000);

test('it refuses what would end badly, and says why', () => {
  expect(autoBlock(inOrbit('crossroads', 80_000, 0, 0), 'home')).toMatch(/parachute/);
  expect(autoBlock(inOrbit('suborbital', 250_000, 0, 0), 'home')).toMatch(/heat shield/);
  expect(autoBlock(inOrbit('suborbital', 80_000, 0, 0), 'home')).toBeNull();
  expect(autoBlock(Sim.launch(STOCK[1].make()), 'home')).toMatch(/ground/);
});

test('a saved flight carries on with the way home', () => {
  const s = inOrbit('orbital', 80_000, 0, 0);
  s.startAuto('home');
  for (const step of ['lower', 'fall']) {
    let t: Sim = s;
    while (t.auto && t.auto.step !== step) { if (!t.warp && !t.warpBlock()) t.setWarp(4); t.tick(DT); }
    t = Sim.restore(JSON.parse(JSON.stringify(s.snapshot())));
    expect(t.auto?.step).toBe(step);
    while (t.auto && !t.over) { if (!t.warp && !t.warpBlock()) t.setWarp(4); t.tick(DT); }
    expect(t.log.home).toBe(true);
  }
}, 30_000);

test('an orbit above the air has no landing spot', () => {
  const s = inOrbit('orbital', 80_000, 0, 0);
  expect(landingSpot(s.ship, predict(s.state(), 'tessel', s.time, [], 2))).toBeNull();
});

// ---- ways it used to go wrong

/** At its high point on a path between two heights, with a design of its own. */
const stretched = (s: Sim, low: number): Sim => {
  const T = BODIES.tessel;
  const r = len(s.ship.pos);
  const v = Math.sqrt(T.mu * (2 / r - 2 / (r + T.radius + low)));
  s.ship.vel = scale(norm(s.ship.vel), v);
  s.tick(DT);
  return s;
};
const crewSafe = (s: Sim, what: string): void => { expect(s.over, what).toBeNull(); expect(s.log.home, what).toBe(true); };

test('a moon in the way never costs the engine', () => {
  let met = 0;
  for (let k = 0; k < 24; k++) {
    const s = stretched(inOrbit('orbital', 9_000_000 + (k % 4) * 3_800_000, (k * Math.PI) / 12, 0), 25_000);
    const n = s.ship.parts.length;
    const said = home(s);
    if (!/way/.test(said)) { crewSafe(s, `${k}`); continue; }
    met++;
    expect(s.ship.parts.length).toBe(n);
    expect(s.over).toBeNull();
  }
  expect(met).toBeGreaterThan(0);
}, 60_000);

test('a low point just inside the air is dealt with before the air is', () => {
  for (const [high, low] of [[90_000, 46_000], [300_000, 46_000], [2_000_000, 46_000], [2_900_000, 58_000], [120_000, 55_000]]) for (const angle of [0, 2, 4]) {
    const s = stretched(inOrbit('orbital', high, angle, 0), low);
    home(s);
    crewSafe(s, `${high} ${low} ${angle}`);
  }
}, 60_000);

test('parachutes on no stage list open all the same', () => {
  const s = inOrbit('orbital', 80_000, 0, 0);
  while (s.ship.parts.some((p) => p.type === 'decS' || p.type === 'decM')) s.stage();
  for (const p of s.ship.parts) if (p.chute) p.chute = 'stowed';
  s.ship.stages = [];
  stretched(s, 30_000);
  home(s);
  crewSafe(s, 'no list');
}, 30_000);

test('an odd stage list keeps the heat shield on', () => {
  for (const order of ['one', 'late', 'shield']) {
    const s = simFor(placeInOrbit(shipFrom(capsuleDesign()), 'tessel', 80_000));
    const id = (type: string): number => s.ship.parts.find((p) => p.type === type)!.id;
    s.ship.stages = order === 'one' ? [[id('halo')], [id('decS'), id('chute')]] : order === 'late' ? [[id('halo')], [], [id('decS')], [], [id('chute')]] : [[id('halo'), id('decS')], [id('chute')]];
    s.ship.parts.find((p) => p.type === 'halo')!.lit = order === 'shield';
    home(s);
    crewSafe(s, order);
    expect(s.ship.parts.map((p) => p.type).sort(), order).toEqual(['chute', 'pod', 'shieldS']);
  }
}, 30_000);

test('it refuses a shield on the nose, a bare ship going the wrong way round and solid motors', () => {
  const b = new Builder('Hat', 'pod');
  b.over(b.over(b.root, 'shieldS'), 'chute');
  const hat = shipFrom(b.d);
  expect(autoBlock(simFor(placeInOrbit(hat, 'tessel', 250_000)), 'home')).toMatch(/heat shield under/);
  expect(autoBlock(inOrbit('suborbital', 80_000, 0, Math.PI), 'home')).toMatch(/against/);
  const c = new Builder('Kick', 'pod');
  c.over(c.root, 'chute');
  c.under(c.under(c.under(c.root, 'shieldS'), 'decS'), 'srbS');
  expect(autoBlock(simFor(placeInOrbit(shipFrom(c.d), 'tessel', 250_000)), 'home')).toMatch(/solid/);
  // An empty pod that is steered by a probe core further down, which would be dropped.
  const d = new Builder('Ghost', 'pod');
  d.over(d.root, 'chute');
  d.under(d.under(d.under(d.under(d.under(d.root, 'shieldS'), 'decS'), 'probe'), 'tankS1'), 'halo');
  const ghost = shipFrom(d.d);
  for (const p of ghost.parts) if (p.type === 'pod') p.crew = [];
  expect(autoBlock(simFor(placeInOrbit(ghost, 'tessel', 80_000)), 'home')).toMatch(/steers/);
});

test('ships that part again keep their own stage lists, and both come home', () => {
  const s = inOrbit('handyman', 80_000, 0, 0);
  const o = placeInOrbit(shipFrom(STOCK.find((k) => k.id === 'handyman')!.make()), 'tessel', 80_000, 0.01);
  const rows = [s.ship, o].map((v) => v.stages.filter((r) => r.length).map((r) => r.length));
  const all = [s.ship, o].map((v) => v.parts.length);
  o.name = 'Other';
  const [fa] = dockFaces(s.ship);
  const [fb] = dockFaces(o);
  joinVessels(s.ship, fa, o, fb, s.nextId);
  const other = s.undock(dockLinks(s.ship)[0].child)!;
  expect([s.ship.parts.length, other.parts.length].sort()).toEqual(all.sort());
  for (const v of [s.ship, other]) expect(v.stages.filter((r) => r.length).map((r) => r.length)).toEqual(rows[0]);
});
