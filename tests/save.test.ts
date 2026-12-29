import { describe, expect, test } from 'vitest';
import { DT, Sim } from '../src/core/sim';
import { orbital } from '../src/core/stock';
import { ascend, run } from './pilots';

/** Fly the original and a copy that went through text storage side by side. */
function compare(s: Sim, seconds: number, act?: (x: Sim) => void): void {
  const text = JSON.stringify(s.snapshot());
  const c = Sim.restore(JSON.parse(text));
  expect(JSON.stringify(c.snapshot())).toBe(text);
  for (const x of [s, c]) act?.(x);
  for (let i = 0; i < seconds / DT; i++) { s.tick(); c.tick(); }
  expect(c.time).toBe(s.time);
  expect(c.ship.pos).toEqual(s.ship.pos);
  expect(c.ship.vel).toEqual(s.ship.vel);
  expect(c.ship.q).toEqual(s.ship.q);
  expect(c.ship.mass).toBe(s.ship.mass);
  expect(c.ship.parts.map((p) => p.temp)).toEqual(s.ship.parts.map((p) => p.temp));
  expect(c.debris).toHaveLength(s.debris.length);
  expect(c.log).toEqual(s.log);
}

describe('saving and loading', () => {
  test('on the pad, then launching both copies', () => {
    compare(Sim.launch(orbital()), 20, (x) => { x.ctl.throttle = 1; x.stage(); });
  });

  test('mid-ascent, under thrust in thick air', () => {
    const s = Sim.launch(orbital());
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => s.altitude > 6000, 100);
    s.ctl.yaw = 0.4;
    compare(s, 15);
  });

  test('just after staging, with debris falling away', () => {
    const s = Sim.launch(orbital());
    s.ctl.throttle = 1;
    s.stage();
    run(s, () => !s.thrusting(), 200);
    s.stage();
    run(s, () => false, 2);
    expect(s.debris.length).toBeGreaterThan(0);
    compare(s, 10);
  });

  test('in orbit with a manoeuvre planned and time warp', () => {
    const s = Sim.launch(orbital());
    expect(ascend(s, 80_000)).toBe(true);
    s.nodes = [{ t: s.time + 900, pro: 100, nrm: 5, rad: -3, rem: null, total: 0 }];
    s.target = 'cinder';
    compare(s, 30, (x) => { x.setHold('maneuver'); x.setWarp(4); });
    expect(s.nodes).toHaveLength(1);
  });

  test('damaged saves raise a clear error', () => {
    const good = Sim.launch(orbital()).snapshot();
    for (const bad of [null, {}, { ...good, version: 9 }, { ...good, ship: { ...good.ship, body: 'nowhere' } }, { ...good, ship: { ...good.ship, parts: [] } }, { ...good, ship: { ...good.ship, pos: { x: null, y: 0, z: 0 } } }]) {
      expect(() => Sim.restore(bad)).toThrow(/damaged/);
    }
  });
});
