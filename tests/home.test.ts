/** The way home: the forecast of where a ship comes down, and the autopilot that uses it. */
import { expect, test } from 'vitest';
import { autoBlock } from '../src/core/auto';
import { BODIES, toFixed } from '../src/core/bodies';
import { fromHangar, landingSpot } from '../src/core/fall';
import { placeInOrbit, shipFrom, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { STOCK } from '../src/core/stock';
import { predict } from '../src/core/trajectory';
import { angleBetween, norm } from '../src/core/vec';

function home(s: Sim, look?: () => void): string {
  expect(s.startAuto('home')).toBeNull();
  let said = '';
  const end = s.time + 200_000;
  while (s.auto && !s.over && s.time < end) {
    if (!s.warp && !s.warpBlock()) s.setWarp(5);
    s.tick(DT);
    look?.();
    for (const e of s.events.splice(0)) if (e.kind === 'note') said = e.text;
  }
  return said;
}
const inOrbit = (id: string, alt: number, angle: number, tilt: number): Sim => {
  const s = simFor(placeInOrbit(shipFrom(STOCK.find((k) => k.id === id)!.make()), 'tessel', alt, angle, tilt));
  // What has done its work on the way up.
  if (id === 'supper') for (let i = 0; i < 3; i++) s.stage();
  return s;
};
const CASES = ['orbital', 'lander', 'handyman', 'farewell', 'supper'].flatMap((id) => [[id, 80_000, 0, 0], [id, 250_000, 2, 0.5], [id, 900_000, 4, 1.2], [id, 2_500_000, 1, 0.1]] as const);

test.each(CASES)('%s comes home from %i m by itself, where the forecast said', (id, alt, angle, tilt) => {
  const s = inOrbit(id, alt, angle, tilt);
  let spot: ReturnType<typeof landingSpot> = null;
  const said = home(s, () => { if (!spot && s.auto?.step === 'fall') spot = landingSpot(s.ship, predict(s.state(), 'tessel', s.time, [], 2)); });
  expect(said).toMatch(/^Home again/);
  expect(s.over).toBeNull();
  expect(s.log.home).toBe(true);
  expect(s.log.maxG).toBeLessThan(9);
  const at = norm(toFixed(BODIES.tessel, s.ship.pos, s.time));
  expect(angleBetween(spot!.at, at) * 500_000).toBeLessThan(4000);
  expect(fromHangar(at)).toBeLessThan(alt > 1e6 ? 300_000 : 80_000);
}, 30_000);

test('a round orbit over the hangar ends beside the hangar', () => {
  for (const angle of [0, 1, 2, 3, 4, 5]) {
    const s = inOrbit('orbital', 80_000, angle, 0);
    home(s);
    expect(fromHangar(norm(toFixed(BODIES.tessel, s.ship.pos, s.time)))).toBeLessThan(8000);
  }
}, 30_000);

test('it refuses what would end badly, and says why', () => {
  expect(autoBlock(inOrbit('crossroads', 80_000, 0, 0), 'home')).toMatch(/parachute/);
  expect(autoBlock(inOrbit('suborbital', 250_000, 0, 0), 'home')).toMatch(/heat shield/);
  expect(autoBlock(inOrbit('suborbital', 80_000, 0, 0), 'home')).toBeNull();
  expect(autoBlock(Sim.launch(STOCK[1].make()), 'home')).toMatch(/ground/);
});

test('a saved flight carries on with the way home', () => {
  const s = inOrbit('orbital', 80_000, 0, 0);
  s.startAuto('home');
  for (const step of ['lower', 'fall']) {
    let t: Sim = s;
    while (t.auto && t.auto.step !== step) { if (!t.warp && !t.warpBlock()) t.setWarp(4); t.tick(DT); }
    t = Sim.restore(JSON.parse(JSON.stringify(s.snapshot())));
    expect(t.auto?.step).toBe(step);
    while (t.auto && !t.over) { if (!t.warp && !t.warpBlock()) t.setWarp(4); t.tick(DT); }
    expect(t.log.home).toBe(true);
  }
}, 30_000);

test('an orbit above the air has no landing spot', () => {
  const s = inOrbit('orbital', 80_000, 0, 0);
  expect(landingSpot(s.ship, predict(s.state(), 'tessel', s.time, [], 2))).toBeNull();
});
