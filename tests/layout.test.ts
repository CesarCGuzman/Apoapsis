import { describe, expect, it } from 'vitest';
import { hangarAdvice, lessonRocket } from '../src/core/lesson';
import { layoutFor, phrase } from '../src/ui/layout';
import { leverValue, stickCurve } from '../src/ui/pad';

describe('layout', () => {
  const at = (w: number, h: number, more = {}) => layoutFor({ w, h, touch: true, ui: 1, ...more });

  it('gives every phone, tablet and foldable a layout whose controls fit', () => {
    const screens = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [344, 882], [412, 1004], [690, 829], [768, 1024], [820, 1180], [1024, 1366], [540, 720], [800, 800], [412, 440]];
    for (const [a, b] of screens) for (const [w, h] of [[a, b], [b, a]]) for (const ui of [0.9, 1, 1.3]) {
      const L = at(w, h, { ui });
      // Widths and heights, in root font sizes, that the style sheet is drawn for.
      expect(w / L.rem).toBeGreaterThanOrEqual((L.tall ? 25.5 : 43) - 1e-6);
      expect(h / L.rem).toBeGreaterThanOrEqual((L.tall ? 47 : 24) - 1e-6);
      if (Math.min(w, h) >= 360 && Math.max(w, h) >= 640 && ui === 1) expect(2.8 * L.rem).toBeGreaterThan(36);
    }
  });
  it('turns with the device', () => {
    expect(at(390, 844).tall).toBe(true);
    expect(at(844, 390).tall).toBe(false);
    expect(at(690, 829).tall).toBe(true);
    expect(at(829, 690).tall).toBe(false);
  });
  it('puts the controls below the crease of a half-folded screen', () => {
    const L = at(829, 690, { fold: 345 });
    expect(L.tabletop && L.tall).toBe(true);
  });
  it('leaves room for a notch', () => {
    const L = at(844, 390, { safe: { top: 0, right: 59, bottom: 21, left: 59 } });
    expect((844 - 118) / L.rem).toBeGreaterThanOrEqual(43);
    expect((390 - 21) / L.rem).toBeGreaterThanOrEqual(24);
  });
  it('keeps the desktop layout for a mouse, down to a very small window', () => {
    expect(layoutFor({ w: 1360, h: 768, touch: false, ui: 1 })).toMatchObject({ touch: false, rem: 16 });
    expect(layoutFor({ w: 420, h: 700, touch: false, ui: 1 }).touch).toBe(true);
  });
});

describe('touch controls', () => {
  it('rests at zero, reaches full deflection and is gentle near the middle', () => {
    expect(stickCurve(0.05, 0.05)).toEqual({ x: 0, y: 0 });
    expect(stickCurve(1, 0).x).toBeCloseTo(1);
    expect(stickCurve(0, -1).y).toBeCloseTo(-1);
    expect(stickCurve(0.4, 0).x).toBeLessThan(0.3);
  });
  it('hits exactly zero and full throttle at the ends', () => {
    expect([leverValue(-1), leverValue(0.05), leverValue(0.96), leverValue(2)]).toEqual([0, 0, 1, 1]);
    expect(leverValue(0.5)).toBeCloseTo(0.5);
  });
  it('words the tutorial for fingers or for keys', () => {
    const s = 'Press [[Space|Stage]], then click.';
    expect(phrase(s, false)).toBe('Press Space, then click.');
    expect(phrase(s, true)).toBe('Press Stage, then tap.');
    const a = hangarAdvice({ design: lessonRocket(), held: 'decS', sym: 1, tab: 'structure', looked: true, read: false });
    expect(phrase(a.text, true)).not.toMatch(/\[\[|\|/);
    expect(phrase(a.text, false)).toContain('click');
  });
});
