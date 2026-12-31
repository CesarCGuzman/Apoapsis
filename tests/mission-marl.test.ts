import { expect, test } from 'vitest';
import { BODIES } from '../src/core/bodies';
import { Sim } from '../src/core/sim';
import { farewell } from '../src/core/stock';
import { len } from '../src/core/vec';
import { offers } from '../src/core/planner';
import { ascend, burnNode, coastTo, comeHome, correctDip, touchDown, run } from './pilots';

/** Use a button on the map, then fly the burns it plans. */
function plan(s: Sim, id: string): void {
  const r = offers(s).find((o) => o.id === id)!.run(s);
  if ('why' in r) throw new Error(r.why);
  s.nodes = r.nodes;
  while (s.nodes.length) expect(burnNode(s)).toBe(true);
}

test('Long Goodbye flies to Marl, lands and brings its Bolt home', () => {
  const s = Sim.launch(farewell());
  expect(ascend(s, 90_000)).toBe(true);
  s.target = 'marl';
  plan(s, 'moon');
  coastTo(s, s.time + 200_000);
  plan(s, 'moon');
  coastTo(s, s.time + 3e6, () => s.ship.body === 'marl');
  expect(s.ship.body).toBe('marl');
  plan(s, 'circle');
  const R = BODIES.marl.radius;
  s.setHold('retrograde');
  run(s, () => false, 20);
  run(s, () => s.orbit().el.rp < R + 5000, 60, () => { s.ctl.throttle = 0.2; });
  s.ctl.throttle = 0;
  s.stage();
  s.speedFrame = 'surface';
  s.toggleLegs();
  coastTo(s, s.time + 4000, () => s.altitude < 47_000);
  run(s, () => len(s.surfaceVelocity()) < 330 || s.groundHeight() < 3000, 3000);
  s.stage();
  run(s, () => s.groundHeight() < 150, 1500);
  s.setHold('custom');
  expect(touchDown(s)).toBe(true);
  s.ctl.throttle = 0;
  expect(s.log.landed.marl).toBe(true);
  expect(ascend(s, 51_000, 20_000, true)).toBe(true);
  plan(s, 'home');
  coastTo(s, s.time + 3e6, () => s.ship.body === 'tessel');
  correctDip(s, 26_000);
  expect(comeHome(s)).toBe(true);
  expect(s.over).toBeNull();
  expect(s.log.did['home.marl']).toBeGreaterThan(0);
}, 60_000);
