/** The launch site on Tessel's coast, plus trees and rocks scattered near the camera. */
import * as THREE from 'three';
import { Body, PAD_RADIUS, PAD_TOP, SITE_DIR, SITE_HEIGHT, localFrame } from '../core/bodies';
import { plantAt, squareAt } from '../core/plants';
import { V3, dist, len, norm, scale, sub } from '../core/vec';
import { LAMPS } from '../core/yard';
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
    for (const { x, z, a } of LAMPS) {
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

/** Trees and rocks around the camera. Where they stand is worked out in core/plants.ts. */
export class Scatter {
  readonly group = new THREE.Group();
  private kinds: Record<string, THREE.BufferGeometry[]>;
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
      fen: [reed, rock(0x7a4a2a, 4)],
      tessel: [pine, round, bush],
      cinder: [rock(0x6b5a50, 1), rock(0x4a3f3c, 2)],
      crumb: [rock(0x8a5a30, 5), rock(0xc9a878, 6)],
      marl: [rock(0x8a4526, 7), rock(0x4d3a38, 8)],
      wisp: [shard, rock(0xcfe2e6, 3)],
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
    const half = Math.round((b.id === 'tessel' ? 24 : 16) * Math.sqrt(density));
    const g = squareAt(b, norm(cam));
    const up = vec(0, 1, 0);
    for (let j = g.j - half; j <= g.j + half; j++) {
      for (let i = g.i - half; i <= g.i + half; i++) {
        const t = plantAt(b, { ...g, i, j });
        if (!t) continue;
        const { d, size: s } = t;
        const p = sub(scale(d, b.radius + t.height), this.spot);
        const q = new THREE.Quaternion().setFromUnitVectors(up, vec(d.x, d.y, d.z)).multiply(new THREE.Quaternion().setFromAxisAngle(up, t.turn));
        mats[t.kind].push(new THREE.Matrix4().compose(vec(p.x, p.y, p.z), q, vec(s, s, s)));
      }
    }
    kinds.forEach((kd, k) => {
      if (!mats[k].length) return;
      const m = new THREE.InstancedMesh(kd, this.mat, mats[k].length);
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
