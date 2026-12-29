/** Seeded gradient noise on an integer lattice. Deterministic across browsers and Node. */
function hash(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(iz, 0x5bd1e995) ^ Math.imul(seed, 0x1b873593);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

function grad(h: number, x: number, y: number, z: number): number {
  switch (h & 15) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x + z;
    case 5: return -x + z;
    case 6: return x - z;
    case 7: return -x - z;
    case 8: return y + z;
    case 9: return -y + z;
    case 10: return y - z;
    case 11: return -y - z;
    case 12: return x + y;
    case 13: return -y + z;
    case 14: return -x + y;
    default: return -y - z;
  }
}

/** Roughly -1..1, zero mean. */
// Fisher-Yates shuffled lattice table; 12 bits keeps repeats far apart even for the finest octaves.
const M = 4095;
const P = (() => {
  const p = new Uint16Array(4096);
  for (let i = 0; i < 4096; i++) p[i] = i;
  for (let i = 4095; i > 0; i--) {
    const j = hash(i, 7, 13, 1) % (i + 1);
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  return p;
})();

export function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const z0 = P[(iz + seed * 131) & M];
  const z1 = P[(iz + 1 + seed * 131) & M];
  const y00 = P[(iy + z0) & M];
  const y10 = P[(iy + 1 + z0) & M];
  const y01 = P[(iy + z1) & M];
  const y11 = P[(iy + 1 + z1) & M];
  const a = grad(P[(ix + y00) & M], fx, fy, fz);
  const b = grad(P[(ix + 1 + y00) & M], fx - 1, fy, fz);
  const c = grad(P[(ix + y10) & M], fx, fy - 1, fz);
  const d = grad(P[(ix + 1 + y10) & M], fx - 1, fy - 1, fz);
  const e = grad(P[(ix + y01) & M], fx, fy, fz - 1);
  const f = grad(P[(ix + 1 + y01) & M], fx - 1, fy, fz - 1);
  const g = grad(P[(ix + y11) & M], fx, fy - 1, fz - 1);
  const h = grad(P[(ix + 1 + y11) & M], fx - 1, fy - 1, fz - 1);
  const ab = a + (b - a) * u;
  const cd = c + (d - c) * u;
  const ef = e + (f - e) * u;
  const gh = g + (h - g) * u;
  const p = ab + (cd - ab) * v;
  const q = ef + (gh - ef) * v;
  return p + (q - p) * w;
}

/** `fine` is the highest lattice frequency worth sampling, relative to this call's base frequency. */
export function fbm(x: number, y: number, z: number, octaves: number, seed: number, gain = 0.5, fine = Infinity): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    if (f < fine) sum += amp * noise3(x * f + i * 17.3, y * f - i * 9.1, z * f + i * 5.7, seed + i);
    total += amp;
    amp *= gain;
    f *= 2.03;
  }
  return sum / total;
}

/** Sharp crests, 0..1. */
export function ridged(x: number, y: number, z: number, octaves: number, seed: number, fine = Infinity): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let f = 1;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = f < fine ? 1 - Math.abs(noise3(x * f, y * f, z * f, seed + i)) * 1.6 : 0.62;
    n = n < 0 ? 0 : n * n;
    sum += amp * n * prev;
    total += amp;
    prev = Math.min(1, n * 1.4);
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / total;
}

/**
 * One size class of craters. Each lattice cell may hold one bowl that fits entirely inside it,
 * so a single cell lookup is enough and the field is continuous.
 * Returns height in units of the crater radius measured in cells; multiply by the cell size in metres.
 */
export function craters(x: number, y: number, z: number, f: number, seed: number, density: number, depth: number): number {
  const px = x * f;
  const py = y * f;
  const pz = z * f;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);
  const h = hash(ix, iy, iz, seed);
  if ((h & 1023) / 1024 > density) return 0;
  const R = 0.13 + 0.11 * (((h >>> 10) & 255) / 255);
  const j = 0.5 - 1.7 * R;
  const h2 = hash(iz, ix, iy, seed + 77);
  const cx = ix + 0.5 + j * (((h2 & 255) / 127.5) - 1);
  const cy = iy + 0.5 + j * ((((h2 >>> 8) & 255) / 127.5) - 1);
  const cz = iz + 0.5 + j * ((((h2 >>> 16) & 255) / 127.5) - 1);
  const off = Math.sqrt(cx * cx + cy * cy + cz * cz) - f;
  const R2 = R * R - off * off;
  if (R2 <= 0.0016) return 0;
  const re = Math.sqrt(R2);
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const lat2 = dx * dx + dy * dy + dz * dz - off * off;
  const d = Math.sqrt(lat2 > 0 ? lat2 : 0) / re;
  if (d >= 1.7) return 0;
  const rimW = d < 1 ? 0.28 : 0.4;
  const e = (d - 1) / rimW;
  let hgt = 0.28 * Math.exp(-e * e) * (d > 1.3 ? (1.7 - d) / 0.4 : 1);
  if (d < 1) {
    const b = 1 - d * d;
    hgt -= b < 0.75 ? b : 0.75 + (b - 0.75) * 0.25;
  }
  return hgt * re * depth;
}
