import { expect, test } from 'vitest';
import { toFixed, toInertial } from '../src/core/bodies';
import { groundAt } from '../src/core/terrain';
import { Sim } from '../src/core/sim';
import { cinderLander } from '../src/core/stock';
import { angleBetween } from '../src/core/vec';
import { ascend, burnNode, capture, coastTo, correctPass, descend, drift, noseOf, planTransfer, run } from './pilots';

test('the same lander can finish the last mission: a soft landing on Wisp', () => {
  const s = Sim.launch(cinderLander());
  expect(ascend(s, 80_000)).toBe(true);
  const n = planTransfer(s, 'wisp', 15_000);
  expect(n).not.toBeNull();
  s.nodes = [n!];
  expect(burnNode(s)).toBe(true);
  coastTo(s, s.time + 4000);
  correctPass(s, 'wisp', 14_000);
  coastTo(s, s.time + 200_000, () => s.ship.body === 'wisp');
  expect(s.ship.body).toBe('wisp');
  correctPass(s, 'wisp', 12_000);
  expect(capture(s)).toBe(true);
  expect(descend(s)).toBe(true);
  expect(s.over).toBeNull();
  expect(s.log.landed.wisp).toBe(true);
  expect(s.ship.parts.filter((p) => p.type === 'leg')).toHaveLength(4);
  // Upright on its legs, whatever the slope it happened to come down on.
  const slope = toInertial(s.body, groundAt(s.body, toFixed(s.body, s.ship.pos, s.time)).normal, s.time);
  expect(angleBetween(noseOf(s), slope)).toBeLessThan(0.1);
  expect(angleBetween(noseOf(s), s.ship.pos)).toBeLessThan(0.4);
  run(s, () => false, 5);
  expect(drift(s)).toBeLessThan(1e-6);
});
