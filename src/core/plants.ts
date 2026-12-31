/** Where trees and stones stand, on a hashed grid. The picture is in render/site.ts; Bolts on foot walk round the trunks. */
import { Body, SITE_DIR } from './bodies';
import { biome, dirToFace, faceDir, groundAt } from './terrain';
import { V3, addS, dist, dot, len, norm, reject, scale } from './vec';
import type { Wall } from './yard';

/** How big each sort of thing may be. The order is that of the shapes in render/site.ts. */
export const SIZES: Record<Body['id'], [number, number][]> = {
  fen: [[0.5, 1.6], [0.2, 1.2]],
  tessel: [[0.8, 2.0], [0.8, 1.7], [0.7, 1.5]],
  cinder: [[0.2, 0.9], [0.2, 1.1]],
  crumb: [[0.2, 1.3], [0.15, 0.7]],
  marl: [[0.2, 1.4], [0.2, 0.9]],
  wisp: [[0.2, 0.8], [0.2, 0.8]],
};
export interface Plant { d: V3; height: number; kind: number; size: number; turn: number }
export interface Grid { face: number; i: number; j: number; G: number }

/** The square of the grid that a direction lies in. */
export function squareAt(b: Body, d: V3): Grid {
  const G = Math.round((b.radius * Math.PI) / 2 / (b.id === 'tessel' ? 26 : 11));
  const f = dirToFace(d);
  return { face: f.face, i: Math.floor(((f.s + 1) / 2) * G), j: Math.floor(((f.t + 1) / 2) * G), G };
}

/** What stands in one square, if anything. */
export function plantAt(b: Body, g: Grid): Plant | null {
  const { face, i, j, G } = g;
  if (i < 0 || j < 0 || i >= G || j >= G) return null;
  const hash = (k: number): number => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + face * 7, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const r = hash(0);
  const d = faceDir(face, (2 * (i + 0.1 + 0.8 * hash(1))) / G - 1, (2 * (j + 0.1 + 0.8 * hash(2))) / G - 1);
  if (b.id === 'tessel') {
    // Woods follow the same biome field that tints the ground.
    const wood = 1 - Math.min(1, Math.max(0, (biome(b, d) - 0.36) / 0.2));
    if (r > 0.10 + 0.75 * wood) return null;
    if (dist(d, SITE_DIR) * b.radius < 260) return null;
  } else if (r > 0.55) return null;
  const at = groundAt(b, d);
  if (at.water || (b.id === 'tessel' && (at.height < 14 || at.height > 2200))) return null;
  if (dot(at.normal, d) < 0.86) return null;
  const sizes = SIZES[b.id];
  const kind = Math.min(sizes.length - 1, Math.floor(hash(3) * sizes.length));
  return { d, height: at.height, kind, size: sizes[kind][0] + (sizes[kind][1] - sizes[kind][0]) * hash(4), turn: hash(5) * 6.28 };
}

/** The trees around the last place asked about. */
let near: { key: string; trees: Plant[] } = { key: '', trees: [] };
/** The nearest tree trunk to a body-fixed place, or null when there is none about. Bushes and stones are no obstacle. */
export function trunkAt(b: Body, fixed: V3): Wall | null {
  if (b.id !== 'tessel') return null;
  const u = norm(fixed);
  const g = squareAt(b, u);
  const key = `${g.face} ${g.i} ${g.j}`;
  if (near.key !== key) {
    const trees: Plant[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const p = plantAt(b, { ...g, i: g.i + i, j: g.j + j });
      if (p && p.kind < 2) trees.push(p);
    }
    near = { key, trees };
  }
  let best: Wall | null = null;
  for (const t of near.trees) {
    // Above the crown there is nothing to bump into.
    if (len(fixed) - b.radius - t.height > 4 * t.size) continue;
    const off = reject(addS(fixed, t.d, -(b.radius + t.height)), t.d);
    const l = len(off);
    const gap = l - 0.22 * t.size;
    if (l > 1e-6 && (!best || gap < best.gap)) best = { gap, n: scale(off, 1 / l) };
  }
  return best;
}
