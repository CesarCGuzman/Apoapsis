/** The launch site on Tessel's coast, plus trees and rocks scattered near the camera. */
import * as THREE from 'three';
import { Body, PAD_RADIUS, PAD_TOP, SITE_DIR, SITE_HEIGHT, localFrame } from '../core/bodies';
import { biome, dirToFace, faceDir, groundAt } from '../core/terrain';
import { V3, dist, len, norm, scale, sub } from '../core/vec';
import { C, Model, at, boltModel, paint, vec } from './build';

/** Site-local axes: x east, y up, z south, origin on the pad centre at ground level. */
export class LaunchSite {
  readonly group = new THREE.Group();
  readonly anchor: V3 = scale(SITE_DIR, 500_000 + SITE_HEIGHT);
  readonly quat: THREE.Quaternion;
  private beacons: THREE.Mesh[] = [];

  constructor() {
    const f = localFrame(SITE_DIR);
    this.quat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(vec(f.east.x, f.east.y, f.east.z), vec(f.up.x, f.up.y, f.up.z), vec(-f.north.x, -f.north.y, -f.north.z)),
    );
    const mat = paint();
    const top = PAD_TOP - SITE_HEIGHT;
    const m = new Model();
    // Pad: a round plinth whose top matches the physics surface.
    m.lathe([[PAD_RADIUS + 3, -1, C.concrete], [PAD_RADIUS, top, C.ivory], [PAD_RADIUS - 1.2, top, C.orange], [PAD_RADIUS - 1.8, top, C.concrete], [5.2, top, C.mustard], [4.9, top, C.asphalt], [0, top, C.asphalt]], 32);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      m.box(1.6, 0.05, 0.5, C.cream, Math.cos(a) * 9, top + 0.02, Math.sin(a) * 9, -a);
    }
    // Service tower, west of the pad so eastbound rockets lean away from it.
    const T = -11.2;
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.bar(vec(T + x * 1.3, top, z * 1.3), vec(T + x * 0.95, top + 27, z * 0.95), 0.13, C.rust, 5);
    for (let k = 0; k < 9; k++) {
      const y0 = top + k * 3;
      const s0 = 1.3 - (0.35 * k) / 9;
      const s1 = 1.3 - (0.35 * (k + 1)) / 9;
      const ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      ring.forEach(([x, z], i) => {
        const [x2, z2] = ring[(i + 1) % 4];
        m.bar(vec(T + x * s0, y0, z * s0), vec(T + x2 * s1, y0 + 3, z2 * s1), 0.07, C.orange, 4);
        m.bar(vec(T + x * s1, y0 + 3, z * s1), vec(T + x2 * s1, y0 + 3, z2 * s1), 0.07, C.orange, 4);
      });
      if (k % 2 === 1) m.box(2.8, 0.12, 2.8, C.steel, T, y0 + 3, 0);
    }
    for (const y of [9, 16]) {
      m.box(4.4, 0.5, 0.9, C.cream, T + 3.2, top + y, 0);
      m.box(0.5, 0.9, 1.3, C.teal, T + 5.4, top + y, 0);
    }
    m.ball(0.5, C.red, T, top + 27.6, 0, 1);
    // Flame trench and road.
    m.box(9, 0.06, 90, C.asphalt, 0, 0.04, 62);
    for (let k = 0; k < 12; k++) m.box(0.3, 0.07, 3, C.cream, 0, 0.06, 22 + k * 7);
    // Hangar.
    const hangar = new Model();
    const W = 17;
    const L = 40;
    const arch = 10;
    for (let i = 0; i < arch; i++) {
      const a0 = (i / arch) * Math.PI;
      const a1 = ((i + 1) / arch) * Math.PI;
      const p = (a: number, z: number): THREE.Vector3 => vec(Math.cos(a) * W, Math.sin(a) * W * 0.86, z);
      for (let k = 0; k < 5; k++) {
        const z0 = -L / 2 + (k * L) / 5;
        hangar.quad(p(a0, z0 + L / 5), p(a0, z0), p(a1, z0), p(a1, z0 + L / 5), k % 2 ? C.cream : (i === 4 || i === 5) ? C.orange : C.ivory);
      }
      hangar.tri(vec(0, 0, -L / 2), p(a1, -L / 2), p(a0, -L / 2), C.teal);
      hangar.tri(vec(0, 0, L / 2), p(a0, L / 2), p(a1, L / 2), C.teal);
    }
    hangar.box(18, 11, 0.5, C.dark, 0, 5.5, -L / 2 - 0.2);
    for (let k = -2; k <= 2; k++) hangar.box(3.2, 10.6, 0.3, k % 2 ? C.ivory : C.cream, k * 3.5, 5.3, -L / 2 - 0.5);
    m.add(hangar, at(0, 0, 130));
    // Mission control: a stack of discs with a dish on top.
    const ctl = new Model();
    ctl.lathe([[9, 0, C.cream], [9, 4, C.teal], [9.3, 4.4, C.glass], [9.3, 6.2, C.cream], [10.5, 6.6, C.orange], [10.5, 7.4, C.cream], [4, 8.6, C.cream], [4, 12, C.glass], [4.6, 14, C.cream], [4.8, 14.4, C.orange], [0, 15.6, C.orange]], 24);
    ctl.bar(vec(0, 15, 0), vec(0, 19, 0), 0.2, C.steel);
    ctl.lathe([[0.2, 0, C.cream], [2.2, 0.7, C.cream], [3.2, 1.8, C.ivory], [2.1, 0.8, C.ivory], [0, 0.2, C.ivory]], 16, at(0, 18.4, 0, 0.6, -0.8));
    m.add(ctl, at(-78, 0, 46));
    // Spherical propellant tanks.
    for (let i = 0; i < 3; i++) {
      const x = 58 + i * 15;
      m.ball(5, i === 1 ? C.mustard : C.cream, x, 7, 30, 2);
      m.geo(new THREE.TorusGeometry(5.05, 0.18, 5, 20), C.teal, at(x, 7, 30, 0, 0, Math.PI / 2));
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        m.bar(vec(x + Math.cos(a) * 4.2, 0, 30 + Math.sin(a) * 4.2), vec(x + Math.cos(a) * 4.0, 5.2, 30 + Math.sin(a) * 4.0), 0.22, C.steel, 5);
      }
      m.bar(vec(x, 1, 30), vec(12, 1, 6), 0.18, C.steel, 5);
    }
    // Lamp posts around the apron.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const x = Math.cos(a) * 34;
      const z = Math.sin(a) * 34;
      m.bar(vec(x, 0, z), vec(x, 9, z), 0.14, C.dark, 5);
      m.box(1.4, 0.4, 0.8, C.mustard, x, 9, z, -a);
    }
    // Two Bolts came out to watch.
    m.add(boltModel(C.orange, C.teal), at(-26, 0, 17, 0.6).scale(vec(1.6, 1.6, 1.6)));
    m.add(boltModel(C.teal, C.mustard), at(-27.5, 0, 18.4, 0.5).scale(vec(1.6, 1.6, 1.6)));
    const mesh = new THREE.Mesh(m.build(), mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);
    const red = new THREE.MeshBasicMaterial({ color: 0xff5533 });
    for (const [x, y, z] of [[T, top + 27.6, 0], [-78, 19.6, 46]]) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), red);
      b.position.set(x, y, z);
      this.beacons.push(b);
      this.group.add(b);
    }
    this.group.matrixAutoUpdate = false;
  }

  /** @param origin floating origin, body-fixed */
  place(origin: V3, time: number): void {
    const p = sub(this.anchor, origin);
    this.group.visible = len(p) < 60_000;
    if (!this.group.visible) return;
    this.group.matrix.compose(vec(p.x, p.y, p.z), this.quat, vec(1, 1, 1));
    this.group.matrixWorldNeedsUpdate = true;
    for (const b of this.beacons) b.visible = time % 1.6 < 0.8;
  }
}

interface Kind { geo: THREE.BufferGeometry; min: number; max: number }

/** Trees and rocks on a hashed grid around the camera. Decorative only: they have no collision. */
export class Scatter {
  readonly group = new THREE.Group();
  private kinds: Record<string, Kind[]>;
  private meshes: THREE.InstancedMesh[] = [];
  private spot: V3 | null = null;
  private body = '';
  private mat = paint();

  constructor() {
    const pine = new Model().cyl(0.16, 0.22, 1.2, C.bark, 0, 0.5, 0, 6).cyl(0, 1.5, 2.6, C.leaf, 0, 2.2, 0, 7).cyl(0, 1.1, 2.2, C.leaf2, 0, 3.7, 0, 7).build();
    const round = new Model().cyl(0.15, 0.22, 1.8, C.bark, 0, 0.8, 0, 6).ball(1.5, C.leaf2, 0, 2.9, 0, 1).ball(0.95, C.leaf, 0.8, 2.3, 0.5, 1).build();
    const bush = new Model().ball(0.6, C.leaf, 0, 0.3, 0, 1).ball(0.42, C.leaf2, 0.5, 0.2, 0.2, 1).build();
    const rock = (col: number, k: number): THREE.BufferGeometry => {
      const g = new THREE.IcosahedronGeometry(0.5, 1);
      const P = g.getAttribute('position') as THREE.BufferAttribute;
      const v = vec(0, 0, 0);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i);
        const n = Math.sin(v.x * 9 + k) + Math.sin(v.y * 11 + k * 2) + Math.sin(v.z * 8 - k);
        v.multiplyScalar(1 + n * 0.12);
        P.setXYZ(i, v.x, v.y * 0.7, v.z);
      }
      return new Model().geo(g, col).build();
    };
    const shard = new Model().cyl(0, 0.35, 1.5, 0xbfe0e6, 0, 0.5, 0, 5, 0, 0.25).cyl(0, 0.24, 1.0, 0xe4f0ee, 0.3, 0.3, 0.1, 5, 0, -0.4).build();
    const reed = new Model().cyl(0.03, 0.07, 2.2, 0x6b4a24, 0, 0.9, 0, 5, 0, 0.12).ball(0.22, 0xd98a2c, 0.14, 2.05, 0, 1).cyl(0.02, 0.05, 1.5, 0x7d5a2c, 0.22, 0.6, 0.1, 5, 0, -0.25).ball(0.15, 0xe8a640, 0.42, 1.4, 0.1, 1).build();
    this.kinds = {
      fen: [{ geo: reed, min: 0.5, max: 1.6 }, { geo: rock(0x7a4a2a, 4), min: 0.2, max: 1.2 }],
      tessel: [{ geo: pine, min: 0.8, max: 2.0 }, { geo: round, min: 0.8, max: 1.7 }, { geo: bush, min: 0.7, max: 1.5 }],
      cinder: [{ geo: rock(0x6b5a50, 1), min: 0.2, max: 0.9 }, { geo: rock(0x4a3f3c, 2), min: 0.2, max: 1.1 }],
      crumb: [{ geo: rock(0x8a5a30, 5), min: 0.2, max: 1.3 }, { geo: rock(0xc9a878, 6), min: 0.15, max: 0.7 }],
      marl: [{ geo: rock(0x8a4526, 7), min: 0.2, max: 1.4 }, { geo: rock(0x4d3a38, 8), min: 0.2, max: 0.9 }],
      wisp: [{ geo: shard, min: 0.2, max: 0.8 }, { geo: rock(0xcfe2e6, 3), min: 0.2, max: 0.8 }],
    };
  }

  update(b: Body, cam: V3, origin: V3, density: number): void {
    const alt = len(cam) - b.radius;
    const show = alt < b.maxTerrain + 3000 && density > 0;
    this.group.visible = show;
    if (!show) return;
    if (this.body !== b.id || !this.spot || dist(this.spot, cam) > 90) this.fill(b, cam, density);
    if (this.spot) {
      const o = sub(this.spot, origin);
      this.group.position.set(o.x, o.y, o.z);
    }
  }

  private fill(b: Body, cam: V3, density: number): void {
    this.body = b.id;
    this.spot = { ...cam };
    for (const m of this.meshes) { this.group.remove(m); m.dispose(); }
    this.meshes = [];
    const kinds = this.kinds[b.id];
    const mats: THREE.Matrix4[][] = kinds.map(() => []);
    const cell = b.id === 'tessel' ? 26 : 11;
    const half = Math.round((b.id === 'tessel' ? 24 : 16) * Math.sqrt(density));
    const G = Math.round((b.radius * Math.PI) / 2 / cell);
    const f = dirToFace(norm(cam));
    const ci = Math.floor(((f.s + 1) / 2) * G);
    const cj = Math.floor(((f.t + 1) / 2) * G);
    const hash = (i: number, j: number, k: number): number => {
      let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + f.face * 7, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1103515245);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const up = vec(0, 1, 0);
    for (let j = cj - half; j <= cj + half; j++) {
      for (let i = ci - half; i <= ci + half; i++) {
        if (i < 0 || j < 0 || i >= G || j >= G) continue;
        const r = hash(i, j, 0);
        const d = faceDir(f.face, (2 * (i + 0.1 + 0.8 * hash(i, j, 1))) / G - 1, (2 * (j + 0.1 + 0.8 * hash(i, j, 2))) / G - 1);
        if (b.id === 'tessel') {
          // Woods follow the same biome field that tints the ground.
          const wood = 1 - Math.min(1, Math.max(0, (biome(b, d) - 0.36) / 0.2));
          if (r > 0.10 + 0.75 * wood) continue;
          if (dist(d, SITE_DIR) * b.radius < 260) continue;
        } else if (r > 0.55) continue;
        const g = groundAt(b, d);
        if (g.water || (b.id === 'tessel' && (g.height < 14 || g.height > 2200))) continue;
        if (g.normal.x * d.x + g.normal.y * d.y + g.normal.z * d.z < 0.86) continue;
        const k = Math.min(kinds.length - 1, Math.floor(hash(i, j, 3) * kinds.length));
        const s = kinds[k].min + (kinds[k].max - kinds[k].min) * hash(i, j, 4);
        const p = sub(scale(d, b.radius + g.height), this.spot);
        const q = new THREE.Quaternion().setFromUnitVectors(up, vec(d.x, d.y, d.z)).multiply(new THREE.Quaternion().setFromAxisAngle(up, hash(i, j, 5) * 6.28));
        mats[k].push(new THREE.Matrix4().compose(vec(p.x, p.y, p.z), q, vec(s, s, s)));
      }
    }
    kinds.forEach((kd, k) => {
      if (!mats[k].length) return;
      const m = new THREE.InstancedMesh(kd.geo, this.mat, mats[k].length);
      mats[k].forEach((x, i) => m.setMatrixAt(i, x));
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = false;
      this.meshes.push(m);
      this.group.add(m);
    });
  }
}
