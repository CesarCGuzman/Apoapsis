/** Where the map camera may stand: always outside every world, whatever it looks at. */
import type { Body } from './bodies';
import { V3, add, addS, cross, dot, len, norm, scale, sub, v3 } from './vec';

/** A world, and how far from its centre the camera has to stay */
export interface Ball { at: V3; keep: number }

/** Clear of the low air, and of the highest hills: on a small moon those are a good part of its size. */
export const keepOut = (b: Pick<Body, 'radius' | 'maxTerrain'>): number => Math.max(b.radius * 1.06, b.radius + b.maxTerrain * 1.1);

/**
 * The camera looks at `focus` from the direction `u` (a unit vector) and the distance `d`. When that spot is inside a
 * world, swing it round toward the sky above the focus, only as far as needed. The distance is kept, so the view never
 * jumps and nothing gets between the camera and what it looks at.
 */
export function standClear(focus: V3, u: V3, d: number, worlds: Ball[]): { u: V3; d: number } {
  let dir = u;
  let far = d;
  for (const w of worlds) {
    const keep = w.keep;
    const o = sub(focus, w.at);
    const R = len(o);
    if (len(add(o, scale(dir, far))) >= keep) continue;
    // Close to the ground there is no room at all until the camera backs off.
    far = Math.max(far, (keep - R) * 1.02);
    if (R < 1) continue;
    const up = scale(o, 1 / R);
    const least = Math.min(1, (keep * keep - R * R - far * far) / (2 * R * far));
    if (dot(dir, up) >= least) continue;
    let side = addS(dir, up, -dot(dir, up));
    if (len(side) < 1e-6) side = cross(up, Math.abs(up.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0));
    dir = norm(add(scale(up, least), scale(norm(side), Math.sqrt(Math.max(0, 1 - least * least)))));
  }
  return { u: dir, d: far };
}

/** A point on the way from `a` to `b` (0..1), both measured from a world's centre. It goes round the world, never through it. */
export function roundTrip(a: V3, b: V3, k: number): V3 {
  const ra = len(a);
  const rb = len(b);
  // From or to the middle there is nothing to go round.
  if (ra < 1e-3 || rb < 1e-3) return add(scale(a, 1 - k), scale(b, k));
  const p = scale(a, 1 / ra);
  const q = scale(b, 1 / rb);
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(p, q)))) * k;
  let side = addS(q, p, -dot(p, q));
  // Exactly opposite, every way round is as short.
  if (len(side) < 1e-6) side = cross(p, Math.abs(p.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0));
  return scale(add(scale(p, Math.cos(angle)), scale(norm(side), Math.sin(angle))), ra + (rb - ra) * k);
}
