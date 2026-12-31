/** Marl's rings: a flat, banded disc of gravel that catches the sun and falls into the planet's shadow. */
import * as THREE from 'three';
import { Body, RINGS, RING_N } from '../core/bodies';
import { airGlsl, airUniforms } from './atmosphere';

/** How thick the ring is at a distance from the middle, in planet radii: 0 for nothing, 1 for solid. */
export const RING_GLSL = /* glsl */ `
float ringBand(float x) { float s = sin(x * 91.7) * 0.5 + sin(x * 37.3 + 1.7) * 0.3 + sin(x * 211.0 + 0.6) * 0.2; return 0.5 + 0.5 * s; }
float ringAt(float r) {
  float x = (r - ${(RINGS.inner).toFixed(4)}) / ${(RINGS.outer - RINGS.inner).toFixed(4)};
  if (x <= 0.0 || x >= 1.0) return 0.0;
  float d = smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.985, x);
  // Three broad rings with a clean gap between the second and the last.
  d *= mix(0.30, 0.92, smoothstep(0.20, 0.27, x));
  d *= 1.0 - smoothstep(0.655, 0.665, x) * smoothstep(0.725, 0.715, x) * 0.97;
  d *= mix(1.0, 0.62, smoothstep(0.72, 0.73, x));
  return d * (0.55 + 0.45 * ringBand(x));
}`;

export class Rings {
  readonly mesh: THREE.Mesh;
  readonly uniforms = airUniforms(true);
  constructor(b: Body) {
    const n = `vec3(${RING_N.x.toFixed(5)}, ${RING_N.y.toFixed(5)}, ${RING_N.z.toFixed(5)})`;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vP;
        uniform vec3 uCenter;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = (w.xyz - uCenter) / ${b.radius.toFixed(1)};
          gl_Position = projectionMatrix * viewMatrix * w;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vP;
        ${airGlsl(b)}
        ${RING_GLSL}
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(vP);
          float d = ringAt(r);
          if (d < 0.004) discard;
          vec3 n = ${n};
          vec3 ro = (cameraPosition - uCenter) / ${b.radius.toFixed(1)};
          vec3 rd = normalize(vP - ro);
          // Seen edge on there is more gravel in the way.
          float graze = abs(dot(rd, n));
          float a = 1.0 - pow(1.0 - min(0.97, d), 0.35 / max(0.06, graze));
          bool sunny = dot(ro, n) * dot(uSun, n) > 0.0;
          // The planet's own shadow lies across the far side.
          float along = dot(vP, uSun);
          float miss = length(vP - uSun * along);
          float lit = along > 0.0 ? 1.0 : smoothstep(0.985, 1.02, miss);
          vec3 c = mix(vec3(0.62, 0.40, 0.26), vec3(0.86, 0.74, 0.58), smoothstep(${(RINGS.inner + 0.15).toFixed(2)}, ${(RINGS.outer - 0.25).toFixed(2)}, r + 0.05 * sin(r * 60.0)));
          c *= sunny ? 0.92 : 0.30 + 0.35 * (1.0 - d);
          c *= 0.05 + 0.95 * lit;
          // Whatever air lies between: a pale arch by day, and hidden behind the glow at the rim.
          vec3 inl, tr;
          airMarch(ro, rd, length(vP - ro), 6, inl, tr);
          gl_FragColor = vec4(c * tr + inl, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(b.radius * RINGS.inner, b.radius * RINGS.outer, 192, 3), mat);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(RING_N.x, RING_N.y, RING_N.z));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5.5;
  }
}
