import { expect, test } from 'vitest';
import { COATS, coatOf } from '../src/core/coats';
import { attach, detach, parseDesign, placeRoot, emptyDesign, singlePart } from '../src/core/design';
import { rocketCode, readCode } from '../src/core/share';
import { vesselFromDesign } from '../src/core/vessel';
import { STOCK } from '../src/core/stock';

test('paint survives the hangar, saves, codes and the launch', () => {
  const d = STOCK[0].make();
  const plain = rocketCode(d);
  d.parts.forEach((p, i) => { if (i % 2) p.paint = 1 + (i % (COATS.length - 1)); });
  const want = d.parts.map((p) => p.paint ?? 0);
  expect(parseDesign(JSON.parse(JSON.stringify(d)))!.parts.map((p) => p.paint ?? 0)).toEqual(want);
  expect(readCode(rocketCode(d))!.parts.map((p) => p.paint ?? 0)).toEqual(want);
  expect(vesselFromDesign(d).parts.map((p) => p.paint ?? 0)).toEqual(want);
  expect(readCode(plain)!.parts.every((p) => !('paint' in p))).toBe(true);
});

test('a painted piece keeps its paint when it is moved', () => {
  const d = emptyDesign();
  placeRoot(d, singlePart(STOCK[0].make().parts[0].type, 2));
  const below = STOCK[0].make().parts.find((p) => p.joint.kind === 'stack')!;
  attach(d, singlePart(below.type, 3), { kind: 'stack', parent: d.parts[0].id, pn: 'bottom', cn: 'top' });
  expect(d.parts.map((p) => p.paint)).toEqual([2, 3]);
  expect(detach(d, d.parts[1].id)!.parts[0].paint).toBe(3);
});

test('nonsense paint falls back to the usual colours', () => {
  for (const x of [-1, 1.5, 999, NaN, '2', null, undefined, {}]) expect(coatOf(x)).toBe(0);
  const d = STOCK[0].make() as unknown as { parts: { paint?: unknown }[] };
  d.parts[0].paint = 'red';
  expect(parseDesign(d)!.parts[0].paint).toBeUndefined();
});
