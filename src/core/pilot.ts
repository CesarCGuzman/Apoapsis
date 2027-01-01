/** The autopilot's two long jobs: flying a ship from the ground to orbit, and from orbit down to flat ground. */
import { BODIES, Body, airDensity, airPressure, localFrame, toFixed, toInertial } from './bodies';
import { AutoState, burnNode, engineForce, finish, nose } from './auto';
import { ODDS, Odd } from './odd';
import { Orbit } from './orbit';
import { PART, opensIn } from './parts';
import { DT, Sim, SimSave } from './sim';
import { falls, stageStats } from './staging';
import type { StageStat } from './staging';
import { groundAt, rawHeight } from './terrain';
import type { ManeuverNode } from './trajectory';
import { V3, add, addS, angleBetween, clamp, cross, dot, len, norm, reject, scale, sub, v3 } from './vec';

/** The orbit the autopilot flies to, metres above the ground's reference height. */
export const orbitGoal = (b: Body): number => (b.id === 'tessel' ? 80_000 : b.atmo ? b.atmo.top + 8000 : Math.min(25_000, b.radius * 0.3));
/** Lowest height at which a ship can go round without touching air or hills. */
const clearOf = (b: Body): number => (b.atmo ? b.atmo.top : b.maxTerrain);
/** Highest orbit it will start a landing from. */
const highest = (b: Body): number => Math.max(b.radius, 60_000);
/** How low the path is brought before braking. */
const lowPass = (b: Body): number => (b.id === 'fen' ? 15_000 : b.id === 'marl' ? 5000 : b.maxTerrain + 1500);
/** Height over which the climb tips from straight up to level flight. */
const turnOver = (b: Body): number => (b.id === 'tessel' ? 45_000 : b.id === 'fen' ? 30_000 : b.id === 'marl' ? 20_000 : 2500);

export const NO_ENGINE = 'No engine with propellant left to fly on';
const gravity = (s: Sim): number => s.body.mu / dot(s.ship.pos, s.ship.pos);
export const rowOf = (s: Sim, i = 0): string[] => (s.ship.stages.filter((r) => r.length)[i] ?? []).flatMap((id) => s.ship.parts.find((p) => p.id === id)?.type ?? []);
const isChute = (t: string): boolean => !!PART[t].chute;
/** Is there an engine further down the stage list that can be reached without opening a parachute? */
export function engineAhead(s: Sim): boolean {
  for (let i = 0; ; i++) {
    const r = rowOf(s, i);
    if (!r.length || r.some(isChute)) return false;
    if (r.some((t) => PART[t].engine)) return true;
  }
}

const burning = (s: Sim): boolean => s.ship.parts.some((p) => p.lit && !p.off && PART[p.type].engine && s.hasFuel(s.ship, p));

/** Fire the next stage when the burning one has done its work. Parachutes are left to the player. */
export function shed(s: Sim, a: AutoState): void {
  a.wait = Math.max(0, (a.wait ?? 0) - DT);
  if (a.wait || rowOf(s).some(isChute)) return;
  const fire = burning(s);
  const ahead = engineAhead(s);
  if (!(fire ? dropsDry(s) : ahead)) return;
  s.stage();
  a.wait = 0.5;
}
/** Would the next stage throw away engines that have all run dry? */
function dropsDry(s: Sim): boolean {
  const row = s.ship.stages.find((r) => r.length);
  if (!row) return false;
  const gone = falls(s.ship.parts, row);
  const lit = s.ship.parts.filter((p) => gone.has(p.id) && p.lit && PART[p.type].engine);
  return lit.length > 0 && lit.every((p) => !s.hasFuel(s.ship, p));
}

const stats = (s: Sim, pressure: number): StageStat[] => stageStats(s.ship.parts, s.ship.stages, s.body.g, pressure, true).stats.filter((x) => x.burn > 0);

/** Why the climb cannot start here, or null. */
export function orbitBlock(s: Sim): string | null {
  const b = s.body;
  const v = s.ship;
  if (!v.rest) {
    const o = s.orbit();
    if (o.el.rp > b.radius + clearOf(b)) return 'Already in orbit';
    if (dot(v.pos, v.vel) < 0 && s.altitude < clearOf(b)) return 'Falling too low to turn it round';
  }
  if (engineForce(s) <= 0 && !engineAhead(s)) return NO_ENGINE;
  const first = stats(s, airPressure(b, s.altitude))[0];
  if (!first) return NO_ENGINE;
  return first.twr < 1.05 ? 'The engines are too weak to lift this ship here' : null;
}

/** Going round a moon or a far world low enough to think about landing. */
export function lowOver(s: Sim): boolean {
  const b = s.body;
  if (b.id === 'tessel' || s.ship.rest) return false;
  const el = s.orbit().el;
  return el.ra - b.radius < highest(b) && (el.rp > b.radius + clearOf(b) || s.altitude > clearOf(b));
}

/** Why it cannot land from here, or null. */
export function landBlock(s: Sim): string | null {
  const b = s.body;
  if (b.id === 'tessel') return 'On Tessel the way down is Come home';
  if (s.ship.rest) return 'Already on the ground';
  if (!lowOver(s)) return s.orbit().el.ra - b.radius < highest(b) ? 'Too low to plan a landing. Start it from orbit' : `Get into an orbit lower than ${Math.round(highest(b) / 1000)} km first`;
  if (engineForce(s) <= 0 && !engineAhead(s)) return 'No engine with propellant left to land on';
  const last = landing(s);
  return !last || last.twr < 1.25 ? 'The engines are too weak to land this ship here' : null;
}

/** Which stage does the last stretch down. */
function landing(s: Sim): StageStat | undefined {
  const all = stats(s, airPressure(s.body, 0));
  const lit = engineForce(s) > 0;
  return all[Math.min(all.length - 1, lit && toFeet(s) ? 1 : 0)];
}
/**
 * How many stages to fire before landing, so that the engine in use comes off and the feet further up can
 * reach the ground. Parachutes that would be passed on the way only get armed.
 */
function toFeet(s: Sim): number {
  const rows = s.ship.stages.filter((r) => r.length);
  const n = rowOf(s).length && rowOf(s).every(isChute) ? 1 : 0;
  const row = rows[n];
  if (!row || rowOf(s, n).some(isChute) || !rowOf(s, n).some((t) => PART[t].engine)) return 0;
  const gone = falls(s.ship.parts, row);
  const feet = s.ship.parts.filter((p) => PART[p.type].leg || PART[p.type].wheel);
  return s.ship.parts.some((p) => p.lit && gone.has(p.id)) && feet.some((p) => !gone.has(p.id)) ? n + 1 : 0;
}
/** Get down to the stage that lands. */
function standReady(s: Sim, a: AutoState): boolean {
  const n = toFeet(s);
  for (let i = 0; i < n; i++) s.stage();
  if (n) a.wait = 0.5;
  return n > 0;
}

// ---- up ------------------------------------------------------------------------------------------

export function flyUp(s: Sim, a: AutoState): void {
  const b = s.body;
  const v = s.ship;
  const goal = orbitGoal(b);
  const { east, up } = localFrame(v.pos);
  const o = s.orbit();
  const over = clearOf(b) + (b.atmo ? 0 : 300);
  if (!a.step) { a.step = 'climb'; s.nodes = []; s.speedFrame = 'auto'; }
  if (a.step === 'climb') {
    const T = engineForce(s);
    shed(s, a);
    if (!burning(s) && !engineAhead(s)) return finish(s, 'Out of propellant before reaching orbit. Autopilot off.');
    if (o.el.ra > b.radius + goal && !v.rest) { a.step = 'coast'; s.ctl.throttle = 0; return; }
    const alt = s.altitude;
    const h = s.groundHeight();
    a.say = v.rest ? 'Lifting off' : `Climbing, ${Math.max(0, alt / 1000).toFixed(1)} km up`;
    const rise = dot(s.surfaceVelocity(), up);
    if (v.legsDown && h > 40 && rise > 5) s.toggleLegs();
    s.ctl.hold = 'custom';
    // Air wants a slow turn. Without it the only reason not to go level at once is the hills.
    const from = b.atmo ? (b.id === 'tessel' ? 600 : Math.max(600, s.altitude - h + 300)) : 60;
    const k = clamp(((b.atmo ? alt : h) - from) / turnOver(b), 0, 1);
    let tilt = b.atmo ? (Math.PI / 2) * k ** 0.52 : (Math.PI / 2) * 0.92 * k;
    // Weak engines need longer: keep the top of the arc well ahead.
    const eta = dot(v.pos, v.vel) <= 0 ? 0 : o.nextAp(s.time) - s.time;
    const weak = clamp((40 - eta) / 40, 0, 1);
    if (k > 0.3) tilt -= weak * (b.atmo ? 1 : 0.45);
    let dir = add(scale(up, Math.cos(tilt)), scale(east, Math.sin(tilt)));
    const vs = s.surfaceVelocity();
    const thick = b.atmo && alt < b.atmo.top * 0.53;
    if (thick && len(vs) > 80) {
      const off = angleBetween(dir, vs);
      // Leaning far out of the wind is only safe where the air is thin.
      const lim = 0.09 + 0.35 * weak * clamp((alt / b.atmo!.top - 0.2) / 0.25, 0, 1);
      if (off > lim) dir = norm(add(scale(norm(vs), Math.sin(off - lim)), scale(dir, Math.sin(lim))));
    }
    s.holdDir = dir;
    // Racing through thick air wastes propellant and heats the ship.
    const most = thick ? Math.max(gravity(s) * 2.6, 12) : Infinity;
    s.ctl.throttle = T > 0 ? clamp((most * v.mass) / T, 0.25, 1) : 1;
    return;
  }
  if (a.step === 'coast') {
    if (o.el.rp > b.radius + over) return finish(s, `In orbit around ${b.name}, ${Math.round((o.el.rp - b.radius) / 1000)} by ${Math.round((o.el.ra - b.radius) / 1000)} km.`);
    if (b.atmo && s.altitude < b.atmo.top && dot(v.pos, v.vel) > 0) {
      a.say = 'Coasting out of the air';
      s.ctl.hold = 'custom';
      s.holdDir = norm(s.altitude < b.atmo.top * 0.6 ? s.surfaceVelocity() : v.vel);
      const low = o.el.ra < b.radius + goal - 400;
      if (low) shed(s, a);
      s.ctl.throttle = low ? 0.3 : 0;
      return;
    }
    s.ctl.throttle = 0;
    if (s.nodes.length) return finish(s, 'The plan has changed. You have control.');
    if ((a.tries = (a.tries ?? 0) + 1) > 4) return finish(s, 'Could not round off the orbit. Autopilot off.');
    const rising = dot(v.pos, v.vel) > 0;
    const t = rising ? o.nextAp(s.time) : s.time + 1;
    const at = o.stateAt(t);
    const u = norm(at.r);
    const vr = dot(at.v, u);
    s.nodes = [{ t, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 }];
    // At the top this is a plain push forward. Past the top it also stops the fall.
    const flat = norm(reject(at.v, u));
    setBurn(s.nodes[0], at.v, u, sub(scale(flat, Math.sqrt(b.mu / len(at.r))), at.v), vr);
    a.last = undefined;
    a.node = t;
    a.step = 'round';
    return;
  }
  if (meddled(s, a)) return;
  const r = burnNode(s, a, () => shed(s, a));
  if (r === 'busy') { if (!s.thrusting()) a.say = 'Coasting to the top'; return; }
  s.nodes = [];
  if (r === 'dry') return finish(s, 'Out of propellant before reaching orbit. Autopilot off.');
  a.step = 'coast';
}

/** The player has put another burn where the autopilot's was: that is theirs to fly. */
export function meddled(s: Sim, a: AutoState): boolean {
  if (s.nodes[0]?.t === a.node) return false;
  finish(s, 'The plan has changed. You have control.');
  return true;
}

/** Split a wanted change of velocity into the node's three directions. */
function setBurn(n: ManeuverNode, v: V3, up: V3, dv: V3, vr: number): void {
  const pro = norm(v);
  n.pro = dot(dv, pro);
  if (Math.abs(vr) < 0.5) return;
  const out = norm(reject(up, pro));
  n.rad = dot(dv, out);
}

// ---- down ----------------------------------------------------------------------------------------

const RING: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]];
/** How uneven the ground is around a direction fixed to the body: 0 is a table top. */
export function rough(b: Body, u: V3): number {
  const { east, north } = localFrame(u);
  const h0 = rawHeight(b, u);
  let worst = b.hasOcean && h0 < 5 ? 1 : 0;
  for (const [x, y] of RING) for (const d of [8, 30, 120, 500]) {
    const h1 = rawHeight(b, norm(addS(addS(u, east, (x * d) / b.radius), north, (y * d) / b.radius)));
    worst = Math.max(worst, (Math.abs(h1 - h0) / d) * (d > 200 ? 0.6 : 1));
  }
  return worst;
}

/** The flattest place under the path between two times, as a direction fixed to the body. */
function pickSite(s: Sim, o: Orbit, from: number, to: number): { at: V3; t: number } {
  const b = s.body;
  let best = { at: v3(), t: from };
  let bc = Infinity;
  const N = 160;
  const taken = s.fleet.filter((f) => f.body === b.id && f.rest).map((f) => norm(toFixed(b, f.pos, s.time)));
  for (let i = 0; i <= N; i++) {
    const t = from + ((to - from) * i) / N;
    const u = norm(toFixed(b, o.stateAt(t).r, t));
    const c = Math.max(0.03, rough(b, u)) + (0.02 * i) / N + (taken.some((f) => angleBetween(f, u) * b.radius < 80) ? 1 : 0);
    if (c < bc) { bc = c; best = { at: u, t }; }
    // Level enough: no need to look at the rest of the world.
    if (c < 0.05) break;
  }
  return best;
}

/** How far to the side of its path a landing can still be moved, metres. */
const wide = (b: Body): number => (b.id === 'crumb' ? 2500 : 9000);
type Spot = Pick<Odd, 'dir'>;
/** Where the player wants to come down: by the oddity picked on the map, or beside a target that stands on the ground. */
function wanted(s: Sim): Spot | undefined {
  const t = s.targetShip();
  return ODDS.find((x) => x.key === s.odd && x.body === s.ship.body) ?? (t?.rest && t.body === s.ship.body ? { dir: norm(t.rest.pos) } : undefined);
}
/** When the ship next passes the place picked on the map, and how far to the side. */
function pass(s: Sim, o: Orbit, from: number): { t: number; miss: number; odd: Spot } | null {
  const odd = wanted(s);
  const P = o.el.period;
  if (!odd || !Number.isFinite(P)) return null;
  const b = s.body;
  const off = (t: number): number => angleBetween(norm(toFixed(b, o.stateAt(t).r, t)), odd.dir) * b.radius;
  let t = from;
  let miss = Infinity;
  for (let i = 0; i <= 240; i++) { const x = from + (P * i) / 240; const d = off(x); if (d < miss) { miss = d; t = x; } }
  for (let step = P / 480; step > 0.05; step /= 2) for (const x of [t - step, t + step]) if (x >= from && off(x) < miss) { miss = off(x); t = x; }
  return { t, miss, odd };
}
const tooFar = (miss: number): string => `The orbit passes ${Math.round(miss / 1000)} km from it, so this will be flat ground instead`;
/** The push backwards that brings the far side of the orbit down to a radius. */
function brakeAt(o: Orbit, t: number, low: number): ManeuverNode {
  const at = o.stateAt(t);
  let lo = -len(at.v) * 0.9;
  let hi = 0;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (new Orbit(o.mu, at.r, addS(at.v, norm(at.v), m), t).el.rp > low) hi = m;
    else lo = m;
  }
  return { t, pro: hi, nrm: 0, rad: 0, rem: null, total: 0 };
}
/** A landing flown in the computer, a little every step. Not saved: a restored flight starts it afresh. */
interface Rehearsal { t: number; low: number; goal: V3; /** parts left after a landing that broke nothing */ whole: number; o: Orbit; save: SimSave; c: Sim; k: number; n: number; best: number; pick: number }
const rehearsals = new WeakMap<AutoState, Rehearsal>();
/** Steps of the rehearsal for each step of the real flight. */
const HURRY = 45;
function rehearsal(save: SimSave, o: Orbit, t: number, low: number): Sim {
  const c = Sim.restore(save);
  c.nodes = [brakeAt(o, t, low)];
  c.auto = { mode: 'land', say: '', step: 'lower', node: t };
  return c;
}
/** Air carries a ship who knows where, so fly the landing in the computer first and move the burn by what it missed. */
function think(s: Sim, a: AutoState): void {
  const b = s.body;
  a.say = 'Working out the way through the air';
  let r = rehearsals.get(a);
  if (!r) {
    const o = s.orbit();
    const goal = pass(s, o, s.time + 90 + o.el.period / 2);
    if (!goal || goal.miss > wide(s.body)) { a.step = 'plan'; a.sure = true; return; }
    const low = b.radius + lowPass(b);
    const t = goal.t - o.el.period / 2;
    const save = s.snapshot();
    r = { t, low, goal: yard(b, goal.odd), whole: 0, o, save, c: rehearsal(save, o, t, low), k: 0, n: 0, best: Infinity, pick: t };
    rehearsals.set(a, r);
  }
  const { c, o } = r;
  for (let i = 0; i < HURRY && c.auto && !c.over; i++, r.n++) { if (!c.warp && !c.warpBlock()) c.setWarp(4); c.tick(); }
  const lost = !!c.over || c.ship.body !== b.id || r.n > 90_000;
  if (c.auto && !lost) return;
  let done = lost || ++r.k >= 5;
  if (!lost) {
    const at = norm(toFixed(b, c.ship.pos, c.time));
    const miss = angleBetween(at, r.goal);
    if (miss < r.best && c.ship.rest && c.ship.parts.length >= r.whole) { r.best = miss; r.pick = r.t; }
    if (c.ship.rest) r.whole = Math.max(r.whole, c.ship.parts.length);
    if (miss * b.radius < 90 && c.ship.rest) done = true;
    else {
      // Ahead of the place or short of it, along the way the ship goes round.
      const h = o.stateAt(r.save.time);
      const axis = norm(cross(h.r, h.v));
      const lap = (Math.PI * 2) / o.el.period - b.spin * axis.y;
      r.t += (Math.sign(dot(cross(at, r.goal), axis)) * miss) / lap;
      r.n = 0;
      r.c = rehearsal(r.save, o, r.t, r.low);
      if (r.t < r.save.time + 30) done = true;
    }
  }
  if (!done) return;
  rehearsals.delete(a);
  const lap = o.el.period;
  while (r.pick < s.time + 20) r.pick += lap;
  s.nodes = [brakeAt(o, r.pick, r.low)];
  a.last = undefined;
  a.node = r.pick;
  a.step = 'lower';
}
/** A place beside the oddity the player picked, when the path goes close enough. */
function nearOdd(s: Sim, a: AutoState, o: Orbit, from: number, end: number): { at: V3; t: number } | null {
  const p = pass(s, o, from);
  if (!p) return null;
  const b = s.body;
  if (p.miss > wide(s.body) || p.t > end || len(o.stateAt(p.t).r) > b.radius + lowPass(b) * 2 + 6000) { a.note = tooFar(p.miss); return null; }
  return { at: yard(b, p.odd), t: p.t };
}
/** The most level place a few steps from an oddity. */
function yard(b: Body, odd: Spot): V3 {
  let best = odd.dir;
  let bc = Infinity;
  const { east, north } = localFrame(odd.dir);
  for (const r of [70, 100, 130]) for (let i = 0; i < 16; i++) {
    const u = norm(addS(addS(odd.dir, east, (Math.cos(i * 0.3927) * r) / b.radius), north, (Math.sin(i * 0.3927) * r) / b.radius));
    const c = rough(b, u) + r * 0.0003;
    if (c < bc) { bc = c; best = u; }
  }
  return best;
}

/** How far an engine should carry a ship sideways at the end: hovering in thick air burns a lot. */
const SIDE = (b: Body): number => (b.id === 'fen' ? 250 : 1000);
/** The place by the oddity the player picked, if it is this close to a point above the ground. */
function beside(s: Sim, at: V3, far: number): V3 | undefined {
  const odd = oddNear(s, at, far);
  return odd && yard(s.body, odd);
}
/** The same question without the slow search for a place to stand. */
function oddNear(s: Sim, at: V3, far: number): Spot | undefined {
  const odd = wanted(s);
  return odd && angleBetween(norm(toFixed(s.body, at, s.time)), odd.dir) * s.body.radius < far ? odd : undefined;
}
/** The flattest dry spot within `far` metres of a point above the ground, as a direction fixed to the body. */
function pickNear(s: Sim, at: V3, far: number, down = false): V3 {
  const b = s.body;
  const c = norm(toFixed(b, at, s.time));
  const { east, north } = localFrame(c);
  let best = c;
  let bc = rough(b, c);
  const here = rawHeight(b, c);
  for (let r = 1; r <= 5 && bc > 0.05; r++) for (let i = 0; i < 12; i++) {
    const a = ((i + r * 0.4) / 12) * Math.PI * 2;
    const d = (far * r) / 5 / b.radius;
    const u = norm(addS(addS(c, east, Math.cos(a) * d), north, Math.sin(a) * d));
    // From low over a slope, only a way that does not lead up the slope.
    if (down && rawHeight(b, u) > here + 15) continue;
    const k = rough(b, u) + 0.004 * r;
    if (k < bc) { bc = k; best = u; }
  }
  return best;
}

export function flyDown(s: Sim, a: AutoState): void {
  const b = s.body;
  if (!a.step) {
    s.nodes = [];
    a.step = 'plan';
    // Wake a sleeping engine before anything depends on it.
    if (engineForce(s) <= 0) { s.stage(); a.wait = 0.5; }
  }
  if (a.step === 'plan') {
    shed(s, a);
    if (engineForce(s) <= 0) { if (!engineAhead(s)) finish(s, 'No engine with propellant left to land on. Autopilot off.'); return; }
    const o = s.orbit();
    const low = b.radius + lowPass(b);
    if (o.el.rp > low + (b.atmo ? 500 : 2500)) {
      // Half a lap before the place the player picked, if the orbit goes there.
      const goal = pass(s, o, s.time + 40 + o.el.period / 2);
      if (b.atmo && goal && goal.miss < wide(s.body) && !a.sure) { a.step = 'think'; return; }
      const t = goal && goal.miss < wide(s.body) ? goal.t - o.el.period / 2 : s.time + 40;
      s.nodes = [brakeAt(o, t, low)];
      a.last = undefined;
      a.node = t;
      a.step = 'lower';
      if (goal && goal.miss > wide(s.body)) a.note = tooFar(goal.miss);
      return;
    }
    // Nothing is left to time here, and the air cannot be steered through.
    if (b.atmo && wanted(s)) a.note = 'Already on the way down, so it cannot aim for your target';
    settle(s, a, o);
    return;
  }
  if (a.step === 'lower') {
    if (meddled(s, a)) return;
    const r = burnNode(s, a, () => shed(s, a));
    if (r === 'busy') { a.say = s.thrusting() ? 'Lowering the path' : 'Turning to lower the path'; return; }
    s.nodes = [];
    if (r === 'dry') return finish(s, 'Out of propellant. Autopilot off.');
    settle(s, a, s.orbit());
    return;
  }
  if (a.step === 'think') return think(s, a);
  if (a.step === 'wait') return wait(s, a);
  if (a.step === 'air') return ride(s, a);
  touch(s, a);
}

/** The path is low enough: choose a place on it, or let the air do the braking. */
function settle(s: Sim, a: AutoState, o: Orbit): void {
  const b = s.body;
  s.speedFrame = 'surface';
  s.setHold('retrograde');
  if (b.atmo) {
    standReady(s, a);
    a.step = 'air';
    // The air takes care of the distance along the path. What is left is how far the path goes by to one side.
    const aside = a.note ? 0 : pass(s, o, s.time)?.miss ?? 0;
    if (aside > 1500) a.note = `It can land about ${Math.round(aside / 1000)} km from your target at best`;
    a.at = o.timeAtRadius(b.radius + b.atmo.top, s.time, -1);
    return;
  }
  a.acc = Math.min((landing(s)?.twr ?? 1) * b.g, brakes(s));
  // A path that dives deep into the ground leaves no time to choose. Brake at once and pick a spot on the way down.
  if (o.el.rp < b.radius * 0.9) { a.aim = undefined; a.at = undefined; a.step = 'brake'; return; }
  const P = o.el.period;
  const speed = Math.sqrt(b.mu / o.el.rp);
  const brake = speed / (2 * reachable(a));
  const floor = b.radius + b.maxTerrain + 600;
  // A path that runs into the hills has to be left before it gets there.
  const end = o.el.rp < floor ? o.timeAtRadius(floor, s.time, -1) + brake : Infinity;
  const soon = s.time + brake + 40;
  let from = Math.max(soon, o.nextPe(s.time) - P * 0.07);
  let to = from + P * 0.14;
  if (o.el.ra - o.el.rp < 3000) { from = soon; to = soon + P; }
  if (end < to) { to = Math.max(end, soon); from = Math.min(from, to); }
  const site = nearOdd(s, a, o, soon, end) ?? pickSite(s, o, from, to);
  a.aim = site.at;
  a.at = site.t - brake - 25;
  a.step = 'wait';
}
/** Sideways braking it counts on, m/s². */
const reachable = (a: AutoState): number => Math.max(0.3, (a.acc ?? 3) * 0.55);

const clock = (t: number): string => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;

/** How far ahead and how fast sideways. */
function toSite(s: Sim, aim: V3): { d: number; to: V3; ground: number } {
  const b = s.body;
  const up = norm(s.ship.pos);
  const p = norm(toInertial(b, aim, s.time));
  const flat = reject(p, up);
  const ang = angleBetween(p, up);
  return { d: ang * b.radius, to: len(flat) > 1e-9 ? norm(flat) : v3(), ground: b.radius + groundAt(b, aim).height };
}

function wait(s: Sim, a: AutoState): void {
  s.ctl.throttle = 0;
  const vs = s.surfaceVelocity();
  const vh = len(reject(vs, norm(s.ship.pos)));
  const t = toSite(s, a.aim!);
  const left = a.at! + 25 - s.time;
  a.idle = s.time < a.at! - 1;
  a.say = left > 5 ? `${a.note ?? 'Place picked'}, braking in ${clock(left)}` : 'About to brake';
  // Past the time for it, brake anyway: a path that goes by to one side never gets close enough.
  if (left < 60 && (left < -3 || t.d < (vh * vh) / (2 * reachable(a)) + vh * 1.5)) { a.step = 'brake'; a.at = undefined; }
}

/** Down through air: engine first, then let the air work, with parachutes if there are any for here. */
function ride(s: Sim, a: AutoState): void {
  const b = s.body;
  const vs = s.surfaceVelocity();
  const speed = len(vs);
  s.ctl.throttle = 0;
  if (s.altitude >= b.atmo!.top) {
    a.idle = true;
    a.say = `${a.note ?? 'Falling toward the air'}, ${a.note ? 'air in ' : ''}${clock((a.at ?? s.time) - s.time)}`;
    return;
  }
  if (!s.ship.legsDown) s.toggleLegs();
  if (speed > 20 && s.ctl.hold !== 'retrograde') s.setHold('retrograde');
  const h = s.groundHeight();
  const row = rowOf(s);
  // A row with nothing but parachutes is meant for this landing. Any other keeps them for home. Armed, they wait
  // for a safe speed by themselves, so it is done before the engine is lit and burns what the trip home needs.
  if (row.length && row.every(isChute) && dot(vs, s.ship.pos) < 0 && (speed < 330 || h < 13_000)) s.stage();
  const armed = hopeful(s);
  const open = armed || s.ship.parts.some((p) => p.chute === 'open' || p.chute === 'reefed');
  a.say = armed ? 'Waiting for the parachutes to open' : open ? 'Coming down under parachutes' : 'Slowing down in the air';
  const down = -dot(vs, norm(s.ship.pos));
  const room = Math.max(1, h - 40);
  const a0 = Math.max(0.2, brakes(s) * 0.7 - b.g);
  // Armed parachutes open below 330 m/s and 3.5 km. The engine only has to help if the air is too slow about it.
  const late = armed ? h < 5000 && speed > 330 && (speed ** 2 - 300 ** 2) / (2 * a0) > (h - 2000) * 0.8 : !open && speed ** 2 / (2 * a0) > room * 0.75 && h < 12_000;
  // Over high ground the parachutes may still be filling when there is no room left to wait for them.
  const short = open && !armed && speed > 40 && h < 6000 && speed ** 2 / (2 * a0) > ahead(s, vs) * 0.8;
  if (h < 250 || ((late || short) && down > 0)) {
    a.step = 'touch';
    // Nobody can choose where the wind sets a ship down, but there may be better ground next door.
    a.aim = open ? undefined : beside(s, s.ship.pos, SIDE(b));
    if (!a.aim && h < 400 && speed < 40) a.aim = pickNear(s, s.ship.pos, 160);
  }
}

/** Are there armed parachutes that will open at `room` metres above the ground, or here if that is lower? On high ground the air may be too thin. */
function hopeful(s: Sim, room = 1200): boolean {
  const h = s.groundHeight();
  const air = airDensity(s.body, s.altitude - h + Math.min(h, room));
  return s.ship.parts.some((p) => p.chute === 'armed' && air > opensIn(PART[p.type].chute!));
}

/** Steeper than this and a ship slides or topples, rad. */
const STEEP = 0.3;
const steep = (s: Sim, than = STEEP): boolean => {
  const f = toFixed(s.body, s.ship.pos, s.time);
  const g = groundAt(s.body, f);
  return !g.water && angleBetween(g.normal, norm(f)) > than;
};
/** How far it is to the ground along the way the ship is going, m. A cliff may be much closer than the ground below. */
function ahead(s: Sim, vs: V3): number {
  const a = s.auto!;
  const was = seen.get(a);
  const dt = was ? s.time - was.t : -1;
  if (was && dt >= 0 && dt < 0.2) return was.d - len(vs) * dt;
  const d = lookAhead(s, vs);
  seen.set(a, { t: s.time, d });
  return d;
}
/** Looking at that much ground is slow, so it is done five times a second. Not saved. */
const seen = new WeakMap<AutoState, { t: number; d: number }>();
function lookAhead(s: Sim, vs: V3): number {
  const b = s.body;
  const speed = len(vs);
  const under = s.groundHeight();
  const off = Math.max(0, len(s.ship.pos) - b.radius - rawHeight(b, norm(toFixed(b, s.ship.pos, s.time))) - under);
  const most = Math.min(8000, (under * 1.5 + 200) * speed / Math.max(1, -dot(vs, norm(s.ship.pos))));
  for (let i = 1; i <= 24; i++) {
    const d = (most * i) / 24;
    const p = toFixed(b, addS(s.ship.pos, vs, d / speed), s.time);
    if (len(p) - off - b.radius < rawHeight(b, norm(p))) return (most * (i - 0.5)) / 24;
  }
  return most;
}

const brakes = (s: Sim): number => engineForce(s) / s.ship.mass;

/** Brake over the chosen place, then walk down onto it. */
function touch(s: Sim, a: AutoState): void {
  const b = s.body;
  const v = s.ship;
  shed(s, a);
  const up = norm(v.pos);
  const vs = s.surfaceVelocity();
  const vr = dot(vs, up);
  const side = reject(vs, up);
  const vh = len(side);
  const h = s.groundHeight();
  const reach = Math.min(reachable(a), brakes(s) * 0.6);
  // Not while it still falls fast: turning across the wind then costs the height it needs to stop.
  const calm = vr > 0 || (vr * vr) / (2 * Math.max(0.2, brakes(s) * 0.6 - gravity(s))) < h * 0.5;
  if (!a.aim && b.atmo && wanted(s) && vh < 60 && h > 60 && calm) a.aim = beside(s, v.pos, SIDE(b));
  // The wind may have brought it over the wall of a canyon, where nothing can stand: fly on to flatter ground.
  const wall = calm && h < 350 && vh < 40 && brakes(s) > gravity(s) * 1.4 && steep(s);
  if (wall && !a.aim) a.aim = pickNear(s, v.pos, SIDE(b), true);
  // Good ground on the way there will do: parachutes are hard to push along.
  else if (a.aim && h < 200 && v.parts.some((p) => p.chute === 'open') && !oddNear(s, v.pos, 2500) && !steep(s, 0.12)) a.aim = undefined;
  let on = a.aim ? toSite(s, a.aim) : null;
  // Gone past it: a place near where the ship will stop beats flying back.
  if (on && h > 200 && vh > 15 && dot(side, on.to) < 0) {
    const stop = addS(v.pos, side, vh / (2 * reach));
    a.aim = beside(s, stop, 2500) ?? pickNear(s, stop, 1500);
    on = toSite(s, a.aim);
  }
  // Parachutes that are about to open save propellant, as long as the engine could still stop the ship without them.
  if (b.atmo && h > 200 && len(vs) < 310 && (hopeful(s, Infinity) || (hopeful(s) && len(vs) ** 2 / (2 * Math.max(0.2, brakes(s) * 0.7 - b.g)) < h * 0.6))) { a.step = 'air'; return; }
  if (vh < 90 && !a.wait && standReady(s, a)) return;
  if (!v.legsDown && (vh < 60 || h < 1500)) s.toggleLegs();
  const T = brakes(s);
  if (T <= 0) {
    if (!engineAhead(s) && !a.wait) finish(s, 'Out of propellant. Autopilot off.');
    return;
  }
  const speed = len(vs);
  const hung = v.parts.some((p) => p.chute === 'open' || p.chute === 'reefed');
  if (speed > 30 && vr < 0 && (hung || (b.atmo && !a.aim))) {
    // Air and open parachutes hold the nose against the wind. A ship that turns across it may not get round again,
    // so brake straight along the path and leave the rest for later.
    // Thick air robs an engine of thrust on the way down, so count on what is left at the bottom.
    a.low ??= (landing(s)?.twr ?? 1) * b.g;
    const force = Math.min(T, a.low);
    const slack = Math.max(0.08 * gravity(s), (force * 0.85 - gravity(s)) * 0.7);
    const path = Math.max(8, ahead(s, vs) - 30);
    // Weak engines need more: never faster than they can stop from here.
    const hot = !hung && -vr > Math.sqrt(2 * slack * Math.max(0, h - 14)) + 1.1;
    const need = (speed ** 2 - 15 ** 2) / (2 * path);
    a.say = hung ? 'Braking under the parachutes' : 'Falling tail first, ready to brake';
    s.ctl.hold = 'custom';
    s.holdDir = norm(scale(vs, -1));
    const ready = angleBetween(nose(v), s.holdDir) < 0.6;
    s.ctl.throttle = !ready ? 0 : hot ? 1 : need > Math.max(0.05, force - gravity(s)) * 0.55 ? clamp((need + gravity(s)) / T, 0, 1) : 0;
    return;
  }
  const g = gravity(s) - (vh * vh) / len(v.pos);
  const cross = wall && !!on && on.d > 25;
  // Sideways: arrive over the spot with nothing left.
  let push = scale(side, -0.9);
  if (on && on.d > 3 && h > 25) {
    const want = Math.min(Math.sqrt(2 * reach * on.d), on.d / 5, cross ? 15 : Infinity);
    const slowing = want < on.d / 5 - 0.01 ? reach : want / 5;
    push = addS(scale(sub(scale(on.to, want), side), 0.7), on.to, -slowing);
  }
  // Down: as fast as the engine can still stop, but not before the spot is near.
  const height = on && h > 60 ? Math.min(h, len(v.pos) - on.ground) : h;
  const spare = Math.max(0.08 * gravity(s), (T * 0.85 - gravity(s)) * 0.7);
  const near = !on || (!cross && h < 150) || on.d < height * 1.2 && !cross;
  // Swinging the ship upright takes a few seconds, and it keeps falling meanwhile.
  const swing = Math.max(0, -vr) * (0.7 + 2.6 * clamp(1 - dot(nose(v), up), 0, 1.4));
  const fall = Math.sqrt(2 * spare * Math.max(0, height - (cross ? 70 : 14 + Math.max(0, vh - 5) * 2) - swing)) + 1.1;
  const want = near ? -fall : -Math.min(fall, clamp((len(v.pos) - b.radius - b.maxTerrain - 700) / 25, 0, 40));
  const rise = !cross ? want : h > 90 ? -fall : clamp((80 - h) / 4, -12, 8);
  // On the way there height is corrected gently: a heavy ship cannot swing between up and sideways and back.
  const lift = near || (cross && vr < -8) ? clamp(g + (rise - vr) * 1.2, 0, T) : clamp(g + (rise - vr) * (cross ? 1 : 0.3), 0, Math.min(T, g + T * 0.4));
  const most = Math.sqrt(Math.max(0.01, T * T - lift * lift));
  // Close to the ground stay nearly upright.
  const tip = h < 120 ? Math.max(lift, gravity(s) * 0.5) * 0.35 : most;
  const m = len(push);
  if (m > Math.min(most, tip)) push = scale(push, Math.min(most, tip) / m);
  const cmd = addS(push, up, lift);
  const c = len(cmd);
  a.say = cross ? 'Too steep here, moving over' : !near ? `Braking, ${Math.round(vh)} m/s to go` : h > 60 ? `Going down, ${h > 1000 ? `${(h / 1000).toFixed(1)} km` : `${Math.round(h)} m`} to go` : 'Touching down';
  s.ctl.hold = 'custom';
  if (h < 0.15 && vr > -1.6) { s.ctl.throttle = 0; s.holdDir = up; return; }
  if (c < 0.06 * T) {
    // Nothing to do for the moment: be ready to brake.
    s.ctl.throttle = 0;
    s.holdDir = norm(addS(scale(side, -1), up, Math.max(2, Math.abs(vr), h < 60 ? vh * 5 : 0)));
    return;
  }
  // Nearly over the place: stay upright enough to brake in time.
  s.holdDir = near && vh < 15 ? norm(addS(push, up, Math.max(lift, gravity(s) * 0.3, m * 1.5))) : norm(cmd);
  const off = angleBetween(nose(v), s.holdDir);
  s.ctl.throttle = off < 0.35 || (h < 120 && off < 0.8) ? clamp((c / T) * (h < 120 ? 1 / Math.max(0.5, Math.cos(off)) : 1), 0, 1) : 0;
}

export const landed = (s: Sim): string => {
  const g = groundAt(s.body, toFixed(s.body, s.ship.pos, s.time));
  return `Down on ${BODIES[s.ship.body].name}${s.ship.rest?.water || g.water ? ', afloat' : ''}. The ship is yours.`;
};
