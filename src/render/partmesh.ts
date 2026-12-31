/** Procedural models for every part, built once per type and shared. */
import * as THREE from 'three';
import { COATS } from '../core/coats';
import { PART, PartDef } from '../core/parts';
import { SUITS, suitOf } from '../core/roster';
import { C, Model, Profile, at, boltModel, vec, washed } from './build';

const SEG = 20;
const cache = new Map<string, THREE.BufferGeometry>();

/** Bell nozzle hanging below y = top. */
function bell(m: Model, top: number, length: number, throat: number, exit: number, color: number, x = 0, z = 0): void {
  const p: Profile = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    p.push([exit + (throat - exit) * Math.pow(k, 1.9), top - length + k * length, i % 2 ? color : i === 0 ? C.brown : color]);
  }
  m.lathe(p, SEG, at(x, 0, z));
  // Inside surface, seen from below.
  const q: Profile = p.map(([r, y]) => [r * 0.94, y + 0.005, C.soot] as [number, number, number]).reverse();
  m.lathe(q, SEG, at(x, 0, z));
  m.lathe([[exit * 0.94, top - length + 0.005, C.steel], [exit, top - length, C.steel]], SEG, at(x, 0, z));
}

function tank(m: Model, d: PartDef, body: number, band: number): void {
  const h = d.h / 2;
  const r = d.r;
  const t = d.rTop;
  const e = Math.min(0.09, d.h * 0.12);
  const rib = d.h > 2.2 ? 3 : d.h > 1.2 ? 2 : 1;
  const at2 = (y: number): number => r + (t - r) * ((y + h) / d.h);
  const p: Profile = [[r * 0.9, -h, C.dark], [r, -h + e * 0.35, band], [at2(-h + e * 2), -h + e * 2, body]];
  for (let i = 1; i < rib; i++) {
    const y = -h + (d.h * i) / rib;
    p.push([at2(y - 0.05), y - 0.05, C.steel], [at2(y) + 0.015, y - 0.03, C.steel], [at2(y) + 0.015, y + 0.03, C.steel], [at2(y + 0.05), y + 0.05, body]);
  }
  p.push([at2(h - e * 2), h - e * 2, band], [t, h - e * 0.35, C.dark], [t * 0.9, h, C.dark], [0, h, C.dark]);
  m.lathe([[0, -h, C.dark], ...p], SEG, undefined, (i, k) => {
    // Checker panels in the bodywork, retro style.
    const c = [[0, -h, C.dark], ...p][k][2];
    if (c !== body) return null;
    return Math.floor(i / 5) % 2 === 0 ? body : body === C.cream ? C.ivory : body;
  });
  // Feed line down the side.
  const a = 0.35;
  m.bar(vec(Math.cos(a) * (r + 0.02), -h + e, -Math.sin(a) * (r + 0.02)), vec(Math.cos(a) * (t + 0.02), h - e, -Math.sin(a) * (t + 0.02)), 0.035, C.steel, 5);
}

function build(id: string): Model {
  const d = PART[id];
  const h = d.h / 2;
  const m = new Model();
  switch (id) {
    case 'pod': {
      m.lathe([[0, -h, C.dark], [0.56, -h, C.dark], [0.6, -h + 0.05, C.orange], [0.575, -h + 0.2, C.cream], [0.47, 0.05, C.cream], [0.40, h - 0.16, C.orange], [0.36, h - 0.05, C.dark], [0.33, h, C.dark], [0, h, C.dark]], SEG);
      // Big round window with a Bolt behind it.
      const w = at(0.475, 0.0, 0, 0, 0.225);
      m.geo(new THREE.TorusGeometry(0.2, 0.045, 8, 20), C.steel, w.clone().multiply(at(0.03, 0, 0, Math.PI / 2)));
      m.cyl(0.2, 0.2, 0.04, C.deepteal, 0.49, 0.0, 0, 20, 0, Math.PI / 2 + 0.225);
      m.add(new Model().ball(0.115, C.orange, 0, 0, 0, 1).ball(0.026, C.mustard, 0.105, 0.02, 0.038, 0).ball(0.026, C.mustard, 0.105, 0.02, -0.038, 0), at(0.455, -0.015, 0));
      for (const a of [2.1, 4.2]) m.cyl(0.085, 0.085, 0.05, C.glass, Math.cos(a) * 0.49, 0.05, -Math.sin(a) * 0.49, 12, a, Math.PI / 2 + 0.2);
      m.box(0.05, 0.34, 0.3, C.ivory, -0.5, -0.12, 0, 0, -0.2);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.78;
        m.box(0.1, 0.09, 0.14, C.dark, Math.cos(a) * 0.55, -h + 0.28, -Math.sin(a) * 0.55, a);
      }
      break;
    }
    case 'cabin': {
      m.lathe([[0, -h, C.dark], [1.14, -h, C.dark], [1.2, -h + 0.08, C.orange], [1.17, -h + 0.3, C.cream], [0.98, 0.08, C.dark], [0.96, 0.12, C.glass], [0.86, 0.46, C.dark], [0.85, 0.5, C.cream], [0.66, h - 0.12, C.orange], [0.6, h, C.dark], [0, h, C.dark]], 24, undefined, (i, k) => (k === 5 && i % 4 === 0 ? C.cream : null));
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.72;
        m.add(boltModel([C.teal, C.orange, C.mustard][i], C.cream), at(Math.cos(a) * 0.66, -0.12, -Math.sin(a) * 0.66, a).scale(vec(0.9, 0.9, 0.9)));
      }
      m.box(0.06, 0.62, 0.5, C.ivory, -1.07, -0.38, 0, 0, -0.33);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.78;
        m.box(0.16, 0.14, 0.24, C.dark, Math.cos(a) * 1.12, -h + 0.42, -Math.sin(a) * 1.12, a);
      }
      break;
    }
    case 'probe': {
      m.lathe([[0, -h, C.dark], [0.56, -h, C.dark], [0.6, -h + 0.04, C.teal], [0.6, -0.05, C.cream], [0.6, 0.06, C.teal], [0.6, h - 0.04, C.dark], [0.56, h, C.dark], [0, h, C.dark]], 12);
      m.cyl(0.13, 0.13, 0.05, C.soot, 0.6, 0, 0, 14, 0, Math.PI / 2);
      m.ball(0.075, C.mustard, 0.6, 0, 0, 1);
      m.bar(vec(-0.5, h - 0.05, 0.25), vec(-0.62, h + 0.34, 0.31), 0.012, C.steel);
      m.ball(0.03, C.red, -0.62, h + 0.35, 0.31, 0);
      break;
    }
    case 'tankS1': tank(m, d, C.cream, C.teal); break;
    case 'tankS2': tank(m, d, C.cream, C.orange); break;
    case 'tankS3': tank(m, d, C.cream, C.orange); break;
    case 'tankMS': tank(m, d, C.orange, C.brown); break;
    case 'tankM1': tank(m, d, C.cream, C.teal); break;
    case 'tankM2': tank(m, d, C.cream, C.orange); break;
    case 'ember': {
      m.lathe([[0, 0.28, C.dark], [0.34, 0.28, C.dark], [0.45, 0.42, C.steel], [0.45, h, C.dark], [0, h, C.dark]], SEG);
      m.cyl(0.12, 0.12, 0.42, C.mustard, 0.26, 0.12, 0.14, 8).cyl(0.09, 0.09, 0.36, C.steel, -0.25, 0.14, -0.14, 8);
      m.geo(new THREE.TorusGeometry(0.2, 0.035, 6, 16), C.steel, at(0, -0.02, 0, 0, 0, Math.PI / 2));
      bell(m, 0.3, 0.3 + h, 0.13, d.engine!.exit, C.rust);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        m.bar(vec(Math.cos(a) * 0.4, 0.4, -Math.sin(a) * 0.4), vec(Math.cos(a) * 0.2, -0.05, -Math.sin(a) * 0.2), 0.022, C.silver, 5);
      }
      break;
    }
    case 'kiln': {
      m.lathe([[0, 0.42, C.dark], [1.05, 0.42, C.brown], [1.12, 0.55, C.orange], [0.95, h - 0.1, C.dark], [0.9, h, C.dark], [0, h, C.dark]], 24);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        bell(m, 0.5, 0.5 + h, 0.16, 0.44, C.rust, Math.cos(a) * 0.6, -Math.sin(a) * 0.6);
      }
      m.cyl(0.2, 0.2, 0.7, C.mustard, 0, 0.15, 0, 10);
      break;
    }
    case 'halo': {
      m.lathe([[0, 0.4, C.dark], [0.22, 0.4, C.dark], [0.3, 0.5, C.teal], [0.3, h, C.dark], [0, h, C.dark]], SEG);
      m.cyl(0.07, 0.07, 0.3, C.mustard, 0.19, 0.32, 0, 8);
      m.geo(new THREE.TorusGeometry(0.16, 0.03, 6, 16), C.teal, at(0, 0.18, 0, 0, 0, Math.PI / 2));
      bell(m, 0.42, 0.42 + h, 0.08, d.engine!.exit, C.steel);
      break;
    }
    case 'corona': {
      m.lathe([[0, 0.6, C.dark], [0.5, 0.6, C.dark], [0.6, 0.72, C.teal], [0.6, h, C.dark], [0, h, C.dark]], 24);
      m.cyl(0.14, 0.14, 0.55, C.mustard, 0.36, 0.5, 0.1, 9).cyl(0.11, 0.11, 0.5, C.silver, -0.34, 0.5, -0.12, 9);
      m.geo(new THREE.TorusGeometry(0.3, 0.05, 6, 20), C.teal, at(0, 0.24, 0, 0, 0, Math.PI / 2));
      bell(m, 0.66, 0.66 + h, 0.15, d.engine!.exit, C.steel);
      break;
    }
    case 'wick': {
      m.lathe([[0, 0.08, C.dark], [0.46, 0.08, C.dark], [0.5, 0.13, C.mustard], [0.5, 0.18, C.dark], [0.3, h, C.dark], [0, h, C.dark]], SEG);
      bell(m, 0.1, 0.1 + h, 0.07, d.engine!.exit, C.steel);
      for (let i = 0; i < 3; i++) m.ball(0.09, C.cream, Math.cos(i * 2.09) * 0.34, 0.02, Math.sin(i * 2.09) * 0.34, 1);
      break;
    }
    case 'srbS':
    case 'srbL': {
      const r = d.r;
      const nz = r * 1.05;
      const joints = id === 'srbL' ? 3 : 2;
      const p: Profile = [[r * 0.6, -h + nz * 0.7, C.dark], [r, -h + nz, C.red]];
      for (let i = 1; i <= joints; i++) {
        const y = -h + nz + ((d.h - nz) * i) / (joints + 1);
        p.push([r, y - 0.06, C.dark], [r + 0.02, y, C.dark], [r, y + 0.06, i % 2 ? C.cream : C.red]);
      }
      p.push([r, h - 0.12, C.dark], [r * 0.85, h, C.dark], [0, h, C.dark]);
      m.lathe(p, SEG);
      bell(m, -h + nz, nz, r * 0.35, d.engine!.exit, C.brown);
      break;
    }
    case 'decS':
    case 'decM': {
      const r = d.r;
      m.lathe([[r * 0.8, -h, C.dark], [r, -h, C.dark], [r + 0.012, -h + 0.03, C.mustard], [r + 0.012, h - 0.05, C.red], [r, h - 0.01, C.dark], [r * 0.8, h, C.dark], [r * 0.8, -h, C.dark]], 24, undefined, (i, k) => (k === 2 ? (i % 4 < 2 ? C.mustard : C.dark) : null));
      break;
    }
    case 'decR':
      m.box(0.2, 0.9, 0.24, C.mustard, 0, 0, 0).box(0.22, 0.12, 0.26, C.dark, 0, 0.26, 0).box(0.22, 0.12, 0.26, C.dark, 0, -0.26, 0).box(0.06, 0.7, 0.34, C.steel, 0.1, 0, 0);
      break;
    case 'nose':
    case 'noseM': {
      const p: Profile = [[0, -h, C.dark], [d.r, -h, C.orange]];
      for (let i = 1; i <= 7; i++) {
        const k = i / 8;
        p.push([d.r * Math.sqrt(1 - k * k) * (1 - k * 0.12), -h + d.h * k, i < 2 ? C.orange : C.cream]);
      }
      p.push([d.rTop, h - 0.06, C.red], [0, h, C.red]);
      m.lathe(p, SEG);
      break;
    }
    case 'fin':
    case 'finS': {
      const s = d.fin!.span / 2;
      const col = id === 'fin' ? C.orange : C.teal;
      const t = 0.045;
      const plate = (pts: [number, number][], c: number, zz = 0): void => {
        const P = pts.map(([x, y]) => vec(x, y, 0));
        const f = (v: THREE.Vector3, z: number): THREE.Vector3 => vec(v.x, v.y, z + zz);
        for (let i = 1; i + 1 < P.length; i++) {
          m.tri(f(P[0], t), f(P[i], t), f(P[i + 1], t), c);
          m.tri(f(P[0], -t), f(P[i + 1], -t), f(P[i], -t), c);
        }
        P.forEach((a, i) => {
          const b = P[(i + 1) % P.length];
          m.quad(f(a, -t), f(b, -t), f(b, t), f(a, t), C.dark);
        });
      };
      if (id === 'fin') plate([[-s, -h], [s * 0.7, -h - 0.42], [s, -h - 0.34], [s, -0.02], [-s, h]], col);
      else {
        plate([[-s, -h + 0.32], [s, -h - 0.02], [s, 0.05], [-s, h]], C.cream);
        plate([[-s + 0.06, -h - 0.02], [s, -h - 0.38], [s, -h - 0.06], [-s + 0.06, -h + 0.28]], col);
      }
      m.box(0.09, d.h * 0.9, 0.16, C.dark, -s + 0.02, 0, 0);
      break;
    }
    case 'port':
      m.lathe([[0, -h, C.dark], [0.56, -h, C.dark], [0.6, -h + 0.03, C.teal], [0.6, -0.03, C.steel], [0.5, 0.05, C.steel], [0.46, h - 0.03, C.mustard], [0.4, h, C.dark], [0.3, h, C.dark], [0.27, h - 0.05, C.cream], [0, h - 0.05, C.cream]], 24, undefined, (i, k) => (k === 5 ? (i % 4 < 2 ? C.mustard : C.dark) : null));
      for (let i = 0; i < 3; i++) m.box(0.05, 0.12, 0.13, C.orange, Math.cos(i * 2.094) * 0.36, h - 0.01, -Math.sin(i * 2.094) * 0.36, i * 2.094);
      break;
    case 'portR': {
      const x = at(0, 0, 0, 0, -Math.PI / 2);
      m.lathe([[0.5, -d.r - 0.12, C.dark], [0.5, -d.r + 0.03, C.teal], [0.44, 0.02, C.cream], [0.44, d.r - 0.12, C.steel], [0.5, d.r - 0.09, C.mustard], [0.46, d.r - 0.02, C.dark], [0.4, d.r, C.dark], [0.3, d.r, C.dark], [0.27, d.r - 0.05, C.cream], [0, d.r - 0.05, C.cream]], 22, x, (i, k) => (k === 4 ? (i % 4 < 2 ? C.mustard : C.dark) : null));
      for (let i = 0; i < 3; i++) m.box(0.12, 0.13, 0.05, C.orange, d.r - 0.01, Math.cos(i * 2.094) * 0.35, Math.sin(i * 2.094) * 0.35, 0, 0, i * 2.094);
      break;
    }
    case 'rcs':
      m.box(0.16, 0.26, 0.2, C.cream, -0.06, 0, 0).box(0.05, 0.36, 0.26, C.dark, -0.13, 0, 0);
      for (const s of [-1, 1]) m.cyl(0.03, 0.065, 0.1, C.steel, -0.02, 0.17 * s, 0, 8, 0, 0, s > 0 ? Math.PI : 0).cyl(0.03, 0.065, 0.1, C.steel, -0.02, 0, 0.14 * s, 8, 0, 0, (-Math.PI / 2) * s);
      m.cyl(0.065, 0.03, 0.09, C.mustard, 0.06, 0, 0, 8, 0, -Math.PI / 2);
      break;
    case 'strut':
      m.box(0.07, d.h, 0.16, C.steel, -0.03, 0, 0).box(0.12, 0.16, 0.24, C.orange, 0, h - 0.1, 0).box(0.12, 0.16, 0.24, C.orange, 0, -h + 0.1, 0);
      m.box(0.13, d.h - 0.3, 0.05, C.cream, 0.02, 0, 0);
      break;
    case 'truss': {
      m.lathe([[d.r * 0.7, -h, C.dark], [d.r, -h, C.orange], [d.r, -h + 0.08, C.dark], [d.r * 0.7, -h + 0.08, C.dark]], SEG);
      m.lathe([[d.r * 0.7, h - 0.08, C.dark], [d.r, h - 0.08, C.orange], [d.r, h, C.dark], [d.r * 0.7, h, C.dark]], SEG);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const b = ((i + 1) / 8) * Math.PI * 2;
        const R = d.r * 0.92;
        const [s, e] = i % 2 ? [a, b] : [b, a];
        m.bar(vec(Math.cos(s) * R, -h + 0.06, Math.sin(s) * R), vec(Math.cos(e) * R, h - 0.06, Math.sin(e) * R), 0.035, C.cream, 5);
      }
      break;
    }
    case 'chute':
      m.lathe([[0, -h, C.dark], [0.36, -h, C.dark], [0.38, -h + 0.06, C.cream], [0.36, 0, C.orange], [0.29, h - 0.12, C.cream], [0.16, h - 0.02, C.red], [0, h, C.red]], 16, undefined, (i, k) => (k === 3 ? (i % 2 ? C.orange : C.cream) : null));
      break;
    case 'chuteR':
      m.lathe([[0, -h, C.dark], [0.17, -h, C.dark], [0.19, -h + 0.05, C.cream], [0.19, h - 0.16, C.orange], [0.1, h - 0.02, C.orange], [0, h, C.red]], 12);
      m.box(0.08, 0.4, 0.2, C.dark, -0.16, 0, 0);
      break;
    case 'shieldS':
    case 'shieldM':
      m.lathe([[0, -h - d.r * 0.05, C.brown], [d.r * 0.55, -h - d.r * 0.015, C.brown], [d.r * 0.92, -h + 0.03, C.dark], [d.r, -h + 0.09, C.rust], [d.r, h - 0.02, C.dark], [d.r * 0.9, h, C.dark], [0, h, C.dark]], 24, undefined, (i, k) => (k < 2 && i % 2 ? 0x6b4733 : null));
      break;
    case 'wheel':
      m.lathe([[0, -h, C.dark], [d.r, -h, C.dark], [d.r, -h + 0.07, C.ivory], [d.r * 0.93, -h + 0.1, C.deepteal], [d.r * 0.93, h - 0.1, C.ivory], [d.r, h - 0.07, C.dark], [d.r, h, C.dark], [0, h, C.dark]], SEG, undefined, (i, k) => (k === 3 && i % 5 === 0 ? C.mustard : null));
      break;
    case 'leg':
      // The moving strut is separate; this is only the hip.
      m.box(0.14, 0.5, 0.26, C.dark, -0.05, 0.4, 0).cyl(0.09, 0.09, 0.32, C.mustard, 0.0, 0.45, 0, 10, 0, 0, Math.PI / 2);
      break;
    case 'legL':
      m.box(0.18, 0.7, 0.34, C.dark, -0.07, 0.42, 0).cyl(0.12, 0.12, 0.42, C.teal, 0.0, 0.45, 0, 10, 0, 0, Math.PI / 2);
      break;
    case 'tankT': tank(m, d, C.cream, C.mustard); break;
    case 'tankL': tank(m, d, C.cream, C.teal); break;
    case 'spark': {
      m.lathe([[0, 0.12, C.dark], [0.28, 0.12, C.dark], [0.34, 0.2, C.mustard], [0.34, h, C.dark], [0, h, C.dark]], SEG);
      m.geo(new THREE.TorusGeometry(0.17, 0.03, 6, 16), C.steel, at(0, 0.02, 0, 0, 0, Math.PI / 2));
      m.cyl(0.07, 0.07, 0.26, C.mustard, 0.2, 0.05, 0.06, 8);
      bell(m, 0.14, 0.14 + h, 0.09, d.engine!.exit, C.rust);
      break;
    }
    case 'kettle': {
      // A round boiler with rivets, and a long nozzle under it.
      m.lathe([[0, 0.05, C.dark], [0.36, 0.05, C.dark], [0.5, 0.25, C.rust], [0.54, 0.5, C.orange], [0.5, 0.78, C.rust], [0.5, h - 0.12, C.dark], [0.5, h, C.dark], [0, h, C.dark]], SEG, undefined, (i, k) => (k === 3 && i % 4 === 0 ? C.mustard : null));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.ball(0.04, C.steel, Math.cos(a) * 0.545, 0.5, Math.sin(a) * 0.545, 0); }
      m.bar(vec(0.42, 0.75, 0.2), vec(0.62, 0.35, 0.3), 0.05, C.steel).bar(vec(0.62, 0.35, 0.3), vec(0.3, -0.1, 0.14), 0.05, C.steel);
      m.geo(new THREE.TorusGeometry(0.2, 0.04, 6, 18), C.steel, at(0, -0.08, 0, 0, 0, Math.PI / 2));
      bell(m, 0.08, 0.08 + h, 0.1, d.engine!.exit, C.steel);
      break;
    }
    case 'lab': {
      const w = (i: number): boolean => i % 6 === 1 || i % 6 === 2;
      m.lathe([[0, -h, C.dark], [d.r * 0.95, -h, C.dark], [d.r, -h + 0.1, C.teal], [d.r, -h + 0.34, C.cream], [d.r, -0.15, C.dark], [d.r, 0.4, C.dark], [d.r, h - 0.34, C.cream], [d.r, h - 0.1, C.teal], [d.r * 0.95, h, C.dark], [0, h, C.dark]], 24, undefined, (i, k) => (k === 4 ? (w(i) ? C.glass : C.cream) : k === 3 || k === 5 ? C.cream : null));
      for (let i = 0; i < 4; i++) { const a = ((i * 6 + 5) / 24) * Math.PI * 2 + 0.13; m.box(0.08, 0.9, 0.3, C.orange, Math.cos(a) * (d.r + 0.01), 0.1, -Math.sin(a) * (d.r + 0.01), a); }
      break;
    }
    case 'hub': {
      m.lathe([[0, -h, C.dark], [d.r * 0.9, -h, C.dark], [d.r, -h + 0.12, C.orange], [d.r, -h + 0.28, C.cream], [d.r, h - 0.28, C.cream], [d.r, h - 0.12, C.orange], [d.r * 0.9, h, C.dark], [0, h, C.dark]], 24);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; m.cyl(0.58, 0.58, 0.05, C.dark, Math.cos(a) * d.r, 0, -Math.sin(a) * d.r, 18, a, Math.PI / 2).cyl(0.5, 0.5, 0.07, C.steel, Math.cos(a) * d.r, 0, -Math.sin(a) * d.r, 18, a, Math.PI / 2); }
      break;
    }
    case 'adapt':
      m.lathe([[0, -h, C.dark], [d.r * 0.96, -h, C.dark], [d.r, -h + 0.06, C.orange], [d.r * 0.95, -h + 0.14, C.cream], [d.rTop + 0.05, h - 0.12, C.orange], [d.rTop, h - 0.04, C.dark], [d.rTop * 0.94, h, C.dark], [0, h, C.dark]], SEG, undefined, (i, k) => (k === 3 && i % 5 === 0 ? C.mustard : null));
      break;
    case 'drogue':
      m.lathe([[0, -h, C.dark], [0.13, -h, C.dark], [0.15, -h + 0.05, C.teal], [0.15, h - 0.14, C.cream], [0.08, h - 0.02, C.teal], [0, h, C.teal]], 12);
      m.box(0.08, 0.3, 0.18, C.dark, -0.13, 0, 0);
      break;
    case 'roller':
      // The swivel and tyre move, so they are drawn apart. This is the arm.
      m.box(0.12, 0.34, 0.3, C.dark, -0.1, 0.02, 0).bar(vec(-0.06, 0.1, 0.09), vec(d.wheel!.out, -0.18, 0.05), 0.045, C.cream).bar(vec(-0.06, 0.1, -0.09), vec(d.wheel!.out, -0.18, -0.05), 0.045, C.cream);
      m.bar(vec(-0.06, -0.14, 0), vec(d.wheel!.out, -0.24, 0), 0.03, C.steel).cyl(0.09, 0.09, 0.2, C.orange, d.wheel!.out, -0.2, 0, 10);
      break;
    case 'soup': {
      // A dented stock pot with a drill under it and a lid that never quite fits.
      m.box(0.1, 0.8, 0.4, C.dark, -0.3, 0.05, 0);
      m.lathe([[0, -0.22, C.dark], [0.26, -0.22, C.dark], [0.33, -0.12, C.rust], [0.34, 0.1, C.orange], [0.34, 0.24, C.cream], [0.36, 0.28, C.steel], [0.3, 0.33, C.steel], [0.12, 0.4, C.steel], [0, 0.42, C.steel]], 18);
      m.ball(0.06, C.mustard, 0, 0.46, 0, 1).cyl(0.05, 0.05, 0.16, C.steel, 0.2, 0.42, 0.1, 8);
      for (const s of [-1, 1]) m.geo(new THREE.TorusGeometry(0.07, 0.022, 6, 12), C.steel, at(0, 0.12, 0.38 * s, Math.PI / 2));
      m.cyl(0.13, 0.1, 0.12, C.teal, 0, -0.28, 0, 10).cyl(0.035, 0.035, 0.24, C.steel, 0, -0.42, 0, 8);
      for (let i = 0; i < 4; i++) m.cyl(0.09 - i * 0.016, 0.03, 0.035, C.mustard, 0, -0.38 - i * 0.055, 0, 9);
      m.bar(vec(-0.28, -0.2, 0), vec(-0.28, 0.5, 0.12), 0.03, C.cream);
      break;
    }
    case 'thermo':
      m.box(0.05, 0.42, 0.14, C.cream, -0.05, 0, 0).cyl(0.028, 0.028, 0.34, C.glass, 0.0, 0.05, 0, 8).cyl(0.014, 0.014, 0.24, C.red, 0.026, 0.0, 0, 6).ball(0.05, C.red, 0.0, -0.16, 0, 1);
      break;
    case 'sniff':
      m.box(0.16, 0.26, 0.2, C.teal, -0.05, 0, 0).cyl(0.05, 0.09, 0.14, C.mustard, 0.08, 0.02, 0, 10, 0, -Math.PI / 2).cyl(0.035, 0.035, 0.02, C.soot, 0.155, 0.02, 0, 8, 0, -Math.PI / 2).box(0.1, 0.03, 0.24, C.cream, -0.03, 0.15, 0);
      break;
    case 'ear':
      m.box(0.08, 0.3, 0.22, C.dark, -0.12, 0.05, 0).cyl(0.11, 0.15, 0.2, C.orange, 0.02, 0.02, 0, 12).cyl(0.16, 0.16, 0.04, C.steel, 0.02, -0.1, 0, 12).cyl(0.02, 0.05, 0.14, C.steel, 0.02, -0.19, 0, 8).ball(0.06, C.mustard, 0.02, 0.14, 0, 1);
      break;
    case 'eye':
      m.box(0.08, 0.3, 0.2, C.dark, -0.13, 0, 0).cyl(0.13, 0.11, 0.42, C.cream, 0.02, 0.03, 0, 12).cyl(0.145, 0.145, 0.05, C.orange, 0.02, 0.22, 0, 12).cyl(0.115, 0.115, 0.02, C.glass, 0.02, 0.25, 0, 12);
      break;
    case 'seat': {
      // Whoever sits in it is drawn apart, so the chair can be empty.
      m.cyl(0.34, 0.36, 0.08, C.dark, 0, -h + 0.04, 0, 14).cyl(0.12, 0.16, 0.12, C.steel, -0.04, -h + 0.13, 0, 10);
      m.box(0.44, 0.06, 0.46, C.teal, 0, -h + 0.2, 0).box(0.07, 0.56, 0.46, C.teal, -0.25, -0.02, 0, 0, 0.14).box(0.08, 0.14, 0.32, C.orange, -0.3, 0.3, 0, 0, 0.14);
      for (const s of [-1, 1]) {
        m.box(0.36, 0.05, 0.05, C.cream, -0.02, -0.02, 0.25 * s).bar(vec(-0.24, -h + 0.1, 0.25 * s), vec(-0.34, h, 0.18 * s), 0.024, C.cream).bar(vec(0.14, -h + 0.2, 0.25 * s), vec(0.14, -0.02, 0.25 * s), 0.02, C.steel);
      }
      m.bar(vec(-0.34, h, -0.18), vec(-0.34, h, 0.18), 0.024, C.cream).bar(vec(0.15, -0.02, 0.25), vec(0.2, 0.16, 0.25), 0.018, C.dark).ball(0.035, C.red, 0.2, 0.18, 0.25, 1);
      break;
    }
    case 'griddle': {
      m.lathe([[0, 0, C.dark], [1.08, 0, C.brown], [1.2, 0.08, C.mustard], [1.2, 0.18, C.dark], [1.1, h, C.dark], [0, h, C.dark]], 24, undefined, (i, k) => (k === 2 && i % 3 === 0 ? C.brown : null));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        bell(m, 0.05, 0.05 + h, 0.09, d.engine!.exit, C.steel, Math.cos(a) * 0.6, -Math.sin(a) * 0.6);
        m.ball(0.13, C.cream, Math.cos(a + 0.785) * 0.72, -0.04, -Math.sin(a + 0.785) * 0.72, 1);
      }
      m.cyl(0.16, 0.2, 0.18, C.teal, 0, -0.08, 0, 10);
      break;
    }
    case 'trumpet': {
      m.lathe([[0.3, -0.12, C.soot], [0.5, -0.12, C.brown], [0.56, 0.02, C.rust], [0.5, 0.2, C.mustard], [0.5, h, C.dark], [0, h, C.dark]], SEG);
      m.lathe([[0, -h, C.steel], [0.05, -h + 0.02, C.steel], [0.1, -h + 0.18, C.silver], [0.2, -0.16, C.steel], [0.36, 0.02, C.dark]], SEG);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; m.cyl(0.055, 0.075, 0.14, C.steel, Math.cos(a) * 0.42, -0.16, -Math.sin(a) * 0.42, 8); }
      break;
    }
    case 'cauldron': {
      const top = h - 0.1;
      m.lathe([[0, 0.05, C.dark], [0.5, 0.05, C.dark], [0.86, 0.22, C.rust], [1.04, 0.52, C.orange], [1.04, 0.86, C.orange], [0.92, 1.14, C.rust], [0.98, 1.22, C.dark], [1.0, top, C.mustard], [1.0, h, C.dark], [0, h, C.dark]], 24, undefined, (i, k) => (k === 3 && i % 4 === 0 ? C.mustard : null));
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.ball(0.05, C.steel, Math.cos(a) * 1.05, 0.88, Math.sin(a) * 1.05, 0); }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        const p = (r: number, y: number): THREE.Vector3 => vec(Math.cos(a) * r, y, -Math.sin(a) * r);
        m.bar(p(0.9, 1.1), p(1.16, 0.6), 0.07, C.steel).bar(p(1.16, 0.6), p(0.95, 0.05), 0.07, C.steel).bar(p(0.95, 0.05), p(0.3, -0.25), 0.07, C.steel);
      }
      m.geo(new THREE.TorusGeometry(0.36, 0.07, 6, 20), C.steel, at(0, -0.2, 0, 0, 0, Math.PI / 2));
      bell(m, 0.1, 0.1 + h, 0.2, d.engine!.exit, C.steel);
      break;
    }
    case 'chuteL':
      m.lathe([[0, -h, C.dark], [0.55, -h, C.dark], [0.58, -h + 0.08, C.cream], [0.56, 0.02, C.teal], [0.44, h - 0.14, C.cream], [0.28, h - 0.03, C.red], [0, h, C.red]], 20, undefined, (i, k) => (k === 3 ? (i % 4 < 2 ? C.teal : C.cream) : null));
      break;
    case 'boulder':
      m.box(0.16, 0.5, 0.4, C.dark, -0.14, 0.04, 0).bar(vec(-0.08, 0.16, 0.13), vec(d.wheel!.out, -0.18, 0.07), 0.065, C.teal).bar(vec(-0.08, 0.16, -0.13), vec(d.wheel!.out, -0.18, -0.07), 0.065, C.teal);
      m.bar(vec(-0.08, -0.18, 0), vec(d.wheel!.out, -0.26, 0), 0.045, C.steel).cyl(0.13, 0.13, 0.24, C.mustard, d.wheel!.out, -0.2, 0, 10);
      break;
    case 'bolt': m.add(boltModel(), at(0, -0.32, 0)); break;
    case 'flag': {
      m.cyl(0.014, 0.018, d.h, C.steel, 0, 0, 0, 6).ball(0.03, C.mustard, 0, h, 0, 0);
      // Held out by a wire along the top, since most moons have no wind.
      for (const [y, c] of [[h - 0.1, C.orange], [h - 0.23, C.cream], [h - 0.36, C.teal]] as [number, number][]) m.box(0.62, 0.13, 0.012, c, 0.32, y, 0);
      m.cyl(0.1, 0.1, 0.014, C.mustard, 0.3, h - 0.23, 0, 6, 0, 0, Math.PI / 2);
      break;
    }
    default:
      m.cyl(d.rTop, d.r, d.h, C.cream);
  }
  return m;
}

/** Look a shape up in some paint, making it the first time. */
function kept(key: string, coat: number, make: () => Model): THREE.BufferGeometry {
  const k = coat ? `${key}#${coat}` : key;
  let g = cache.get(k);
  if (!g) {
    g = washed(COATS[coat]?.swap ?? {}, make).build();
    cache.set(k, g);
  }
  return g;
}
export const partGeometry = (id: string, coat = 0): THREE.BufferGeometry => kept(id, coat, () => build(id));

/** A Bolt in its own colours, always the same for the same name. */
export function boltGeometry(name: string): THREE.BufferGeometry {
  const k = suitOf(name);
  let g = cache.get(`bolt:${k}`);
  if (!g) {
    const m = new Model().add(boltModel(...SUITS[k]), at(0, -0.32, 0));
    // The jetpack.
    m.box(0.12, 0.24, 0.24, C.dark, -0.2, 0.03, 0).cyl(0.05, 0.05, 0.24, C.cream, -0.25, 0.04, 0.07, 8).cyl(0.05, 0.05, 0.24, C.cream, -0.25, 0.04, -0.07, 8);
    g = m.build();
    cache.set(`bolt:${k}`, g);
  }
  return g;
}
/** The rolling part of a rover wheel. Turns about its own Z axis. */
export function tyreGeometry(r: number, coat = 0): THREE.BufferGeometry {
  return kept(`tyre:${r}`, coat, () => {
    const m = new Model();
    if (r > 0.5) {
      m.geo(new THREE.TorusGeometry(r - 0.17, 0.17, 9, 20), C.dark).cyl(r - 0.24, r - 0.24, 0.2, C.mustard, 0, 0, 0, 14, 0, 0, Math.PI / 2).cyl(0.11, 0.11, 0.27, C.teal, 0, 0, 0, 8, 0, 0, Math.PI / 2);
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; m.box(0.05, 0.09, 0.3, C.brown, Math.cos(a) * (r - 0.01), Math.sin(a) * (r - 0.01), 0, 0, a + Math.PI / 2); }
      return m;
    }
    m.geo(new THREE.TorusGeometry(r - 0.09, 0.09, 8, 18), C.dark).cyl(r - 0.12, r - 0.12, 0.09, C.cream, 0, 0, 0, 12, 0, 0, Math.PI / 2).cyl(0.07, 0.07, 0.16, C.orange, 0, 0, 0, 8, 0, 0, Math.PI / 2);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.box(0.03, 0.05, 0.17, C.brown, Math.cos(a) * r, Math.sin(a) * r, 0, 0, a + Math.PI / 2); }
    return m;
  });
}

/** Unit-length landing leg strut along +Y, stretched and aimed at the foot by the vessel view. */
export function legGeometry(coat = 0): THREE.BufferGeometry {
  return kept('leg:strut', coat, () => new Model().cyl(0.055, 0.075, 0.62, C.cream, 0, 0.31, 0, 8).cyl(0.04, 0.04, 0.42, C.steel, 0, 0.79, 0, 8));
}
export function footGeometry(coat = 0): THREE.BufferGeometry {
  return kept('leg:foot', coat, () => new Model().lathe([[0, 0, C.dark], [0.24, 0, C.orange], [0.21, 0.07, C.dark], [0.07, 0.13, C.dark], [0, 0.14, C.dark]], 12));
}

/** Cylindrical fairing that hides an upper-stage engine sitting on a decoupler. */
export function shroudGeometry(r0: number, r1: number, h: number, coat = 0): THREE.BufferGeometry {
  return kept(`shroud:${r0}:${r1}:${h}`, coat, () => {
    const m = new Model();
    const at2 = (k: number): number => r0 + (r1 - r0) * k;
    m.lathe([[at2(0) + 0.004, 0, C.brown], [at2(0.08) + 0.012, h * 0.08, C.ivory], [at2(0.46) + 0.012, h * 0.46, C.orange], [at2(0.54) + 0.012, h * 0.54, C.ivory], [at2(0.94) + 0.012, h * 0.94, C.brown], [at2(1) + 0.004, h, C.brown]], SEG);
    m.lathe([[at2(1) - 0.02, h, C.dark], [at2(0) - 0.02, 0, C.dark]], SEG);
    return m;
  });
}

/** Parachute canopy of unit radius, opening downwards. */
export function canopyGeometry(coat = 0): THREE.BufferGeometry {
  return kept('canopy', coat, () => {
    const p: Profile = [];
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * (Math.PI / 2) * 0.98;
      p.push([Math.cos(a), Math.sin(a) * 0.62, C.cream]);
    }
    const m = new Model();
    const stripes = (i: number): number => (Math.floor(i / 2) % 2 ? C.orange : C.cream);
    m.lathe(p, 24, undefined, stripes);
    m.lathe([...p].reverse(), 24, undefined, (i) => (Math.floor(i / 2) % 2 ? C.rust : C.ivory));
    return m;
  });
}
