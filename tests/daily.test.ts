import { describe, expect, it } from 'vitest';
import { boardable, climbIn, stepOut } from '../src/core/crew';
import { Daily, daily, dayOf, noteDaily, parseDaily, starCount, streak } from '../src/core/daily';
import { DT, Sim } from '../src/core/sim';
import { len, norm, reject, scale, sub } from '../src/core/vec';
import { comeHome, deorbit, run } from './pilots';

const target = (s: Sim) => s.fleet.find((t) => t.id === s.target)!;
function auto(s: Sim, mode: 'land' | 'dock'): void {
  expect(s.startAuto(mode)).toBeNull();
  while (s.auto && !s.over && s.time < 40_000) { if (!s.warp && !s.warpBlock()) s.setWarp(4); s.tick(DT); s.events.length = 0; }
}
function fly(d: Daily): { s: Sim; stars: boolean[] } {
  const s = d.make();
  expect(d.won(s)).toBe(false);
  if (d.kind === 'land') { auto(s, 'land'); run(s, () => d.won(s), 30); }
  else if (d.kind === 'dock') auto(s, 'dock');
  else if (d.kind === 'drive') run(s, () => d.won(s), 900, () => { s.ctl.walk = norm(reject(sub(target(s).pos, s.ship.pos), norm(s.ship.pos))); });
  else if (d.kind === 'walk') {
    stepOut(s);
    run(s, () => boardable(s)?.ship.id === s.target, 400, () => {
      const gap = sub(target(s).pos, s.ship.pos);
      const want = sub(scale(norm(gap), Math.min(3, Math.max(1.2, Math.sqrt(0.5 * Math.max(0, len(gap) - 5))))), sub(s.ship.vel, target(s).vel));
      s.ctl.walk = scale(want, Math.min(1, 1 / Math.max(1, len(want))));
    });
    climbIn(s, s.target as number);
  } else { deorbit(s, 38_000); comeHome(s); }
  return { s, stars: d.won(s) ? d.stars(s) : [] };
}

describe('the flight of the day', () => {
  // A whole year was flown once this way, with nothing impossible in it. Three rounds of ten keep it honest.
  it('can be flown, whatever the day', () => {
    let second = 0;
    for (let n = 360; n < 390; n++) {
      const d = daily(n);
      const { s, stars } = fly(d);
      expect(s.over, `day ${n}: ${d.brief}`).toBeNull();
      expect(stars[0], `day ${n}: ${d.brief}`).toBe(true);
      if (stars[1]) second++;
      if (d.kind === 'land' || d.kind === 'dock') expect(stars[2]).toBe(false);
      expect(d.tell(s)).not.toMatch(/^0:00|NaN/);
    }
    expect(second).toBeGreaterThanOrEqual(28);
  }, 120_000);
  it('is the same every time it is made, and different from day to day', () => {
    const state = (d: Daily) => JSON.stringify(d.make().ship.pos) + d.brief + d.goals.join();
    for (let n = 0; n < 10; n++) expect(state(daily(n))).toBe(state(daily(n)));
    expect(new Set(Array.from({ length: 30 }, (_, n) => state(daily(n)))).size).toBe(30);
    // Ten days in a row hold every kind once.
    expect(new Set(Array.from({ length: 10 }, (_, n) => `${daily(n + 50).kind} ${daily(n + 50).body}`)).size).toBe(10);
  });
  it('counts days by the calendar, across summer time and New Year', () => {
    expect(dayOf(new Date(2026, 0, 1, 0, 5))).toBe(0);
    expect(dayOf(new Date(2026, 0, 1, 23, 55))).toBe(0);
    expect(dayOf(new Date(2027, 0, 1))).toBe(365);
    for (let n = 0; n < 800; n++) expect(dayOf(new Date(2026, 0, 1 + n, 12))).toBe(n);
  });
  it('keeps the best stars and counts days in a row', () => {
    const b = parseDaily(null);
    expect(streak(b, 5)).toBe(0);
    expect(noteDaily(b, 5, 1, 5)).toBe(true);
    expect(noteDaily(b, 5, 3, 5)).toBe(true);
    expect(noteDaily(b, 5, 2, 5)).toBe(false);
    expect([b.days[5], b.run, streak(b, 6), streak(b, 7)]).toEqual([3, 1, 1, 0]);
    noteDaily(b, 6, 1, 6);
    // Catching up on an old one earns its stars and leaves the run alone.
    noteDaily(b, 2, 2, 6);
    expect([b.run, b.last, b.days[2]]).toEqual([2, 6, 2]);
    noteDaily(b, 9, 1, 9);
    expect([b.run, b.best, starCount(b)]).toEqual([1, 2, 7]);
    expect(parseDaily(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });
  it('shrugs off damaged saves', () => {
    expect(parseDaily({ days: { 1: 9, x: 2, 3: 2, 4: 'a' }, run: -4, last: 'z', best: null })).toEqual({ days: { 3: 2 }, run: 0, last: -1e6, best: 0 });
    expect(parseDaily([1]).run).toBe(0);
  });
  it('does not restart its clock when a Bolt climbs into another ship', () => {
    const d = daily(Array.from({ length: 10 }, (_, n) => n).find((n) => daily(n).kind === 'walk')!);
    const { s } = fly(d);
    expect(s.time).toBeGreaterThan(10);
    expect(d.tell(s)).not.toBe('0:00');
  });
});

it('a day that seems to go back over the date line keeps the run', () => {
  const b = parseDaily({ days: {}, run: 3, last: 12, best: 3 });
  expect(streak(b, 11)).toBe(3);
  noteDaily(b, 11, 2, 11);
  expect([b.run, b.last]).toEqual([3, 12]);
  noteDaily(b, 13, 2, 13);
  expect(b.run).toBe(4);
});
