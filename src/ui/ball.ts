/** The attitude ball: a lit 3D globe of directions drawn into its own viewport, with hardware-shaped markers riding on it. */
import * as THREE from 'three';
import type { Hold, Sim } from '../core/sim';
import { localFrame } from '../core/bodies';
import { V3, dot, qrot, v3 } from '../core/vec';
import { TINT, drawGlyph } from './icons';

const MARKS: Hold[] = ['prograde', 'retrograde', 'normal', 'antinormal', 'radialOut', 'radialIn', 'maneuver', 'target', 'antitarget'];

function numerals(): THREE.CanvasTexture {
  const W = 2048;
  const H = 1024;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#fff';
  const put = (s: string, heading: number, pitch: number, size: number): void => {
    // Pre-stretch so the text looks right once wrapped around the sphere.
    const k = 1 / Math.cos((pitch * Math.PI) / 180);
    for (const wrap of [0, W]) {
      c.save();
      c.translate((heading / 360) * W + wrap, (0.5 - pitch / 180) * H);
      c.scale(k, 1);
      c.font = `700 ${size}px "Jost Variable", sans-serif`;
      c.fillText(s, 0, 0);
      c.restore();
    }
  };
  for (let hd = 0; hd < 360; hd += 30) {
    const name = ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[hd];
    put(name ?? String(hd), hd, 5.5, name ? 58 : 38);
  }
  for (const p of [30, 60, -30, -60]) for (let hd = 0; hd < 360; hd += p % 60 ? 45 : 90) put(String(Math.abs(p)), hd + (p % 60 ? 7 : 11), p + 4, 34);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export class Ball {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1.04, 1.04, 1.04, -1.04, 0, 10);
  private globe: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private marks = new Map<Hold, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>();

  constructor() {
    this.cam.position.z = 5;
    this.globe = new THREE.Mesh(new THREE.PlaneGeometry(2.08, 2.08), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uRot: { value: new THREE.Matrix3() }, uText: { value: numerals() } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform mat3 uRot;
        uniform sampler2D uText;
        varying vec2 vP;
        const float PI = 3.14159265;
        float line(float v, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(v)); }
        void main() {
          float r2 = dot(vP, vP);
          float edge = 1.0 - smoothstep(0.985, 1.0, sqrt(r2));
          if (edge <= 0.0) discard;
          vec3 p = vec3(vP, sqrt(max(0.0, 1.0 - r2)));
          vec3 d = normalize(uRot * p);
          float pitch = asin(clamp(d.z, -1.0, 1.0));
          float head = atan(d.x, d.y);
          float c = max(cos(pitch), 0.02);
          vec3 sky = mix(vec3(0.36, 0.69, 0.68), vec3(0.075, 0.25, 0.31), pow(clamp(d.z, 0.0, 1.0), 0.65));
          vec3 land = mix(vec3(0.80, 0.42, 0.20), vec3(0.27, 0.115, 0.075), pow(clamp(-d.z, 0.0, 1.0), 0.65));
          float ap = fwidth(pitch) * 0.9 + 1e-4;
          vec3 col = mix(land, sky, smoothstep(-ap, ap, pitch));
          vec3 ink = vec3(1.0, 0.94, 0.80);
          float deg = PI / 180.0;
          // Pitch rings every 15 degrees, heading lines every 45.
          float q = pitch / (15.0 * deg);
          float ring = line((q - floor(q + 0.5)) * 15.0 * deg, 0.0055, ap) * step(0.5, abs(floor(q + 0.5))) * step(abs(pitch), 82.0 * deg);
          float hq = head / (45.0 * deg);
          float ah = min(0.05, fwidth(dot(vP, vec2(1.0))) * 1.2) + 0.002;
          float mer = line((hq - floor(hq + 0.5)) * 45.0 * deg * c, 0.0055, ah) * step(abs(pitch), 75.0 * deg);
          // Short ticks each 10 degrees along the horizon.
          float tq = head / (10.0 * deg);
          float tick = line((tq - floor(tq + 0.5)) * 10.0 * deg * c, 0.004, ah) * step(abs(pitch), 0.035);
          col = mix(col, ink, max(max(ring, mer) * 0.42, tick * 0.8));
          col = mix(col, ink, line(pitch, 0.012, ap));
          vec2 uv = vec2(head / (2.0 * PI), 0.5 + pitch / PI);
          vec2 gx = dFdx(uv);
          vec2 gy = dFdy(uv);
          gx.x -= floor(gx.x + 0.5);
          gy.x -= floor(gy.x + 0.5);
          col = mix(col, ink, textureGrad(uText, uv, gx, gy).a);
          float shade = 0.45 + 0.55 * pow(p.z, 0.55);
          float gloss = pow(max(0.0, dot(p, normalize(vec3(-0.42, 0.62, 0.66)))), 26.0) * 0.22;
          col = col * shade + gloss;
          gl_FragColor = vec4(col, edge);
          #include <colorspace_fragment>
        }`,
    }));
    this.scene.add(this.globe);
    for (const m of MARKS) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 96;
      drawGlyph(cv.getContext('2d')!, m, 48, 48, 82, TINT[m]);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      q.renderOrder = 2;
      this.scene.add(q);
      this.marks.set(m, q);
    }
  }

  update(sim: Sim, q = sim.ship.q, pos: V3 = sim.ship.pos): void {
    const f = localFrame(pos);
    // Right, up and towards-the-viewer on the instrument, as the pilot sees them along the nose.
    const X = qrot(q, v3(1, 0, 0));
    const Y = qrot(q, v3(0, 0, 1));
    const Z = qrot(q, v3(0, 1, 0));
    const col = (a: V3): [number, number, number] => [dot(a, f.east), dot(a, f.north), dot(a, f.up)];
    const [x, y, z] = [col(X), col(Y), col(Z)];
    this.globe.material.uniforms.uRot.value.set(x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]);
    for (const [m, mesh] of this.marks) {
      const d = sim.holdVector(m);
      if (!d) { mesh.visible = false; continue; }
      const pz = dot(d, Z);
      mesh.visible = pz > 0.03;
      mesh.position.set(dot(d, X) * 0.94, dot(d, Y) * 0.94, 0);
      mesh.scale.setScalar(0.72 + 0.28 * pz);
      mesh.material.opacity = Math.min(1, pz * 5);
    }
  }

  /** Draw into a CSS-pixel rectangle of the shared canvas. */
  render(r: THREE.WebGLRenderer, rect: { left: number; top: number; width: number; height: number }): void {
    const size = r.getSize(new THREE.Vector2());
    const y = size.y - rect.top - rect.height;
    const auto = r.autoClear;
    const shadow = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    r.setViewport(rect.left, y, rect.width, rect.height);
    r.setScissor(rect.left, y, rect.width, rect.height);
    r.setScissorTest(true);
    r.render(this.scene, this.cam);
    r.setScissorTest(false);
    r.setViewport(0, 0, size.x, size.y);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadow;
  }
}
