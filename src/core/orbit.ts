/** Exact two-body (Kepler) motion for every conic: circle, ellipse, parabola and hyperbola. */
import { V3, add, addS, clamp, cross, dot, len, norm, scale, v3 } from './vec';

export interface StateVec { r: V3; v: V3 }

const TAU = Math.PI * 2;

function stumpff(psi: number): { c2: number; c3: number } {
  if (psi > 1e-3) {
    const s = Math.sqrt(psi);
    return { c2: (1 - Math.cos(s)) / psi, c3: (s - Math.sin(s)) / (s * psi) };
  }
  if (psi < -1e-3) {
    const s = Math.sqrt(-psi);
    return { c2: (1 - Math.cosh(s)) / psi, c3: (Math.sinh(s) - s) / (s * -psi) };
  }
  const p2 = psi * psi;
  return {
    c2: 1 / 2 - psi / 24 + p2 / 720 - (p2 * psi) / 40320,
    c3: 1 / 6 - psi / 120 + p2 / 5040 - (p2 * psi) / 362880,
  };
}

/**
 * Advance a state by dt seconds with the universal-variable form of Kepler's equation.
 * The time function is strictly increasing in chi, so Newton steps are guarded by a bracket.
 */
export function propagate(mu: number, r0: V3, v0: V3, dtIn: number): StateVec {
  if (dtIn === 0) return { r: { ...r0 }, v: { ...v0 } };
  const r0n = len(r0);
  const rv = dot(r0, v0);
  const sm = Math.sqrt(mu);
  const alpha = 2 / r0n - dot(v0, v0) / mu;
  let dt = dtIn;
  if (alpha > 0) {
    const period = TAU / (sm * Math.pow(alpha, 1.5));
    if (Number.isFinite(period)) dt = dt % period;
  }
  if (dt === 0) return { r: { ...r0 }, v: { ...v0 } };

  let chi: number;
  if (alpha * r0n > 1e-6) {
    chi = sm * dt * alpha;
  } else if (alpha * r0n < -1e-6) {
    // Solve the hyperbola's own time equation first. Guesses made without it can be so far off that everything overflows.
    const a = -1 / alpha;
    const e = Math.sqrt(1 + len(cross(r0, v0)) ** 2 / (mu * a));
    const H0 = Math.asinh(rv / Math.sqrt(mu * a) / e);
    const M = e * Math.sinh(H0) - H0 + (sm * dt) / a ** 1.5;
    let H = Math.asinh(M / e);
    let far = Math.asinh((M + Math.sign(M) * (Math.abs(H) + 40)) / e);
    for (let i = 0; i < 60; i++) {
      const f = e * Math.sinh(H) - H - M;
      if (f * Math.sign(M) < 0) { const n = H - f / (e * Math.cosh(H) - 1); H = Number.isFinite(n) && Math.abs(n) < Math.abs(far) ? n : (H + far) / 2; }
      else { far = H; const n = H - f / (e * Math.cosh(H) - 1); if (!(Math.abs(n - H) > 1e-9)) break; H = n; }
    }
    chi = (H - H0) * Math.sqrt(a);
  } else {
    chi = (sm * dt) / r0n;
  }

  // chi has the sign of dt.
  let lo = dt > 0 ? 0 : -Infinity;
  let hi = dt > 0 ? Infinity : 0;
  let r = r0n;
  let psi = 0;
  let c2 = 0.5;
  let c3 = 1 / 6;
  const k = rv / sm;
  for (let i = 0; i < 80; i++) {
    const chi2 = chi * chi;
    psi = chi2 * alpha;
    ({ c2, c3 } = stumpff(psi));
    r = chi2 * c2 + k * chi * (1 - psi * c3) + r0n * (1 - psi * c2);
    const f = chi2 * chi * c3 + k * chi2 * c2 + r0n * chi * (1 - psi * c3) - sm * dt;
    if (Number.isNaN(f) ? chi > 0 : f > 0) hi = chi;
    else lo = chi;
    let next = chi - f / r;
    if (!Number.isFinite(next) || next <= lo || next >= hi) {
      if (Number.isFinite(lo) && Number.isFinite(hi)) next = (lo + hi) / 2;
      else if (Number.isFinite(lo)) next = lo + Math.max(1, Math.abs(lo)) * (dt > 0 ? 1 : 0.5);
      else next = hi - Math.max(1, Math.abs(hi)) * (dt < 0 ? 1 : 0.5);
    }
    const step = Math.abs(next - chi);
    chi = next;
    if (step <= 1e-13 * Math.max(1, Math.abs(chi))) break;
  }
  const chi2 = chi * chi;
  psi = chi2 * alpha;
  ({ c2, c3 } = stumpff(psi));
  const f = 1 - (chi2 / r0n) * c2;
  const g = dt - (chi2 * chi * c3) / sm;
  const rNew = add(scale(r0, f), scale(v0, g));
  const rn = len(rNew);
  const gd = 1 - (chi2 / rn) * c2;
  const fd = (sm / (rn * r0n)) * chi * (psi * c3 - 1);
  return { r: rNew, v: add(scale(r0, fd), scale(v0, gd)) };
}

export interface Elements {
  /** semi-major axis (negative for hyperbolas) */
  a: number;
  e: number;
  /** unit vector towards periapsis */
  p: V3;
  /** unit vector in the orbital plane, 90 degrees ahead of periapsis */
  q: V3;
  /** unit orbit normal */
  n: V3;
  h: number;
  /** semi-latus rectum */
  slr: number;
  rp: number;
  /** Infinity for escape orbits */
  ra: number;
  /** Infinity for escape orbits */
  period: number;
  /** seconds since periapsis at the epoch (negative when approaching) */
  tau: number;
  /** inclination to the equator, radians */
  inc: number;
}

function trueToTime(e: number, slr: number, mu: number, nu: number): number {
  if (e < 1) {
    const a = slr / (1 - e * e);
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    return Math.sqrt((a * a * a) / mu) * (E - e * Math.sin(E));
  }
  const a = slr / (e * e - 1);
  const t = clamp(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2), -0.9999999999999, 0.9999999999999);
  const H = 2 * Math.atanh(t);
  return Math.sqrt((a * a * a) / mu) * (e * Math.sinh(H) - H);
}

export function elements(mu: number, r: V3, v: V3): Elements {
  const rn = len(r);
  let hv = cross(r, v);
  let h = len(hv);
  // A perfectly vertical path has no plane; give it a tiny sideways component so it stays well defined.
  if (h < 1e-6 * rn) {
    const side = norm(Math.abs(r.y) < 0.9 * rn ? cross(v3(0, 1, 0), r) : cross(v3(1, 0, 0), r));
    hv = cross(r, addS(v, side, 1e-5));
    h = len(hv);
  }
  const n = scale(hv, 1 / h);
  const slr = (h * h) / mu;
  const ev = addS(scale(cross(v, hv), 1 / mu), r, -1 / rn);
  let e = len(ev);
  // Exactly parabolic orbits are measure-zero; nudge so the closed forms below stay finite.
  if (Math.abs(e - 1) < 1e-9) e = e < 1 ? 1 - 1e-9 : 1 + 1e-9;
  const p = e > 1e-10 ? norm(ev) : scale(r, 1 / rn);
  const q = cross(n, p);
  const nu = Math.atan2(dot(r, q), dot(r, p));
  const a = slr / (1 - e * e);
  const bound = e < 1;
  return {
    a,
    e,
    p,
    q,
    n,
    h,
    slr,
    rp: slr / (1 + e),
    ra: bound ? slr / (1 - e) : Infinity,
    period: bound ? TAU * Math.sqrt((a * a * a) / mu) : Infinity,
    tau: trueToTime(e, slr, mu, nu),
    inc: Math.acos(clamp(n.y, -1, 1)),
  };
}

/** A Kepler orbit pinned to an epoch state. */
export class Orbit {
  readonly el: Elements;
  constructor(readonly mu: number, readonly r0: V3, readonly v0: V3, readonly t0: number) {
    this.el = elements(mu, r0, v0);
  }

  stateAt(t: number): StateVec {
    return propagate(this.mu, this.r0, this.v0, t - this.t0);
  }

  /** Seconds after periapsis at time t, in (-period/2, period/2] for bound orbits. */
  sincePe(t: number): number {
    const s = this.el.tau + (t - this.t0);
    const P = this.el.period;
    if (!Number.isFinite(P)) return s;
    return s - P * Math.ceil(s / P - 0.5);
  }

  /** Next periapsis at or after t. NaN when an escape orbit has already passed it. */
  nextPe(t: number): number {
    const s = this.sincePe(t);
    if (s <= 0) return t - s;
    return Number.isFinite(this.el.period) ? t - s + this.el.period : NaN;
  }

  /** Next apoapsis at or after t. NaN for escape orbits. */
  nextAp(t: number): number {
    const P = this.el.period;
    if (!Number.isFinite(P)) return NaN;
    return t - this.sincePe(t) + P / 2;
  }

  /** True anomaly (radians, 0..PI) at which the radius equals r, or NaN if never. */
  anomalyAtRadius(r: number): number {
    const { slr, e, rp, ra } = this.el;
    if (r < rp || r > ra) return NaN;
    return Math.acos(clamp((slr / r - 1) / e, -1, 1));
  }

  /** Next time at or after t the orbit crosses radius r, going outward (dir=1) or inward (dir=-1). NaN if never. */
  timeAtRadius(r: number, t: number, dir: 1 | -1): number {
    const nu = this.anomalyAtRadius(r);
    if (Number.isNaN(nu)) return NaN;
    const since = dir * trueToTime(this.el.e, this.el.slr, this.mu, nu);
    return this.fromSince(since, t);
  }

  /** Next time at or after t the orbit reaches true anomaly nu. */
  timeAtAnomaly(nu: number, t: number): number {
    const w = Math.atan2(Math.sin(nu), Math.cos(nu));
    return this.fromSince(trueToTime(this.el.e, this.el.slr, this.mu, w), t);
  }

  private fromSince(since: number, t: number): number {
    const P = this.el.period;
    let at = t - this.sincePe(t) + since;
    if (at < t - 1e-9) {
      if (!Number.isFinite(P)) return NaN;
      at += P;
    }
    return at;
  }

  /** Position at a true anomaly. */
  posAtAnomaly(nu: number): V3 {
    const { slr, e, p, q } = this.el;
    const r = slr / (1 + e * Math.cos(nu));
    return add(scale(p, r * Math.cos(nu)), scale(q, r * Math.sin(nu)));
  }

  /** True anomaly at time t. */
  anomalyAt(t: number): number {
    const { r } = this.stateAt(t);
    return Math.atan2(dot(r, this.el.q), dot(r, this.el.p));
  }
}

/** Speed on an orbit of semi-major axis a at radius r (vis-viva). */
export const visViva = (mu: number, r: number, a: number): number => Math.sqrt(Math.max(0, mu * (2 / r - 1 / a)));
/** State on a prograde (eastward) circular equatorial orbit. */
export function circularState(mu: number, radius: number, phase = 0): StateVec {
  const s = Math.sqrt(mu / radius);
  return {
    r: v3(radius * Math.cos(phase), 0, -radius * Math.sin(phase)),
    v: v3(-s * Math.sin(phase), 0, -s * Math.cos(phase)),
  };
}
