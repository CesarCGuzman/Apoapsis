/** Small toolkit for building flat-shaded, vertex-coloured low-poly models in code. */
import * as THREE from 'three';

export const C = {
  cream: 0xf3e4c8,
  ivory: 0xe6d3b0,
  orange: 0xe0642f,
  rust: 0xb0452a,
  teal: 0x2f8f8a,
  deepteal: 0x1d5e62,
  mustard: 0xe3a72f,
  brown: 0x5c3b2a,
  dark: 0x2d2a2e,
  soot: 0x1c1a1d,
  steel: 0x9c958c,
  silver: 0xc9c1b4,
  glass: 0x7fd0c8,
  red: 0xc2402b,
  white: 0xfff6e6,
  leaf: 0x5d7f3e,
  leaf2: 0x7f9444,
  bark: 0x6b4a31,
  concrete: 0xb9a78e,
  asphalt: 0x5c5450,
};

export type Profile = [r: number, y: number, color: number][];

const tmp = new THREE.Color();
let wash: Map<number, number> | null = null;
/** Build something with some of the palette swapped for other colours. */
export function washed<T>(swap: Partial<Record<keyof typeof C, number>>, make: () => T): T {
  const was = wash;
  wash = new Map(Object.entries(swap).map(([k, v]) => [C[k as keyof typeof C], v]));
  try { return make(); } finally { wash = was; }
}

export class Model {
  private pos: number[] = [];
  private col: number[] = [];

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: number, shade = 1): this {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    tmp.setHex(wash?.get(color) ?? color, THREE.SRGBColorSpace);
    for (let i = 0; i < 3; i++) this.col.push(tmp.r * shade, tmp.g * shade, tmp.b * shade);
    return this;
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number): this {
    return this.tri(a, b, c, color).tri(a, c, d, color);
  }

  /** Surface of revolution about Y; each profile segment takes the colour of its first point. */
  lathe(profile: Profile, seg = 20, m?: THREE.Matrix4, panel?: (i: number, k: number) => number | null): this {
    const p = (r: number, y: number, i: number): THREE.Vector3 => {
      const a = (i / seg) * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * r, y, -Math.sin(a) * r);
      return m ? v.applyMatrix4(m) : v;
    };
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0, c0] = profile[k];
      const [r1, y1] = profile[k + 1];
      if (r0 === r1 && y0 === y1) continue;
      for (let i = 0; i < seg; i++) {
        const c = panel?.(i, k) ?? c0;
        const a = p(r0, y0, i);
        const b = p(r0, y0, i + 1);
        const d = p(r1, y1, i + 1);
        const e = p(r1, y1, i);
        // Profiles run bottom to top with the outside facing out.
        if (r0 > 1e-6) this.tri(a, b, d, c);
        if (r1 > 1e-6) this.tri(a, d, e, c);
      }
    }
    return this;
  }

  geo(g: THREE.BufferGeometry, color: number | ((n: THREE.Vector3, p: THREE.Vector3) => number), m?: THREE.Matrix4): this {
    const h = g.index ? g.toNonIndexed() : g;
    const P = h.getAttribute('position');
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < P.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        v[k].fromBufferAttribute(P, i + k);
        if (m) v[k].applyMatrix4(m);
      }
      let c: number;
      if (typeof color === 'number') c = color;
      else {
        const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
        c = color(n, v[0].clone().add(v[1]).add(v[2]).divideScalar(3));
      }
      this.tri(v[0], v[1], v[2], c);
    }
    g.dispose();
    return this;
  }

  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, ry = 0, rz = 0, rx = 0): this {
    return this.geo(new THREE.BoxGeometry(w, h, d), color, at(x, y, z, ry, rz, rx));
  }

  cyl(rTop: number, rBot: number, h: number, color: number, x = 0, y = 0, z = 0, seg = 12, ry = 0, rz = 0, rx = 0): this {
    return this.geo(new THREE.CylinderGeometry(rTop, rBot, h, seg), color, at(x, y, z, ry, rz, rx));
  }

  ball(r: number, color: number, x = 0, y = 0, z = 0, detail = 1): this {
    return this.geo(new THREE.IcosahedronGeometry(r, detail), color, at(x, y, z));
  }

  /** Round bar between two points. */
  bar(a: THREE.Vector3, b: THREE.Vector3, r: number, color: number, seg = 6): this {
    const d = b.clone().sub(a);
    const m = new THREE.Matrix4().compose(
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    return this.geo(new THREE.CylinderGeometry(r, r, d.length(), seg), color, m);
  }

  add(o: Model, m?: THREE.Matrix4): this {
    const v = new THREE.Vector3();
    for (let i = 0; i < o.pos.length; i += 3) {
      v.set(o.pos[i], o.pos[i + 1], o.pos[i + 2]);
      if (m) v.applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(o.col[i], o.col[i + 1], o.col[i + 2]);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function at(x = 0, y = 0, z = 0, ry = 0, rz = 0, rx = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);
}
export const vec = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Shared matte paint for everything man-made. */
export const paint = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.08 });

/** One of the crew: a small round robot. Stands with its feet at y = 0, about 0.62 m tall, facing +X. */
export function boltModel(body: number = C.orange, scarf: number = C.teal): Model {
  const m = new Model();
  m.ball(0.22, body, 0, 0.34, 0, 2);
  m.geo(new THREE.TorusGeometry(0.205, 0.032, 6, 18), scarf, at(0, 0.38, 0, 0, 0, Math.PI / 2));
  // Face plate and eyes.
  m.geo(new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), C.soot, at(0.085, 0.37, 0, 0, -Math.PI / 2 + 0.12));
  for (const s of [-1, 1]) {
    m.ball(0.036, C.mustard, 0.236, 0.40, 0.062 * s, 1);
    m.cyl(0.03, 0.045, 0.13, C.dark, 0.02, 0.075, 0.09 * s, 8);
    m.box(0.15, 0.045, 0.085, C.dark, 0.045, 0.022, 0.09 * s);
    m.bar(vec(0, 0.36, 0.2 * s), vec(0.07, 0.22, 0.30 * s), 0.022, C.dark);
    m.ball(0.035, body, 0.075, 0.21, 0.305 * s, 1);
  }
  m.bar(vec(-0.03, 0.55, 0), vec(-0.05, 0.66, 0), 0.01, C.dark);
  m.ball(0.026, C.red, -0.05, 0.67, 0, 1);
  return m;
}
