/** Models of the oddities, built the first time a ship comes near. Axes: x east, y up, z south, feet at y = 0. */
import * as THREE from 'three';
import { Body, localFrame } from '../core/bodies';
import { ODDS, Odd, oddFoot } from '../core/odd';
import { V3, len, sub } from '../core/vec';
import { C, Model, at, paint, vec } from './build';

const SEEN = 40_000;
/** A lit pane or bulb: glows whatever the sun does. */
type Glow = { geo: THREE.BufferGeometry; color: number };
const MAKE: Record<string, (m: Model, glow: Glow[]) => void> = {
  teapot(m) {
    m.lathe([[3.2, -2, C.ivory], [3.2, 0.3, C.teal], [4.4, 1.1, C.cream], [5.4, 3, C.cream], [5.6, 4.6, C.orange], [5.5, 5.2, C.cream], [4.6, 7.2, C.cream], [3, 8.4, C.teal], [2.8, 8.7, C.cream], [1.6, 9.6, C.cream], [0.4, 10, C.orange]], 26);
    m.ball(0.75, C.orange, 0, 10.4, 0, 2);
    const spout = [[4.6, 3, 0.95], [6.6, 3.6, 0.8], [7.9, 5.4, 0.62], [8.9, 7.4, 0.5]];
    for (let i = 0; i < 3; i++) m.bar(vec(spout[i][0], spout[i][1], 0), vec(spout[i + 1][0], spout[i + 1][1], 0), spout[i][2], C.cream, 10).ball(spout[i + 1][2] * 1.02, i === 2 ? C.teal : C.cream, spout[i + 1][0], spout[i + 1][1], 0, 1);
    m.geo(new THREE.TorusGeometry(2.3, 0.45, 8, 20, Math.PI * 1.15), C.teal, at(-5, 5, 0, 0, Math.PI * 0.42));
    // The visitors' book, on a stand.
    m.bar(vec(1, -1, 8), vec(1, 1.1, 8), 0.08, C.bark, 5).box(0.9, 0.08, 0.6, C.cream, 1, 1.15, 8, 0, 0, 0.4);
  },
  stones(m) {
    const t = [3.4, 4.1, 3.7, 4.6, 3.9, 4.4, 3.5, 4.0, 4.8];
    for (let i = 0; i < 9; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      m.box(1.5 + (i % 3) * 0.2, t[i] + 3, 0.9, [0x8d8577, 0x7c776c, 0x9a9080][i % 3], Math.cos(a) * 10, t[i] / 2 - 1.5, Math.sin(a) * 10, -a + Math.PI / 2, ((i * 7) % 5 - 2) * 0.03, ((i * 3) % 5 - 2) * 0.035);
    }
    const a = (9 / 10) * Math.PI * 2 + 0.3;
    const seat = new Model();
    seat.box(0.9, 0.07, 0.8, C.orange, 0, 0.75, 0).box(0.9, 0.8, 0.07, C.orange, 0, 1.25, -0.42, 0, 0, -0.2);
    for (const x of [-0.42, 0.42]) seat.bar(vec(x, -0.4, -0.45), vec(x, 0.8, 0.4), 0.04, C.silver, 5).bar(vec(x, -0.4, 0.45), vec(x, 1.65, -0.5), 0.04, C.silver, 5);
    m.add(seat, at(Math.cos(a) * 10, 0, Math.sin(a) * 10, -a - Math.PI / 2));
  },
  sock(m) {
    for (const x of [-6, 6]) m.bar(vec(x, -2, 0), vec(x, 9, 0), 0.22, C.bark, 7).bar(vec(x, 8.4, -1.2), vec(x, 8.4, 1.2), 0.14, C.bark, 6);
    let p = vec(-6, 8.6, 0);
    for (let i = 1; i <= 12; i++) { const x = -6 + i; const q = vec(x, 8.6 - (1 - (x / 6) ** 2) * 1.1, 0); m.bar(p, q, 0.05, C.cream, 4); p = q; }
    for (let i = 0; i < 6; i++) m.box(1.7, 0.72, 0.5, i % 2 ? C.cream : C.red, 0.3 + i * 0.03, 7.1 - i * 0.7, 0, 0, -0.04);
    m.box(2.9, 1.25, 0.5, C.red, 1.05, 2.75, 0).box(0.7, 1.25, 0.52, C.cream, 2.6, 2.75, 0);
    for (const x of [-0.35, 0.95]) m.box(0.18, 0.8, 0.7, C.mustard, x, 7.55, 0);
  },
  porridge(m, glow) {
    const p = new Model();
    p.lathe([[0, 0, C.dark], [1.5, 0.6, C.silver], [2.1, 1.4, C.teal], [2.1, 4.6, C.cream], [2.25, 4.7, C.red], [2.25, 5.3, C.red], [2.1, 5.5, C.steel], [0, 5.6, C.steel]], 20);
    for (const s of [-1, 1]) { p.bar(vec(0, 3, 2 * s), vec(0, 3.4, 3 * s), 0.1, C.steel, 5).box(1.8, 0.08, 3.4, C.deepteal, 0, 3.6, 4.6 * s, 0, 0, -0.2 * s); }
    p.bar(vec(0, 5.5, 0), vec(0.5, 8.4, 0.4), 0.06, C.steel, 5).ball(0.24, C.red, 0.5, 8.4, 0.4, 1);
    m.add(p, at(0, -1.1, 0, 0.6, 0.42, 0.16));
    // The scar it made when it arrived.
    for (let i = 0; i < 9; i++) m.ball(0.5 + (i % 3) * 0.25, 0x5b4a42, 3 + Math.cos(i * 0.8) * 2.6, 0, Math.sin(i * 0.8) * 3.2, 0);
    glow.push({ geo: new THREE.IcosahedronGeometry(0.26, 1).translate(-2.9, 4.9, 0.2), color: 0xff7040 });
  },
  post(m) {
    m.lathe([[1.5, -2, C.dark], [1.5, 0.5, C.red], [1.25, 0.6, C.red], [1.25, 4.4, C.red], [1.55, 4.5, C.rust], [1.55, 4.9, C.red], [1.2, 5.4, C.red], [0, 5.8, C.red]], 22);
    m.box(0.14, 0.24, 1.3, C.soot, 1.24, 3.9, 0).box(0.1, 0.9, 0.9, C.cream, 1.24, 2.9, 0);
    for (let i = 0; i < 3; i++) m.box(0.12, 0.06, 0.6, C.dark, 1.27, 3.1 - i * 0.2, 0);
  },
  harp(m) {
    for (let i = -8; i <= 8; i++) {
      const t = 3 + 9 * Math.exp(-((i / 4) ** 2));
      m.cyl(0, 0.34 + t * 0.03, t + 2, i % 2 ? 0xbfe0e6 : 0xe4f0ee, i * 0.95, t / 2 - 1, Math.cos(i * 0.4) * 1.4, 5, i, -i * 0.012);
    }
  },
  spoon(m) {
    m.bar(vec(0, -3, 0), vec(0.9, 9.6, 0), 0.34, C.silver, 8);
    const g = new THREE.SphereGeometry(1, 16, 10);
    const bowl = new THREE.Matrix4().makeRotationZ(-0.07).setPosition(1.15, 12, 0).multiply(new THREE.Matrix4().makeScale(0.55, 2.9, 1.9));
    m.geo(g, (n) => (n.x < -0.3 ? 0xa9a196 : C.silver), bowl);
    m.geo(new THREE.SphereGeometry(1, 16, 10), 0x8a8378, new THREE.Matrix4().makeRotationZ(-0.07).setPosition(1.32, 12, 0).multiply(new THREE.Matrix4().makeScale(0.5, 2.5, 1.55)));
  },
  mat(m) {
    m.box(9, 1.6, 5.5, C.bark, 0, -0.55, 0).box(8.4, 0.08, 4.9, 0x9a7244, 0, 0.27, 0);
    // WIPE / YOUR / FEET, in strokes on a 3 by 5 grid.
    const F: Record<string, string> = { W: '101101101111101', I: '111010010010111', P: '110101110100100', E: '111100110100111', Y: '101101010010010', O: '111101101101111', U: '101101101101111', R: '110101110101101', F: '111100110100100', T: '111010010010010' };
    ['WIPE', 'YOUR', 'FEET'].forEach((w, r) => [...w].forEach((c, k) => [...F[c]].forEach((b, i) => {
      if (b === '1') m.box(0.27, 0.08, 0.23, C.soot, -2.5 + k * 1.3 + (i % 3) * 0.27, 0.32, -2 + r * 1.45 + Math.floor(i / 3) * 0.23);
    })));
  },
  boat(m) {
    const L = 3.4;
    const N = 14;
    const rib = (i: number): { x: number; w: number; y: number } => { const x = -L + (2 * L * i) / N; const k = Math.max(0, 1 - Math.abs(x / L) ** 2.6); return { x, w: 1.25 * Math.sqrt(k), y: 1.0 + 0.4 * (x / L) ** 2 }; };
    for (let i = 0; i < N; i++) {
      const a = rib(i);
      const b = rib(i + 1);
      for (const s of [-1, 1]) {
        const p = [vec(a.x, a.y, a.w * s), vec(b.x, b.y, b.w * s), vec(b.x * 0.93, 0.1, b.w * 0.55 * s), vec(a.x * 0.93, 0.1, a.w * 0.55 * s)];
        const c = C.teal;
        m.quad(p[0], p[1], p[2], p[3], c).quad(p[3], p[2], p[1], p[0], C.ivory);
        m.bar(p[0], p[1], 0.07, C.orange, 5);
      }
      const f = [vec(a.x * 0.93, 0.1, -a.w * 0.55), vec(b.x * 0.93, 0.1, -b.w * 0.55), vec(b.x * 0.93, 0.1, b.w * 0.55), vec(a.x * 0.93, 0.1, a.w * 0.55)];
      m.quad(f[3], f[2], f[1], f[0], C.bark).quad(f[0], f[1], f[2], f[3], C.bark);
    }
    for (const x of [-1.4, 0.9]) m.box(0.55, 0.09, 2.2, C.ivory, x, 0.72, 0);
    m.bar(vec(-2.2, 1.2, 1.4), vec(2.6, 0.15, 2.5), 0.06, C.bark, 5).box(0.9, 0.05, 0.4, C.bark, 2.9, 0.1, 2.56, -0.22);
    m.bar(vec(-2.2, 1.2, -1.4), vec(2.6, 0.15, -2.3), 0.06, C.bark, 5).box(0.9, 0.05, 0.4, C.bark, 2.9, 0.1, -2.36, 0.22);
    for (const [z, c] of [[-0.35, C.red], [0.35, C.mustard]] as const) m.cyl(0.13, 0.13, 0.28, c, 0.9, 0.9, z, 10);
  },
  lamp(m, glow) {
    m.lathe([[0.7, -2, C.dark], [0.7, 0.5, C.dark], [0.35, 0.9, C.dark], [0.2, 1.4, C.dark], [0.16, 7.2, C.dark], [0.5, 7.4, C.dark]], 10);
    m.lathe([[0.95, 9.1, C.dark], [0.55, 9.7, C.dark], [0.12, 10.1, C.mustard], [0, 10.4, C.mustard]], 6);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.bar(vec(Math.cos(a) * 0.5, 7.4, Math.sin(a) * 0.5), vec(Math.cos(a) * 0.9, 9.1, Math.sin(a) * 0.9), 0.045, C.dark, 4); }
    m.bar(vec(-0.9, 6.7, 0), vec(0.9, 6.7, 0), 0.07, C.dark, 5);
    glow.push({ geo: new THREE.CylinderGeometry(0.8, 0.46, 1.6, 6).translate(0, 8.25, 0), color: 0xffd98a });
  },
  door(m) {
    m.box(6.4, 1.6, 2.4, C.concrete, 0, -0.5, 0);
    for (const x of [-2.3, 2.3]) m.box(0.5, 9.2, 0.8, C.ivory, x, 4.6, 0);
    m.box(5.6, 0.6, 1, C.ivory, 0, 9.4, 0).box(4.1, 8.8, 0.35, C.deepteal, 0, 4.7, 0);
    for (const s of [-1, 1]) { for (const [y, t] of [[2.4, 2.7], [6.6, 3.6]]) for (const x of [-0.95, 0.95]) m.box(1.4, t, 0.08, C.teal, x, y, 0.2 * s); m.ball(0.24, C.mustard, 1.6, 4.4, 0.38 * s, 1); }
  },
  whistle(m) {
    const p = new Model();
    p.lathe([[1.1, 0, C.rust], [1.3, 0.3, C.mustard], [1.3, 4.6, C.mustard], [1.6, 4.8, C.rust], [1.6, 5.4, C.mustard], [0.9, 5.6, C.dark], [0.9, 6.3, C.mustard], [1.7, 6.5, C.mustard], [1.7, 8.2, C.mustard], [1.2, 9, C.rust], [0.3, 9.2, C.rust]], 20);
    m.add(p, at(-3.6, 0.9, 0, 0.5, -1.36));
    for (let i = 0; i < 7; i++) m.ball(0.4 + (i % 3) * 0.3, 0x5a3a30, -4 + i * 1.5, 0, Math.sin(i * 2.1) * 2.4, 0);
  },
  table(m) {
    m.box(7.4, 0.22, 2.8, C.cream, 0, 2, 0).box(7.6, 0.1, 1, C.orange, 0, 2.12, 0);
    for (const x of [-3, 3]) for (const z of [-1, 1]) m.bar(vec(x, -1.5, z), vec(x, 2, z), 0.12, C.bark, 6);
    const hue = [0x3f8f86, 0xb0452a, 0xbfe0e6, 0xb98a56, 0xe3932f, 0xa8401f];
    hue.forEach((c, i) => {
      const x = -2.4 + (i % 3) * 2.4;
      const s = i < 3 ? -1 : 1;
      // A stool, a cup, a plate and a card for each world.
      m.cyl(0.55, 0.5, 0.16, c, x, 1.15, 2.5 * s, 12).cyl(0.09, 0.14, 2.6, C.dark, x, -0.1, 2.5 * s, 6);
      m.cyl(0.4, 0.3, 0.06, C.white, x, 2.2, 0.85 * s, 12).cyl(0.17, 0.12, 0.26, c, x + 0.62, 2.28, 0.8 * s, 10);
      m.box(0.4, 0.26, 0.04, C.white, x, 2.36, 0.35 * s, 0, 0, 0.3 * s);
    });
    m.lathe([[0.3, 0, C.cream], [0.55, 0.25, C.cream], [0.5, 0.55, C.teal], [0.1, 0.75, C.orange]], 14, at(0, 2.16, 0));
  },
};

export class Oddities {
  readonly group = new THREE.Group();
  private made = new Map<string, THREE.Group>();
  private mat = paint();
  private feet = new Map<string, V3>();

  /** @param origin floating origin, fixed to the body whose spin the group follows */
  update(b: Body, origin: V3): void {
    for (const o of ODDS) {
      if (o.body !== b.id) { const g = this.made.get(o.key); if (g) g.visible = false; continue; }
      let foot = this.feet.get(o.key);
      if (!foot) this.feet.set(o.key, foot = oddFoot(o));
      const p = sub(foot, origin);
      const near = len(p) < SEEN;
      let g = this.made.get(o.key);
      if (!g) { if (!near) continue; this.made.set(o.key, g = this.make(o)); }
      g.visible = near;
      g.position.set(p.x, p.y, p.z);
    }
  }
  private make(o: Odd): THREE.Group {
    const g = new THREE.Group();
    const m = new Model();
    const glow: Glow[] = [];
    MAKE[o.id](m, glow);
    const mesh = new THREE.Mesh(m.build(), this.mat);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh, ...glow.map((q) => new THREE.Mesh(q.geo, new THREE.MeshBasicMaterial({ color: q.color }))));
    const f = localFrame(o.dir);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(vec(f.east.x, f.east.y, f.east.z), vec(f.up.x, f.up.y, f.up.z), vec(-f.north.x, -f.north.y, -f.north.z)));
    this.group.add(g);
    return g;
  }
}
