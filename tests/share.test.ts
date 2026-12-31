import { describe, expect, it } from 'vitest';
import { Design, autoStage, checkDesign, designCost } from '../src/core/design';
import { BADGES, look, newTally, parseTally } from '../src/core/feats';
import { newCareer } from '../src/core/career';
import { MOST_PARTS, readCode, rocketCode } from '../src/core/share';
import { Builder, STOCK } from '../src/core/stock';
import { Sim } from '../src/core/sim';
import { ascend, circularize } from './pilots';

const shape = (d: Design): unknown => ({
  name: d.name, custom: d.custom ?? false, stages: d.stages.map((s) => s.map((id) => d.parts.findIndex((p) => p.id === id))),
  parts: d.parts.map((p) => [p.type, d.parts.findIndex((q) => q.id === p.parent), p.joint, [p.pos.x, p.pos.y, p.pos.z, p.yaw].map((n) => Math.round(n * 100) + 0)]),
});

describe('rocket codes', () => {
  it('carry every ready-made rocket there and back', () => {
    for (const s of STOCK) {
      const d = s.make();
      const code = rocketCode(d);
      expect(code.length).toBeLessThan(2000);
      const back = readCode(code)!;
      expect(shape(back)).toEqual(shape(d));
      expect(designCost(back)).toBe(designCost(d));
      expect(checkDesign(back)).toEqual(checkDesign(d));
    }
  });
  it('survive being pasted with chatter and broken lines, and keep odd names', () => {
    const d = STOCK[1].make();
    d.name = 'Tía’s 🚀';
    const code = rocketCode(d);
    const messy = `Try this one:\n${code.replace(/(.{60})/g, '$1\n')} it is great. Bye.`;
    expect(shape(readCode(messy)!)).toEqual(shape(d));
    expect(readCode(`hey ${code.slice(0, -1)}`)!.name).toBe(d.name);
  });
  it('turn away nonsense', () => {
    const wrap = (x: unknown): string => 'JAT1.' + Buffer.from(JSON.stringify(x)).toString('base64url') + '.';
    for (const bad of ['', 'hello', 'JAT1.', 'JAT1.!!!!', 'JAT1.AAAA.', wrap(null), wrap({}), wrap([1, 2, 3]), wrap(['x', 0, ['nope'], [[0, -1, 0, 0, 0, 0, 0, 0]], []]),
      wrap(['x', 0, ['podS'], [[0, -1, 9, 0, 0, 0, 0, 0]], []]), wrap(['x', 0, ['podS'], [null], []]), wrap(['x', 0, ['podS'], [[0, 5, 1, 0, 0, 0, 0, 0]], []]),
      wrap(['x', 0, ['podS'], Array.from({ length: MOST_PARTS + 1 }, () => [0, -1, 0, 0, 0, 0, 0, 0]), []])]) expect(readCode(bad)).toBeNull();
    expect(readCode(rocketCode(STOCK[2].make()).slice(0, 200))).toBeNull();
  });
});

describe('badges', () => {
  it('have their own names and survive storage', () => {
    expect(new Set(BADGES.map((b) => b.id)).size).toBe(BADGES.length);
    const t = newTally();
    t.launches = 1;
    expect(look(t, null, newCareer(), {}, 0).map((b) => b.id)).toEqual(['first']);
    expect(look(t, null, newCareer(), {}, 0)).toEqual([]);
    expect(parseTally(JSON.parse(JSON.stringify(t)))).toEqual(t);
    expect(parseTally({ badges: ['first', 'nope', 3], far: -4, landed: 'x', lost: NaN })).toEqual({ ...newTally(), badges: ['first'] });
  });
});
describe('hard badges can really be earned', () => {
  const orbit = (d: Design, turn?: number): string[] => {
    const s = Sim.launch(d);
    expect(ascend(s, 80_000, turn)).toBe(true);
    expect(circularize(s)).toBe(true);
    s.tick(1 / 60);
    const t = newTally();
    return look(t, s, newCareer(), {}, 0).map((b) => b.id);
  };
  it('one piece all the way to orbit', () => {
    const b = new Builder('Broomstick', 'pod');
    const t1 = b.under(b.root, 'tankS3');
    const t2 = b.under(t1, 'tankS3');
    const t3 = b.under(t2, 'tankS2');
    b.under(t3, 'ember');
    b.around(t3, 'finS', 4, b.low(t3, 'finS'));
    autoStage(b.d);
    expect(orbit(b.d)).toEqual(expect.arrayContaining(['whole', 'hands']));
  });
  it('orbit for small change', () => {
    const b = new Builder('Penny', 'pod');
    b.under(b.under(b.under(b.root, 'tankS3'), 'tankS3'), 'ember');
    autoStage(b.d);
    expect(orbit(b.d, 50_000)).toEqual(expect.arrayContaining(['cheap', 'whole']));
  });
  it('orbit with nobody aboard', () => {
    const b = new Builder('Ghost', 'probe');
    const t = b.under(b.under(b.root, 'tankS3'), 'tankS3');
    b.under(t, 'ember');
    b.around(t, 'finS', 3, b.low(t, 'finS'));
    autoStage(b.d);
    expect(orbit(b.d)).toContain('empty');
  });
});
