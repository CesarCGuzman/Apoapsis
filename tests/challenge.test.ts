import { describe, expect, it } from 'vitest';
import { CHALLENGES, ChallengeBook, beats, judge, medal, medalCount, parseChallenges } from '../src/core/challenge';
import { Design, autoStage } from '../src/core/design';
import { Sim } from '../src/core/sim';
import { Builder, orbital } from '../src/core/stock';
import { ascend, burnNode, capture, coastTo, comeHome, correctDip, correctPass, deorbit, descend, liftFromMoon, planReturn, planTransfer, run } from './pilots';

const stack = (root: string, parts: string[], top?: string, more?: (b: Builder, ids: number[]) => void): Design => {
  const b = new Builder('Entry', root);
  if (top) b.over(b.root, top);
  const ids: number[] = [];
  for (const p of parts) ids.push(b.under(ids.at(-1) ?? b.root, p));
  more?.(b, ids);
  autoStage(b.d);
  return b.d;
};
const legs = (i: number, n: number) => (b: Builder, ids: number[]): void => { b.around(ids[i], 'leg', n, b.low(ids[i], 'leg', -0.1)); };
const fins = (kind: string, n: number) => (b: Builder, ids: number[]): void => { const t = ids[ids.length - 2]; b.around(t, kind, n, b.low(t, kind)); };
const goldFor = (id: string, s: Sim): void => {
  s.tick(1 / 60);
  expect(s.over).toBeNull();
  const book: ChallengeBook = {};
  judge(book, s);
  const c = CHALLENGES.find((x) => x.id === id)!;
  expect(`${id} ${medal(c, book[id]?.score)}`).toBe(`${id} 3`);
};
function toCinder(s: Sim): void {
  expect(ascend(s, 76_000)).toBe(true);
  s.nodes = [planTransfer(s, 'cinder', 20_000)!];
  expect(burnNode(s)).toBe(true);
  coastTo(s, s.time + 4000);
  correctPass(s, 'cinder', 18_000);
  coastTo(s, s.time + 40_000, () => s.ship.body === 'cinder');
  correctPass(s, 'cinder', 16_000);
  expect(capture(s)).toBe(true);
  expect(descend(s)).toBe(true);
}

describe('every gold medal can be won', () => {
  const up = (d: Design, turn: number): Sim => { const s = Sim.launch(d); expect(ascend(s, 72_000, turn)).toBe(true); return s; };
  it('thrift', () => goldFor('thrift', up(stack('probe', ['tankS3', 'tankS2', 'ember'], undefined, fins('fin', 3)), 55_000)));
  it('light', () => goldFor('light', up(stack('probe', ['tankS1', 'spark', 'decS', 'tankS3', 'ember']), 45_000)));
  it('few', () => goldFor('few', up(stack('pod', ['tankS3', 'tankS3', 'ember']), 45_000)));
  it('quick', () => goldFor('quick', up(stack('probe', ['tankS1', 'spark', 'decS', 'tankS3', 'ember']), 80_000)));
  it('heavy', () => goldFor('heavy', up(stack('cabin', ['tankM1', 'corona', 'decM', 'tankL', 'tankL', 'kiln'], undefined, (b, ids) => { const t = ids[4]; b.around(t, 'srbL', 6, b.low(t, 'srbL', -1)); b.around(t, 'finS', 4, b.low(t, 'finS'), 0.4); }), 45_000)));
  it('throw', () => {
    const s = Sim.launch(stack('probe', ['srbS', 'decS', 'srbL']));
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => s.altitude > 1e6, 4000, () => { if (!s.thrusting() && s.ship.stages.length) s.stage(); });
    goldFor('throw', s);
  });
  it('trip', () => {
    const s = up(stack('pod', ['decS', 'tankS3', 'tankS3', 'ember'], 'chute'), 45_000);
    expect(deorbit(s, 25_000)).toBe(true);
    expect(comeHome(s)).toBe(true);
    goldFor('trip', s);
  });
  it('step', () => {
    const s = Sim.launch(orbital());
    expect(ascend(s, 78_000)).toBe(true);
    // Where along the lap to brake was found by trying.
    coastTo(s, s.time + (s.orbit().el.period * 5.097) / 8);
    expect(deorbit(s, 20_000)).toBe(true);
    expect(comeHome(s)).toBe(true);
    goldFor('step', s);
  });
  it('moon', () => {
    const s = Sim.launch(stack('probe', ['tankS2', 'wick', 'decS', 'tankS1', 'spark', 'decS', 'tankS3', 'tankS2', 'ember'], 'nose', (b, ids) => { legs(0, 3)(b, ids); fins('finS', 4)(b, ids); }));
    toCinder(s);
    goldFor('moon', s);
  });
  it('cinder', () => {
    const s = Sim.launch(stack('pod', ['shieldS', 'decS', 'tankS2', 'wick', 'decS', 'tankS3', 'tankS2', 'halo', 'decS', 'tankMS', 'tankM2', 'kiln'], 'chute', legs(2, 4)));
    toCinder(s);
    run(s, () => false, 5);
    expect(liftFromMoon(s, 14_000)).toBe(true);
    s.nodes = [planReturn(s, 28_000)!];
    expect(burnNode(s)).toBe(true);
    coastTo(s, s.time + 60_000, () => s.ship.body === 'tessel');
    correctDip(s, 25_000);
    expect(comeHome(s)).toBe(true);
    goldFor('cinder', s);
  });
  it('and nothing was left out', () => expect(CHALLENGES.map((c) => c.id).sort()).toEqual(['cinder', 'few', 'heavy', 'light', 'moon', 'quick', 'step', 'thrift', 'throw', 'trip']));
});

describe('keeping score', () => {
  it('gives the right medal on both kinds of scale', () => {
    for (const c of CHALLENGES) {
      const [g, s, b] = c.medals;
      expect(beats(c, g, s) && beats(c, s, b)).toBe(true);
      expect([g, s, b].map((n) => medal(c, n))).toEqual([3, 2, 1]);
      expect(medal(c, c.more ? b - 1 : b + 1)).toBe(0);
      expect(medal(c, undefined)).toBe(0);
    }
  });
  it('only writes down a better result, and only for the rocket that was launched', () => {
    const s = Sim.launch(orbital());
    const book: ChallengeBook = {};
    expect(judge(book, s)).toEqual([]);
    expect(ascend(s, 72_000)).toBe(true);
    s.log.did.dock = 1;
    expect(judge(book, s)).toEqual([]);
    s.log.did.dock = 0;
    expect(judge(book, s).map((c) => c.id)).toEqual(['thrift', 'light', 'few', 'quick', 'heavy']);
    // The first ready-made orbiter earns something, so nobody starts from nothing.
    expect(medalCount(book)).toBeGreaterThan(1);
    s.time += 10;
    expect(judge(book, s)).toEqual([]);
  });
  it('survives damaged saves', () => {
    expect(parseChallenges(null)).toEqual({});
    expect(parseChallenges({ thrift: { score: 'x' }, quick: { score: 200, ship: 4 }, nope: { score: 1 }, few: null })).toEqual({ quick: { score: 200, ship: '' } });
  });
});
