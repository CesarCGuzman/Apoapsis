import { expect, test } from 'vitest';
import { BODIES, BodyId } from '../src/core/bodies';
import { autoBlock } from '../src/core/auto';
import { orbitGoal } from '../src/core/pilot';
import { DRILLS } from '../src/core/practice';
import { PART } from '../src/core/parts';
import { placeInOrbit, shipFrom, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { Builder, STOCK, cinderLander, farewell, helping, skitterbug, suborbital, supper } from '../src/core/stock';
import { brewBlock, brewWarp } from '../src/core/ground';
import { dot, norm, qrot, scale, v3 } from '../src/core/vec';

/** Start a job and keep the clock running until the pilot lets go. Returns its last words. */
function fly(s: Sim, mode: 'orbit' | 'land', rush = true): string {
  expect(s.startAuto(mode)).toBeNull();
  let said = '';
  const end = s.time + 60_000;
  while (s.auto && !s.over && s.time < end) {
    if (rush && !s.warp && !s.warpBlock()) s.setWarp(5);
    s.tick(DT);
    for (const e of s.events.splice(0)) if (e.kind === 'note') said = e.text;
  }
  s.warp = 0;
  return said;
}

test('the autopilot takes every ready-made orbital rocket from the pad to orbit', () => {
  for (const k of STOCK.filter((x) => x.id !== 'suborbital')) {
    const s = Sim.launch(k.make());
    const gear = (): number => s.ship.parts.filter((p) => PART[p.type].dock || PART[p.type].brew).length;
    const had = gear();
    const said = fly(s, 'orbit');
    expect(said, k.id).toMatch(/^In orbit around Tessel/);
    // Docking ports and soup pots are what some of them are for, so they may not burn off on the climb.
    expect(gear(), k.id).toBe(had);
    expect(s.orbit().el.rp - BODIES.tessel.radius, k.id).toBeGreaterThan(65_000);
    expect(s.orbit().el.ra - BODIES.tessel.radius, k.id).toBeLessThan(orbitGoal(BODIES.tessel) + 15_000);
    expect(s.ship.parts.some((p) => p.chute === 'open' || p.chute === 'armed'), k.id).toBe(false);
  }
}, 60_000);

const lander = (make: () => ReturnType<typeof cinderLander>, id: BodyId, alt: number, angle: number, drop: number): Sim => {
  const s = simFor(placeInOrbit(shipFrom(make()), id, alt, angle));
  for (let i = 0; i < drop; i++) { s.stage(); for (let k = 0; k < 50; k++) s.tick(DT); }
  s.events.length = 0;
  return s;
};

const dropped = (make: () => ReturnType<typeof cinderLander>): number => (make === supper ? 3 : 2);
/** Down to the ground, still in one piece, and back up again. */
function there(s: Sim, id: BodyId, what: string): void {
  expect(fly(s, 'land'), what).toMatch(new RegExp(`^Down on ${BODIES[id].name}`));
  expect(s.over, what).toBeNull();
  expect(s.log.landed[id], what).toBe(true);
  expect(dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos)), what).toBeGreaterThan(0.9);
  expect(fly(s, 'orbit'), what).toMatch(/^In orbit/);
}

test.each([['cinder', cinderLander, 40_000, 0.3], ['cinder', cinderLander, 12_000, 2.4], ['cinder', skitterbug, 25_000, 4.4], ['cinder', supper, 30_000, 0.8], ['wisp', cinderLander, 20_000, 2.4], ['wisp', farewell, 15_000, 4.4], ['wisp', helping, 15_000, 1.4], ['cinder', helping, 20_000, 3.1], ['crumb', cinderLander, 6000, 0.3], ['crumb', farewell, 9000, 4.4],
  ['fen', farewell, 60_000, 1.2], ['fen', supper, 55_000, 4.4], ['marl', farewell, 60_000, 2.4], ['marl', supper, 80_000, 0.3]] as const)('the autopilot lands on %s and flies back up (%#)', (id, make, alt, angle) => {
  there(lander(make, id, alt, angle, dropped(make)), id, `${id} ${make.name}`);
}, 60_000);

test('it lands from leaning, backward and stretched orbits too', () => {
  for (const [tilt, stretch] of [[0.6, 1], [Math.PI, 1], [1.5, 1.06], [0, 1.09], [2.4, 0.97]]) {
    const s = simFor(placeInOrbit(shipFrom(cinderLander()), 'cinder', 30_000, 1, tilt));
    s.ship.vel = scale(s.ship.vel, stretch);
    s.stage(); s.stage();
    there(s, 'cinder', `tilt ${tilt}, stretch ${stretch}`);
  }
}, 60_000);

test.each(['cinder', 'wisp', 'crumb'] as const)('it lands from a path that runs deep into %s', (id) => {
  for (const alt of [12_000, 30_000]) for (const keep of [0.95, 0.9, 0.8, 0.6, 0.3]) {
    const s = lander(cinderLander, id, alt, 1, 2);
    s.ship.vel = scale(s.ship.vel, keep);
    s.tick(DT);
    if (autoBlock(s, 'land')) continue;
    expect(fly(s, 'land'), `${alt} ${keep}`).toMatch(/^Down on/);
    expect(s.over, `${alt} ${keep}`).toBeNull();
  }
}, 60_000);

test('taking over in the middle of a climb and landing again is survivable', () => {
  for (const id of ['cinder', 'wisp'] as const) for (const part of [0.3, 0.6, 0.9]) {
    const s = lander(cinderLander, id, 20_000, 2.4, 2);
    fly(s, 'land');
    s.startAuto('orbit');
    const v = Math.sqrt(BODIES[id].mu / BODIES[id].radius) * part;
    while (s.auto && Math.hypot(s.ship.vel.x, s.ship.vel.y, s.ship.vel.z) < v) s.tick(DT);
    s.stopAuto();
    while (autoBlock(s, 'land') && !s.ship.rest && dot(s.ship.pos, s.ship.vel) > 0) s.tick(DT);
    if (autoBlock(s, 'land')) continue;
    expect(fly(s, 'land'), `${id} ${part}`).toMatch(/^Down on/);
    expect(s.over, `${id} ${part}`).toBeNull();
  }
}, 60_000);

test('a solid motor may finish the climb', () => {
  const b = new Builder('Popper', 'pod');
  b.under(b.under(b.root, 'decS'), 'srbS');
  for (const keep of [0.35, 0.5, 0.7, 0.9]) {
    const s = simFor(placeInOrbit(shipFrom(b.d), 'tessel', 80_000, 1));
    s.ship.vel = scale(s.ship.vel, keep);
    s.tick(DT);
    expect(fly(s, 'orbit'), String(keep)).toMatch(/^In orbit/);
  }
});

test('a burn planned during the climb is not thrown away', () => {
  const s = Sim.launch(STOCK.find((x) => x.id !== 'suborbital')!.make());
  s.startAuto('orbit');
  while (s.altitude < 5000) s.tick(DT);
  const mine = { t: s.time + 5000, pro: 100, nrm: 0, rad: 0, rem: null, total: 0 };
  s.nodes = [mine];
  while (s.auto) s.tick(DT);
  expect(s.nodes).toEqual([mine]);
}, 60_000);

test('the practice landings can be left to the autopilot', () => {
  for (const id of ['cinder', 'wisp', 'crumb', 'fen']) {
    const d = DRILLS.find((x) => x.id === id)!;
    const s = d.make();
    expect(fly(s, 'land'), id).toMatch(/^Down on/);
    expect(s.over, id).toBeNull();
    expect(d.won(s), id).toBe(true);
  }
}, 60_000);

test('a saved flight carries on with the climb', () => {
  const s = Sim.launch(cinderLander());
  s.startAuto('orbit');
  for (let i = 0; i < 4000; i++) s.tick(DT);
  const back = Sim.restore(JSON.parse(JSON.stringify(s.snapshot())));
  expect(back.auto?.mode).toBe('orbit');
  while (back.auto && !back.over) back.tick(DT);
  expect(back.orbit().el.rp - BODIES.tessel.radius).toBeGreaterThan(65_000);
});

test('the autopilot says why it cannot start', () => {
  const pad = Sim.launch(suborbital());
  expect(autoBlock(pad, 'land')).toMatch(/Come home/);
  expect(autoBlock(lander(cinderLander, 'cinder', 200_000, 0, 2), 'land')).toMatch(/lower than 150 km/);
  expect(autoBlock(lander(cinderLander, 'cinder', 20_000, 0, 2), 'orbit')).toBe('Already in orbit');
});

test('Second Helping lands, fills its tanks and goes on, again and again', () => {
  const s = lander(helping, 'wisp', 15_000, 0.7, 2);
  for (let i = 0; i < 3; i++) {
    expect(fly(s, 'land')).toMatch(/^Down on Wisp/);
    expect(s.setWarp(brewWarp(s))).toBeNull();
    for (let k = 0; k < 40 / DT && s.warp; k++) s.tick(DT);
    expect(brewBlock(s)).toBe('The tanks are full');
    expect(fly(s, 'orbit')).toMatch(/^In orbit/);
  }
}, 60_000);

test('parachutes that open late, or over the wall of a canyon, still end in a safe landing', () => {
  const cases: [() => ReturnType<typeof supper>, number, number, number, number][] = [
    // A canyon rim that rises to meet a ship whose parachutes have only just filled.
    [supper, 3, 115200.76401541798, 2.717675052582135, 0.08076843194699307],
    // Walls of 40 to 60 degrees, where it used to slide with the engine on until the tanks were dry.
    [farewell, 2, 114737.18199902252, 5.019608827968877, 0.15863055226329273],
    [farewell, 2, 122311.53611911096, 1.7934984454854852, 0.945619805504391],
    [farewell, 2, 150294.6921182798, 1.7053837861052639, 0.002697987809170963],
  ];
  for (const [make, drop, alt, angle, tilt] of cases) {
    const s = simFor(placeInOrbit(shipFrom(make()), 'marl', alt, angle, tilt));
    s.time = 0;
    for (let i = 0; i < drop; i++) { s.stage(); for (let k = 0; k < 50; k++) s.tick(DT); }
    s.events.length = 0;
    const lost: string[] = [];
    const tick = s.tick.bind(s);
    s.tick = (dt) => { tick(dt); for (const e of s.events) if (e.kind === 'explode' && e.own !== false) lost.push(e.part); };
    expect(fly(s, 'land'), `${alt}`).toMatch(/^Down on Marl/);
    expect(lost, `${alt}`).toEqual([]);
  }
}, 60_000);

test('without parachutes the autopilot comes down tail first, and knows that thick air weakens an engine', () => {
  const cases: [() => ReturnType<typeof supper>, BodyId, number, number, number][] = [
    // Turned sideways to the wind these could not get round again in time.
    [helping, 'marl', 147176.65983301017, 0.346531436269419, 2.6191730464432266],
    [helping, 'fen', 97500.56789799852, 0.3981936860076123, 1.4212644651165531],
    // A vacuum engine that gives far less at the bottom of Fen's air.
    [cinderLander, 'fen', 52224.89618646952, 2.5893724853682207, 0.2642874487975088],
    [cinderLander, 'fen', 64311.90739841079, 0.47842016374618757, 0.08725235303270275],
  ];
  for (const [make, id, alt, angle, tilt] of cases) {
    const s = simFor(placeInOrbit(shipFrom(make()), id, alt, angle, tilt));
    s.time = 0;
    for (let i = 0; i < 2; i++) { s.stage(); for (let k = 0; k < 50; k++) s.tick(DT); }
    s.events.length = 0;
    const lost: string[] = [];
    const tick = s.tick.bind(s);
    s.tick = (dt) => { tick(dt); for (const e of s.events) if (e.kind === 'explode' && e.own !== false) lost.push(e.part); };
    expect(fly(s, 'land'), `${id} ${alt}`).toMatch(/^Down on/);
    expect(lost, `${id} ${alt}`).toEqual([]);
  }
}, 60_000);

test('Long Goodbye lands on Marl under its parachutes, so there is propellant left for the way home', () => {
  const s = lander(farewell, 'marl', 90_000, 1, 2);
  const fuel = (): number => s.ship.parts.reduce((n, p) => n + p.fuel, 0);
  expect(fly(s, 'land')).toMatch(/^Down on Marl/);
  expect(fuel()).toBeGreaterThan(2000);
  expect(fly(s, 'orbit')).toMatch(/^In orbit around Marl/);
  // It used to arrive with about 50. Going home from here takes about 310.
  expect(fuel()).toBeGreaterThan(400);
}, 60_000);

test('on the high ground of Marl the air is too thin for parachutes, so the engine does not wait for them', () => {
  for (const [make, n, alt, ang, tilt, odd] of [[farewell, 2, 84767.66846056256, 6.028474691709725, 0.41887489953957263, 'odd.marl.door'], [supper, 3, 57866.76892472672, 0.1969257507831444, 0.33606478093940056, null]] as const) {
    const s = simFor(placeInOrbit(shipFrom(make()), 'marl', alt, ang, tilt));
    s.time = 0;
    for (let i = 0; i < n; i++) { s.stage(); for (let q = 0; q < 50; q++) s.tick(DT); }
    s.events.length = 0;
    let broken = 0;
    s.odd = odd;
    s.startAuto('land');
    for (const end = s.time + 20_000; s.auto && !s.over && s.time < end;) { if (!s.warp && !s.warpBlock()) s.setWarp(5); s.tick(DT); broken += s.events.splice(0).filter((e) => e.kind === 'explode').length; }
    expect(s.over).toBeNull();
    expect(s.ship.rest).toBeTruthy();
    expect(broken).toBe(0);
  }
});
