/** The crew list: records, ranks and choosing who flies. */
import { expect, test } from 'vitest';
import { NAMES, canSteer, crewList, elsewhere, freeSeats, seat, seating, sendHome, taken, untwin } from '../src/core/crew';
import { newCareer } from '../src/core/career';
import { look, newTally } from '../src/core/feats';
import { ABOUT, RANKS, Roster, bumped, cameHome, flown, inOrder, parseRoster, points, rankOf, serviceOf, steppedOut, stoodOn, topRank, wentUp } from '../src/core/roster';
import { levelNear, placeInOrbit, setDown, shipFrom, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { Builder, STOCK } from '../src/core/stock';
import { addS, norm, v3 } from '../src/core/vec';
import { record } from '../src/ui/bolts';

const stock = (id: string) => STOCK.find((k) => k.id === id)!.make();

test('everybody has a line of their own', () => {
  expect(Object.keys(ABOUT).sort()).toEqual([...NAMES].sort());
  expect(new Set(Object.values(ABOUT)).size).toBe(NAMES.length);
});

test('a career goes up the ranks', () => {
  const r: Roster = {};
  const s = simFor(setDown(shipFrom(stock('lander')), 'cinder', levelNear('cinder', v3(1, 0.1, 0.2))));
  s.ship.parts.find((p) => p.type === 'pod')!.crew = ['Mabel'];
  s.ship.rest = { up: v3(1, 0, 0) } as never;
  expect(rankOf(serviceOf(r, 'Mabel'))).toBe(0);
  wentUp(r, s);
  expect(RANKS[rankOf(r.Mabel)].name).toBe('Finger-tight');
  expect(stoodOn(r, s)).toBe(true);
  expect(stoodOn(r, s)).toBe(false);
  steppedOut(r, 'Mabel');
  bumped(r, ['Mabel']);
  cameHome(r, s);
  expect(r.Mabel).toEqual({ trips: 1, home: 1, bumps: 1, walks: 1, worlds: ['cinder'] });
  expect(points(r.Mabel)).toBe(7);
  expect(topRank(r)).toBe(2);
  expect(inOrder(r)[0]).toBe('Mabel');
  expect(flown(r)).toBe(1);
  expect(parseRoster(JSON.parse(JSON.stringify(r)))).toEqual(r);
  expect(parseRoster({ Mabel: { trips: -3, worlds: ['moon', 'fen', 'tessel'] }, Nobody: { trips: 3 } })).toEqual({ Mabel: { trips: 0, home: 0, bumps: 0, walks: 0, worlds: ['fen'] } });
});

test('guests without a record, and probes, are left alone', () => {
  const r: Roster = {};
  const s = simFor(placeInOrbit(shipFrom(stock('orbital')), 'tessel', 80_000));
  s.ship.parts.find((p) => p.type === 'pod')!.crew = ['Nib 2'];
  expect([wentUp(r, s), steppedOut(r, 'Nib 2'), bumped(r, ['Nib 2'])]).toEqual([false, false, false]);
  expect(r).toEqual({});
});

test('on the pad anybody at home can take a seat, and nobody can be in two places', () => {
  const s = Sim.launch(stock('orbital'));
  const pod = s.ship.parts.find((p) => p.type === 'pod')!;
  const [first] = crewList(s.ship.parts);
  const other = NAMES.find((n) => !taken(s).includes(n))!;
  expect(seat(s, pod.id, first, first)).toBe(false);
  expect(seat(s, pod.id, other)).toBe(false);
  expect(seat(s, pod.id, other, first)).toBe(true);
  expect(crewList(s.ship.parts)).toEqual([other]);
  sendHome(s, other);
  expect(seat(s, pod.id, first)).toBe(true);
  s.launched = 0;
  expect(seat(s, pod.id, other, first)).toBe(false);
});

test('two badges for looking after the crew', () => {
  const t = newTally();
  t.hands = NAMES.length;
  t.rank = RANKS.length - 1;
  expect(look(t, null, newCareer(), {}, 0).map((b) => b.id)).toEqual(expect.arrayContaining(['everybody', 'torque']));
});

test('flying it again seats the same people, and empty seats stay empty', () => {
  const s = Sim.launch(stock('lander'));
  const pod = s.ship.parts.find((p) => p.crew?.length)!;
  expect(seat(s, pod.id, 'Mabel', pod.crew![0])).toBe(true);
  const again = Sim.launch({ ...stock('lander'), crew: seating(s.ship.parts) });
  expect(crewList(again.ship.parts)).toEqual(crewList(s.ship.parts));
  const none = Sim.launch({ ...stock('lander'), crew: Object.fromEntries(s.ship.parts.map((p) => [p.id, []])) });
  expect(none.ship.parts.some(canSteer)).toBe(true);
});

test('nobody is in two ships at once', () => {
  const a = simFor(shipFrom(stock('lander'))).ship;
  const b = simFor(shipFrom(stock('lander'))).ship;
  for (const v of [a, b]) v.parts.find((p) => p.type === 'pod')!.crew = ['Nib'];
  untwin([b], [a]);
  expect(crewList(b.parts)).toContain('Nib');
  expect(crewList(a.parts)).not.toContain('Nib');
  expect(crewList(a.parts)).toHaveLength(1);
  // An old save may still name somebody twice. It counts once.
  const s = simFor(a);
  a.parts.find((p) => p.type === 'pod')!.crew = ['Dot', 'Dot'];
  const r: Roster = {};
  cameHome(r, s);
  expect(r.Dot.home).toBe(1);
  expect(record(r, 'Dot')).toBe('home once');
});

test('a seat kept free stays the only one, and whoever waits to be fetched cannot be hired', () => {
  const d = new Builder('Taxi', 'cabin').d;
  let s = Sim.launch(d, undefined, ['Nib']);
  freeSeats(s.ship.parts, 1);
  for (let i = 0; i < 3; i++) {
    s = Sim.launch({ ...d, crew: seating(s.ship.parts) }, undefined, ['Nib']);
    freeSeats(s.ship.parts, 1);
    expect(crewList(s.ship.parts)).toHaveLength(2);
  }
  expect(crewList(s.ship.parts)).not.toContain('Nib');
  expect(seat(s, s.ship.parts[0].id, 'Nib')).toBe(false);
  expect(Sim.launch({ ...d, crew: { [s.ship.parts[0].id]: ['Nib', 'Dot'] } }, undefined, ['Nib']).ship.parts[0].crew).toEqual(['Dot']);
});

test('a crewed piece on its way down is not lost, and time does not run ahead of it', () => {
  const s = simFor(setDown(shipFrom(stock('lander')), 'tessel', levelNear('tessel', v3(1, 0.1, 0.2))));
  s.launched = 0;
  for (let i = 0; i < 3000 && !s.ship.rest; i++) s.tick(DT);
  expect(s.warpBlock()).toBeNull();
  const d = shipFrom(new Builder('Piece', 'pod').d);
  d.body = 'tessel';
  d.debris = true;
  d.parts[0].crew = ['Mabel'];
  d.pos = addS(s.ship.pos, norm(s.ship.pos), 200);
  d.vel = { ...s.ship.vel };
  d.meta = { log: s.log, launched: 0, flight: 0, nodes: [] };
  s.debris.push(d);
  expect(elsewhere(s)).toContain('Mabel');
  expect(s.setWarp(3)).toContain('still coming down');
  s.debris.length = 0;
  // Doing something else forgets what time was running toward.
  expect(s.waitUntil(s.time + 5000, 'good morning')).toBeNull();
  s.warp = 0;
  s.tick(DT);
  expect(s.setWarp(6)).toBeNull();
  for (let i = 0; i < 1500; i++) s.tick(DT);
  expect(s.warp).toBe(6);
});
