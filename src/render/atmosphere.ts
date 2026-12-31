/** Single-scattering atmosphere shared by the sky dome, terrain haze and clouds. */
import * as THREE from 'three';
import { Atmosphere, BODIES, Body, SUN_DIR } from '../core/bodies';

/** Optical depth of one vertical column of air and of haze. The first sets the colour of the sky. */
const TINT: Record<string, { air: string; haze: string; gain: string }> = {
  // teal, going peach at the horizon
  tessel: { air: '0.022, 0.092, 0.150', haze: '0.026, 0.019, 0.011', gain: '1.75' },
  // amber fog, with a cold blue sun behind it
  fen: { air: '0.270, 0.135, 0.040', haze: '0.050, 0.060, 0.085', gain: '1.35' },
  // a thin butterscotch veil
  marl: { air: '0.085, 0.056, 0.034', haze: '0.040, 0.030, 0.022', gain: '1.7' },
};

export interface AirUniforms { [k: string]: THREE.IUniform; uCenter: THREE.IUniform<THREE.Vector3>; uSun: THREE.IUniform<THREE.Vector3>; uAir: THREE.IUniform<number> }

/** Uniforms for one body; `uAir` is 0 for airless worlds. */
export const airUniforms = (hasAir: boolean): AirUniforms => ({
  uCenter: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
  uAir: { value: hasAir ? 1 : 0 },
});

export function airGlsl(b: Body): string {
  // Airless worlds share the code but never run it.
  const id = b.atmo ? b.id : 'tessel';
  const R = BODIES[id].radius;
  const A = BODIES[id].atmo as Atmosphere;
  const t = TINT[id];
  return /* glsl */ `
uniform vec3 uCenter;
uniform vec3 uSun;
uniform float uAir;
const float AR = ${R.toFixed(1)};
const float ATOP = ${((R + A.top) / R).toFixed(6)};
const float AX = ${(R / A.H).toFixed(4)};
const vec3 TAU = vec3(${t.air});
const vec3 TAUM = vec3(${t.haze});

float chapman(float h, float c) {
  float X = AX;
  float k = sqrt(X + h);
  if (c >= 0.0) return k / (k * c + 1.0) * exp(-h);
  float x0 = sqrt(max(0.0, 1.0 - c * c)) * (X + h);
  float k0 = sqrt(x0);
  return min(400.0, 2.0 * k0 * exp(min(20.0, X - x0)) - k / (1.0 - k * c) * exp(-h));
}
/** Does a ray hit the solid planet? Writing logarithmic depth turns off early depth tests, so hidden sky must skip itself.
    The sphere is a kilometre smaller than the planet because distant terrain is made of flat facets. */
bool behindGround(vec3 ro, vec3 rd) {
  float b = dot(ro, rd);
  return b < 0.0 && b * b - dot(ro, ro) + 0.9960 > 0.0;
}
/** Sunlight colour that survives down to a point (p in planet radii from the centre). */
vec3 sunAt(vec3 p) {
  float r = length(p);
  float h = max(0.0, (r - 1.0) * AX);
  return exp(-(TAU + TAUM) * chapman(h, dot(p, uSun) / r));
}
/** In-scattered light and transmittance along a ray, everything in planet radii. */
void airMarch(vec3 ro, vec3 rd, float tmax, int steps, out vec3 inl, out vec3 trans) {
  inl = vec3(0.0);
  trans = vec3(1.0);
  float b = dot(ro, rd);
  float c = dot(ro, ro) - ATOP * ATOP;
  float d = b * b - c;
  if (d <= 0.0) return;
  float s = sqrt(d);
  float t0 = max(0.0, -b - s);
  float t1 = min(tmax, -b + s);
  if (t1 <= t0) return;
  float mu = dot(rd, uSun);
  float ray = 0.75 * (1.0 + mu * mu);
  float g = 0.74;
  float mie = 0.12 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) + 0.25;
  float dt = (t1 - t0) / float(steps);
  vec3 od = vec3(0.0);
  for (int i = 0; i < steps; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
    float r = length(p);
    float h = max(0.0, (r - 1.0) * AX);
    float rho = exp(-h) * dt * AX;
    vec3 step1 = (TAU + TAUM) * rho;
    vec3 lit = exp(-(TAU + TAUM) * chapman(h, dot(p, uSun) / r));
    // A little multiple scattering keeps twilight from going black.
    float day = smoothstep(-0.18, 0.25, dot(p, uSun) / r);
    inl += exp(-(od + step1 * 0.5)) * rho * (lit * (TAU * ray + TAUM * mie) + TAU * 0.07 * day);
    od += step1;
  }
  inl *= ${t.gain};
  trans = exp(-od);
}
`;
}

/** The glowing shell seen as sky from below and as a rim of light from space. */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = airUniforms(true);
  constructor(b: Body) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vP;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vP;
        ${airGlsl(b)}
        void main() {
          vec3 ro = (cameraPosition - uCenter) / AR;
          vec3 rd = normalize(vP);
          if (behindGround(ro, rd)) discard;
          #include <logdepthbuf_fragment>
          vec3 inl, tr;
          airMarch(ro, rd, 1e3, 10, inl, tr);
          float bright = max(inl.r, max(inl.g, inl.b));
          gl_FragColor = vec4(inl, clamp(bright * 3.0 + (1.0 - tr.g) * 0.4, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(b.radius + b.atmo!.top, 96, 48), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
}
