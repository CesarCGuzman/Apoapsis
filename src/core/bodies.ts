import { V3, Quat, add, cross, qyaw, rotY, scale, sub, v3 } from './vec';
import type { StateVec } from './orbit';

export const G0 = 9.81;
export type BodyId = 'tessel' | 'cinder' | 'wisp' | 'crumb' | 'fen' | 'marl';

export interface Atmosphere { top: number; rho0: number; H: number; p0: number }

export interface Body {
  id: BodyId;
  name: string;
  radius: number;
  g: number;
  mu: number;
  /** sphere of influence radius; the home planet's is unbounded */
  soi: number;
  parent: BodyId | null;
  orbitRadius: number;
  /** angle along the orbit at t = 0 */
  phase0: number;
  /** orbital angular rate, rad/s */
  rate: number;
  /** axial spin rate about +Y, rad/s */
  spin: number;
  spin0: number;
  atmo: Atmosphere | null;
  /** No terrain rises above this height (metres). */
  maxTerrain: number;
  hasOcean: boolean;
  /** quadtree depth whose cells are the collision grid */
  maxLevel: number;
}

const MU_T = 9.81 * 500_000 ** 2;
const moon = (id: BodyId, name: string, radius: number, g: number, orbitRadius: number, phase0: number, maxTerrain: number, maxLevel: number): Body => {
  const mu = g * radius * radius;
  const rate = Math.sqrt(MU_T / orbitRadius ** 3);
  return {
    id, name, radius, g, mu, parent: 'tessel', orbitRadius, phase0, rate,
    soi: orbitRadius * Math.pow(mu / MU_T, 0.4),
    // Tidally locked: one spin per orbit.
    spin: rate, spin0: phase0,
    atmo: null, maxTerrain, hasOcean: false, maxLevel,
  };
};

/** Launch site direction in Tessel's body-fixed frame (longitude on the equator). */
export const SITE_LON = 2.3833;
export const SITE_HEIGHT = 42;
export const PAD_RADIUS = 14;
export const PAD_TOP = SITE_HEIGHT + 2;
export const SITE_DIR: V3 = v3(Math.cos(SITE_LON), 0, -Math.sin(SITE_LON));

/** One Tessel day: six hours. */
const TESSEL_SPIN = (Math.PI * 2) / 21600;

export const BODIES: Record<BodyId, Body> = {
  tessel: {
    id: 'tessel', name: 'Tessel', radius: 500_000, g: 9.81, mu: MU_T, soi: Infinity, parent: null,
    orbitRadius: 0, phase0: 0, rate: 0, spin: TESSEL_SPIN, spin0: 0,
    atmo: { top: 60_000, rho0: 1.225, H: 7000, p0: 1.225 * 9.81 * 7000 },
    maxTerrain: 6500, hasOcean: true, maxLevel: 14,
  },
  cinder: moon('cinder', 'Cinder', 150_000, 1.6, 9_000_000, 2.6, 2600, 12),
  wisp: moon('wisp', 'Wisp', 60_000, 0.4, 20_000_000, 5.1, 1400, 11),
  // A lumpy rock hardly bigger than a county. Its pull is so weak that a jetpack is enough to go round it.
  crumb: moon('crumb', 'Crumb', 15_000, 0.15, 30_000_000, 3.7, 2200, 9),
  // Far out and wrapped in orange haze. Its air is thick enough to brake in and to hang a parachute on.
  fen: { ...moon('fen', 'Fen', 200_000, 2.4, 45_000_000, 0.9, 1900, 12), hasOcean: true, atmo: { top: 45_000, rho0: 1.6, H: 6000, p0: 1.6 * 2.4 * 6000 } },
  // The end of the line: a red world so big that some call it a second planet, with rings and a breath of air.
  marl: { ...moon('marl', 'Marl', 300_000, 3.4, 115_000_000, 4.2, 9500, 13), atmo: { top: 48_000, rho0: 0.22, H: 9000, p0: 0.22 * 3.4 * 9000 } },
};
export const BODY_LIST: Body[] = [BODIES.tessel, BODIES.cinder, BODIES.wisp, BODIES.crumb, BODIES.fen, BODIES.marl];
/** The middle of the huge hollow something once knocked out of Crumb, fixed to the moon. */
export const BITE_DIR: V3 = v3(0.62, 0.24, Math.sqrt(1 - 0.62 ** 2 - 0.24 ** 2));
/** The mouth of Old Kettle, the volcano on Marl, fixed to that world. */
export const KETTLE_DIR: V3 = v3(-0.52, 0.31, Math.sqrt(1 - 0.52 ** 2 - 0.31 ** 2));
/** Marl's rings, in radii of Marl. They lean, so a ship arriving level with the moons still sees them open. */
export const RINGS = { inner: 1.5, outer: 2.45 };
export const RING_N: V3 = (() => { const l = Math.hypot(0.38, 0.92, 0.1); return v3(-0.38 / l, 0.92 / l, 0.1 / l); })();
/** Every world that circles Tessel, nearest first. */
export const MOONS: Body[] = [BODIES.cinder, BODIES.wisp, BODIES.crumb, BODIES.fen, BODIES.marl];

/** Direction from any body to the sun, inertial frame. The sun is treated as infinitely far away. */
export const SUN_DIR: V3 = (() => {
  const a = SITE_LON + 0.72;
  const y = 0.2;
  const c = Math.sqrt(1 - y * y);
  return v3(Math.cos(a) * c, y, -Math.sin(a) * c);
})();

/** Body position and velocity relative to Tessel, the root of the system. */
export function bodyState(b: Body, t: number): StateVec {
  if (!b.parent) return { r: v3(), v: v3() };
  const a = b.phase0 + b.rate * t;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const R = b.orbitRadius;
  const w = R * b.rate;
  return { r: v3(R * c, 0, -R * s), v: v3(-w * s, 0, -w * c) };
}

export const spinAngle = (b: Body, t: number): number => (b.spin0 + b.spin * t) % (Math.PI * 2);
export const spinQuat = (b: Body, t: number): Quat => qyaw(spinAngle(b, t));
export const toFixed = (b: Body, r: V3, t: number): V3 => rotY(r, -spinAngle(b, t));
export const toInertial = (b: Body, r: V3, t: number): V3 => rotY(r, spinAngle(b, t));
/** Velocity of the co-rotating surface or air at inertial position r. */
export const surfaceVel = (b: Body, r: V3): V3 => cross(v3(0, b.spin, 0), r);

/** Re-express a state relative to another body at the same instant. */
export function changeFrame(s: StateVec, from: Body, to: Body, t: number): StateVec {
  if (from === to) return s;
  const a = bodyState(from, t);
  const b = bodyState(to, t);
  return { r: add(s.r, sub(a.r, b.r)), v: add(s.v, sub(a.v, b.v)) };
}

/**
 * Air density: exponential with a 7 km scale height, trimmed so it reaches exactly zero at the
 * 60 km edge instead of jumping. The trim changes sea level by nothing and 30 km by under 2%.
 */
export function airDensity(b: Body, alt: number): number {
  const a = b.atmo;
  if (!a || alt >= a.top) return 0;
  const h = Math.max(alt, -500);
  const edge = Math.exp(-a.top / a.H);
  const x = Math.max(0, h / a.top);
  return a.rho0 * Math.max(0, Math.exp(-h / a.H) - edge * x * x);
}
/** Pressure relative to sea level on Tessel, 0..1. */
export const airPressure = (b: Body, alt: number): number => (b.atmo ? Math.min(1, airDensity(b, alt) / 1.225) : 0);
export const SOUND_SPEED = 320;
/** Drag grows near the speed of sound and settles again above it. */
export function waveDrag(speed: number): number {
  const M = speed / SOUND_SPEED;
  return M < 0.8 ? 1 : M < 1.15 ? 1 + ((M - 0.8) / 0.35) * 0.9 : 1 + 0.9 / (1 + (M - 1.15) * 0.9);
}

/** Local east / north / up unit vectors at inertial position r. */
export function localFrame(r: V3): { east: V3; north: V3; up: V3 } {
  const l = Math.sqrt(r.x * r.x + r.y * r.y + r.z * r.z) || 1;
  const up = scale(r, 1 / l);
  let e = v3(up.z, 0, -up.x);
  const el = Math.sqrt(e.x * e.x + e.z * e.z);
  e = el > 1e-9 ? scale(e, 1 / el) : v3(1, 0, 0);
  return { east: e, up, north: cross(up, e) };
}
