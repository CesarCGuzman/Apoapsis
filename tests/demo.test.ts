/** The free demo stops after two chapters, and the full game is never held back. */
import { expect, test } from 'vitest';
import { MISSIONS, newCareer, settle } from '../src/core/career';
import { DEMO, inDemo } from '../src/core/demo';
import { newLog } from '../src/core/sim';

test('the demo pays only its own missions, and the rest follow in the full game', () => {
  expect(DEMO).toBe(false);
  const c = newCareer();
  const log = { ...newLog(), maxAlt: 9e6, space: true, orbited: true, home: true, landed: { tessel: true as const, cinder: true as const }, passed: { cinder: 1 } };
  const got = settle(c, log, true);
  expect(got.length).toBeGreaterThan(3);
  expect(got.every(inDemo)).toBe(true);
  // The same career, taken into the full game.
  const more = settle(c, log);
  expect(more.length).toBeGreaterThan(0);
  expect(more.some(inDemo)).toBe(false);
  expect(MISSIONS.filter(inDemo)).toHaveLength(12);
});
