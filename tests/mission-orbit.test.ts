import { expect, test } from 'vitest';
import { BODIES } from '../src/core/bodies';
import { Sim } from '../src/core/sim';
import { orbital, suborbital } from '../src/core/stock';
import { ascend, coastTo, comeHome, deorbit, run } from './pilots';

const R = BODIES.tessel.radius;

test('the suborbital rocket reaches space and its pod lands under a parachute', () => {
  const s = Sim.launch(suborbital());
  s.ctl.throttle = 1;
  s.stage();
  run(s, () => !s.thrusting(), 200);
  s.ctl.throttle = 0;
  s.stage();
  s.setHold('retrograde');
  s.stage();
  expect(run(s, () => !!s.ship.rest, 3000)).toBe(true);
  expect(s.log.space).toBe(true);
  expect(s.log.landed.tessel).toBe(true);
  expect(s.over).toBeNull();
});

test('a scripted autopilot flies the orbital rocket from the pad to a stable orbit, then home', () => {
  const s = Sim.launch(orbital());
  expect(ascend(s, 78_000)).toBe(true);
  const el = s.orbit().el;
  expect(el.rp - R).toBeGreaterThan(65_000);
  expect(el.e).toBeLessThan(0.02);
  expect(s.log.orbited).toBe(true);
  // Stable: ten laps later nothing has changed.
  coastTo(s, s.time + 10 * el.period);
  expect(Math.abs(s.orbit().el.rp - el.rp)).toBeLessThan(1);
  expect(deorbit(s, 20_000)).toBe(true);
  expect(comeHome(s)).toBe(true);
  expect(s.over).toBeNull();
  expect(s.log.home).toBe(true);
});
