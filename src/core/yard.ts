/** The buildings around the launch pad, as simple solid shapes that ships and Bolts bump into. The picture is in render/site.ts. */
import { Body, SITE_DIR, SITE_HEIGHT, localFrame } from './bodies';
import { V3, addS, dot, len, norm, scale, sub, v3 } from './vec';

export interface Wall { /** distance to the surface, below zero inside */ gap: number; /** outward, body-fixed */ n: V3 }
type Shape = (p: V3) => Wall;

const F = localFrame(SITE_DIR);
/** The site's own axes: x east, y up, z south. */
const local = (r: V3): V3 => v3(dot(r, F.east), dot(r, F.up), -dot(r, F.north));
const world = (r: V3): V3 => addS(addS(scale(F.east, r.x), F.up, r.y), F.north, -r.z);
/** Of two walls that both bound a shape, the one that is nearer to being crossed. */
const both = (a: Wall, b: Wall): Wall => (a.gap > b.gap ? a : b);

const barrel = (x: number, z: number, r: number, h: number): Shape => (p) => {
  const d = Math.hypot(p.x - x, p.z - z);
  return both({ gap: d - r, n: d > 1e-6 ? v3((p.x - x) / d, 0, (p.z - z) / d) : v3(1, 0, 0) }, { gap: p.y - h, n: v3(0, 1, 0) });
};
const ball = (c: V3, r: number): Shape => (p) => { const d = sub(p, c); const l = len(d); return { gap: l - r, n: l > 1e-6 ? scale(d, 1 / l) : v3(0, 1, 0) }; };
/** Half a tube lying north to south. */
const arch = (z: number, w: number, h: number, half: number): Shape => (p) => {
  const g = v3((2 * p.x) / (w * w), (2 * p.y) / (h * h), 0);
  const q = (p.x / w) ** 2 + (p.y / h) ** 2;
  const l = Math.max(len(g), 0.02);
  const dz = p.z - z;
  return both({ gap: (q - 1) / l, n: q > 1e-6 ? norm(g) : v3(0, 1, 0) }, { gap: Math.abs(dz) - half, n: v3(0, 0, dz < 0 ? -1 : 1) });
};

export const TOWER = -11.2;
export const LAMPS = Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2 + 0.5; return { a, x: Math.cos(a) * 34, z: Math.sin(a) * 34 }; });
const SHAPES: Shape[] = [
  barrel(TOWER, 0, 1.4, 29.6),
  arch(130, 17, 14.62, 20.5),
  barrel(-78, 46, 9.6, 7.4), barrel(-78, 46, 4.6, 15),
  ...LAMPS.map(({ x, z }) => barrel(x, z, 0.16, 9.2)),
  ...[58, 73, 88].map((x) => ball(v3(x, 7, 30), 5)),
];

/** The nearest building to a body-fixed place, or null when there is none about. */
export function wallAt(b: Body, fixed: V3): Wall | null {
  if (b.id !== 'tessel' || dot(fixed, SITE_DIR) < b.radius || Math.abs(dot(fixed, F.east)) > 200 || Math.abs(dot(fixed, F.north)) > 200) return null;
  const p = local(sub(fixed, scale(SITE_DIR, b.radius + SITE_HEIGHT)));
  if (p.y > 60) return null;
  let best: Wall | null = null;
  for (const s of SHAPES) { const w = s(p); if (!best || w.gap < best.gap) best = w; }
  return best && { gap: best.gap, n: world(best.n) };
}
