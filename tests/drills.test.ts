import { expect, test } from 'vitest';
import { BODIES, SUN_DIR, toFixed } from '../src/core/bodies';
import { boardable, climbIn, isBolt, stepOut } from '../src/core/crew';
import { DRILLS } from '../src/core/practice';
import { DT, Sim } from '../src/core/sim';
import { checkDesign } from '../src/core/design';
import { placeInOrbit, shipFrom, simFor } from '../src/core/scenario';
import { STOCK, skitterbug } from '../src/core/stock';
import { dot, len, norm, reject, scale, sub } from '../src/core/vec';
import { thrustAcc, touchDown, ascend, dropSpent, circularize, comeHome, coastTo, deorbit, burnNode, capture, correctPass, descend, planTransfer, run } from './pilots';

const drill = (id: string) => DRILLS.find((d) => d.id === id)!;
const target = (s: Sim) => s.fleet.find((t) => t.id === s.target)!;

test('no practice flight starts already won or lost', () => {
  for (const d of DRILLS) {
    const s = d.make();
    expect(d.won(s), d.id).toBe(false);
    run(s, () => false, 5);
    expect(d.won(s), d.id).toBe(false);
    expect(s.over, d.id).toBeFalsy();
  }
});

test('walking across to the other ship can be done', () => {
  const d = drill('step');
  const s = d.make();
  expect(stepOut(s)).toBeNull();
  expect(isBolt(s.ship)).toBe(true);
  run(s, () => boardable(s)?.ship.id === s.target, 200, () => {
    const t = target(s);
    const gap = sub(t.pos, s.ship.pos);
    const want = sub(scale(norm(gap), 1.5), sub(s.ship.vel, t.vel));
    s.ctl.walk = scale(want, Math.min(1, 1 / Math.max(1, len(want))));
  });
  expect(climbIn(s, s.target as number)).toBeNull();
  expect(d.won(s)).toBe(true);
});

test('the rover reaches the beacon', () => {
  const d = drill('drive');
  const s = d.make();
  expect(s.canDrive()).toBe(true);
  expect(len(sub(target(s).pos, s.ship.pos))).toBeGreaterThan(400);
  expect(len(sub(target(s).pos, s.ship.pos))).toBeLessThan(900);
  run(s, () => d.won(s), 200, () => { s.ctl.walk = norm(reject(sub(target(s).pos, s.ship.pos), norm(s.ship.pos))); });
  expect(s.over).toBeFalsy();
  expect(d.won(s)).toBe(true);
});

test('a Bolt can jump into orbit round Crumb and come back down alive', () => {
  const d = drill('solo');
  const s = d.make();
  const b = BODIES.crumb;
  expect(isBolt(s.ship)).toBe(true);
  const up = () => norm(s.ship.pos);
  run(s, () => dot(s.surfaceVelocity(), up()) > 30, 60, () => { s.ctl.lift = 1; });
  s.ctl.lift = 0;
  run(s, () => len(s.ship.pos) - b.radius > 3200, 400);
  let way = norm(reject(s.ship.vel, up()));
  run(s, () => s.orbit().el.rp > b.radius + b.maxTerrain + 100 || !s.ship.parts[0].fuel, 100, () => {
    way = norm(reject(way, up()));
    // Level off while pushing along the ground.
    s.ctl.lift = -Math.sign(dot(s.ship.vel, up())) * (Math.abs(dot(s.ship.vel, up())) > 1 ? 1 : 0);
    s.ctl.walk = way;
  });
  s.ctl.lift = 0;
  s.ctl.walk = { x: 0, y: 0, z: 0 };
  run(s, () => d.won(s), 5);
  expect(d.won(s)).toBe(true);
  // Once round and more, then down again on what is left in the pack.
  run(s, () => false, 600);
  expect(s.ship.parts[0].fuel).toBeGreaterThan(1);
  run(s, () => !!s.ship.rest || !!s.over, 3000, () => {
    const v = s.surfaceVelocity();
    const flat = reject(v, up());
    const sink = -dot(v, up());
    s.ctl.walk = len(flat) > 0.5 ? scale(norm(flat), -Math.min(1, len(flat))) : { x: 0, y: 0, z: 0 };
    s.ctl.lift = sink > Math.max(3, Math.min(18, Math.sqrt(0.3 * s.groundHeight()))) ? 1 : 0;
  });
  expect(s.over).toBeFalsy();
  expect(s.ship.rest).toBeTruthy();
});

test('the moon landings are winnable', () => {
  for (const id of ['cinder', 'wisp', 'crumb', 'fen']) {
    const d = drill(id);
    const s = d.make();
    if (id === 'fen') continue;
    s.ship.legsDown = true;
    expect(descend(s), id).toBe(true);
    expect(d.won(s), id).toBe(true);
  }
});

test('the trip to Cinder and the trip home are winnable', () => {
  const m = drill('moon');
  const s = m.make();
  const n = planTransfer(s, 'cinder', 40_000);
  expect(n).toBeTruthy();
  s.nodes = [n!];
  expect(burnNode(s)).toBe(true);
  correctPass(s, 'cinder', 40_000);
  run(s, () => s.ship.body === 'cinder', 1);
  if (s.ship.body !== 'cinder') coastTo(s, s.time + 60 * 60 * 24 * 3, () => s.ship.body === 'cinder');
  expect(capture(s)).toBe(true);
  run(s, () => m.won(s), 5);
  expect(m.won(s)).toBe(true);
  const h = drill('home');
  const r = h.make();
  expect(deorbit(r, 25_000)).toBe(true);
  expect(comeHome(r)).toBe(true);
  expect(h.won(r)).toBe(true);
});

test('every ready-made rocket is sound, and those meant for orbit get there', () => {
  for (const k of STOCK) {
    const d = k.make();
    expect(checkDesign(d).filter((w) => !/No parachute/.test(w.text)), k.id).toEqual([]);
    if (k.id === 'suborbital') continue;
    const s = Sim.launch(d);
    dropSpent(s);
    expect(ascend(s, 100_000), k.id).toBe(true);
    expect(circularize(s), k.id).toBe(true);
    expect(s.log.orbited, k.id).toBe(true);
    // Enough left in the tanks to go somewhere from there.
    expect(s.ship.parts.reduce((n, p) => n + p.fuel, 0), k.id).toBeGreaterThan(400);
  }
});

test('Skitterbug lands on its wheels on Cinder and drives off', () => {
  const s = simFor(placeInOrbit(shipFrom(skitterbug()), 'cinder', 18_000, 2.6));
  // Everything below the rover has been dropped by now.
  while (s.ship.stages.length > 2) s.stage();
  s.stage();
  run(s, () => false, 3);
  s.events.length = 0;
  expect(s.ship.parts.some((p) => p.type === 'corona' || p.type === 'kiln')).toBe(false);
  expect(descend(s)).toBe(true);
  expect(s.ship.parts.filter((p) => p.type === 'roller')).toHaveLength(4);
  s.ctl.throttle = 0;
  expect(s.canDrive()).toBe(true);
  const from = toFixed(BODIES.cinder, s.ship.pos, s.time);
  run(s, () => (s.log.did['drive.cinder'] ?? 0) > 500, 150, () => { s.ctl.walk = norm(reject({ x: 0.3, y: 1, z: 0 }, norm(s.ship.pos))); });
  expect(s.over).toBeFalsy();
  expect(len(sub(toFixed(BODIES.cinder, s.ship.pos, s.time), from))).toBeGreaterThan(300);
});

test('the base in Good neighbours lies under the path', () => {
  const s = drill('near').make();
  const b = target(s);
  expect(dot(norm(b.pos), SUN_DIR)).toBeGreaterThan(0.5);
  let best = Infinity;
  for (let i = 0; i < 20_000 && best > 9000; i++) {
    s.setWarp(2);
    s.tick(DT);
    const up = norm(s.ship.pos);
    best = Math.min(best, Math.acos(Math.min(1, dot(up, norm(target(s).pos)))) * BODIES.cinder.radius);
  }
  expect(best).toBeLessThan(9000);
});

test('Fen can be landed on under a parachute', () => {
  const d = drill('fen');
  const s = d.make();
  const R = BODIES.fen.radius;
  s.setHold('retrograde');
  run(s, () => false, 15);
  run(s, () => s.orbit().el.rp < R + 15_000, 60, () => { s.ctl.throttle = 0.4; });
  s.ctl.throttle = 0;
  s.speedFrame = 'surface';
  s.ship.legsDown = true;
  coastTo(s, s.time + 4000, () => s.altitude < 46_000);
  run(s, () => s.altitude < 6000, 3000);
  while (s.ship.stages.length) s.stage();
  expect(run(s, () => !!s.ship.rest || !!s.over, 3000)).toBe(true);
  expect(s.over).toBeFalsy();
  expect(d.won(s)).toBe(true);
});

test('Marl can be landed on with its thin air, a parachute and a last short burn', () => {
  const d = drill('marl');
  const s = d.make();
  const R = BODIES.marl.radius;
  s.setHold('retrograde');
  run(s, () => false, 15);
  run(s, () => s.orbit().el.rp < R + 5000, 60, () => { s.ctl.throttle = 0.4; });
  s.ctl.throttle = 0;
  s.speedFrame = 'surface';
  s.ship.legsDown = true;
  coastTo(s, s.time + 4000, () => s.altitude < 47_000);
  run(s, () => len(s.surfaceVelocity()) < 330, 3000);
  expect(s.over).toBeFalsy();
  s.stage();
  expect(run(s, () => s.groundHeight() < 40, 1500)).toBe(true);
  expect(len(s.surfaceVelocity())).toBeLessThan(30);
  expect(run(s, () => !!s.ship.rest || !!s.over, 300, () => { s.ctl.throttle = -dot(s.surfaceVelocity(), norm(s.ship.pos)) > 3 ? 0.6 : 0; })).toBe(true);
  expect(s.over).toBeFalsy();
  expect(d.won(s)).toBe(true);
});

test('the landing beside the base on Cinder can be done', () => {
  const d = drill('near');
  const s = d.make();
  const up = () => norm(s.ship.pos);
  const flat = () => reject(s.surfaceVelocity(), up());
  const ahead = () => dot(reject(sub(target(s).pos, s.ship.pos), up()), norm(flat()));
  s.speedFrame = 'surface';
  s.ship.legsDown = true;
  s.setHold('retrograde');
  // How hard to brake to stop right above the base, as a share of full throttle.
  const need = () => dot(flat(), flat()) / (2 * Math.max(50, ahead() - 100)) / thrustAcc(s);
  // Coast until stopping takes just as far as the base is away, then stop above it.
  expect(run(s, () => ahead() > 0 && need() > 0.85, 4000)).toBe(true);
  run(s, () => len(flat()) < 4, 200, () => { s.ctl.throttle = Math.min(1, need()); });
  s.ctl.throttle = 0;
  s.setHold('custom');
  expect(touchDown(s)).toBe(true);
  expect(s.over).toBeFalsy();
  expect(d.won(s), `${len(sub(target(s).pos, s.ship.pos))} m away`).toBe(true);
});
