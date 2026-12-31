/** Stars, sun and clouds. */
import * as THREE from 'three';
import { BODIES, SUN_DIR } from '../core/bodies';
import { airGlsl, airUniforms } from './atmosphere';
import { cloudTexture, detailTexture, glowTexture } from './textures';

export function makeStars(count = 2600): THREE.Points {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const siz = new Float32Array(count);
  let s = 12345;
  const rnd = (): number => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) / 16777216;
  };
  const tints = [[1, 0.93, 0.82], [1, 0.82, 0.62], [0.82, 0.93, 1], [1, 1, 1], [1, 0.72, 0.55]];
  for (let i = 0; i < count; i++) {
    let y = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    // A third of the stars gather in a tilted band.
    if (i % 3 === 0) y = (rnd() + rnd() + rnd() - 1.5) * 0.22;
    const c = Math.sqrt(1 - y * y);
    const v = new THREE.Vector3(Math.cos(a) * c, y, Math.sin(a) * c);
    if (i % 3 === 0) v.applyAxisAngle(new THREE.Vector3(0.8, 0, 0.6), 1.05);
    v.toArray(pos, i * 3);
    const t = tints[Math.floor(rnd() * tints.length)];
    const m = 0.4 + 0.6 * rnd() ** 2;
    col.set([t[0] * m, t[1] * m, t[2] * m], i * 3);
    siz[i] = 1.4 + 2.6 * rnd() ** 5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(siz, 1));
  const m = new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    uniforms: { uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 color;
      uniform float uScale;
      varying vec3 vC;
      void main() {
        vC = color;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = vec4(p.xy, p.w, p.w);
        gl_PointSize = aSize * uScale;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vC * smoothstep(1.0, 0.2, d), 1.0);
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = -10;
  return p;
}

export class Sun {
  readonly group = new THREE.Group();
  private disc: THREE.Sprite;
  private glow: THREE.Sprite;
  constructor() {
    const tex = glowTexture();
    this.disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffb877, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 }));
    this.disc.scale.setScalar(7e6);
    this.glow.scale.setScalar(2.6e7);
    this.group.add(this.disc, this.glow);
    this.group.renderOrder = -5;
  }
  place(cam: THREE.Vector3): void {
    this.group.position.set(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).multiplyScalar(1e8).add(cam);
  }
}

const CLOUD_ALT = 6800;

export class Clouds {
  readonly mesh: THREE.Mesh;
  readonly uniforms;
  constructor() {
    const b = BODIES.tessel;
    this.uniforms = { ...airUniforms(true), uMap: { value: cloudTexture() }, uDetail: { value: detailTexture() }, uDrift: { value: 0 }, uFade: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vD;
        varying vec3 vP;
        varying vec3 vIn;
        varying vec3 vTr;
        varying vec3 vSun;
        varying vec3 vRel;
        ${airGlsl(BODIES.tessel)}
        void main() {
          vD = normalize(position);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = normalize(w.xyz - uCenter);
          vRel = w.xyz - cameraPosition;
          vec3 ro = (cameraPosition - uCenter) / AR;
          vec3 d = (w.xyz - uCenter) / AR - ro;
          float l = length(d);
          airMarch(ro, d / l, l, 7, vIn, vTr);
          vSun = sunAt((w.xyz - uCenter) / AR);
          gl_Position = projectionMatrix * viewMatrix * w;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D uMap;
        uniform sampler2D uDetail;
        uniform float uDrift;
        uniform float uFade;
        varying vec3 vD;
        varying vec3 vP;
        varying vec3 vIn;
        varying vec3 vTr;
        varying vec3 vSun;
        varying vec3 vRel;
        ${airGlsl(BODIES.tessel)}
        void main() {
          vec3 rd = normalize(vRel);
          if (behindGround((cameraPosition - uCenter) / AR, rd)) {
            // Clouds above the ground on the near side are still in view from space.
            if (dot(rd, vP) > 0.0) discard;
          }
          #include <logdepthbuf_fragment>
          vec3 d = normalize(vD);
          float lon = atan(-d.z, d.x) / 6.2831853;
          vec2 uv = vec2(lon + uDrift, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
          // Take gradients from a version of the coordinate that does not wrap here.
          vec2 uv2 = vec2(fract(lon) + uDrift, uv.y);
          vec2 gx = abs(dFdx(uv.x)) < abs(dFdx(uv2.x)) ? dFdx(uv) : dFdx(uv2);
          vec2 gy = abs(dFdy(uv.x)) < abs(dFdy(uv2.x)) ? dFdy(uv) : dFdy(uv2);
          // Texels per pixel at each scale, in powers of two. The maps are 1024 and 256 texels wide.
          vec2 squash = vec2(1.0, 0.5);
          float lod = 0.5 * log2(max(dot(gx * squash, gx * squash), dot(gy * squash, gy * squash)) + 1e-20);
          float c = textureLod(uMap, uv, lod + 10.0).r;
          // Clear sky: no detail can turn this into cloud.
          if (c < 0.02) discard;
          float e = textureLod(uDetail, uv * vec2(260.0, 130.0), lod + 16.02).r;
          float lf = lod + 18.89;
          float f = lf > 6.0 ? 0.5 : textureLod(uDetail, uv * vec2(1900.0, 950.0), lf).g;
          float v = c * 0.92 + (e - 0.5) * 0.62 + (f - 0.5) * 0.26;
          float a = smoothstep(0.46, 0.68, v);
          if (a <= 0.0) discard;
          float thick = smoothstep(0.55, 1.05, v);
          float up = dot(vP, uSun);
          float day = smoothstep(-0.12, 0.15, up);
          bool under = dot(vRel, vP) > 0.0;
          vec3 light = vec3(1.35, 1.28, 1.16) * vSun * smoothstep(-0.08, 0.12, up);
          vec3 col = mix(vec3(0.97, 0.92, 0.84), vec3(0.86, 0.78, 0.72), thick * (under ? 0.75 : 0.15)) * (light * (under ? 0.40 : 0.48) + mix(vec3(0.01, 0.014, 0.022), vec3(0.20, 0.23, 0.24), day));
          col = col * vTr + vIn;
          float graze = abs(dot(rd, vP));
          a *= smoothstep(0.0, 0.10, graze) * uFade;
          gl_FragColor = vec4(col, a * 0.92);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(b.radius + CLOUD_ALT, 192, 96), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  /** @param alt camera altitude; the layer melts away as the camera passes through it */
  update(alt: number, time: number): void {
    this.uniforms.uFade.value = Math.min(1, Math.abs(alt - CLOUD_ALT) / 900);
    this.uniforms.uDrift.value = (time * 6e-7) % 1;
  }
}
