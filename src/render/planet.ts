/**
 * Chunked level-of-detail terrain. Each chunk samples the same nested grid the physics uses,
 * so the finest chunks reproduce the collision surface triangle for triangle.
 */
import * as THREE from 'three';
import { Body, RING_N } from '../core/bodies';
import { CHUNK_RES, FACES, biome, faceDir, rawHeight } from '../core/terrain';
import { V3, len } from '../core/vec';
import { RING_GLSL } from './rings';
import { airGlsl, AirUniforms, airUniforms } from './atmosphere';
import { detailTexture } from './textures';

const N = CHUNK_RES;
const ROW = N + 1;

interface Chunk {
  face: number;
  level: number;
  i: number;
  j: number;
  center: V3;
  /** metres across */
  size: number;
  radius: number;
  mesh: THREE.Mesh | null;
  kids: Chunk[] | null;
  used: number;
  queued: boolean;
}

/** Shared index buffer: surface triangles split the same way as `groundAt`, plus skirts to hide cracks. */
const INDEX = (() => {
  const idx: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * ROW + i;
      idx.push(a, a + 1, a + ROW, a + ROW + 1, a + ROW, a + 1);
    }
  }
  const base = ROW * ROW;
  const edge = (from: (k: number) => number, off: number, flip: boolean): void => {
    for (let k = 0; k < N; k++) {
      const a = from(k);
      const b = from(k + 1);
      const c = base + off + k;
      const d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  };
  edge((k) => k, 0, true);
  edge((k) => N * ROW + k, ROW, false);
  edge((k) => k * ROW, ROW * 2, false);
  edge((k) => k * ROW + N, ROW * 3, true);
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
})();

const PALETTE: Record<string, string> = {
  tessel: /* glsl */ `
    #define DEEP vec3(0.012, 0.105, 0.135)
    #define SHAL vec3(0.10, 0.44, 0.41)
    #define FOAM vec3(0.85, 0.86, 0.8)
    #define GLOW vec3(0.14, 0.26, 0.28)
    #define AMB vec3(0.22, 0.28, 0.30)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      vec3 sand = vec3(0.72, 0.52, 0.27);
      vec3 grass = mix(vec3(0.285, 0.335, 0.105), vec3(0.50, 0.36, 0.11), smoothstep(0.46, 0.68, b + (n.x - 0.5) * 0.12));
      vec3 wood = vec3(0.125, 0.200, 0.075);
      vec3 rock = mix(vec3(0.45, 0.22, 0.12), vec3(0.36, 0.26, 0.20), n.y);
      vec3 snow = vec3(0.90, 0.86, 0.80);
      float cold = smoothstep(0.62, 0.86, lat);
      vec3 c = mix(grass, wood, smoothstep(0.50, 0.36, b + (n.x - 0.5) * 0.2) * (1.0 - cold));
      c = mix(sand, c, smoothstep(6.0, 34.0, h + (n.x - 0.5) * 26.0));
      c = mix(c, rock, smoothstep(0.24, 0.40, slope + (n.y - 0.5) * 0.12));
      c = mix(c, rock * 1.05, smoothstep(1500.0, 2300.0, h + (n.x - 0.5) * 700.0));
      float sn = smoothstep(2900.0, 3300.0, h + (n.y - 0.5) * 700.0 + cold * 3600.0 - slope * 1400.0);
      return mix(c, snow, sn);
    }`,
  fen: /* glsl */ `
    #define DEEP vec3(0.035, 0.022, 0.016)
    #define SHAL vec3(0.16, 0.085, 0.035)
    #define FOAM vec3(0.42, 0.30, 0.17)
    #define GLOW vec3(0.36, 0.20, 0.08)
    #define AMB vec3(0.34, 0.24, 0.14)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      vec3 sand = vec3(0.60, 0.36, 0.13);
      vec3 moss = vec3(0.20, 0.23, 0.10);
      vec3 clay = vec3(0.36, 0.145, 0.07);
      vec3 pale = vec3(0.72, 0.55, 0.32);
      vec3 c = mix(sand, moss, smoothstep(0.52, 0.36, b + (n.x - 0.5) * 0.18));
      c = mix(c, pale, smoothstep(0.64, 0.82, b + (n.y - 0.5) * 0.15) * 0.7);
      c = mix(c, clay, smoothstep(0.16, 0.36, slope + (n.y - 0.5) * 0.1));
      c = mix(vec3(0.11, 0.075, 0.045), c, smoothstep(2.0, 22.0, h + (n.x - 0.5) * 18.0));
      return c * (0.85 + 0.3 * n.y);
    }`,
  cinder: /* glsl */ `
    #define DEEP vec3(0.0)
    #define SHAL vec3(0.0)
    #define FOAM vec3(0.0)
    #define GLOW vec3(0.0)
    #define AMB vec3(0.0)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      vec3 dark = vec3(0.085, 0.066, 0.064);
      vec3 mid = vec3(0.26, 0.185, 0.145);
      vec3 rust = vec3(0.44, 0.165, 0.07);
      vec3 pale = vec3(0.52, 0.45, 0.39);
      vec3 c = mix(dark, mid, smoothstep(-900.0, 300.0, h + (n.x - 0.5) * 500.0));
      c = mix(c, rust, smoothstep(0.50, 0.72, b + (n.x - 0.5) * 0.15) * 0.75);
      c = mix(c, pale, smoothstep(0.16, 0.5, slope) * 0.55);
      return c * (0.86 + 0.28 * n.y);
    }`,
  crumb: /* glsl */ `
    #define DEEP vec3(0.0)
    #define SHAL vec3(0.0)
    #define FOAM vec3(0.0)
    #define GLOW vec3(0.0)
    #define AMB vec3(0.0)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      // Toasted on the outside, pale where something has broken in.
      vec3 crust = vec3(0.34, 0.175, 0.075);
      vec3 gold = vec3(0.54, 0.33, 0.135);
      vec3 inside = vec3(0.68, 0.57, 0.40);
      vec3 c = mix(gold, crust, smoothstep(0.34, 0.68, b + (n.x - 0.5) * 0.2));
      c = mix(c, crust * 0.62, smoothstep(700.0, 1900.0, h + (n.x - 0.5) * 500.0) * 0.7);
      c = mix(c, inside, smoothstep(-650.0, -1350.0, h + (n.y - 0.5) * 420.0));
      c = mix(c, inside * 0.86, smoothstep(0.24, 0.6, slope) * 0.5);
      return c * (0.80 + 0.40 * n.y);
    }`,
  marl: /* glsl */ `
    #define DEEP vec3(0.0)
    #define SHAL vec3(0.0)
    #define FOAM vec3(0.0)
    #define GLOW vec3(0.0)
    #define AMB vec3(0.20, 0.155, 0.12)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      vec3 dust = vec3(0.60, 0.235, 0.10);
      vec3 ochre = vec3(0.70, 0.40, 0.19);
      vec3 slate = vec3(0.155, 0.105, 0.105);
      vec3 bone = vec3(0.78, 0.60, 0.42);
      vec3 c = mix(dust, ochre, smoothstep(0.52, 0.76, b + (n.x - 0.5) * 0.16));
      c = mix(c, slate, smoothstep(0.40, 0.22, b + (n.y - 0.5) * 0.14) * 0.8);
      // Layers in the canyon walls, one above the other.
      float layer = 0.5 + 0.5 * sin((h + (n.x - 0.5) * 60.0) / 55.0);
      vec3 wall = mix(vec3(0.42, 0.155, 0.075), bone, layer * 0.75);
      c = mix(c, wall, smoothstep(0.20, 0.42, slope));
      c = mix(c, bone * 0.92, smoothstep(-1500.0, -2500.0, h + (n.y - 0.5) * 500.0) * 0.75);
      c = mix(c, slate * 1.25, smoothstep(2600.0, 6500.0, h + (n.x - 0.5) * 1500.0) * 0.75);
      float ice = smoothstep(0.875, 0.905, lat + (n.x - 0.5) * 0.05 + (n.y - 0.5) * 0.02);
      return mix(c * (0.82 + 0.36 * n.y), vec3(0.88, 0.84, 0.80), ice);
    }`,
  wisp: /* glsl */ `
    #define DEEP vec3(0.0)
    #define SHAL vec3(0.0)
    #define FOAM vec3(0.0)
    #define GLOW vec3(0.0)
    #define AMB vec3(0.0)
    vec3 ground(float h, float b, float slope, vec2 n, float lat) {
      vec3 ice = vec3(0.43, 0.55, 0.60);
      vec3 cream = vec3(0.60, 0.55, 0.47);
      vec3 blue = vec3(0.13, 0.28, 0.43);
      vec3 c = mix(ice, cream, smoothstep(0.40, 0.65, b + (n.x - 0.5) * 0.1));
      c = mix(c, blue, smoothstep(-120.0, -560.0, h) * 0.85);
      c = mix(c, blue * 1.25, smoothstep(0.22, 0.6, slope) * 0.6);
      // Hairline cracks where the ice has split and refrozen.
      c = mix(c, blue, (1.0 - smoothstep(0.0, 0.022, abs(n.x - 0.5))) * 0.45);
      return c * (0.62 + 0.76 * n.y);
    }`,
};

export function terrainMaterial(b: Body, air: AirUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    lights: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...air,
      uDetail: { value: detailTexture() },
      uTime: { value: 0 },
      uLand: { value: b.hasOcean ? 0 : 1 },
      uLift: { value: 0 },
      uLamp: { value: new THREE.Vector4() },
      uLampR: { value: 30 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aData;
      varying vec4 vData;
      varying vec3 vN;
      varying vec3 vUp;
      varying vec3 vRel;
      varying vec3 vIn;
      varying vec3 vTr;
      varying vec3 vSun;
      varying float vLat;
      #include <common>
      #include <shadowmap_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      ${airGlsl(b)}
      void main() {
        vec3 transformedNormal = normalMatrix * normal;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <shadowmap_vertex>
        vData = aData;
        vN = normalize(mat3(modelMatrix) * normal);
        vec3 p = (worldPosition.xyz - uCenter) / ${b.radius.toFixed(1)};
        vUp = normalize(p);
        vLat = abs(vUp.y);
        vRel = worldPosition.xyz - cameraPosition;
        vIn = vec3(0.0);
        vTr = vec3(1.0);
        vSun = vec3(1.0);
        if (uAir > 0.5) {
          vec3 ro = (cameraPosition - uCenter) / AR;
          vec3 d = p - ro;
          float l = length(d);
          airMarch(ro, d / l, l, 7, vIn, vTr);
          vSun = sunAt(p * max(1.0, 1.0 / length(p)));
        }
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDetail;
      uniform float uTime;
      uniform float uLand;
      uniform float uLift;
      uniform vec4 uLamp;
      uniform float uLampR;
      varying vec4 vData;
      varying vec3 vN;
      varying vec3 vUp;
      varying vec3 vRel;
      varying vec3 vIn;
      varying vec3 vTr;
      varying vec3 vSun;
      varying float vLat;
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      ${airGlsl(b)}
      ${PALETTE[b.id]}
      ${b.id === 'marl' ? RING_GLSL : ''}
      /** Sunlight left after the rings have had their share. */
      float overhead(vec3 up) {
        ${b.id === 'marl' ? `vec3 rn = vec3(${RING_N.x.toFixed(5)}, ${RING_N.y.toFixed(5)}, ${RING_N.z.toFixed(5)});
        float t = -dot(rn, up) / dot(rn, uSun);
        return t > 0.0 ? 1.0 - 0.8 * ringAt(length(up + uSun * t)) : 1.0;` : 'return 1.0;'}
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec3 up = normalize(vUp);
        vec3 n = normalize(vN);
        // Facet the light a little so the ground reads as low-poly without shimmering far away.
        vec3 fn = normalize(cross(dFdx(vRel), dFdy(vRel)));
        if (dot(fn, up) < 0.0) fn = -fn;
        n = normalize(mix(n, fn, 0.45 * smoothstep(2500.0, 150.0, length(vRel)) * smoothstep(0.25, 0.55, dot(fn, up))));
        vec3 dv = normalize(vRel);
        // Five octaves of breakup. Each fades out before its repeat becomes visible, and the
        // integer rotations keep them from lining up with one another or the mesh.
        float far = length(vRel);
        vec2 g = vData.zw;
        vec2 d1 = mix(texture2D(uDetail, g / 16.0).rg, vec2(0.5), smoothstep(60.0, 420.0, far));
        vec2 d2 = mix(texture2D(uDetail, vec2(g.x + g.y, g.y - g.x) / 256.0).rg, vec2(0.5), smoothstep(300.0, 2600.0, far));
        vec2 d3 = mix(texture2D(uDetail, vec2(2.0 * g.x + g.y, 2.0 * g.y - g.x) / 2048.0).rg, vec2(0.5), smoothstep(2500.0, 16000.0, far));
        vec2 d4 = mix(texture2D(uDetail, vec2(g.x - 2.0 * g.y, g.y + 2.0 * g.x) / 16384.0).rg, vec2(0.5), smoothstep(20000.0, 130000.0, far));
        vec2 d5 = texture2D(uDetail, vec2(g.x + g.y, g.y - g.x) / 131072.0 + 0.37).rg;
        vec2 nn = 0.5 + (d2 - 0.5) * 0.45 + (d3 - 0.5) * 0.5 + (d4 - 0.5) * 0.45 + (d5 - 0.5) * 0.35;
        float slope = 1.0 - clamp(dot(normalize(vN), up), 0.0, 1.0);
        slope = sqrt(slope * 2.0);
        float sunUp = dot(up, uSun);
        float day = smoothstep(-0.10, 0.12, sunUp);
        float shadow = getShadowMask() * overhead(up);
        vec3 col;
        if (uLand > 0.5 || vData.x > 0.0) {
          vec3 alb = ground(vData.x, vData.y, slope, nn, vLat);
          alb *= 0.78 + 0.20 * d1.x + 0.12 * d2.y + 0.12 * d3.y;
          float nl = max(0.0, dot(n, uSun)) * smoothstep(-0.02, 0.04, sunUp + 0.02);
          col = alb * (vec3(1.42, 1.32, 1.14) * nl * shadow * vSun);
          vec3 amb = uAir > 0.5 ? mix(vec3(0.040, 0.056, 0.092), AMB, day) : vec3(0.052, 0.056, 0.070);
          col += alb * amb * (0.75 + 0.25 * dot(n, up));
          #ifdef SHORE
          col = mix(vec3(0.93, 0.9, 0.82) * (0.25 + 1.6 * nl * shadow) , col, smoothstep(0.0, 2.2, vData.x + d1.y * 1.2));
          #endif
        } else {
          float depth = -vData.x;
          vec3 deep = DEEP;
          vec3 shal = SHAL;
          vec3 water = mix(shal, deep, smoothstep(0.0, 260.0, depth + (d3.x - 0.5) * 60.0));
          vec2 w1 = texture2D(uDetail, vData.zw / 40.0 + vec2(uTime * 0.012, uTime * 0.007)).rg - 0.5;
          vec2 w2 = texture2D(uDetail, vData.zw / 11.0 - vec2(uTime * 0.02, -uTime * 0.013)).rg - 0.5;
          vec3 t1 = normalize(cross(up, vec3(0.0, 1.0, 0.01)));
          vec3 t2 = cross(up, t1);
          vec3 wn = normalize(up + (t1 * (w1.x + w2.y * 0.7) + t2 * (w1.y + w2.x * 0.7)) * 0.16);
          float nl = max(0.0, sunUp);
          float fres = pow(1.0 - max(0.0, dot(-dv, wn)), 4.0);
          vec3 hv = normalize(uSun - dv);
          float spec = pow(max(0.0, dot(wn, hv)), 220.0) * 1.6 + pow(max(0.0, dot(up, hv)), 60.0) * 0.16;
          col = water * (vec3(1.25, 1.2, 1.05) * nl * vSun * shadow + mix(vec3(0.05, 0.075, 0.13), AMB * 1.08, day));
          col += fres * mix(vec3(0.004), GLOW, day);
          col += spec * vSun * smoothstep(-0.02, 0.05, sunUp) * vec3(1.0, 0.88, 0.7) * shadow;
          float foam = smoothstep(3.2, 0.0, depth + d1.x * 2.6 - 0.6);
          col = mix(col, FOAM * (0.12 + 0.85 * nl), foam * 0.7);
        }
        // The ship's landing lamps: a warm pool on dark ground.
        if (uLamp.w > 0.0) {
          vec3 tl = uLamp.xyz - vRel;
          float q = length(tl) / uLampR;
          float lamp = uLamp.w * max(0.0, dot(n, tl / max(length(tl), 0.01))) / (1.0 + q * q * q);
          col += lamp * vec3(1.15, 0.98, 0.72) * (uLand > 0.5 || vData.x > 0.0 ? ground(vData.x, vData.y, slope, nn, vLat) * (0.7 + 0.35 * d1.x + 0.2 * d2.y) : vec3(0.05, 0.20, 0.22) * (0.6 + 0.8 * d1.x));
        }
        col = col * vTr + vIn;
        // The map shows a little of the night side.
        if (uLift > 0.0) col += uLift * (uLand > 0.5 || vData.x > 0.0 ? ground(vData.x, vData.y, slope, nn, vLat) : vec3(0.02, 0.12, 0.16)) * (0.4 + 0.6 * dot(n, -dv));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class PlanetMesh {
  readonly group = new THREE.Group();
  readonly air: AirUniforms;
  readonly material: THREE.ShaderMaterial;
  /** split distance in chunk widths; raised by the quality setting */
  detail = 2.1;
  private roots: Chunk[] = [];
  private queue: Chunk[] = [];
  private frame = 0;
  private live = new Set<Chunk>();
  private visible: THREE.Mesh[] = [];
  /** chunks still to build before the current view is complete */
  pending = 0;

  constructor(readonly body: Body) {
    this.air = airUniforms(!!body.atmo);
    this.material = terrainMaterial(body, this.air);
    for (let f = 0; f < FACES.length; f++) this.roots.push(this.makeChunk(f, 0, 0, 0));
    for (const c of this.roots) this.build(c);
  }

  private makeChunk(face: number, level: number, i: number, j: number): Chunk {
    const k = 2 ** level;
    const d = faceDir(face, (2 * (i + 0.5)) / k - 1, (2 * (j + 0.5)) / k - 1);
    const h = rawHeight(this.body, d, (this.body.radius * 1.6) / k / N);
    const r = this.body.radius + (this.body.hasOcean ? Math.max(0, h) : h);
    const size = (this.body.radius * Math.PI) / 2 / k;
    return { face, level, i, j, center: { x: d.x * r, y: d.y * r, z: d.z * r }, size, radius: size * 0.8 + Math.min(this.body.maxTerrain, size * 0.5), mesh: null, kids: null, used: 0, queued: false };
  }

  private build(c: Chunk): void {
    const b = this.body;
    const G = N * 2 ** c.level;
    const cell = c.size / N;
    const W = N + 3;
    const px = new Float64Array(W * W);
    const py = new Float64Array(W * W);
    const pz = new Float64Array(W * W);
    const hs = new Float32Array(W * W);
    const cx = c.center.x;
    const cy = c.center.y;
    const cz = c.center.z;
    const i0 = c.i * N - 1;
    const j0 = c.j * N - 1;
    for (let j = 0; j < W; j++) {
      for (let i = 0; i < W; i++) {
        const d = faceDir(c.face, (2 * (i0 + i)) / G - 1, (2 * (j0 + j)) / G - 1);
        const h = rawHeight(b, d, cell);
        const k = j * W + i;
        const r = b.radius + h;
        px[k] = d.x * r - cx;
        py[k] = d.y * r - cy;
        pz[k] = d.z * r - cz;
        hs[k] = h;
      }
    }
    const total = ROW * ROW + ROW * 4;
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const dat = new Float32Array(total * 4);
    const s = 2 ** (b.maxLevel - c.level);
    const wrap = 65536;
    const g0 = (c.i * N * s) % wrap;
    const g1 = (c.j * N * s) % wrap;
    // Biome tint varies slowly, so a coarse lattice with interpolation is plenty.
    const BL = c.level < 9 ? 8 : 4;
    const bio: number[] = [];
    for (let j = 0; j <= BL; j++) for (let i = 0; i <= BL; i++) bio.push(biome(b, faceDir(c.face, (2 * (c.i + i / BL)) / 2 ** c.level - 1, (2 * (c.j + j / BL)) / 2 ** c.level - 1)));
    let maxR = 0;
    for (let j = 0; j < ROW; j++) {
      for (let i = 0; i < ROW; i++) {
        const k = (j + 1) * W + i + 1;
        const o = j * ROW + i;
        const ux = px[k + 1] - px[k - 1];
        const uy = py[k + 1] - py[k - 1];
        const uz = pz[k + 1] - pz[k - 1];
        const vx = px[k + W] - px[k - W];
        const vy = py[k + W] - py[k - W];
        const vz = pz[k + W] - pz[k - W];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        let x = px[k];
        let y = py[k];
        let z = pz[k];
        const h = hs[k];
        if (b.hasOcean && h < 0) {
          // Clamp to sea level.
          const X = x + cx;
          const Y = y + cy;
          const Z = z + cz;
          const q = b.radius / Math.sqrt(X * X + Y * Y + Z * Z);
          x = X * q - cx;
          y = Y * q - cy;
          z = Z * q - cz;
        }
        pos[o * 3] = x;
        pos[o * 3 + 1] = y;
        pos[o * 3 + 2] = z;
        nor[o * 3] = nx;
        nor[o * 3 + 1] = ny;
        nor[o * 3 + 2] = nz;
        const bx = (i / N) * BL;
        const by = (j / N) * BL;
        const bi = Math.min(BL - 1, Math.floor(bx));
        const bj = Math.min(BL - 1, Math.floor(by));
        const fx = bx - bi;
        const fy = by - bj;
        const q = bj * (BL + 1) + bi;
        dat[o * 4] = h;
        dat[o * 4 + 1] = (bio[q] * (1 - fx) + bio[q + 1] * fx) * (1 - fy) + (bio[q + BL + 1] * (1 - fx) + bio[q + BL + 2] * fx) * fy;
        dat[o * 4 + 2] = g0 + i * s;
        dat[o * 4 + 3] = g1 + j * s;
        maxR = Math.max(maxR, Math.sqrt(x * x + y * y + z * z));
      }
    }
    // Skirts drop towards the planet's centre.
    const cl = len(c.center);
    const drop = cell * 1.6 + 2 + c.size * 0.004;
    let w = ROW * ROW;
    const skirt = (from: (k: number) => number): void => {
      for (let k = 0; k <= N; k++) {
        const o = from(k);
        pos[w * 3] = pos[o * 3] - (cx / cl) * drop;
        pos[w * 3 + 1] = pos[o * 3 + 1] - (cy / cl) * drop;
        pos[w * 3 + 2] = pos[o * 3 + 2] - (cz / cl) * drop;
        for (let q = 0; q < 3; q++) nor[w * 3 + q] = nor[o * 3 + q];
        for (let q = 0; q < 4; q++) dat[w * 4 + q] = dat[o * 4 + q];
        w++;
      }
    };
    skirt((k) => k);
    skirt((k) => N * ROW + k);
    skirt((k) => k * ROW);
    skirt((k) => k * ROW + N);
    const g = new THREE.BufferGeometry();
    g.setIndex(INDEX);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aData', new THREE.BufferAttribute(dat, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), maxR + drop);
    c.radius = maxR + drop;
    const m = new THREE.Mesh(g, this.material);
    m.receiveShadow = c.level >= b.maxLevel - 3;
    m.visible = false;
    m.matrixAutoUpdate = false;
    this.group.add(m);
    c.mesh = m;
    c.queued = false;
    this.live.add(c);
  }

  /**
   * Choose chunks for a camera and build missing ones within a time budget.
   * @param cam camera position in the body-fixed frame
   * @param origin floating origin in the body-fixed frame
   */
  update(cam: V3, origin: V3, budgetMs: number): void {
    this.frame++;
    for (const m of this.visible) m.visible = false;
    this.visible = [];
    this.queue = [];
    const camR = len(cam);
    const horizon = Math.acos(Math.min(1, this.body.radius / Math.max(this.body.radius, camR)));
    const reach = Math.acos(this.body.radius / (this.body.radius + this.body.maxTerrain));
    for (const r of this.roots) this.visit(r, cam, camR, horizon + reach, origin);
    this.pending = this.queue.length;
    if (this.queue.length) {
      const prio = (c: Chunk): number => {
        const dx = c.center.x - cam.x;
        const dy = c.center.y - cam.y;
        const dz = c.center.z - cam.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz) / c.size;
      };
      this.queue.sort((a, b) => prio(a) - prio(b));
      const t0 = performance.now();
      for (const c of this.queue) {
        this.build(c);
        if (performance.now() - t0 > budgetMs) break;
      }
    }
    if (this.frame % 60 === 0 && this.live.size > 500) this.trim();
  }

  private visit(c: Chunk, cam: V3, camR: number, maxAng: number, origin: V3): boolean {
    c.used = this.frame;
    const dx = c.center.x - cam.x;
    const dy = c.center.y - cam.y;
    const dz = c.center.z - cam.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (c.level > 0) {
      const cr = len(c.center);
      const cosA = (c.center.x * cam.x + c.center.y * cam.y + c.center.z * cam.z) / (cr * camR);
      const ang = Math.acos(Math.min(1, Math.max(-1, cosA)));
      if (ang - c.radius / this.body.radius > maxAng) return true;
    }
    const near = Math.max(0, d - c.radius * 0.7);
    if (c.level < this.body.maxLevel && near < c.size * this.detail * (c.level < 6 ? 1.25 : 0.62)) {
      if (!c.kids) {
        const l = c.level + 1;
        const i = c.i * 2;
        const j = c.j * 2;
        c.kids = [this.makeChunk(c.face, l, i, j), this.makeChunk(c.face, l, i + 1, j), this.makeChunk(c.face, l, i, j + 1), this.makeChunk(c.face, l, i + 1, j + 1)];
      }
      let ready = true;
      for (const k of c.kids) {
        k.used = this.frame;
        if (!k.mesh) { ready = false; this.queue.push(k); }
      }
      if (ready) {
        for (const k of c.kids) this.visit(k, cam, camR, maxAng, origin);
        return true;
      }
    }
    const m = c.mesh!;
    m.visible = true;
    m.position.set(c.center.x - origin.x, c.center.y - origin.y, c.center.z - origin.z);
    m.updateMatrix();
    this.visible.push(m);
    return true;
  }

  private trim(): void {
    const drop = (c: Chunk): void => {
      if (c.kids) {
        c.kids.forEach(drop);
        if (c.kids.every((k) => !k.mesh && !k.kids)) c.kids = null;
      }
      if (c.level > 1 && c.mesh && !c.kids && this.frame - c.used > 240) {
        this.group.remove(c.mesh);
        c.mesh.geometry.dispose();
        c.mesh = null;
        this.live.delete(c);
      }
    };
    this.roots.forEach(drop);
  }

  get chunkCount(): number { return this.visible.length; }
}
