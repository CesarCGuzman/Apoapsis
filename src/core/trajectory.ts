/** Patched-conic prediction: encounters, escapes, manoeuvres and closest approaches. */
import { BODIES, Body, BodyId, MOONS, bodyState, changeFrame } from './bodies';
import { Orbit, StateVec } from './orbit';
import { V3, add, cross, dist, len, norm, scale } from './vec';

export interface Encounter { t: number; body: BodyId }

/** First time in [t0, t1] a Tessel orbit enters a moon's sphere of influence. */
export function findEncounter(o: Orbit, t0: number, t1: number): Encounter | null {
  let best: Encounter | null = null;
  for (const m of MOONS) {
    const t = enterSoi(o, m, t0, best ? best.t : t1);
    if (!Number.isNaN(t)) best = { t, body: m.id };
  }
  return best;
}

function enterSoi(o: Orbit, m: Body, t0: number, t1: number): number {
  const lo = m.orbitRadius - m.soi;
  const hi = m.orbitRadius + m.soi;
  const { rp, ra } = o.el;
  if (rp > hi || ra < lo) return NaN;
  // Fastest closing speed anywhere in the moon's shell bounds how soon contact is possible.
  const vShip = Math.sqrt(Math.max(0, o.mu * (2 / Math.max(rp, lo * 0.98) - 1 / o.el.a)));
  const vMax = vShip + m.orbitRadius * m.rate;
  const gap = (t: number): number => dist(o.stateAt(t).r, bodyState(m, t).r) - m.soi;
  let t = t0;
  let d = gap(t);
  if (d <= 1) {
    // Just left this moon: only an inward path counts as entering again.
    if (gap(t + 0.5) < d) return d < -1000 ? t : t + 0.01;
    while (d <= 1 && t < t1) { t += 5; d = gap(t); }
  }
  for (let i = 0; i < 20000 && t < t1; i++) {
    const r = len(o.stateAt(t).r);
    let step: number;
    if (r < lo * 0.98) {
      const out = o.timeAtRadius(lo * 0.98 < ra ? lo * 0.98 : ra, t, 1);
      step = Number.isNaN(out) ? Infinity : Math.max(out - t, 1);
    } else if (r > hi * 1.001) {
      const back = o.timeAtRadius(Math.max(hi * 1.001, rp), t, -1);
      step = Number.isNaN(back) ? Infinity : Math.max(back - t, 1);
    } else step = Math.max(d / vMax, 0.5);
    if (!Number.isFinite(step)) return NaN;
    const tn = t + step;
    const dn = gap(tn);
    if (dn <= 0) {
      let a = t;
      let b = tn;
      for (let k = 0; k < 60 && b - a > 1e-7; k++) {
        const mid = (a + b) / 2;
        if (gap(mid) > 0) a = mid;
        else b = mid;
      }
      return b <= t1 ? b : NaN;
    }
    t = tn;
    d = dn;
  }
  return NaN;
}

export type StopKind = 'encounter' | 'escape' | 'atmosphere' | 'ground' | 'maneuver';
export interface PathEvent { t: number; kind: StopKind; body: BodyId }

/** The next sphere-of-influence change on an orbit, looking no further than `horizon` seconds. */
export function nextSoiChange(o: Orbit, body: Body, t: number, horizon: number): PathEvent | null {
  if (body.parent) {
    if (o.el.ra <= body.soi) return null;
    const te = o.timeAtRadius(body.soi, t, 1);
    return Number.isNaN(te) ? null : { t: te, kind: 'escape', body: body.parent };
  }
  const e = findEncounter(o, t, t + horizon);
  return e ? { t: e.t, kind: 'encounter', body: e.body } : null;
}

// ---- manoeuvre nodes ---------------------------------------------------------------------------

export interface ManeuverNode {
  t: number;
  /** m/s along prograde, normal and radial-out at the node */
  pro: number;
  nrm: number;
  rad: number;
  /** delta-v still to burn, inertial axes; set when the burn begins */
  rem: V3 | null;
  /** size of the burn when it began */
  total: number;
  /** when the engine last pushed for it */
  last?: number;
}

export interface OrbitAxes { pro: V3; nrm: V3; rad: V3 }
export function orbitAxes(s: StateVec): OrbitAxes {
  const pro = norm(s.v);
  let nrm = norm(cross(s.r, s.v));
  if (len(nrm) < 0.5) nrm = { x: 0, y: 1, z: 0 };
  return { pro, nrm, rad: norm(cross(pro, nrm)) };
}
export const nodeVector = (n: ManeuverNode, s: StateVec): V3 => {
  const a = orbitAxes(s);
  return add(add(scale(a.pro, n.pro), scale(a.nrm, n.nrm)), scale(a.rad, n.rad));
};
export const nodeSize = (n: ManeuverNode): number => Math.hypot(n.pro, n.nrm, n.rad);

// ---- patches -----------------------------------------------------------------------------------

export type PatchEnd = 'encounter' | 'escape' | 'impact' | 'atmosphere' | 'maneuver' | 'closed' | 'open';
export interface Patch {
  body: BodyId;
  orbit: Orbit;
  t0: number;
  t1: number;
  end: PatchEnd;
  /** index of the node this patch starts from, or -1 for the current path */
  node: number;
}

/** Follow a ship forward through sphere-of-influence changes and planned burns. `done`: how many of the burns are behind it by then. */
export function predict(state: StateVec, bodyId: BodyId, t: number, nodes: ManeuverNode[], maxPatches = 6, done = 0): Patch[] {
  const out: Patch[] = [];
  let body = BODIES[bodyId];
  let s = state;
  let now = t;
  let ni = done;
  let nodeIdx = done - 1;
  // A burn already under way continues from here.
  if (!done && nodes[0]?.rem && nodes[0].t <= t) {
    s = { r: s.r, v: add(s.v, nodes[0].rem) };
    ni = 1;
    nodeIdx = 0;
  }
  for (let i = 0; i < maxPatches; i++) {
    const o = new Orbit(body.mu, s.r, s.v, now);
    const P = o.el.period;
    const horizon = Number.isFinite(P) ? P : 1.2e6;
    let t1 = now + horizon;
    let end: PatchEnd = Number.isFinite(P) ? 'closed' : 'open';
    let next: PathEvent | null = nextSoiChange(o, body, now, Number.isFinite(P) ? Math.max(P, 0) : horizon);
    // While a node is pending, only events before it matter.
    const node = nodes[ni];
    if (next) { t1 = next.t; end = next.kind === 'encounter' ? 'encounter' : 'escape'; }
    const surface = body.radius;
    if (o.el.rp < surface) {
      const th = o.timeAtRadius(surface, now, -1);
      if (!Number.isNaN(th) && th < t1) { t1 = th; end = 'impact'; next = null; }
    }
    if (node && node.t >= now && node.t <= (end === 'closed' ? Infinity : t1)) {
      // Nodes placed several laps ahead simply end this patch at the node.
      t1 = node.t;
      end = 'maneuver';
      next = null;
    }
    out.push({ body: body.id, orbit: o, t0: now, t1, end, node: nodeIdx });
    if (end === 'maneuver') {
      const at = o.stateAt(t1);
      const dv = node.rem ?? nodeVector(node, at);
      s = { r: at.r, v: add(at.v, dv) };
      now = t1;
      nodeIdx = ni++;
    } else if (next) {
      const to = BODIES[next.body];
      s = changeFrame(o.stateAt(t1), body, to, t1);
      body = to;
      now = t1;
    } else break;
  }
  return out;
}

export interface Approach { t: number; distance: number }

/** Closest pass to a moon along a Tessel patch, within the patch's own time span. */
export const closestApproach = (p: Patch, target: Body): Approach | null => (p.body === target.parent ? closestPass(p, (t) => bodyState(target, t).r) : null);

/** Closest pass to anything whose place around the same body is known. */
export function closestPass(p: Patch, where: (t: number) => V3): Approach | null {
  const t0 = p.t0;
  const t1 = Math.min(p.t1, t0 + 1.2e6);
  const f = (t: number): number => dist(p.orbit.stateAt(t).r, where(t));
  const P = p.orbit.el.period;
  // Several laps may pass before a planned burn.
  const N = Number.isFinite(P) ? Math.min(3600, 240 * Math.max(1, Math.ceil((t1 - t0) / P))) : 240;
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i <= N; i++) {
    const d = f(t0 + ((t1 - t0) * i) / N);
    if (d < bd) { bd = d; bi = i; }
  }
  let a = t0 + ((t1 - t0) * Math.max(0, bi - 1)) / N;
  let b = t0 + ((t1 - t0) * Math.min(N, bi + 1)) / N;
  const k = (Math.sqrt(5) - 1) / 2;
  let c = b - k * (b - a);
  let d = a + k * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < 50 && b - a > 0.05; i++) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - k * (b - a); fc = f(c); }
    else { a = c; c = d; fc = fd; d = a + k * (b - a); fd = f(d); }
  }
  const t = (a + b) / 2;
  return { t, distance: f(t) };
}

