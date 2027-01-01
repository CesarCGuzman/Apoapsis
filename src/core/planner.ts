/** Plans burns for the player: meeting a ship, reaching a moon, settling into orbit and going home. */
import { BODIES, Body, BodyId, bodyState } from './bodies';
import { DIP } from './fall';
import { Orbit } from './orbit';
import type { Sim } from './sim';
import { ManeuverNode, nodeSize, orbitAxes, predict } from './trajectory';
import { V3, addS, cross, dot, len, norm, scale, sub, v3 } from './vec';

const TAU = Math.PI * 2;

function stumpff(z: number): [number, number] {
  if (z > 1e-4) { const s = Math.sqrt(z); return [(2 * Math.sin(s / 2) ** 2) / z, (s - Math.sin(s)) / (s * z)]; }
  if (z < -1e-4) { const s = Math.sqrt(-z); return [(1 - Math.cosh(s)) / z, (Math.sinh(s) - s) / (s * -z)]; }
  return [0.5 - z / 24 + (z * z) / 720, 1 / 6 - z / 120 + (z * z) / 5040];
}

/**
 * The orbit that leaves `r1` and reaches `r2` exactly `tof` seconds later (Lambert's problem).
 * It goes round the same way as `n`, after `laps` full laps; with laps there is a quick and a slow answer.
 */
export function lambert(mu: number, r1: V3, r2: V3, tof: number, n: V3, laps = 0, slow = false): { v1: V3; v2: V3 } | null {
  const a = len(r1);
  const b = len(r2);
  // Taken from lengths rather than an arc cosine, which goes blurry for places close together.
  const turn = cross(r1, r2);
  const sin = len(turn) / (a * b);
  const gap = len(sub(scale(r1, 1 / a), scale(r2, 1 / b)));
  if (sin < 1e-5) return null;
  const A = ((dot(turn, n) < 0 ? -1 : 1) * sin * Math.sqrt(2 * a * b)) / gap;
  const sm = Math.sqrt(mu);
  const y = (z: number): number => { const [c2, c3] = stumpff(z); return a + b + (A * (z * c3 - 1)) / Math.sqrt(c2); };
  const time = (z: number): number => {
    const [c2, c3] = stumpff(z);
    const yy = a + b + (A * (z * c3 - 1)) / Math.sqrt(c2);
    if (yy < 0) return -1;
    return (Math.pow(yy / c2, 1.5) * c3 + A * Math.sqrt(yy)) / sm;
  };
  let lo: number;
  let hi: number;
  let rising = true;
  if (!laps) {
    lo = -40;
    hi = TAU * TAU - 1e-6;
    if (time(lo) > tof) return null;
  } else {
    const zl = (TAU * laps) ** 2 + 1e-4;
    const zh = (TAU * (laps + 1)) ** 2 - 1e-4;
    let p = zl;
    let q = zh;
    for (let i = 0; i < 40; i++) {
      const m1 = p + (q - p) / 3;
      const m2 = q - (q - p) / 3;
      if (time(m1) < time(m2)) q = m2;
      else p = m1;
    }
    const zm = (p + q) / 2;
    if (time(zm) > tof) return null;
    if (slow) { lo = zm; hi = zh; } else { lo = zl; hi = zm; rising = false; }
  }
  for (let i = 0; i < 60 && hi - lo > 1e-10; i++) {
    const m = (lo + hi) / 2;
    if (time(m) < tof === rising) lo = m;
    else hi = m;
  }
  const yy = y((lo + hi) / 2);
  if (!(yy > 0)) return null;
  const g = A * Math.sqrt(yy / mu);
  if (Math.abs(g) < 1e-6) return null;
  const f = 1 - yy / a;
  const gd = 1 - yy / b;
  return { v1: scale(addS(r2, r1, -f), 1 / g), v2: scale(addS(scale(r2, gd), r1, -1), 1 / g) };
}

/** Lowest safe height above a world's centre for a coasting ship. */
export const floorOf = (b: Body): number => b.radius + (b.atmo ? b.atmo.top + 1500 : b.maxTerrain + 800);

const blank = (t: number): ManeuverNode => ({ t, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 });
function burn(t: number, o: Orbit, dv: V3): ManeuverNode {
  const ax = orbitAxes(o.stateAt(t));
  const n = { ...blank(t), pro: dot(dv, ax.pro), nrm: dot(dv, ax.nrm), rad: dot(dv, ax.rad) };
  n.total = nodeSize(n);
  return n;
}

export type Plan = { nodes: ManeuverNode[]; say: string } | { why: string };

/** Leave this orbit, arrive beside the other ship, and match its speed there. */
export function planMeet(s: Sim): Plan {
  const t = s.targetShip();
  if (!t) return { why: 'Pick a ship as your target first' };
  if (s.ship.rest) return { why: 'Get into orbit first' };
  if (t.rest) return { why: `${t.name} is standing on ${BODIES[t.body].name}` };
  if (t.body !== s.ship.body) return { why: `Get into orbit around ${BODIES[t.body].name} first` };
  const mine = s.orbit();
  const mu = mine.mu;
  const b = s.body;
  const theirs = new Orbit(mu, t.pos, t.vel, s.time);
  const low = floorOf(b);
  if (mine.el.e >= 1 || mine.el.rp < low) return { why: 'Get into a stable orbit first' };
  if (theirs.el.e >= 1) return { why: `${t.name} is not in a closed orbit` };
  if (len(sub(t.pos, s.ship.pos)) < 3000 && len(sub(t.vel, s.ship.vel)) < 20) return { why: `${t.name} is right beside you. Let the autopilot close in` };
  const P = Math.max(mine.el.period, theirs.el.period);
  const n = mine.el.n;
  const cost = (dep: number, tof: number, laps: number, slow: boolean, keep?: (x: { a: V3; b: V3 }) => void): number => {
    if (dep < s.time + 60 || tof < P * 0.08) return Infinity;
    const A = mine.stateAt(dep);
    const B = theirs.stateAt(dep + tof);
    // Arrive a little behind, not on top of the other ship.
    const goal = addS(B.r, norm(B.v), -150);
    const l = lambert(mu, A.r, goal, tof, n, laps, slow);
    if (!l) return Infinity;
    const el = new Orbit(mu, A.r, l.v1, dep).el;
    if (el.rp < low || el.e >= 1 || (b.parent && el.ra > b.soi * 0.9)) return Infinity;
    const x = { a: sub(l.v1, A.v), b: sub(B.v, l.v2) };
    keep?.(x);
    return len(x.a) + len(x.b) + ((dep - s.time + tof) / P) * 2.5;
  };
  let best = { c: Infinity, dep: 0, tof: 0, laps: 0, slow: false };
  for (let i = 0; i < 30; i++) {
    const dep = s.time + 90 + (i / 30) * P * 2;
    for (let laps = 0; laps < 7; laps++) for (const slow of laps ? [false, true] : [false]) for (let k = 0; k < 14; k++) {
      const tof = P * (laps + 0.12 + (k / 14) * 0.96);
      const c = cost(dep, tof, laps, slow);
      if (c < best.c) best = { c, dep, tof, laps, slow };
    }
  }
  if (!Number.isFinite(best.c)) return { why: 'No good path found. Try from a rounder orbit' };
  let da = P / 30;
  let db = P / 20;
  for (let i = 0; i < 160 && (da > 0.05 || db > 0.05); i++) {
    let moved = false;
    for (const [x, y] of [[da, 0], [-da, 0], [0, db], [0, -db], [da, -db], [-da, db]]) {
      const c = cost(best.dep + x, best.tof + y, best.laps, best.slow);
      if (c < best.c) { best = { ...best, c, dep: best.dep + x, tof: best.tof + y }; moved = true; }
    }
    if (!moved) { da /= 2; db /= 2; }
  }
  let dv = { a: v3(), b: v3() };
  cost(best.dep, best.tof, best.laps, best.slow, (x) => { dv = x; });
  const A = mine.stateAt(best.dep);
  const way = new Orbit(mu, A.r, { x: A.v.x + dv.a.x, y: A.v.y + dv.a.y, z: A.v.z + dv.a.z }, best.dep);
  return { nodes: [burn(best.dep, mine, dv.a), burn(best.dep + best.tof, way, dv.b)], say: `Two burns: one to leave, one to stop beside ${t.name}.` };
}

type Key = 'pro' | 'rad' | 'nrm' | 't';
/** Walk downhill from a first guess, one knob at a time. */
function refine(n: ManeuverNode, score: (n: ManeuverNode) => number, steps: Partial<Record<Key, number>>, good: number, tries = 140): { n: ManeuverNode; c: number } {
  let best = n;
  let c = score(n);
  const st = { ...steps };
  for (let i = 0; i < tries && c > good; i++) {
    let moved = false;
    for (const k of Object.keys(st) as Key[]) for (const g of [1, -1]) {
      const m = { ...best, [k]: best[k] + st[k]! * g };
      const x = score(m);
      if (x < c) { c = x; best = m; moved = true; }
    }
    if (!moved) { for (const k of Object.keys(st) as Key[]) st[k]! /= 2; if (Object.values(st).every((x) => x < 1e-4)) break; }
  }
  best.total = nodeSize(best);
  return { n: best, c };
}

/** `straight`: no other moon may get in between. */
const missed = (s: Sim, to: BodyId, want: number, straight = false) => (n: ManeuverNode): number => {
  const path = predict(s.state(), s.ship.body, s.time, [n], straight ? 3 : 5);
  const first = path.find((q, i) => i > 0 && q.body === to);
  const p = straight && path.find((q) => q.body !== s.ship.body) !== first ? undefined : first;
  // Go round the same way as the moon itself, so leaving again is cheap.
  return p ? Math.abs(p.orbit.el.rp - want) + (p.orbit.el.n.y < 0 ? 4e4 : 0) + nodeSize(n) * 0.5 : Infinity;
};

/** Burn that carries the ship from its orbit to a pass over one of the moons. */
export function planMoon(s: Sim, to: BodyId): Plan {
  const m = BODIES[to];
  if (s.ship.rest) return { why: 'Get into orbit first' };
  if (s.ship.body === to) return { why: `You are already at ${m.name}` };
  if (m.parent !== s.ship.body) return { why: `Get back to ${BODIES[m.parent ?? 'tessel'].name} first` };
  const o = s.orbit();
  const want = m.radius + Math.max(m.maxTerrain + 6000, m.radius * 0.12, m.atmo ? m.atmo.top + 6000 : 0);
  // Already on the way: a small correction is all it takes.
  const now = predict(s.state(), s.ship.body, s.time, [], 4);
  if (now.some((p, i) => i > 0 && p.body === to)) {
    // A burn made while crossing over would be flown along the axes of the wrong world.
    if (now[0].t1 - s.time < 300) return { why: `Too close to ${m.name} to correct now. Once its pull takes over, press Stay here` };
    const lead = Math.min(120, (now[0].t1 - s.time) * 0.2);
    const r = refine(blank(s.time + lead), missed(s, to, want), { pro: 4, rad: 4, nrm: 4 }, 300);
    return nodeSize(r.n) < 0.1 ? { why: `The path already passes ${m.name} at a good height` } : { nodes: [r.n], say: `A small correction for a safe pass over ${m.name}.` };
  }
  if (o.el.e >= 1 || o.el.rp < floorOf(s.body)) return { why: 'Get into a stable orbit first' };
  const P = o.el.period;
  const hoh = Math.PI * Math.sqrt(((o.el.a + m.orbitRadius) / 2) ** 3 / o.mu);
  const ideas: { c: number; dep: number; dv: V3 }[] = [];
  const laps = P < 20_000 ? 1 : 0.95;
  for (let i = 0; i < 72; i++) {
    const dep = s.time + 100 + (i / 72) * P * laps;
    const A = o.stateAt(dep);
    for (let k = 0; k < 22; k++) {
      const tof = hoh * (0.55 + k * 0.035);
      const M = bodyState(m, dep + tof);
      const l = lambert(o.mu, A.r, M.r, tof, o.el.n);
      if (!l) continue;
      const dv = sub(l.v1, A.v);
      ideas.push({ c: len(dv) + len(sub(l.v2, M.v)) * 0.4, dep, dv });
    }
  }
  // The cheapest path may run into another moon first, so work down the list until one goes straight there.
  const direct = missed(s, to, want, true);
  let r: { n: ManeuverNode; c: number } | null = null;
  let tries = 0;
  let polished = 0;
  for (const b of ideas.sort((x, y) => x.c - y.c)) {
    const n = burn(b.dep, o, b.dv);
    if (tries++ >= 60) break;
    if (!Number.isFinite(direct(n))) continue;
    const x = refine(n, direct, { pro: 4, t: P / 200, rad: 4, nrm: 2 }, 400);
    if (!r || x.c < r.c) r = x;
    if (r.c < 20_000 || ++polished >= 5) break;
  }
  if (!r) return { why: 'No good path found from this orbit' };
  return { nodes: [r.n], say: `One burn to ${m.name}. Correct it on the way, then slow down there.` };
}

/** Round out the orbit at its high or low point, whichever makes sense from here. */
export function planCircle(s: Sim): Plan {
  if (s.ship.rest) return { why: 'Launch first' };
  const o = s.orbit();
  const { e, rp, ra } = o.el;
  const open = e >= 1 || (Number.isFinite(s.body.soi) && ra > s.body.soi);
  let t: number;
  if (open) {
    t = o.nextPe(s.time);
    if (!(t > s.time)) return { why: 'The low point is already behind you' };
    if (rp < floorOf(s.body)) {
      // Lift the pass clear of the ground first: cheap while the ship is still far out.
      if (t - s.time < 600) return { why: 'The low point is too low. Raise it first' };
      const want = floorOf(s.body) + 5000;
      const r = refine(blank(s.time + 60), (n) => Math.abs(predict(s.state(), s.ship.body, s.time, [n], 2).at(-1)!.orbit.el.rp - want) + nodeSize(n) * 0.5, { pro: 4, rad: 4, nrm: 4 }, 300);
      return r.c < 3000 ? { nodes: [r.n], say: 'This burn lifts the low point clear of the ground. Press Stay here again after it.' } : { why: 'The low point is too low. Raise it first' };
    }
  } else if (rp < floorOf(s.body)) {
    if (ra < floorOf(s.body)) return { why: 'The path is too low for an orbit' };
    t = o.nextAp(s.time);
  } else {
    if (e < 0.002) return { why: 'The orbit is already round' };
    const a = o.nextAp(s.time);
    const p = o.nextPe(s.time);
    t = Math.min(a, p) > s.time + 60 ? Math.min(a, p) : Math.max(a, p);
  }
  const at = o.stateAt(t);
  const up = norm(at.r);
  const along = norm(cross(o.el.n, up));
  return { nodes: [burn(t, o, sub(scale(along, Math.sqrt(o.mu / len(at.r))), at.v))], say: 'One burn for a round orbit.' };
}

/** How high to pass over Tessel so that the air catches the ship gently. */

/** Come down on Tessel from wherever the ship is. */
export function planHome(s: Sim): Plan {
  if (s.ship.rest) return { why: 'Get into orbit first' };
  const T = BODIES.tessel;
  const want = T.radius + DIP;
  const o = s.orbit();
  if (s.ship.body === 'tessel') {
    if (o.el.rp > want - 8000 && o.el.rp < want + 9000) return { why: 'You are already on the way down' };
    if (o.el.e < 1 && o.el.ra < T.radius + 1_500_000) {
      if (o.el.rp < want) return { why: 'You are already on the way down' };
      const t = o.el.e < 0.02 ? s.time + 90 : o.nextAp(s.time) > s.time + 60 ? o.nextAp(s.time) : s.time + 90;
      const at = o.stateAt(t);
      const r = len(at.r);
      const n = { ...blank(t), pro: Math.sqrt(o.mu * (2 / r - 2 / (r + want))) - len(at.v) };
      n.total = nodeSize(n);
      return { nodes: [n], say: 'One burn to dip into the air. Drop everything below the heat shield after it.' };
    }
    // A long way out: nudge the low point.
    const low = (n: ManeuverNode): number => Math.abs(predict(s.state(), 'tessel', s.time, [n], 2).at(-1)!.orbit.el.rp - want) + nodeSize(n) * 2;
    const r = refine(blank(s.time + 90), low, { pro: 6, rad: 6 }, 250);
    return { nodes: [r.n], say: 'A small correction, so the air catches you gently.' };
  }
  const m = s.body;
  if (o.el.e >= 1 || o.el.ra > m.soi || o.el.rp < m.radius) return { why: `Get into orbit around ${m.name} first` };
  // Fall behind the moon by just enough to drop to Tessel.
  const R = m.orbitRadius;
  const far = Math.sqrt(2 * T.mu * (1 / R - 1 / (R + want)));
  const inf = R * m.rate - far;
  const r0 = o.el.a;
  const guess = Math.sqrt(inf * inf + (2 * m.mu) / r0 - (2 * m.mu) / m.soi) - Math.sqrt(m.mu / r0);
  const score = (n: ManeuverNode): number => {
    const p = predict(s.state(), s.ship.body, s.time, [n], 4).find((q, i) => i > 0 && q.body === 'tessel');
    if (!p) return Infinity;
    // A low point behind us is no use to a ship that leaves for good, and a far detour before it is a poor way home.
    const { e, ra, rp } = p.orbit.el;
    if (e >= 1 && dot(p.orbit.stateAt(p.t0).r, p.orbit.stateAt(p.t0).v) > 0) return Infinity;
    return Math.abs(rp - want) + (e < 1 ? Math.max(0, ra - R * 1.5) * 0.1 : 0);
  };
  // Only an orbit whose edge points along the moon's own way leads home. A tilted one comes round to that twice a lap of the moon.
  const laps = Math.max(1, Math.ceil(Math.PI / m.rate / 24 / o.el.period));
  for (let w = 0; w <= 24; w++) {
    if (w && Math.abs(dot(o.el.n, norm(bodyState(m, s.time + o.el.period * w * laps).v))) > 0.5) continue;
    let best: ManeuverNode | null = null;
    let c = Infinity;
    for (let i = 0; i < 72; i++) for (let k = -3; k <= 8; k++) {
      const n = { ...blank(s.time + 90 + o.el.period * (w * laps + i / 72)), pro: guess * (1 + k * 0.04) };
      const x = score(n) + n.pro * 2000;
      if (x < c) { c = x; best = n; }
    }
    if (!best) continue;
    const r = refine(best, score, { t: o.el.period / 72, pro: guess * 0.02 }, 300);
    if (r.c < 20_000 && r.n.pro < guess * 1.4) return { nodes: [r.n], say: `One burn for home${w ? ', once the orbit lines up with the way back' : ''}. Correct it once you are clear of the moon.` };
  }
  return { why: 'No good path home found from this orbit' };
}

export interface Offer { id: string; label: string; tip: string; run: (s: Sim) => Plan }
/** The plans that make sense right now. */
export function offers(s: Sim): Offer[] {
  if (s.over || s.ship.rest || !s.ship.parts.length) return [];
  const out: Offer[] = [];
  const o = s.orbit();
  if (typeof s.target === 'number') {
    const t = s.targetShip();
    if (t && t.body === s.ship.body) out.push({ id: 'meet', label: `Meet ${t.name}`, tip: 'Two burns that bring the ships together', run: planMeet });
  } else if (s.target && s.target !== s.ship.body && BODIES[s.target].parent === s.ship.body) {
    const to = s.target;
    out.push({ id: 'moon', label: `Go to ${BODIES[to].name}`, tip: 'A burn that ends in a pass just above it', run: (x) => planMoon(x, to) });
  }
  const open = o.el.e >= 1 || (Number.isFinite(s.body.soi) && o.el.ra > s.body.soi);
  if (open || o.el.e > 0.004) out.push({ id: 'circle', label: open ? 'Stay here' : 'Round orbit', tip: 'One burn for a circular orbit', run: planCircle });
  out.push({ id: 'home', label: 'Head home', tip: 'Come down on Tessel', run: planHome });
  return out;
}
