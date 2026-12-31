import { expect, it } from 'vitest';
import { BODIES } from '../src/core/bodies';
import { keepOut, roundTrip, standClear } from '../src/core/lookout';
import { add, dot, len, norm, scale, v3 } from '../src/core/vec';

const R = 500_000;
const KEEP = R * 1.06;
const world = [{ at: v3(), keep: KEEP }];
const dirs = Array.from({ length: 400 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 400;
  const r = Math.sqrt(1 - y * y);
  return v3(Math.cos(i * 2.399963) * r, y, Math.sin(i * 2.399963) * r);
});

it('keeps the map camera out of the ground wherever it looks from', () => {
  for (const alt of [-20_000, 0, 5000, 100_000, 900_000]) for (const d of [2000, 60_000, 300_000, 900_000, 2_000_000]) for (const u of dirs) {
    const f = scale(norm(v3(1, 0.3, -0.5)), R + alt);
    const c = standClear(f, u, d, world);
    expect(len(add(f, scale(c.u, c.d)))).toBeGreaterThan(KEEP * 0.9999);
    expect(len(c.u)).toBeCloseTo(1, 6);
  }
});

it('leaves a camera with room to spare alone, and never backs off further than it must', () => {
  const f = v3(R + 100_000, 0, 0);
  expect(standClear(f, v3(1, 0, 0), 60_000, world)).toEqual({ u: v3(1, 0, 0), d: 60_000 });
  const low = standClear(f, norm(v3(-1, 0.4, 0)), 200_000, world);
  expect(low.d).toBe(200_000);
  expect(dot(low.u, norm(v3(0, 1, 0)))).toBeGreaterThan(0);
  // Straight up from underneath, there is no side to prefer.
  expect(len(add(f, scale(standClear(f, v3(-1, 0, 0), 200_000, world).u, 200_000)))).toBeGreaterThan(KEEP * 0.9999);
});

it('moves smoothly while the camera is dragged down toward the ground', () => {
  const f = v3(0, R + 80_000, 0);
  let was = standClear(f, v3(0, 1, 0), 400_000, world).u;
  for (let a = 1; a < 179; a++) {
    const t = (a * Math.PI) / 180;
    const now = standClear(f, v3(Math.sin(t), Math.cos(t), 0), 400_000, world).u;
    expect(Math.acos(Math.min(1, dot(was, now)))).toBeLessThan(0.0176);
    was = now;
  }
});

it('stays above the highest ground of every world', () => {
  for (const b of Object.values(BODIES)) expect(keepOut(b)).toBeGreaterThan(b.radius + b.maxTerrain);
});

it('moves from one side of a world to the other around it', () => {
  const a = v3(R + 100_000, 0, 0);
  for (const b of [v3(-R - 300_000, 0, 0), v3(-R - 100_000, 5, 0), v3(0, 0, R + 50_000), a]) {
    let was = a;
    for (let k = 0; k <= 1.0001; k += 0.01) {
      const p = roundTrip(a, b, Math.min(1, k));
      expect(len(p)).toBeGreaterThan(R + 49_000);
      expect(len(add(p, scale(was, -1)))).toBeLessThan(R * 0.06);
      was = p;
    }
    expect(len(add(was, scale(b, -1)))).toBeLessThan(1);
  }
  expect(roundTrip(a, v3(), 0.5)).toEqual(v3(a.x / 2, 0, 0));
});
