import { describe, expect, it } from 'vitest';
import { bars, notes, TUNES } from '../src/core/score';

describe('tunes', () => {
  for (const [name, t] of Object.entries(TUNES)) {
    it(`${name} is in tune, in time and has a rest`, () => {
      const N = bars(t);
      for (const v of [t.a, t.b]) {
        expect(v.chords).toHaveLength(4);
        expect(new Set(v.line.map((l) => l.length)).size).toBe(1);
      }
      let quiet = 0;
      for (let b = 0; b < N * 2; b++) {
        const ns = notes(t, b);
        if (!ns.length) quiet++;
        for (const n of ns) {
          expect(t.scale).toContain((((n.pitch - t.key) % 12) + 12) % 12);
          expect(n.at).toBeGreaterThanOrEqual(0);
          expect(n.at).toBeLessThan(1);
          expect(n.at + n.len).toBeLessThanOrEqual(1.05);
          // Phone speakers give nothing much below 100 Hz, so the tune itself has to sit well above.
          if (n.kind === 'tune') { expect(n.pitch).toBeGreaterThanOrEqual(19); expect(n.pitch).toBeLessThanOrEqual(56); }
        }
      }
      expect(quiet).toBeGreaterThan(0);
      expect(notes(t, N, () => 0)).toEqual(notes(t, 0, () => 0));
    });
  }
  it('every tune hides the theme', () => {
    for (const t of Object.values(TUNES)) {
      const heard = [t.a, t.b].map((v) => v.line.join('').replace(/[.-]/g, ''));
      expect(heard.some((h) => h.includes('0247') || h.includes('7420'))).toBe(true);
    }
  });
});
