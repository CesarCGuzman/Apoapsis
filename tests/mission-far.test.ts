import { expect, test } from 'vitest';
import { BODIES } from '../src/core/bodies';
import { STOCK, farewell, supper } from '../src/core/stock';
import { DT, Sim } from '../src/core/sim';
import { SPARE, GOALS, goal, goodFor } from '../src/core/reach';
import { launchStats, liteParts } from '../src/core/staging';
import { len } from '../src/core/vec';
import { offers } from '../src/core/planner';
import { ascend, burnNode, dropSpent, coastTo, comeHome, correctDip, touchDown, run } from './pilots';

/** Use a button on the map, then fly the burns it plans. */
function plan(s: Sim, id: string): void {
  const r = offers(s).find((o) => o.id === id)!.run(s);
  if ('why' in r) throw new Error(r.why);
  s.nodes = r.nodes;
  while (s.nodes.length) expect(burnNode(s)).toBe(true);
}

/** The hangar's estimate should be close to what a tidy flight takes. */
const near = (used: number, said: number): void => { expect(used / said, `used ${used.toFixed(0)}, the card says ${said.toFixed(0)}`).toBeGreaterThan(0.93); expect(used / said).toBeLessThan(1.05); };

/** Add up the Δv the engines really give. */
function meter(s: Sim): () => number {
  let dv = 0;
  const tick = s.tick.bind(s);
  s.tick = (dt?: number): void => {
    const m = s.ship.mass;
    const t = s.time;
    tick(dt);
    if (s.time - t < DT * 1.5) dv += (s.thrustNow / m) * (s.time - t);
  };
  return () => dv;
}

test.each([[farewell, true], [supper, false]] as const)('a ready-made rocket flies to Marl, lands and brings its crew home (%#)', (make, lean) => {
  const s = Sim.launch(make());
  dropSpent(s);
  const spent = meter(s);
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
  if (lean) near(spent(), goal('marl', 'land').need);
  expect(ascend(s, 53_000, 20_000, true)).toBe(true);
  plan(s, 'home');
  coastTo(s, s.time + 3e6, () => s.ship.body === 'tessel');
  correctDip(s, 26_000);
  expect(comeHome(s)).toBe(true);
  expect(s.over).toBeNull();
  expect(s.log.did['home.marl']).toBeGreaterThan(0);
  if (lean) near(spent(), goal('marl', 'home').need);
  else expect(s.ship.parts.filter((p) => p.crew?.length).flatMap((p) => p.crew)).toHaveLength(3);
}, 60_000);

test('Long Goodbye flies to Fen, lifts off through its thick air and comes home', () => {
  const s = Sim.launch(farewell());
  const spent = meter(s);
  expect(ascend(s, 90_000)).toBe(true);
  s.target = 'fen';
  plan(s, 'moon');
  coastTo(s, s.time + 60_000);
  plan(s, 'moon');
  coastTo(s, s.time + 3e6, () => s.ship.body === 'fen');
  plan(s, 'circle');
  const R = BODIES.fen.radius;
  s.setHold('retrograde');
  run(s, () => false, 20);
  run(s, () => s.orbit().el.rp < R + 15_000, 60, () => { s.ctl.throttle = 0.2; });
  s.ctl.throttle = 0;
  s.stage();
  s.speedFrame = 'surface';
  s.toggleLegs();
  coastTo(s, s.time + 4000, () => s.altitude < 45_000);
  run(s, () => s.altitude < 6000, 3000);
  s.stage();
  run(s, () => s.groundHeight() < 60, 3000);
  s.setHold('custom');
  expect(touchDown(s)).toBe(true);
  s.ctl.throttle = 0;
  near(spent(), goal('fen', 'land').need);
  expect(ascend(s, 50_000, 30_000, true)).toBe(true);
  plan(s, 'home');
  coastTo(s, s.time + 3e6, () => s.ship.body === 'tessel');
  correctDip(s, 26_000);
  expect(comeHome(s)).toBe(true);
  expect(s.log.did['home.fen']).toBeGreaterThan(0);
  near(spent(), goal('fen', 'home').need);
}, 60_000);

test('the hangar says what a rocket is good for', () => {
  expect(goodFor(0)).toBe('');
  expect(goodFor(3000)).toMatch(/Not enough/);
  expect(goodFor(3310)).toBe('Just enough for orbit');
  expect(goodFor(50_000)).toBe('Enough for Marl and back');
  const said = Object.fromEntries(STOCK.map((k) => { const d = k.make(); return [d.name, goodFor(launchStats(liteParts(d.parts), d.stages, BODIES.tessel.g).reduce((n, x) => n + x.dv, 0))]; }));
  expect(said['Porch Light']).toBe('Enough for orbit');
  expect(said['Long Goodbye']).toBe('Just enough for Marl and back');
  for (const g of GOALS) expect(g.need * SPARE).toBeLessThan(9000);
});
