import { expect, test } from 'vitest';
import { Sim } from '../src/core/sim';
import { cinderLander } from '../src/core/stock';
import { angleBetween } from '../src/core/vec';
import { ascend, burnNode, capture, coastTo, comeHome, correctDip, correctPass, descend, drift, liftFromMoon, noseOf, planReturn, planTransfer, run } from './pilots';

test('a scripted autopilot flies the Cinder lander from the pad to a soft landing on Cinder, then back to Tessel', () => {
  const s = Sim.launch(cinderLander());
  expect(ascend(s, 80_000)).toBe(true);
  const n = planTransfer(s, 'cinder', 20_000);
  expect(n).not.toBeNull();
  s.nodes = [n!];
  expect(burnNode(s)).toBe(true);
  coastTo(s, s.time + 4000);
  correctPass(s, 'cinder', 18_000);
  coastTo(s, s.time + 40_000, () => s.ship.body === 'cinder');
  expect(s.ship.body).toBe('cinder');
  correctPass(s, 'cinder', 16_000);
  expect(capture(s)).toBe(true);
  const parts = s.ship.parts.length;
  expect(descend(s)).toBe(true);
  // Soft: upright, still, nothing broken off.
  expect(s.over).toBeNull();
  expect(s.log.landed.cinder).toBe(true);
  expect(s.ship.parts.filter((p) => p.type === 'leg')).toHaveLength(4);
  expect(angleBetween(noseOf(s), s.ship.pos)).toBeLessThan(0.25);
  expect(parts).toBeGreaterThan(8);

  run(s, () => false, 5);
  expect(drift(s)).toBeLessThan(1e-6);
  expect(liftFromMoon(s, 14_000)).toBe(true);
  const home = planReturn(s, 28_000);
  expect(home).not.toBeNull();
  s.nodes = [home!];
  expect(burnNode(s)).toBe(true);
  coastTo(s, s.time + 60_000, () => s.ship.body === 'tessel');
  expect(correctDip(s, 25_000)).toBe(true);
  expect(comeHome(s)).toBe(true);
  expect(s.over).toBeNull();
  expect(s.log.homeFromCinder).toBe(true);
});
