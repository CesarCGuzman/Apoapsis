/** Exhaust plumes, low-poly smoke, explosions and reentry glow. */
import * as THREE from 'three';
import { glowTexture } from './textures';

const PLUME_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uSpread;
  uniform float uLen;
  uniform float uExit;
  uniform float uTime;
  varying float vK;
  varying vec3 vNv;
  varying vec3 vV;
  void main() {
    float k = -position.y;
    vK = k;
    float wob = sin(k * 23.0 - uTime * 47.0) * 0.03 * k;
    float r = uExit * (0.96 + uSpread * pow(k, 0.72) + wob) * mix(1.0, 0.45, smoothstep(0.35, 1.0, k) * (1.0 - clamp(uSpread * 0.3, 0.0, 1.0)));
    vec3 p = vec3(position.x * r, -k * uLen, position.z * r);
    float slope = uExit * uSpread * 0.72 * pow(max(k, 0.02), -0.28) / uLen;
    vNv = normalMatrix * normalize(vec3(position.x, slope, position.z));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;
const PLUME_FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uPower;
  uniform float uPressure;
  uniform float uTime;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uSoft;
  varying float vK;
  varying vec3 vNv;
  varying vec3 vV;
  void main() {
    #include <logdepthbuf_fragment>
    float f = abs(dot(normalize(vNv), normalize(vV)));
    float body = pow(f, uSoft);
    float fall = pow(1.0 - vK, 1.6);
    float flick = 0.9 + 0.1 * sin(uTime * 61.0 + vK * 17.0) * sin(uTime * 37.0);
    // Standing shock pattern in thick air.
    float dia = 1.0 + 0.55 * uPressure * smoothstep(0.7, 0.0, vK) * sin(vK * 46.0);
    float a = body * fall * flick * dia * uPower;
    vec3 c = mix(uCore, uEdge, clamp(vK * 1.5 + (1.0 - f) * 0.55, 0.0, 1.0));
    gl_FragColor = vec4(c * a, a);
    #include <colorspace_fragment>
  }`;

let coneGeo: THREE.BufferGeometry | null = null;

export class Plume {
  readonly group = new THREE.Group();
  private inner: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private outer: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private level = 0;

  constructor(private exit: number, private solid: boolean, private vacuum: boolean) {
    this.make(0, 0);
    this.group.visible = false;
  }

  private make(x: number, z: number): void {
    if (!coneGeo) {
      coneGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 18, true);
      coneGeo.translate(0, -0.5, 0);
    }
    const mat = (core: THREE.Color, edge: THREE.Color, soft: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: {
        uSpread: { value: 0 }, uLen: { value: 1 }, uExit: { value: this.exit }, uTime: { value: 0 }, uPower: { value: 0 }, uPressure: { value: 0 },
        uCore: { value: core }, uEdge: { value: edge }, uSoft: { value: soft },
      },
    });
    const warm = this.vacuum ? [new THREE.Color(0.75, 1.0, 0.95), new THREE.Color(0.10, 0.42, 0.55)] : [new THREE.Color(1.0, 0.86, 0.55), new THREE.Color(1.0, 0.30, 0.05)];
    const hot = this.vacuum ? [new THREE.Color(1, 1, 1), new THREE.Color(0.4, 0.85, 0.85)] : [new THREE.Color(1, 0.98, 0.88), new THREE.Color(1, 0.6, 0.18)];
    const o = new THREE.Mesh(coneGeo, mat(warm[0], warm[1], 1.7));
    const i = new THREE.Mesh(coneGeo, mat(hot[0], hot[1], 1.2));
    for (const m of [o, i]) {
      m.position.set(x, 0, z);
      m.frustumCulled = false;
      m.renderOrder = 8;
      this.group.add(m);
    }
    this.outer.push(o);
    this.inner.push(i);
  }

  /** Four chambers instead of one, for the heavy lifter. */
  spread4(r: number): void {
    this.group.clear();
    this.inner = [];
    this.outer = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.make(Math.cos(a) * r, -Math.sin(a) * r);
    }
  }

  update(power: number, pressure: number, time: number): void {
    this.level += (power - this.level) * 0.35;
    if (power === 0 && this.level < 0.02) this.level = 0;
    this.group.visible = this.level > 0;
    if (!this.group.visible) return;
    const p = Math.min(1, pressure);
    const lift = Math.pow(1 - p, 5);
    const L = this.exit * (this.solid ? 15 : 12) * (0.55 + 0.45 * this.level) * (1 + 1.1 * lift);
    const spread = 0.05 + 0.5 * (1 - p) ** 2 + 6.5 * lift ** 6;
    for (const m of this.outer) {
      const u = m.material.uniforms;
      u.uLen.value = L;
      u.uSpread.value = spread;
      u.uPower.value = this.level ** 0.6 * (0.95 - 0.62 * lift ** 3);
      u.uPressure.value = p;
      u.uTime.value = time;
    }
    for (const m of this.inner) {
      const u = m.material.uniforms;
      u.uLen.value = L * 0.42;
      u.uExit.value = this.exit * 0.78;
      u.uSpread.value = spread * 0.45;
      u.uPower.value = this.level ** 0.6 * 0.9;
      u.uPressure.value = p;
      u.uTime.value = time;
    }
  }

  dispose(): void {
    for (const m of [...this.inner, ...this.outer]) m.material.dispose();
  }
}

interface Puff {
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  r0: number;
  r1: number;
  c0: THREE.Color;
  c1: THREE.Color;
  /** fraction of velocity lost per second to the air */
  drag: number;
  /** pull towards the ground, m/s^2 */
  fall: number;
  spin: number;
  glow: number;
}

export interface PuffSpec { p: THREE.Vector3; v: THREE.Vector3; life: number; r0: number; r1: number; c0: number; c1?: number; drag?: number; fall?: number; glow?: number }

/** Solid low-poly puffs that swell and then shrink away: no sorting, no overdraw, and they suit the style. */
export class Puffs {
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
  readonly mesh: THREE.InstancedMesh;
  private list: Puff[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private col = new THREE.Color();

  constructor(readonly max = 900, glowing = false) {
    const mat = glowing ? new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true }) : new THREE.MeshLambertMaterial({ flatShading: true });
    const geo = new THREE.IcosahedronGeometry(1, 1);
    if (glowing) {
      // Fire is its own light, so paint the facets instead of shading them.
      const tone = new Float32Array(geo.getAttribute('position').count * 3);
      for (let i = 0; i < tone.length; i += 9) tone.fill(0.66 + 0.42 * Math.abs(Math.sin(i * 12.9)), i, i + 9);
      geo.setAttribute('color', new THREE.BufferAttribute(tone, 3));
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  spawn(s: PuffSpec): void {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({
      p: s.p, v: s.v, age: 0, life: s.life, r0: s.r0, r1: s.r1,
      c0: new THREE.Color(s.c0), c1: new THREE.Color(s.c1 ?? s.c0), drag: s.drag ?? 1.5, fall: s.fall ?? 0, spin: Math.random() * 6.28, glow: s.glow ?? 0,
    });
  }

  /**
   * @param shift how far everything fixed to the air moved relative to the ship this frame
   * @param up local vertical, @param floor height of the ground above the origin along it
   */
  update(dt: number, shift: THREE.Vector3, up: THREE.Vector3, floor: number): void {
    let n = 0;
    const keep: Puff[] = [];
    for (const f of this.list) {
      f.age += dt;
      if (f.age >= f.life) continue;
      keep.push(f);
      f.v.multiplyScalar(Math.exp(-f.drag * dt));
      if (f.fall) f.v.addScaledVector(up, -f.fall * dt);
      f.p.addScaledVector(f.v, dt).add(shift);
      const k = f.age / f.life;
      const grow = f.r0 + (f.r1 - f.r0) * (1 - (1 - k) ** 2.2);
      const r = grow * (k > 0.62 ? Math.max(0, 1 - ((k - 0.62) / 0.38) ** 2) : 1);
      const h = f.p.dot(up) - floor;
      if (h < r * 0.35) {
        // Billow outwards along the ground.
        f.p.addScaledVector(up, r * 0.35 - h);
        const vn = f.v.dot(up);
        if (vn < 0) {
          f.v.addScaledVector(up, -vn);
          const out = f.p.clone().addScaledVector(up, -f.p.dot(up));
          if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).addScaledVector(up, 0);
          f.v.addScaledVector(out.normalize(), -vn * (0.55 + Math.random() * 0.35));
        }
      }
      this.e.set(f.spin + k, f.spin * 2 + k * 1.3, 0);
      this.m.compose(f.p, this.q.setFromEuler(this.e), new THREE.Vector3(r, r, r));
      this.mesh.setMatrixAt(n, this.m);
      this.col.copy(f.c0).lerp(f.c1, Math.min(1, k * 1.6));
      if (f.glow) this.col.multiplyScalar(1 + f.glow * Math.max(0, 1 - k * 2.5));
      this.mesh.setColorAt(n, this.col);
      n++;
    }
    this.list = keep;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void { this.list = []; this.mesh.count = 0; }
  get size(): number { return this.list.length; }
}

/** Short bright flash that always faces the camera. */
export class Flashes {
  dispose(): void { for (const f of this.list) f.s.material.dispose(); this.tex.dispose(); }
  readonly group = new THREE.Group();
  private tex = glowTexture();
  private list: { s: THREE.Sprite; age: number; life: number; size: number }[] = [];
  add(p: THREE.Vector3, size: number, life: number, color = 0xffd9a0): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(p);
    s.renderOrder = 9;
    this.group.add(s);
    this.list.push({ s, age: 0, life, size });
  }
  update(dt: number, shift: THREE.Vector3): void {
    this.list = this.list.filter((f) => {
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) {
        this.group.remove(f.s);
        f.s.material.dispose();
        return false;
      }
      f.s.position.add(shift);
      f.s.scale.setScalar(f.size * (0.5 + k));
      f.s.material.opacity = (1 - k) ** 2;
      return true;
    });
  }
}

/** Hot shock layer wrapped around the windward side of the ship. */
export class ReentryGlow {
  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 28, 20, true);
    g.translate(0, -0.5, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { uR: { value: 1 }, uL: { value: 8 }, uPower: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        uniform float uR;
        uniform float uL;
        uniform float uTime;
        varying float vK;
        varying vec3 vN2;
        varying vec3 vV;
        varying float vA;
        void main() {
          // k runs from the stagnation point back along the wake, with most of the rings near the front.
          float k = pow(-position.y, 2.5);
          vK = k;
          // A blunt cap, wider than the ship by the time it reaches the ship's front, so that no part of the ship pokes through it.
          float q = 1.0 - min(k * uL / (uR * 0.35), 1.0);
          float cap = sqrt(max(1.0 - q * q, 0.0));
          float r = uR * (1.15 * cap + 0.65 * sqrt(k));
          float a = atan(position.z, position.x);
          vA = a;
          r *= 1.0 + 0.05 * k * sin(a * 5.0 + uTime * 31.0 - k * 9.0);
          vec3 p = vec3(cos(a) * r, -k * uL, sin(a) * r);
          vN2 = normalMatrix * normalize(vec3(cos(a) * max(cap, 0.01), q * 3.0 + uR * 0.33 / (uL * sqrt(max(k, 0.01))), sin(a) * max(cap, 0.01)));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uPower;
        uniform float uTime;
        varying float vK;
        varying vec3 vN2;
        varying vec3 vV;
        varying float vA;
        void main() {
          #include <logdepthbuf_fragment>
          float f = 1.0 - abs(dot(normalize(vN2), normalize(vV)));
          float streak = 0.72 + 0.28 * smoothstep(0.01, 0.08, vK) * sin(vA * 9.0 + sin(vK * 14.0 - uTime * 26.0) * 1.6);
          float a = (0.18 + 0.82 * pow(f, 1.6)) * pow(1.0 - vK, 1.4) * streak * uPower;
          a += uPower * 0.55 * smoothstep(0.10, 0.0, vK);
          vec3 c = mix(vec3(1.0, 0.80, 0.52), vec3(1.0, 0.27, 0.10), smoothstep(0.0, 0.35, vK));
          c = mix(c, vec3(0.75, 0.20, 0.38), smoothstep(0.35, 0.95, vK));
          gl_FragColor = vec4(c * a, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** @param dir unit direction of flight through the air; @param front distance from the origin to the leading edge */
  update(power: number, dir: THREE.Vector3, front: number, radius: number, time: number): void {
    this.mesh.visible = power > 0.01;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u.uPower.value = power;
    u.uR.value = radius;
    u.uL.value = radius * 7 + 4;
    u.uTime.value = time;
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.mesh.position.copy(dir).multiplyScalar(front + radius * 0.35);
  }
}
