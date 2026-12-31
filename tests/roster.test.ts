/** The crew list: records, ranks and choosing who flies. */
import { expect, test } from 'vitest';
import { NAMES, crewList, seat, sendHome, taken } from '../src/core/crew';
import { newCareer } from '../src/core/career';
import { look, newTally } from '../src/core/feats';
import { ABOUT, RANKS, Roster, bumped, cameHome, flown, inOrder, parseRoster, points, rankOf, serviceOf, steppedOut, stoodOn, topRank, wentUp } from '../src/core/roster';
import { levelNear, placeInOrbit, setDown, shipFrom, simFor } from '../src/core/scenario';
import { Sim } from '../src/core/sim';
import { STOCK } from '../src/core/stock';
import { v3 } from '../src/core/vec';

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
