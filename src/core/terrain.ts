/**
 * Terrain heights. The renderer builds meshes from `gridHeight` on nested cube-sphere grids, and the
 * physics intersects the exact triangles of the finest grid, so what you see is what you land on.
 */
import { BITE_DIR, Body, BodyId, KETTLE_DIR, PAD_RADIUS, PAD_TOP, SITE_DIR, SITE_HEIGHT } from './bodies';
import { craters, fbm, noise3, ridged } from './noise';
import { V3, add, cross, dot, len, norm, scale, smoothstep, sub, v3 } from './vec';

export const CHUNK_RES = 32;

function tesselHeight(x: number, y: number, z: number, fine: number): number {
  const wx = noise3(x * 2.1 + 5, y * 2.1, z * 2.1, 11) * 0.35;
  const wy = noise3(x * 2.1, y * 2.1 + 9, z * 2.1, 12) * 0.35;
  const c = fbm(x * 1.5 + wx, y * 1.5 + wy, z * 1.5 - wx, 7, 3, 0.52, fine / 1.5) + 0.03;
  let h: number;
  if (c < 0) {
    h = -4200 * smoothstep(0, 0.32, -c) + c * 900;
  } else {
    const land = smoothstep(0, 0.12, c);
    const mask = smoothstep(0.02, 0.32, fbm(x * 3.1 + 7, y * 3.1, z * 3.1, 3, 21) + c * 0.35);
    const mtn = ridged(x * 11, y * 11, z * 11, 7, 31, fine / 11);
    const hills = fbm(x * 55, y * 55, z * 55, 6, 41, 0.5, fine / 55);
    h = c * 1500 + land * (mask * mtn * 5200 + (hills + 0.25) * 420 * (0.35 + 0.65 * mask));
  }
  if (fine > 2600) h += fbm(x * 2600, y * 2600, z * 2600, 6, 51, 0.5, fine / 2600) * 26 * smoothstep(-40, 60, h);
  const dx = x - SITE_DIR.x;
  const dy = y - SITE_DIR.y;
  const dz = z - SITE_DIR.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * 500_000;
  if (d < 6000) {
    const k = smoothstep(700, 6000, d);
    h = SITE_HEIGHT + (h - SITE_HEIGHT) * k;
  }
  return h;
}

const CINDER_CRATERS: [number, number, number, number][] = [
  // cells per body radius, seed, density, depth
  [2.6, 101, 0.75, 0.16],
  [5.3, 102, 0.6, 0.2],
  [11, 103, 0.6, 0.24],
  [23, 104, 0.6, 0.26],
  [51, 105, 0.55, 0.26],
  [118, 106, 0.55, 0.24],
  [270, 107, 0.5, 0.22],
  [620, 108, 0.5, 0.18],
  [1500, 109, 0.45, 0.14],
  [3700, 110, 0.4, 0.1],
];

function cinderHeight(x: number, y: number, z: number, fine: number): number {
  const base = fbm(x * 1.7, y * 1.7, z * 1.7, 5, 61);
  const mare = smoothstep(-0.02, -0.2, base);
  let h = base * 2600 * (1 - 0.55 * mare);
  for (const [f, seed, den, depth] of CINDER_CRATERS) {
    if (f * 4 > fine) break;
    const rough = f < 60 ? 1 - 0.75 * mare : 1;
    h += craters(x, y, z, f, seed, den, depth) * (150_000 / f) * rough;
  }
  if (fine > 900) h += fbm(x * 900, y * 900, z * 900, 6, 71, 0.5, fine / 900) * 14;
  return h;
}

function wispHeight(x: number, y: number, z: number, fine: number): number {
  const wx = noise3(x * 3, y * 3, z * 3, 81) * 0.3;
  const base = fbm(x * 2.2 + wx, y * 2.2, z * 2.2 - wx, 5, 82) * 1100;
  const crack = (f: number, seed: number, width: number): number => {
    if (f / width > fine * 1.6) return 0;
    const n = Math.abs(noise3(x * f + wx, y * f - wx, z * f + wx, seed));
    return n < width ? 1 - smoothstep(0, width, n) : 0;
  };
  let h = base;
  h -= crack(3.1, 83, 0.07) * 330;
  h -= crack(7.7, 84, 0.08) * 140;
  h -= crack(21, 85, 0.09) * 45;
  h += ridged(x * 26, y * 26, z * 26, 4, 86, fine / 26) * 110 * smoothstep(-0.05, 0.25, noise3(x * 4, y * 4, z * 4, 87));
  h += craters(x, y, z, 9, 88, 0.2, 0.14) * (60_000 / 9);
  h += craters(x, y, z, 47, 89, 0.25, 0.14) * (60_000 / 47);
  if (fine > 420) h += fbm(x * 420, y * 420, z * 420, 6, 90, 0.5, fine / 420) * 9;
  return h;
}

/** Low, rounded country with dunes, broad valleys and shallow tar seas. */
function fenHeight(x: number, y: number, z: number, fine: number): number {
  const wx = noise3(x * 2.4, y * 2.4, z * 2.4, 91) * 0.4;
  const c = fbm(x * 1.9 + wx, y * 1.9 - wx, z * 1.9, 6, 92, 0.5, fine / 1.9) + 0.06;
  if (c < 0) return Math.max(-160, c * 1300);
  const land = smoothstep(0, 0.1, c);
  const mesa = smoothstep(0.02, 0.09, fbm(x * 7, y * 7, z * 7, 4, 93, 0.5, fine / 7)) * 520 * smoothstep(0.08, 0.2, c);
  let h = c * 1900 + mesa + land * (0.25 + fbm(x * 40, y * 40, z * 40, 5, 94, 0.5, fine / 40)) * 160;
  if (fine > 300) {
    // Dunes line up with the wind, which blows along the parallels.
    const n = noise3(x * 60, y * 60, z * 60, 95);
    h += (1 - Math.abs(Math.sin((y * 420 + n * 2.6)))) ** 2 * 34 * land * smoothstep(0.02, -0.06, fbm(x * 5, y * 5, z * 5, 3, 96));
  }
  if (fine > 1200) h += fbm(x * 1200, y * 1200, z * 1200, 5, 97, 0.5, fine / 1200) * 9 * land;
  return h;
}

/** Half the size of the hollow, in radians as seen from the middle of the moon. */
const BITE = 0.6;
/** A lopsided lump with one enormous bite out of it. */
function crumbHeight(x: number, y: number, z: number, fine: number): number {
  let h = fbm(x * 1.05 + 3, y * 1.05, z * 1.05, 3, 301, 0.42) * 3000 - 150;
  h += fbm(x * 6, y * 6, z * 6, 4, 302, 0.42, fine / 6) * 240;
  for (const [f, seed, den, depth] of CRUMB_CRATERS) {
    if (f * 4 > fine) break;
    h += craters(x, y, z, f, seed, den, depth) * (15_000 / f);
  }
  // Seen from the middle of the moon: 0 at the centre of the bite, 1 at its edge.
  const dx = x - BITE_DIR.x;
  const dy = y - BITE_DIR.y;
  const dz = z - BITE_DIR.z;
  const a = (2 * Math.asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 2))) / BITE;
  if (a < 1.5) {
    const lip = smoothstep(1.5, 1, a) * smoothstep(0.82, 1, a) * 420;
    const inside = smoothstep(1.02, 0.35, a);
    h = h * (1 - 0.8 * inside) - 1900 * inside + lip;
  }
  if (fine > 100) h += fbm(x * 100, y * 100, z * 100, 6, 303, 0.5, fine / 100) * 9;
  return Math.min(2100, h);
}
/** Is this spot down on the floor of the bite? */
export const inBite = (d: V3): boolean => dot(d, BITE_DIR) > Math.cos(BITE * 0.72);
const CRUMB_CRATERS: [number, number, number, number][] = [
  [4.3, 311, 0.5, 0.13], [9.7, 312, 0.5, 0.17], [22, 313, 0.5, 0.18], [55, 314, 0.45, 0.17], [140, 315, 0.4, 0.14], [390, 316, 0.35, 0.1],
];

/** Angle between two directions, in radians. */
const angle = (x: number, y: number, z: number, d: V3): number => 2 * Math.asin(Math.min(1, Math.hypot(x - d.x, y - d.y, z - d.z) / 2));
/** Old Kettle's foot and mouth, in radians as seen from the middle of Marl. */
const KETTLE = 0.21;
const MOUTH = 0.028;
/** Flat steps with steep risers, like a canyon wall. */
const steps = (d: number, n: number): number => { const k = d * n; const f = Math.floor(k); return (f + smoothstep(0.55, 1, k - f)) / n; };
const MARL_CRATERS: [number, number, number, number][] = [
  [4.1, 411, 0.35, 0.07], [9.3, 412, 0.35, 0.11], [21, 413, 0.35, 0.14], [52, 414, 0.35, 0.16], [130, 415, 0.3, 0.16], [340, 416, 0.3, 0.14], [900, 417, 0.3, 0.12],
];
/** Red uplands and wide plains, a canyon that runs half way round, and one enormous volcano. */
function marlHeight(x: number, y: number, z: number, fine: number): number {
  const wx = noise3(x * 2.3, y * 2.3, z * 2.3, 401) * 0.32;
  const wz = noise3(x * 2.3, y * 2.3 + 7, z * 2.3, 402) * 0.32;
  const base = fbm(x * 1.4 + wx, y * 1.4, z * 1.4 - wz, 5, 403, 0.5);
  const up = smoothstep(-0.05, 0.16, base);
  let h = base * 2600 + up * 700;
  for (const [f, seed, den, depth] of MARL_CRATERS) {
    if (f * 4 > fine) break;
    h += craters(x, y, z, f, seed, den, depth) * (300_000 / f) * (0.35 + 0.65 * up);
  }
  // The great canyon follows one long wandering line, with smaller ones feeding into it.
  const line = Math.abs(noise3(x * 1.15 + wx + 4, y * 1.7 + wz, z * 1.15, 404));
  const wide = 0.055;
  if (line < wide * 1.6) {
    const d = steps(1 - smoothstep(wide * 0.3, wide * 1.35, line), 4);
    h = h * (1 - 0.7 * d) - 3300 * d;
  }
  const gully = Math.abs(noise3(x * 6.2 + wx * 3, y * 6.2, z * 6.2 + wz * 3, 405));
  if (gully < 0.07 && fine > 60) h -= steps(1 - smoothstep(0.012, 0.07, gully), 3) * 850 * smoothstep(wide * 5, wide * 1.5, line);
  const a = angle(x, y, z, KETTLE_DIR);
  if (a < KETTLE) {
    const k = 1 - a / KETTLE;
    const cone = 10_200 * (1 - Math.max(a, MOUTH) / KETTLE) ** 1.35;
    h = h * (1 - smoothstep(0, 0.35, k)) + cone;
    // A flat floor inside a sheer rim.
    h -= smoothstep(MOUTH * 1.06, MOUTH * 0.86, a) * 2300;
    h += ridged(x * 60, y * 60, z * 60, 4, 406, fine / 60) * 160 * smoothstep(0, 0.2, k) * smoothstep(MOUTH, MOUTH * 1.3, a);
  }
  if (fine > 90) h += fbm(x * 90, y * 90, z * 90, 5, 407, 0.5, fine / 90) * 130 * (0.3 + 0.7 * up);
  if (fine > 1500) h += fbm(x * 1500, y * 1500, z * 1500, 6, 408, 0.5, fine / 1500) * 10;
  return Math.min(9400, h);
}
/** Is this spot inside Old Kettle's mouth? */
export const inKettle = (d: V3): boolean => dot(d, KETTLE_DIR) > Math.cos(MOUTH * 0.95);

const HEIGHT: Record<BodyId, (x: number, y: number, z: number, fine: number) => number> = {
  tessel: tesselHeight,
  cinder: cinderHeight,
  wisp: wispHeight,
  crumb: crumbHeight,
  fen: fenHeight,
  marl: marlHeight,
};

/**
 * Continuous terrain height in metres relative to the reference radius; negative over Tessel's sea floor.
 * `cell` is the sample spacing in metres: features too small for it are skipped, which keeps distant
 * terrain cheap and free of aliasing. Collision always uses the full-detail default.
 */
export const rawHeight = (b: Body, dir: V3, cell = 0): number =>
  HEIGHT[b.id](dir.x, dir.y, dir.z, cell > 4 ? b.radius / cell : Infinity);

/** Large-scale tint variation used only for colouring, 0..1. */
export function biome(b: Body, d: V3): number {
  const s = b.id === 'tessel' ? 201 : b.id === 'cinder' ? 211 : b.id === 'wisp' ? 221 : b.id === 'crumb' ? 251 : b.id === 'marl' ? 261 : 241;
  const f = b.id === 'tessel' ? 3.3 : 2.4;
  let v = 0.5 + fbm(d.x * f, d.y * f, d.z * f, 5, s) * 1.25;
  if (b.id === 'tessel') {
    // The launch coast is green country.
    const e = (d.x - SITE_DIR.x) ** 2 + (d.y - SITE_DIR.y) ** 2 + (d.z - SITE_DIR.z) ** 2;
    if (e < 0.03) v += (0.40 + fbm(d.x * 90, d.y * 90, d.z * 90, 4, 231) * 0.45 - v) * Math.exp(-e / 0.004);
  }
  return Math.min(1, Math.max(0, v));
}

// ---- cube-sphere mapping -------------------------------------------------------------------------

export interface FaceBasis { n: V3; u: V3; v: V3 }
/** u x v = n for each face, so grid triangles wind outward. */
export const FACES: FaceBasis[] = [
  { n: v3(1, 0, 0), u: v3(0, 0, -1), v: v3(0, 1, 0) },
  { n: v3(-1, 0, 0), u: v3(0, 0, 1), v: v3(0, 1, 0) },
  { n: v3(0, 1, 0), u: v3(1, 0, 0), v: v3(0, 0, -1) },
  { n: v3(0, -1, 0), u: v3(1, 0, 0), v: v3(0, 0, 1) },
  { n: v3(0, 0, 1), u: v3(1, 0, 0), v: v3(0, 1, 0) },
  { n: v3(0, 0, -1), u: v3(-1, 0, 0), v: v3(0, 1, 0) },
];

const Q = Math.PI / 4;
/** Unit direction for face coordinates s, t in -1..1 (tangent-warped for even cells). */
export function faceDir(face: number, s: number, t: number): V3 {
  const f = FACES[face];
  const a = Math.tan(s * Q);
  const b = Math.tan(t * Q);
  const k = 1 / Math.sqrt(1 + a * a + b * b);
  return v3(
    (f.n.x + f.u.x * a + f.v.x * b) * k,
    (f.n.y + f.u.y * a + f.v.y * b) * k,
    (f.n.z + f.u.z * a + f.v.z * b) * k,
  );
}

export function dirToFace(d: V3): { face: number; s: number; t: number } {
  const ax = Math.abs(d.x);
  const ay = Math.abs(d.y);
  const az = Math.abs(d.z);
  let face: number;
  if (ax >= ay && ax >= az) face = d.x > 0 ? 0 : 1;
  else if (ay >= az) face = d.y > 0 ? 2 : 3;
  else face = d.z > 0 ? 4 : 5;
  const f = FACES[face];
  const n = dot(d, f.n);
  return { face, s: Math.atan(dot(d, f.u) / n) / Q, t: Math.atan(dot(d, f.v) / n) / Q };
}

/** Number of finest grid cells along a cube face edge. */
export const gridSize = (b: Body): number => CHUNK_RES * 2 ** b.maxLevel;

const caches: Record<BodyId, Map<number, number>> = { tessel: new Map(), cinder: new Map(), wisp: new Map(), crumb: new Map(), fen: new Map(), marl: new Map() };

/** Terrain height at a finest-grid vertex. Shared by mesh building and collision. */
export function gridHeight(b: Body, face: number, i: number, j: number): number {
  const N = gridSize(b);
  const key = (face * (N + 1) + i) * (N + 1) + j;
  const cache = caches[b.id];
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const h = rawHeight(b, faceDir(face, (2 * i) / N - 1, (2 * j) / N - 1));
  if (cache.size > 60_000) cache.clear();
  cache.set(key, h);
  return h;
}

export interface Ground {
  /** surface height above the reference radius, metres (0 on open water) */
  height: number;
  /** outward surface normal, body-fixed frame */
  normal: V3;
  water: boolean;
}

/** The solid (or liquid) surface under a body-fixed direction, measured on the finest visible triangles. */
export function groundAt(b: Body, dirIn: V3): Ground {
  const dir = norm(dirIn);
  if (b.id === 'tessel') {
    const off = sub(scale(dir, b.radius), scale(SITE_DIR, b.radius));
    if (len(off) < PAD_RADIUS) return { height: PAD_TOP, normal: dir, water: false };
  }
  const { face, s, t } = dirToFace(dir);
  const N = gridSize(b);
  const gx = Math.min(N - 1e-9, Math.max(0, ((s + 1) / 2) * N));
  const gy = Math.min(N - 1e-9, Math.max(0, ((t + 1) / 2) * N));
  const i = Math.floor(gx);
  const j = Math.floor(gy);
  const lower = gx - i + (gy - j) < 1;
  const vert = (a: number, c: number): V3 => {
    const h = gridHeight(b, face, a, c);
    return scale(faceDir(face, (2 * a) / N - 1, (2 * c) / N - 1), b.radius + (b.hasOcean ? Math.max(h, 0) : h));
  };
  if (b.hasOcean) {
    const h0 = gridHeight(b, face, i, j);
    const h1 = gridHeight(b, face, i + 1, j);
    const h2 = gridHeight(b, face, i, j + 1);
    const h3 = gridHeight(b, face, i + 1, j + 1);
    if (h0 <= 0 && h1 <= 0 && h2 <= 0 && h3 <= 0) return { height: 0, normal: dir, water: true };
  }
  const p1 = vert(i + 1, j);
  const p2 = vert(i, j + 1);
  const p0 = lower ? vert(i, j) : vert(i + 1, j + 1);
  let n = norm(cross(sub(p1, p0), sub(p2, p0)));
  if (dot(n, dir) < 0) n = scale(n, -1);
  const denom = dot(n, dir);
  const r = dot(n, p0) / denom;
  return { height: r - b.radius, normal: n, water: false };
}

/** Cheap approximate height for camera limits, altimeters far from the ground and warp planning. */
export const roughHeight = (b: Body, dirIn: V3): number => {
  const h = rawHeight(b, norm(dirIn));
  return b.hasOcean ? Math.max(0, h) : h;
};

/** Body-fixed position of a point on the surface. */
export const surfacePoint = (b: Body, dir: V3, above = 0): V3 => {
  const d = norm(dir);
  return add(scale(d, b.radius + groundAt(b, d).height), scale(d, above));
};
