/** Where a ship will come down once the air has had its say, and the autopilot's way home to the hangar. */
import { controlPart } from './design';
import { BODIES, Body, SITE_DIR, airDensity, surfaceVel, toFixed, waveDrag } from './bodies';
import { AutoState, burnNode, engineForce, finish } from './auto';
import { canSteer, crewList } from './crew';
import { Orbit, StateVec } from './orbit';
import { PART } from './parts';
import { NO_ENGINE, engineAhead, meddled, rowOf, shed } from './pilot';
import type { Sim } from './sim';
import { BurnPhase, burnTime, falls, stageStats } from './staging';
import { rawHeight } from './terrain';
import { Patch, nodeVector, predict } from './trajectory';
import { V3, add, addS, angleBetween, clamp, cross, dot, len, norm, scale, sub } from './vec';
import { VPart, Vessel, dockLinks, makeVessel } from './vessel';

/** How low the path is brought to come home from Tessel orbit. */
export const DIP = 27_000;

export interface Spot {
  /** direction fixed to the body */
  at: V3;
  /** when it would get there without parachutes */
  t: number;
  water: boolean;
  /** hardest push on the way, in g */
  g: number;
}

const ready = (p: VPart): boolean => !!PART[p.type].chute && (p.chute === 'stowed' || p.chute === 'armed');
/** The last stage with a parachute in it. Earlier ones may be meant for another world. */
const chuteRow = (v: Vessel): number => v.stages.reduce((at, r, i) => (r.some((id) => { const p = v.parts.find((q) => q.id === id); return !!p && !!PART[p.type].chute; }) ? i : at), -1);

/** The part of a ship that will hang under the parachutes: whatever the stages before them leave over. */
export function lastPiece(v: Vessel): VPart[] {
  let parts = v.parts;
  const n = v.body === 'tessel' ? chuteRow(v) : -1;
  for (let i = 0; i <= n; i++) {
    const gone = falls(parts, v.stages[i]);
    if (gone.size) parts = parts.filter((p) => !gone.has(p.id));
  }
  return parts;
}

/** Drag area over mass for a ship falling tail first, m²/kg. `whole`: with everything it still carries. */
export function slowness(v: Vessel, whole = false): number {
  const parts = whole ? v.parts : lastPiece(v);
  const w = parts.length === v.parts.length ? v : makeVessel(0, '', parts.map((p) => ({ ...p })), [], v.body);
  return w.aero.reduce((s, a) => s + a.back, 0) / w.mass;
}

/** Gravity and drag on something falling at p with velocity w. */
function pull(b: Body, p: V3, w: V3, slow: number): V3 {
  const d = len(p);
  const g = scale(p, -b.mu / d ** 3);
  const rho = airDensity(b, d - b.radius);
  if (rho <= 0) return g;
  const air = sub(w, surfaceVel(b, p));
  const s = len(air);
  return addS(g, air, -0.5 * rho * s * slow * waveDrag(s));
}
/** The ground under p at time t, when p has reached it. */
function touches(b: Body, p: V3, t: number): { at: V3; water: boolean } | null {
  const alt = len(p) - b.radius;
  if (alt >= b.maxTerrain) return null;
  const at = norm(toFixed(b, p, t));
  const h = rawHeight(b, at);
  return alt <= Math.max(h, b.hasOcean ? 0 : -Infinity) ? { at, water: b.hasOcean && h < 0 } : null;
}

/** The way a ship takes, not turning with the world. */
export interface Trace { pts: V3[]; t: number[] }
const note = (w: Trace | undefined, r: V3, t: number): void => { if (w) { w.pts.push(r); w.t.push(t); } };
function arc(w: Trace | undefined, o: Orbit, t0: number, t1: number): void {
  if (w) for (let i = 0; i < 120; i++) { const t = t0 + ((t1 - t0) * i) / 120; note(w, o.stateAt(t).r, t); }
}

/** Follow a fall through the air to the ground. Null when it does not come down within a few passes. */
export function fallFrom(b: Body, at: StateVec, t: number, slow: number, way?: Trace): Spot | null {
  if (!b.atmo) return fallBare(b, at, t, way);
  const top = b.radius + b.atmo.top;
  let { r, v } = at;
  let most = 0;
  for (let pass = 0; pass < 5; pass++) {
    if (len(r) >= top - 1) {
      const o = new Orbit(b.mu, r, v, t);
      if (o.el.rp >= top - 500 || (o.el.ra > b.soi && dot(r, v) > 0)) return null;
      const s = o.timeAtRadius(top - 2, t, -1);
      if (Number.isNaN(s)) return null;
      arc(way, o, t, s);
      ({ r, v } = o.stateAt(s));
      t = s;
    }
    for (let i = 0; i < 4000; i++) {
      if (len(r) - b.radius >= b.atmo.top) break;
      const hit = touches(b, r, t);
      if (hit || i % 4 === 0) note(way, r, t);
      if (hit) return { ...hit, t, g: most };
      const dt = len(r) - b.radius < 12_000 ? 0.5 : 1;
      const a1 = pull(b, r, v, slow);
      const g = len(addS(a1, r, b.mu / len(r) ** 3)) / 9.81;
      if (g > most) most = g;
      const r2 = addS(r, v, dt / 2);
      const v2 = addS(v, a1, dt / 2);
      const a2 = pull(b, r2, v2, slow);
      r = addS(r, v2, dt);
      v = addS(v, a2, dt);
      t += dt;
    }
  }
  return null;
}

/** Where a ship on this path is at `end`, with what the air takes off it on the way. */
function coast(b: Body, o: Orbit, t: number, end: number, slow: number): StateVec {
  const top = b.radius + (b.atmo?.top ?? 0);
  if (!b.atmo || o.el.rp >= top - 500) return o.stateAt(end);
  let at = o.stateAt(t);
  if (len(at.r) >= top) {
    t = o.timeAtRadius(top - 2, t, -1);
    if (!(t < end)) return o.stateAt(end);
    at = o.stateAt(t);
  }
  let { r, v } = at;
  while (t < end - 1e-6) {
    // Out of the air again: the rest of the way is a plain orbit, and may dip in once more.
    if (len(r) >= top) return coast(b, new Orbit(b.mu, r, v, t), t, end, slow);
    const dt = Math.min(1, end - t);
    const r2 = addS(r, v, dt / 2);
    const v2 = addS(v, pull(b, r, v, slow), dt / 2);
    r = addS(r, v2, dt);
    v = addS(v, pull(b, r2, v2, slow), dt);
    t += dt;
  }
  return { r, v };
}

/** Without air the path itself leads to the ground, or into a hill on the way. */
function fallBare(b: Body, at: StateVec, t: number, way?: Trace): Spot | null {
  const o = new Orbit(b.mu, at.r, at.v, t);
  const high = b.radius + b.maxTerrain;
  if (o.el.rp >= high || !Number.isFinite(o.el.rp)) return null;
  const back = !(o.el.ra > b.soi) || dot(at.r, at.v) < 0;
  let s = t;
  // A round orbit between the hills meets nothing new after a lap or so.
  const last = t + (Number.isFinite(o.el.period) ? o.el.period * 2 : Infinity);
  for (let i = 0; i < 6000 && s < last; i++) {
    const { r, v } = o.stateAt(s);
    if (len(r) > high + 1) {
      // Above every hill: on to the next time it comes down.
      if (!back) return null;
      s = o.timeAtRadius(high, s, -1);
      if (Number.isNaN(s)) return null;
      s += 0.01;
      continue;
    }
    const alt = len(r) - b.radius;
    const dir = norm(toFixed(b, r, s));
    const h = rawHeight(b, dir);
    const gap = alt - (b.hasOcean ? Math.max(h, 0) : h);
    if (gap <= 0) { arc(way, o, t, s); note(way, r, s); return { at: dir, water: b.hasOcean && h < 0, t: s, g: 0 }; }
    s += clamp(clamp(gap * 0.6, 100, 3000) / len(v), 0.05, 20);
  }
  return null;
}

export interface Burnt { state: StateVec; t: number; /** where the ground came first */ hit: Spot | null; way: Trace; left: BurnPhase[] }
/**
 * A burn as it really goes: it takes time, the ship keeps falling meanwhile, and the ground may come first.
 * The engine always points along what is left of the burn, as the maneuver hold does.
 */
export function burnOff(b: Body, at: StateVec, t: number, dv: V3, phases: BurnPhase[], slow: number): Burnt {
  let { r, v } = at;
  let rem = dv;
  const left = phases.map((p) => ({ ...p }));
  const way: Trace = { pts: [r], t: [t] };
  const whole = burnTime(phases, len(dv));
  const step = Math.max(0.25, (Number.isNaN(whole) ? phases.reduce((n, p) => n + p.time, 0) : whole) / 1500);
  for (let i = 1; left.length && len(rem) > 1e-3 && i < 20_000; i++) {
    const p = left[0];
    // The last step of a tank, and of the burn itself, is as short as it has to be.
    const need = (p.m0 * (1 - Math.exp(-len(rem) / p.veVac))) / p.mdot;
    const dt = Math.min(step, p.time, need);
    const m1 = p.m0 - p.mdot * dt;
    const push = scale(rem, Math.min(1, (p.veVac * Math.log(p.m0 / m1)) / len(rem)));
    const a1 = pull(b, r, v, slow);
    const half = addS(addS(v, a1, dt / 2), push, 0.5);
    r = addS(r, half, dt);
    v = addS(addS(half, pull(b, r, half, slow), dt / 2), push, 0.5);
    t += dt;
    rem = sub(rem, push);
    p.m0 = m1;
    p.time -= dt;
    if (p.time < 1e-6) left.shift();
    const hit = touches(b, r, t);
    if (hit || i % 12 === 0) note(way, r, t);
    if (hit) return { state: { r, v }, t, hit: { ...hit, t, g: 0 }, way, left };
    if (need <= dt) break;
  }
  if (way.t.at(-1)! < t) note(way, r, t);
  return { state: { r, v }, t, hit: null, way, left };
}

/** Where the ship meets the ground. */
export interface Landing extends Spot {
  body: Body;
  /** which part of the path ends there, or -1 when it is a burn that ends there */
  leg: number;
  way: Trace;
  /** `now`: nothing else is planned. `burn`: once the planned burns are done. `late`: before they are. */
  when: 'now' | 'burn' | 'late';
  /** a burn starts inside the air on the way, where the ship's own attitude decides how much the air takes off: this can be tens of km out */
  rough?: boolean;
}

/** Where the path the player is looking at ends, if it ends on the ground. */
export function landingSpot(v: Vessel, path: Patch[], when: Landing['when'] = 'now'): Landing | null {
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const b = BODIES[p.body];
    if (p.orbit.el.rp >= b.radius + (b.atmo ? b.atmo.top - 500 : b.maxTerrain)) continue;
    const at = p.orbit.stateAt(p.t0);
    const way: Trace = { pts: [], t: [] };
    // Already in the air, what is there is what falls. From space, the stages that are not needed go first.
    const slow = b.atmo ? slowness(v, i === 0 && len(at.r) < b.radius + b.atmo.top) : 0;
    const s = fallFrom(b, at, p.t0, slow, way);
    // What comes after the ground does not count, and what comes before it does.
    if (s && (s.t < p.t1 || (i === path.length - 1 && p.end !== 'maneuver'))) return { ...s, body: b, leg: i, way, when };
  }
  return null;
}

/** The ship once the first rows of its stage list have fired. */
function spent(v: Vessel, rows: number): Vessel {
  let { parts } = v;
  for (const row of v.stages.slice(0, rows)) { const gone = falls(parts, row); if (gone.size) parts = parts.filter((p) => !gone.has(p.id)); }
  return parts.length === v.parts.length ? v : makeVessel(0, '', parts.map((p) => ({ ...p })), v.stages.slice(rows), v.body);
}

export interface Ahead {
  patches: Patch[];
  /** the burn under way, or the last one before the ground */
  burn: Trace | null;
  /** the part of the path that burn follows from, or -1 when it starts at the ship */
  after: number;
  spot: Landing | null;
}
/**
 * Everything the map draws of the ship's future. Planned burns bend the path in one place, as the plan was made.
 * Only when the ship comes down is it drawn with burns that take their time, because then it matters where they end.
 */
export function lookAhead(s: Sim, max = 7): Ahead {
  let v = s.ship;
  const { nodes } = s;
  let phases = nodes.length ? stageStats(v.parts, v.stages, 1, 0, true).phases : [];
  const engines = phases.length > 0;
  const whole = nodes.length ? slowness(v, true) : 0;
  let state = s.state();
  let b = s.body;
  let t = s.time;
  let i = 0;
  let burn: Trace | null = null;
  // A started burn that can never be finished does not count as one.
  let lost = 0;
  // Stages that run dry in a burn are not there to fall with.
  const use = (r: ReturnType<typeof burnOff>): void => { const p = r.left[0] ?? phases.at(-1); if (p) v = spent(s.ship, p.row); ({ state, t, left: phases } = r); };
  const n = nodes[0];
  if (n?.rem && (s.thrusting() || s.nodeStart(n) <= t + 0.5)) {
    if (s.missed(n)) lost = 1;
    else if (engines) {
      const r = burnOff(b, state, t, n.rem, phases, whole);
      burn = r.way;
      if (r.hit) return { patches: [], burn, after: -1, spot: { ...r.hit, body: b, leg: -1, way: r.way, when: 'late' } };
      use(r);
    // Small thrusters can still finish it. Without them it will never be done.
    } else if (s.rcsForce() > 0) state = { r: state.r, v: add(state.v, n.rem) };
    else lost = 1;
    i = 1;
  }
  const plan = predict(state, b.id, t, nodes, max, i);
  const none: Ahead = { patches: plan, burn, after: -1, spot: null };
  let after = -1;
  let rough = false;
  for (let path = plan; ; path = predict(state, b.id, t, nodes, max, i)) {
    const next = nodes[i];
    const ahead = !!next && next.t >= t;
    const k = path.findIndex((p) => p.end === 'maneuver');
    const spot = landingSpot(v, k < 0 ? path : path.slice(0, k + 1), ahead ? 'late' : i > lost ? 'burn' : 'now');
    if (spot) {
      spot.rough = rough;
      if (path === plan) return { patches: plan.slice(0, spot.leg + 1), burn, after, spot };
      const head = plan.slice(0, after + 1);
      return { patches: [...head, ...path.slice(0, spot.leg + 1)], burn, after, spot: { ...spot, leg: head.length + spot.leg } };
    }
    if (k < 0) return none;
    // A long burn starts well before its place on the path, and a ship that is low may not have that long.
    const leg = path[k];
    b = BODIES[leg.body];
    const dv = next.rem ?? nodeVector(next, leg.orbit.stateAt(next.t));
    after = plan.findIndex((p) => p.end === 'maneuver' && Math.abs(p.t1 - next.t) < 0.01);
    if (after < 0) return none;
    if (engines) {
      const long = burnTime(phases, len(dv));
      const go = Math.max(leg.t0, next.t - (Number.isNaN(long) ? 0 : long / 2));
      const from = coast(b, leg.orbit, leg.t0, go, whole);
      if (len(sub(from.r, leg.orbit.stateAt(go).r)) > 1000) rough = true;
      const r = burnOff(b, from, go, dv, phases, whole);
      burn = r.way;
      if (r.hit) return { patches: plan.slice(0, after + 1), burn, after, spot: { ...r.hit, rough, body: b, leg: -1, way: r.way, when: 'late' } };
      use(r);
    } else {
      const at = leg.orbit.stateAt(next.t);
      burn = null;
      state = { r: at.r, v: add(at.v, dv) };
      t = next.t;
    }
    i++;
  }
}

/** Metres over the ground between a place on Tessel and the launch site. */
export const fromHangar = (at: V3): number => angleBetween(at, SITE_DIR) * BODIES.tessel.radius;

// ---- the autopilot's way home --------------------------------------------------------------------

/** In space near Tessel with a parachute aboard: coming home makes sense. */
export const homeward = (s: Sim): boolean => s.ship.body === 'tessel' && !s.ship.rest && s.altitude > BODIES.tessel.atmo!.top
  && s.orbit().el.e < 1 && s.ship.parts.some(ready);

const HIGHEST = 3_000_000;
const BARE = 100_000;
/** Fastest a bare cabin may meet the air, m/s. Low orbits that go with Tessel's spin stay below it. */
const HOT = 2000;
/** Speed through the air, m/s, with which a path brought down to `DIP` arrives. */
export function meets(s: Sim): number {
  const T = BODIES.tessel;
  const top = T.radius + T.atmo!.top;
  const { ra, rp } = s.orbit().el;
  const a = (Math.max(ra, top) + Math.min(rp, T.radius + DIP)) / 2;
  const n = norm(cross(s.ship.pos, s.ship.vel));
  const v = Math.sqrt(T.mu * (2 / top - 1 / a));
  const spin = T.spin * top;
  const along = spin * Math.abs(n.y) * Math.sign(dot(surfaceVel(T, s.ship.pos), s.ship.vel));
  return Math.sqrt(Math.max(0, v * v - 2 * v * along + spin * spin));
}
/** Is there a shield with something left on it under the part that steers? */
function shielded(parts: VPart[]): boolean {
  const c = controlPart(parts);
  if (!c) return false;
  const feet = Math.min(...parts.filter((p) => p.joint.kind !== 'side').map((p) => p.pos.y));
  return parts.some((p) => p.ablator > 0 && p.pos.y < c.pos.y && p.pos.y < feet + 0.6);
}
/** The next engines to be lit are solid motors: those burn when they like, not when a plan needs them. */
function solidNext(s: Sim): boolean {
  if (engineForce(s) > 0) return false;
  for (let i = 0; ; i++) {
    const r = rowOf(s, i);
    if (!r.length) return false;
    if (r.some((t) => PART[t].engine)) return r.some((t) => PART[t].engine?.solid);
  }
}

export function homeBlock(s: Sim): string | null {
  const T = BODIES.tessel;
  const v = s.ship;
  if (v.body !== 'tessel') return 'Head back to Tessel first';
  if (v.rest) return 'Already on the ground';
  if (s.altitude < T.atmo!.top) return 'Too late to plan: the air has got hold of the ship';
  if (!v.parts.some(ready)) return 'No parachute left to come home with';
  if (dockLinks(v).length) return 'Undock first: only one ship can go home at a time';
  const el = s.orbit().el;
  if (el.e >= 1) return 'This path is no orbit around Tessel. Get into one first';
  const parts = lastPiece(v);
  if (crewList(parts).length < crewList(v.parts).length) return 'Somebody sits in a part that would be dropped';
  if (!parts.some(canSteer)) return 'What steers this ship sits in a part that would be dropped';
  const cloth = parts.reduce((x, p) => x + (ready(p) ? PART[p.type].chute!.area : 0), 0);
  const mass = parts.length === v.parts.length ? v.mass : makeVessel(0, '', parts.map((p) => ({ ...p })), [], v.body).mass;
  if (Math.sqrt((2 * mass * T.g) / (T.atmo!.rho0 * Math.max(cloth, 0.1))) > 11) return 'The parachutes are too small for this ship';
  // Low orbit is just slow enough for a bare cabin, if it goes round the way Tessel turns.
  if (!shielded(parts)) {
    if (!crewList(parts).length && !parts.some((p) => PART[p.type].crew)) return 'A probe needs a heat shield under it to come home';
    if (el.ra > T.radius + BARE) return `Too fast to come home without a heat shield under the cabin. Get into an orbit below ${BARE / 1000} km first`;
    if (meets(s) > HOT) return 'Too fast to come home without a heat shield: this orbit goes against the way Tessel turns';
  }
  if (el.rp < T.radius + 45_000) return null;
  if (el.ra > T.radius + HIGHEST) return `Get into an orbit lower than ${HIGHEST / 1e6},000 km first`;
  if (solidNext(s)) return 'The next engine is a solid motor, too wild for this. Fire it yourself first';
  return engineForce(s) <= 0 && !engineAhead(s) ? NO_ENGINE : null;
}

/** Push along the path at time t that brings the low point down to `low`. */
function lower(o: Orbit, at: StateVec, t: number, low: number): number {
  const speed = len(at.v);
  let lo = -speed * 0.9;
  let hi = 0;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (new Orbit(o.mu, at.r, scale(at.v, 1 + m / speed), t).el.rp > low) hi = m;
    else lo = m;
  }
  return hi;
}

/** The burn that comes down nearest to the hangar within the next day, on land if it can be had. */
export function planLanding(s: Sim): { t: number; pro: number; spot: Spot } | null {
  const T = BODIES.tessel;
  const o = s.orbit();
  const slow = slowness(s.ship);
  const P = o.el.period;
  // Already dipping into the air: the burn has to come before that.
  const dip = o.el.rp < T.radius + T.atmo!.top - 500 ? o.timeAtRadius(T.radius + T.atmo!.top, s.time, -1) - 60 : Infinity;
  const from = Math.min(s.time + 60, Math.max(s.time + 5, dip));
  const day = (Math.PI * 2) / T.spin;
  const look = Math.max(1, Math.min(Math.max(P, day), dip - from));
  const n = Math.min(400, Math.ceil(look / Math.min(P / 16, 900)));
  const step = look / n;
  let best: { t: number; pro: number; spot: Spot } | null = null;
  let bc = Infinity;
  const attempt = (t: number): void => {
    if (t < from || (t > dip && t > from)) return;
    const at = o.stateAt(t);
    const pro = lower(o, at, t, T.radius + DIP);
    const spot = fallFrom(T, { r: at.r, v: scale(at.v, 1 + pro / len(at.v)) }, t, slow);
    if (!spot) return;
    const off = fromHangar(spot.at);
    const c = off + (spot.water ? 60_000 : 0) + (t - from) * 0.4 + Math.abs(pro) * 100;
    if (c < bc) { bc = c; best = { t, pro, spot }; }
  };
  for (let i = 0; i <= n; i++) attempt(from + i * step);
  for (let k = 0, w = step; k < 4 && best; k++, w /= 5) { const c: number = (best as { t: number }).t; for (let i = -5; i <= 5; i++) if (i) attempt(c + (i * w) / 6); }
  return best;
}

const clock = (t: number): string => { const x = Math.max(0, Math.floor(t)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
export const away = (m: number): string => (m < 1000 ? 'right beside the hangar' : `${Math.round(m / 1000).toLocaleString('en')} km from the hangar`);

/** Throw off everything below the heat shield without lighting any of it. */
function strip(s: Sim): void {
  const v = s.ship;
  const n = chuteRow(v);
  if (n < 0) return;
  const type = (id: number): string => v.parts.find((p) => p.id === id)?.type ?? 'pod';
  const last = v.stages[n];
  // Parachutes that share a row with a ring wait until the ring has gone.
  const cloth = last.filter((id) => PART[type(id)].chute);
  const rings = falls(v.parts, last).size ? last.filter((id) => !cloth.includes(id)) : [];
  const keep = [rings.length ? cloth : last, ...v.stages.slice(n + 1)];
  v.stages = [...v.stages.slice(0, n), rings].map((r) => r.filter((id) => !PART[type(id)].engine && !PART[type(id)].chute)).filter((r) => r.length);
  while (v.stages.length && s.ship.stages.length) s.stage();
  s.ship.stages = keep;
}

export function flyHome(s: Sim, a: AutoState): void {
  const T = BODIES.tessel;
  const top = T.radius + T.atmo!.top;
  const v = s.ship;
  if (v.body !== 'tessel') return finish(s, `${s.body.name} has caught the ship on the way. Autopilot off.`);
  if (!a.step) {
    s.nodes = [];
    s.speedFrame = 'auto';
    a.step = s.orbit().el.rp < T.radius + 45_000 ? 'drop' : 'plan';
    const moon = a.step === 'drop' && predict(s.state(), 'tessel', s.time, [], 2).find((p) => p.body !== 'tessel');
    if (moon) return finish(s, `${BODIES[moon.body].name} is in the way on this path. Change it first.`);
    if (a.step === 'plan' && engineForce(s) <= 0) { s.stage(); a.wait = 0.5; }
  }
  if (a.step === 'plan') {
    shed(s, a);
    if (engineForce(s) <= 0) { if (!engineAhead(s) && !a.wait) finish(s, 'No engine with propellant left. Autopilot off.'); return; }
    const p = planLanding(s);
    if (!p) return finish(s, 'No way down found from this orbit. Autopilot off.');
    s.nodes = [{ t: p.t, pro: p.pro, nrm: 0, rad: 0, rem: null, total: 0 }];
    a.last = undefined;
    a.node = p.t;
    a.step = 'lower';
    s.events.push({ kind: 'note', text: `Aiming for a landing ${away(fromHangar(p.spot.at))}` });
    return;
  }
  if (a.step === 'lower') {
    if (meddled(s, a)) return;
    const r = burnNode(s, a, () => shed(s, a));
    if (r === 'busy' && s.altitude < T.atmo!.top - 3000 && !s.thrusting()) { s.nodes = []; a.step = 'drop'; return; }
    if (r === 'busy') { a.say = s.thrusting() ? 'Lowering the path' : 'Waiting for the right moment to brake'; return; }
    s.nodes = [];
    if (r === 'dry' && s.orbit().el.rp > T.radius + 45_000) return finish(s, 'Out of propellant before the path was low enough. Autopilot off.');
    a.step = 'drop';
    return;
  }
  s.ctl.throttle = 0;
  if (a.step === 'drop') {
    s.setHold('retrograde');
    const o = s.orbit();
    if (o.el.rp > top) return finish(s, 'The path no longer touches the air. Autopilot off.');
    a.at = s.altitude < T.atmo!.top ? s.time : o.timeAtRadius(top, s.time, -1);
    // Something else bends the path before the air does.
    if (Number.isNaN(a.at)) { a.idle = true; a.say = 'Falling toward the air'; return; }
    // On a long way back the ship stays whole until shortly before the air.
    if (s.time < a.at - 240) { a.idle = true; a.say = `Falling toward the air, ${clock(a.at - s.time)}`; return; }
    strip(s);
    a.step = 'fall';
    return;
  }
  const vs = s.surfaceVelocity();
  const speed = len(vs);
  if (s.altitude >= T.atmo!.top) {
    if (s.ctl.hold !== 'retrograde') s.setHold('retrograde');
    const o = s.orbit();
    if (o.el.rp > top) return finish(s, 'The path no longer touches the air. Autopilot off.');
    a.at = o.timeAtRadius(top, s.time, -1);
    a.idle = true;
    a.say = `Falling toward the air, ${clock(a.at - s.time)}`;
    return;
  }
  const chutes = v.parts.filter((p) => PART[p.type].chute);
  const down = dot(vs, v.pos) < 0;
  const open = chutes.some((p) => p.chute === 'open' || p.chute === 'reefed');
  if (down && speed < 620 && s.altitude < 14_000 && chutes.some((p) => p.chute === 'stowed')) {
    // A parachute that is on no stage list, or behind an engine, opens all the same.
    const row = v.stages.find((r) => r.length);
    if (row?.some((id) => chutes.some((p) => p.id === id))) s.stage();
    else for (const p of chutes) if (p.chute === 'stowed') p.chute = 'armed';
    return;
  }
  if (open && speed < 60) {
    if (!v.legsDown && s.groundHeight() < 600 && v.parts.some((p) => PART[p.type].leg)) s.toggleLegs();
    s.ctl.hold = 'custom';
    s.holdDir = norm(v.pos);
  } else if (s.ctl.hold !== 'retrograde') s.setHold('retrograde');
  a.say = open ? 'Coming down under parachutes' : chutes.some((p) => p.chute === 'armed') ? 'Waiting for the parachutes to open' : `Riding the heat shield, ${clamp(s.gForce, 0, 99).toFixed(1)} g`;
}

/** How far from the hangar a ship on Tessel is. */
export const hangarGap = (s: Sim): number => fromHangar(norm(toFixed(BODIES.tessel, s.ship.pos, s.time)));
/** What to say after touching down at home. */
export const homeWords = (s: Sim): string => `Home again${s.ship.rest?.water ? ', afloat' : ''}, ${away(hangarGap(s))}.`;
