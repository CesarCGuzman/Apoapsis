import { describe, expect, it } from 'vitest';
import { SUN_DIR, toFixed } from '../src/core/bodies';
import type { BodyId } from '../src/core/bodies';
import { levelNear, setDown, simFor } from '../src/core/scenario';
import { brewBlock, brewRate, brewWarp, isDark, roomIn, setPots, sunrise } from '../src/core/ground';
import { DT, Sim, WARPS } from '../src/core/sim';
import { Builder } from '../src/core/stock';
import { add, dot, len, norm, qrot, sub, v3 } from '../src/core/vec';
import { totalFuel, updateMass, vesselFromDesign } from '../src/core/vessel';

/** A lander with a pot, put down gently and left until it stands still. */
function stand(body: BodyId, fill = 0.1, pot = true): Sim {
  const b = new Builder('Cook', 'pod');
  const t = b.under(b.root, 'tankS2');
  b.under(t, 'wick');
  b.around(t, 'leg', 4, b.low(t, 'leg', -0.3), Math.PI / 4);
  if (pot) b.around(t, 'soup', 2, 0);
  const v = vesselFromDesign(b.d);
  v.legsDown = true;
  for (const p of v.parts) { if (p.type === 'tankS2') p.fuel *= fill; if (p.type === 'leg') p.leg = 1; }
  updateMass(v);
  const s = simFor(setDown(v, body, levelNear(body, v3(0.6, 0.2, 0.77))));
  for (let i = 0; i < 90 / DT && !v.rest; i++) s.tick(DT);
  expect(s.over).toBe(null);
  expect(v.rest).not.toBe(null);
  expect(dot(qrot(v.q, v3(0, 1, 0)), norm(v.pos))).toBeGreaterThan(0.98);
  return s;
}

describe('standing on the ground', () => {
  it('a pot fills the tanks, faster on ice, and the hull does not move', () => {
    const s = stand('wisp');
    const foot = (): ReturnType<typeof v3> => { const p = s.ship.parts[0]; return toFixed(s.body, add(s.ship.pos, qrot(s.ship.q, sub(p.pos, s.ship.com))), s.time); };
    const was = foot();
    const f = totalFuel(s.ship);
    for (let i = 0; i < 10 / DT; i++) s.tick(DT);
    expect(totalFuel(s.ship) - f).toBeCloseTo(brewRate(s.ship) * 10, 1);
    s.events.length = 0;
    expect(s.setWarp(brewWarp(s))).toBe(null);
    const room = roomIn(s.ship);
    let n = 0;
    while (s.warp && n++ < 60 / DT) s.tick(DT);
    expect(n * DT).toBeLessThan(11);
    expect(roomIn(s.ship)).toBeLessThan(0.5);
    expect(s.log.did['soup.wisp']).toBeGreaterThan(room);
    expect(s.events.some((e) => e.kind === 'note')).toBe(true);
    expect(brewBlock(s)).toBe('The tanks are full');
    expect(len(sub(foot(), was))).toBeLessThan(0.02);
    // And it can still leave.
    s.setHold('stability');
    s.ctl.throttle = 1;
    if (!s.ship.parts.some((p) => p.lit)) s.stage();
    for (let i = 0; i < 20 / DT; i++) s.tick(DT);
    expect(s.over).toBe(null);
    expect(s.groundHeight()).toBeGreaterThan(100);
  });
  it('a pot can be switched off, survives saving, and does nothing in flight', () => {
    const s = stand('cinder');
    setPots(s.ship, false);
    const f = totalFuel(s.ship);
    for (let i = 0; i < 50; i++) s.tick(DT);
    expect(totalFuel(s.ship)).toBe(f);
    const back = Sim.restore(s.snapshot());
    expect(brewRate(back.ship)).toBe(0);
    setPots(back.ship, true);
    expect(brewRate(back.ship)).toBeGreaterThan(0);
    back.wake();
    expect(brewBlock(back)).not.toBe(null);
  });
  it('time can be sped up on the ground, and it stops at sunrise', () => {
    for (const id of ['cinder', 'marl', 'tessel'] as BodyId[]) {
      const s = stand(id, 0.1, false);
      const where = toFixed(s.body, s.ship.pos, s.time);
      for (let day = 0; day < 4000 && !isDark(s); day++) { s.setWarp(WARPS.indexOf(5000)); for (let i = 0; i < 20; i++) s.tick(DT); }
      s.setWarp(0);
      expect(isDark(s)).toBe(true);
      const at = sunrise(s)!;
      expect(s.waitUntil(at, 'good morning')).toBe(null);
      let n = 0;
      while (s.warp && n++ < 100_000) s.tick(DT);
      expect(Math.abs(s.time - at)).toBeLessThan(5);
      expect(dot(norm(s.ship.pos), SUN_DIR)).toBeGreaterThan(0.1);
      expect(len(sub(toFixed(s.body, s.ship.pos, s.time), where))).toBeLessThan(0.05);
      s.ctl.pitch = 1;
      expect(s.setWarp(3)).not.toBe(null);
    }
  });
});
