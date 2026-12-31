/** The buildings around the pad are solid. */
import { expect, test } from 'vitest';
import { BODIES, SITE_DIR, SITE_HEIGHT, localFrame, surfaceVel, toFixed, toInertial } from '../src/core/bodies';
import { stepOut } from '../src/core/crew';
import { setDown, simFor } from '../src/core/scenario';
import { DT, Sim } from '../src/core/sim';
import { Builder, STOCK } from '../src/core/stock';
import { add, addS, dot, norm, scale, sub, v3 } from '../src/core/vec';
import { vesselFromDesign } from '../src/core/vessel';
import { wallAt } from '../src/core/yard';

const T = BODIES.tessel;
const F = localFrame(SITE_DIR);
const spot = (x: number, y: number, z: number) => addS(addS(scale(SITE_DIR, T.radius + SITE_HEIGHT + y), F.east, x), F.north, -z);
const where = (s: Sim) => { const d = sub(toFixed(T, s.ship.pos, s.time), scale(SITE_DIR, T.radius + SITE_HEIGHT)); return v3(dot(d, F.east), dot(d, F.up), -dot(d, F.north)); };
const rover = () => { const b = new Builder('Bumper', 'pod'); const t = b.under(b.root, 'tankT'); b.around(t, 'roller', 4, 0, Math.PI / 4); return vesselFromDesign(b.d); };

test('walls are where the picture has them', () => {
  expect(wallAt(T, spot(0, 2, 130))!.gap).toBeLessThan(-5);
  expect(wallAt(T, spot(0, 2, 105))!.gap).toBeCloseTo(4.5, 1);
  expect(dot(wallAt(T, spot(0, 20, 130))!.n, F.up)).toBeCloseTo(1, 6);
  expect(wallAt(T, spot(58, 7, 24))!.gap).toBeCloseTo(1, 3);
  expect(wallAt(T, spot(0, 3, 0))!.gap).toBeGreaterThan(9);
  expect(wallAt(T, spot(3000, 2, 0))).toBeNull();
  expect(wallAt(BODIES.cinder, spot(0, 2, 130))).toBeNull();
});

test('a rover cannot drive into the hangar', () => {
  const s = simFor(setDown(rover(), 'tessel', norm(spot(0, 0, 90))));
  s.launched = 0;
  for (let i = 0; i < 300; i++) s.tick(DT);
  for (let i = 0; i < 12 / DT && !s.over; i++) { s.ctl.walk = scale(toInertial(T, F.north, s.time), -0.8); s.tick(DT); }
  expect(where(s).z).toBeGreaterThan(100);
  expect(where(s).z).toBeLessThan(110);
  // And it can turn round and leave.
  if (!s.over) { for (let i = 0; i < 12 / DT; i++) { s.ctl.walk = scale(toInertial(T, F.north, s.time), 0.8); s.tick(DT); } expect(where(s).z).toBeLessThan(90); }
});

test('a Bolt stops at the wall, and a gentle landing on the roof is no crash', () => {
  const s = simFor(setDown(rover(), 'tessel', norm(spot(0, 0, 95))));
  s.launched = 0;
  for (let i = 0; i < 300 && !s.ship.rest; i++) s.tick(DT);
  expect(stepOut(s)).toBeNull();
  for (let i = 0; i < 15 / DT; i++) { s.ctl.walk = scale(toInertial(T, F.north, s.time), -1); s.tick(DT); }
  expect(where(s).z).toBeGreaterThan(108);
  expect(where(s).z).toBeLessThan(109.6);
  s.ctl.walk = undefined;
  const r = simFor(setDown(rover(), 'tessel', norm(spot(0, 0, 130))));
  r.launched = 0;
  r.ship.rest = null;
  r.ship.pos = toInertial(T, spot(0, 17.5, 130), 0);
  r.ship.vel = surfaceVel(T, r.ship.pos);
  let low = 99;
  for (let i = 0; i < 3 / DT; i++) { r.tick(DT); low = Math.min(low, where(r).y); }
  expect(r.over).toBeNull();
  expect(low).toBeGreaterThan(13);
});

test('hitting a building hard breaks things, and every ready-made rocket stands clear of the tower', () => {
  const s = simFor(setDown(rover(), 'tessel', norm(spot(0, 0, 130))));
  s.launched = 0;
  s.ship.rest = null;
  s.ship.pos = toInertial(T, spot(0, 60, 130), 0);
  s.ship.vel = add(surfaceVel(T, s.ship.pos), scale(SITE_DIR, -45));
  for (let i = 0; i < 4 / DT && !s.over; i++) s.tick(DT);
  expect(s.over).toMatch(/building/);
  for (const k of STOCK) {
    const q = Sim.launch(k.make());
    for (const p of q.touchPoints(q.ship)) expect(wallAt(T, toFixed(T, add(q.ship.pos, p.arm), q.time))!.gap, k.id).toBeGreaterThan(1);
  }
});

test('walls stand still for somebody walking east or west, and stopping moves nobody', () => {
  const s = simFor(setDown(rover(), 'tessel', norm(spot(40, 0, 130))));
  s.launched = 0;
  for (let i = 0; i < 300 && !s.ship.rest; i++) s.tick(DT);
  expect(stepOut(s)).toBeNull();
  // West into the hangar's east wall, at x = 17.
  for (let i = 0; i < 15 / DT; i++) { s.ctl.walk = scale(toInertial(T, F.east, s.time), -1); s.tick(DT); }
  const at = where(s);
  expect(at.x).toBeGreaterThan(17);
  expect(at.x).toBeLessThan(17.6);
  s.ctl.walk = undefined;
  for (let i = 0; i < 100; i++) s.tick(DT);
  expect(s.ship.rest).toBeTruthy();
  expect(Math.abs(where(s).x - at.x)).toBeLessThan(0.4);
});
