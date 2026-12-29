/** Procedural textures. */
import * as THREE from 'three';
import { fbm } from '../core/noise';

let detail: THREE.DataTexture | null = null;

/** Two channels of seamless noise used to break up flat colour at several scales. */
export function detailTexture(): THREE.DataTexture {
  if (detail) return detail;
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  // Wrap a torus through 3D noise by summing periodic value lattices.
  const lattice = (period: number, seed: number): ((x: number, y: number) => number) => {
    const v = new Float32Array(period * period);
    for (let i = 0; i < v.length; i++) {
      const q = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
      v[i] = q - Math.floor(q);
    }
    return (x, y) => {
      const fx = (x / S) * period;
      const fy = (y / S) * period;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const sx = (fx - ix) ** 2 * (3 - 2 * (fx - ix));
      const sy = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
      const at = (a: number, b: number): number => v[(b % period) * period + (a % period)];
      return (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
    };
  };
  const make = (seed: number): Float32Array => {
    const out = new Float32Array(S * S);
    let amp = 0.5;
    for (let p = 8, o = 0; o < 5; o++, p *= 2) {
      const f = lattice(p, seed + o * 3.1);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) out[y * S + x] += f(x, y) * amp;
      amp *= 0.55;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of out) { lo = Math.min(lo, q); hi = Math.max(hi, q); }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    return out;
  };
  const a = make(1);
  const b = make(7);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = a[i] * 255;
    data[i * 4 + 1] = b[i] * 255;
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  detail = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.minFilter = THREE.LinearMipmapLinearFilter;
  detail.magFilter = THREE.LinearFilter;
  detail.generateMipmaps = true;
  detail.anisotropy = 4;
  detail.needsUpdate = true;
  return detail;
}

/** Global cloud cover, one byte per texel, longitude by latitude. */
export function cloudTexture(): THREE.DataTexture {
  const W = 1024;
  const H = 512;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const la = ((y + 0.5) / H - 0.5) * Math.PI;
    const cl = Math.cos(la);
    const sl = Math.sin(la);
    // Belts of weather: busier near the equator and the mid latitudes.
    const belt = 0.05 * Math.cos(la * 6) - 0.03;
    for (let x = 0; x < W; x++) {
      const lo = ((x + 0.5) / W) * Math.PI * 2;
      const dx = Math.cos(lo) * cl;
      const dz = -Math.sin(lo) * cl;
      const w = fbm(dx * 2.2, sl * 3.4, dz * 2.2, 2, 301) * 0.8;
      const n = fbm(dx * 5 + w, sl * 8, dz * 5 - w, 5, 311, 0.58);
      const v = Math.min(1, Math.max(0, (n + belt + 0.02) * 4.2));
      const i = (y * W + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v * 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Soft round glow. */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,240,210,0.75)');
  r.addColorStop(0.45, 'rgba(255,205,140,0.18)');
  r.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
