/** The hangar interior: a round assembly hall big enough for the tallest rocket. */
import * as THREE from 'three';
import { C, Model, at, boltModel, paint, vec } from './build';

const R = 34;
const H = 40;
/** The walls go on above the roof, which can be lifted over a very tall rocket. */
const WALL = 400;

export class Hangar {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  /** rocket parts go here; its origin sits on the turntable */
  readonly stand = new THREE.Group();
  private key = new THREE.DirectionalLight(0xffe6c2, 2.7);
  private bolts: THREE.Mesh[] = [];
  private roof = new THREE.Group();

  /** Lift the roof, with its crane and lamps, over a rocket this tall. */
  raise(tall: number): void { this.roof.position.y = Math.max(0, tall - H); }

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color(0x3a241b);
    const m = new Model();
    const seg = 32;
    // Floor with painted rings.
    m.lathe([[R, 0, 0xc9ac84], [14, 0.0, C.orange], [13.7, 0.0, 0xd6bb93], [8.4, 0, C.mustard], [8.2, 0, 0xc2a37b], [5.2, 0, C.dark], [5.0, 0.14, C.steel], [4.8, 0.14, 0x8d8178], [0, 0.14, 0x8d8178]], 48);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      m.box(i % 6 ? 0.8 : 2, 0.03, 0.16, C.cream, Math.cos(a) * 11, 0.02, -Math.sin(a) * 11, a);
    }
    // Curved wall: teal wainscot, orange belt, warm plaster, windows between ribs.
    const wall = (r: number, y0: number, y1: number, color: number, i: number, inset = 0): void => {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (a: number, y: number): THREE.Vector3 => vec(Math.cos(a) * (r + inset), y, -Math.sin(a) * (r + inset));
      m.quad(p(a1, y0), p(a0, y0), p(a0, y1), p(a1, y1), color);
    };
    for (let i = 0; i < seg; i++) {
      const door = i >= 6 && i <= 9;
      wall(R, 0, 4.6, i % 2 ? 0x2a7772 : 0x26706c, i);
      wall(R, 4.6, 5.3, C.orange, i);
      wall(R, 5.3, WALL, i % 2 ? 0xdcc198 : 0xd5b98f, i);
      const a = ((i + 0.5) / seg) * Math.PI * 2;
      const b = (i / seg) * Math.PI * 2;
      m.box(0.7, WALL, 0.55, 0xa9553a, Math.cos(b) * (R - 0.35), WALL / 2, -Math.sin(b) * (R - 0.35), b);
      if (!door && i % 2 === 0) {
        for (const y of [11, 21]) {
          m.box(0.3, 7.2, 4.4, C.cream, Math.cos(a) * (R - 0.32), y + 3, -Math.sin(a) * (R - 0.32), a);
          for (const k of [-1, 1]) for (const q of [0, 1]) m.box(0.34, 3.1, 1.8, 0xbfe6e2, Math.cos(a) * (R - 0.34) - Math.sin(a) * k * 1.0, y + 1.35 + q * 3.3, -Math.sin(a) * (R - 0.34) - Math.cos(a) * k * 1.0, a);
        }
      }
    }
    // Great doors, a strip of daylight between them.
    {
      const a = (8 / seg) * Math.PI * 2;
      const inX = Math.cos(a) * (R - 1.6);
      const inZ = -Math.sin(a) * (R - 1.6);
      const side = vec(-Math.sin(a), 0, -Math.cos(a));
      m.box(0.2, 27, 3.4, 0xe8fbf6, inX, 13.5, inZ, a);
      for (const k of [-1, 1]) {
        m.box(0.7, 28, 9, 0x2f8f8a, inX + side.x * k * 6.3, 14, inZ + side.z * k * 6.3, a);
        for (let j = 0; j < 5; j++) m.box(0.9, 0.6, 9, C.mustard, inX + side.x * k * 6.3, 2.5 + j * 5.6, inZ + side.z * k * 6.3, a);
      }
      m.box(1.2, 1.4, 24, C.rust, inX, 28.6, inZ, a);
    }
    // Ceiling, crane and lamps.
    const up = new Model();
    up.lathe([[0, H + 5, 0x5a3a2c], [R + 0.5, H, 0x5a3a2c]], seg);
    for (const z of [-7, 7]) up.box(R * 1.9, 0.9, 0.7, C.mustard, 0, 33, z);
    up.box(4, 1.4, 15.4, C.orange, -15, 34, 0);
    up.bar(vec(-15, 33.4, 0), vec(-15, 27.5, 0), 0.06, C.dark);
    up.geo(new THREE.TorusGeometry(0.5, 0.14, 6, 12, Math.PI * 1.5), C.steel, at(-15, 27, 0));
    const lamps = new Model();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const x = Math.cos(a) * 19;
      const z = Math.sin(a) * 19;
      up.bar(vec(x, H + 2, z), vec(x, 30.4, z), 0.05, C.dark);
      up.lathe([[1.5, 29.2, C.teal], [0.3, 30.4, C.teal], [0, 30.5, C.teal]], 14, at(x, 0, z));
      lamps.geo(new THREE.SphereGeometry(0.75, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0xfff0c8, at(x, 29.25, z));
    }
    // Workshop clutter, kept clear of the turntable.
    const crate = (a: number, r: number, k: number, c: number): void => {
      const x = Math.cos(a) * r;
      const z = -Math.sin(a) * r;
      m.box(1.9 * k, 1.5 * k, 1.9 * k, c, x, 0.75 * k, z, a);
      m.box(2.0 * k, 0.16, 2.0 * k, C.brown, x, 1.5 * k, z, a);
    };
    crate(0.4, 27, 1.2, C.mustard); crate(0.49, 27.5, 0.9, C.orange); crate(0.445, 25, 0.8, C.teal);
    crate(3.5, 28, 1.3, C.teal); crate(3.6, 28, 1, C.ivory); crate(5.3, 27, 1.2, C.orange); crate(5.4, 28.5, 1.5, C.mustard);
    for (const a of [2.5, 2.62, 2.74]) {
      m.lathe([[0.9, 0, C.rust], [0.9, 3.2, C.dark], [0, 3.25, C.dark]], 12, at(Math.cos(a) * 28.5, 0, -Math.sin(a) * 28.5));
      m.lathe([[0.93, 1.4, C.cream], [0.93, 1.9, C.cream]], 12, at(Math.cos(a) * 28.5, 0, -Math.sin(a) * 28.5));
    }
    // Drawing board and a rolling ladder.
    m.box(3.4, 0.12, 2, C.cream, 21, 1.7, 13, 0.6, 0, 0.5); m.bar(vec(20, 0, 12.6), vec(20, 1.6, 12.6), 0.08, C.brown); m.bar(vec(22, 0, 13.6), vec(22, 1.6, 13.6), 0.08, C.brown);
    const lx = -17;
    const lz = 13;
    for (const k of [-0.7, 0.7]) { m.bar(vec(lx + k, 0, lz), vec(lx + k, 6.4, lz - 2.8), 0.08, C.orange); m.bar(vec(lx + k, 0, lz - 3.4), vec(lx + k, 6.4, lz - 2.8), 0.08, C.orange); }
    for (let i = 1; i < 12; i++) m.bar(vec(lx - 0.7, i * 0.55, lz - i * 0.24), vec(lx + 0.7, i * 0.55, lz - i * 0.24), 0.05, C.cream);

    const mat = paint();
    mat.side = THREE.DoubleSide;
    const room = new THREE.Mesh(m.build(), mat);
    room.receiveShadow = true;
    s.add(room);
    this.roof.add(new THREE.Mesh(up.build(), mat), new THREE.Mesh(lamps.build(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    s.add(this.roof);
    const colors = [[C.orange, C.teal], [C.teal, C.mustard], [C.mustard, C.orange], [C.cream, C.rust]];
    colors.forEach(([b, sc], i) => {
      const g = new THREE.Mesh(boltModel(b, sc).build(), paint());
      const a = [0.9, 2.2, 4.3, 5.7][i];
      g.scale.setScalar(1.35);
      g.position.set(Math.cos(a) * 7.2, 0, -Math.sin(a) * 7.2);
      g.rotation.y = a + Math.PI;
      g.castShadow = true;
      this.bolts.push(g);
      s.add(g);
    });

    this.key.position.set(16, 38, 20);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const c = this.key.shadow.camera;
    c.left = c.bottom = -18;
    c.right = c.top = 18;
    c.near = 5;
    c.far = 90;
    this.key.shadow.normalBias = 0.05;
    this.key.target.position.set(0, 9, 0);
    s.add(this.key, this.key.target, new THREE.HemisphereLight(0xffecd2, 0x9a6a48, 1.75));
    const back = new THREE.DirectionalLight(0xbfe6e2, 0.7);
    back.position.set(-20, 14, -18);
    s.add(back, this.stand);
  }

  /** The crew bob about and look up at their work. */
  update(time: number): void {
    this.bolts.forEach((b, i) => {
      const t = time * (1.1 + i * 0.17) + i * 2;
      b.position.y = Math.max(0, Math.sin(t * 2.6)) * 0.09 * (Math.sin(t * 0.37) > 0.2 ? 1 : 0);
      b.rotation.z = 0.22 + Math.sin(t * 0.7) * 0.06;
      b.rotation.y = [0.9, 2.2, 4.3, 5.7][i] + Math.PI + Math.sin(t * 0.45) * 0.35;
    });
  }
}
