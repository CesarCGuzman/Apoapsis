/** The ship's own pilot: flies planned burns, closes on a target ship, matches its speed and docks. */
import { DT, Sim } from './sim';
import { PART } from './parts';
import { groundAt } from './terrain';
import { BODIES, airPressure, toFixed } from './bodies';
import { Quat, V3, add, addS, angleBetween, anyPerp, clamp, cross, dot, len, neg, norm, qbasis, qrot, qrotInv, reject, scale, sub, v3 } from './vec';
import { ispAt } from './staging';
import { DockFace, Vessel, dockFaces } from './vessel';
import { isBolt } from './crew';
import { flyHome, homeBlock, homeWords } from './fall';
import { flyDown, flyUp, landBlock, landed, orbitBlock } from './pilot';

export type AutoMode = 'node' | 'match' | 'approach' | 'dock' | 'orbit' | 'land' | 'home';
export interface AutoState {
  mode: AutoMode;
  /** what it is busy with, for the panel */
  say: string;
  /** docking faces in use: part id and node on our ship and on theirs */
  mine?: { id: number; node: string };
  theirs?: { id: number; node: string };
  last?: number;
  clock?: number;
  /** how far along a climb or a landing is */
  step?: string;
  /** seconds before another stage may fire */
  wait?: number;
  /** time of the burn it planned for itself */
  node?: number;
  /** clock when the burn last got closer to done */
  since?: number;
  tries?: number;
  /** chosen landing place, a direction fixed to the body */
  aim?: V3;
  /** the way through the air needs no more thought */
  sure?: boolean;
  /** why it will not land where the player asked */
  note?: string;
  /** nothing to do before this moment, so time may run faster */
  at?: number;
  /** only waiting, so time may be sped up */
  idle?: boolean;
  /** what the landing engine can do, m/s² */
  acc?: number;
  /** the same at the bottom of the air, where engines are weaker, m/s² */
  low?: number;
}
/** The jobs that take a ship up or down by themselves, start to finish. */
export const trips = (m: AutoMode | undefined): boolean => m === 'orbit' || m === 'land' || m === 'home';

export const PAST = 'The moment for that burn has passed. Remove it and plan a new one.';

/** How fast the docking pilot moves in for the last few metres, m/s. */
const CREEP = 0.35;

export const nose = (v: Vessel): V3 => qrot(v.q, v3(0, 1, 0));

/** Thrust the lit engines could give right now, newtons. Air takes some of it away. */
export function engineForce(s: Sim): number {
  let T = 0;
  const air = airPressure(s.body, s.altitude);
  for (const p of s.ship.parts) {
    const e = PART[p.type].engine;
    if (e && !e.solid && p.lit && !p.off && s.hasFuel(s.ship, p)) T += e.thrust * (air > 0 ? ispAt(p.type, air) / ispAt(p.type, 0) : 1);
  }
  return T;
}

/** Why a job cannot start now, or null when it can. */
export function autoBlock(s: Sim, mode: AutoMode): string | null {
  const v = s.ship;
  if (s.over || !s.controllable()) return 'Nobody is at the controls';
  if (isBolt(v)) return 'Climb into a ship first';
  if (mode === 'orbit') return orbitBlock(s);
  if (mode === 'land') return landBlock(s);
  if (mode === 'home') return homeBlock(s);
  if (v.rest) return 'Take off first';
  if (mode === 'node') {
    if (!s.nodes.length) return 'Plan a maneuver on the map first';
    if (s.missed(s.nodes[0])) return PAST;
    return engineForce(s) > 0 ? null : 'Light an engine with propellant first: stage it, throttle at zero';
  }
  const t = s.targetShip();
  if (!t) return 'Pick a ship as your target on the map first';
  if (t.body !== v.body) return `${t.name} is at ${BODIES[t.body].name}`;
  if (mode === 'approach' && t.rest) return `${t.name} stands on the ground, and this only works in space. Land beside it`;
  const d = len(sub(t.pos, v.pos));
  const near = s.rcsForce() > 0;
  if (mode === 'dock') {
    if (!near) return 'Docking by itself needs Puff Blocks and some propellant';
    if (!dockFaces(v).length) return 'This ship has no free docking port';
    if (!dockFaces(t).length) return `${t.name} has no free docking port`;
    if (d > 1200) return 'Get within 1 km first';
    if (len(sub(v.vel, t.vel)) > 25) return 'Closing too fast: match speed first';
    return null;
  }
  if (engineForce(s) <= 0 && !near) return 'Light an engine with propellant first: stage it, throttle at zero';
  if (mode === 'approach' && d > 60_000) return 'Too far away. Plan a meeting on the map first';
  return null;
}

/** Push with the small thrusters toward a wanted change of velocity. */
function puff(s: Sim, dv: V3): void {
  const a = s.rcsForce() / s.ship.mass;
  if (a <= 0) return;
  const l = qrotInv(s.ship.q, dv);
  const k = 1 / (a * 0.4);
  const cut = (x: number): number => (Math.abs(x) < 0.004 ? 0 : clamp(x * k, -1, 1));
  s.ctl.slide = v3(cut(l.x), cut(l.y), cut(l.z));
}

/** Change velocity by `dv`: small thrusters for scraps, the engine for the rest. True once it is done. */
function trim(s: Sim, dv: V3, done: number): boolean {
  const m = len(dv);
  s.ctl.slide = v3();
  if (m <= done) { s.ctl.throttle = 0; return true; }
  const T = engineForce(s);
  if (s.rcsForce() > 0 && (m < 2 || T <= 0)) {
    s.ctl.throttle = 0;
    puff(s, dv);
    return false;
  }
  s.ctl.hold = 'custom';
  s.holdDir = norm(dv);
  const off = angleBetween(nose(s.ship), s.holdDir);
  s.ctl.throttle = off < (m < 3 ? 0.35 : 0.12) ? clamp((m * s.ship.mass) / (T * 0.6), 0.002, 1) : 0;
  return false;
}

export function face(list: DockFace[], ref: { id: number; node: string } | undefined): DockFace | undefined {
  return ref && list.find((f) => f.part.id === ref.id && f.node === ref.node);
}
export const facePos = (v: Vessel, f: DockFace): V3 => add(v.pos, qrot(v.q, sub(f.pos, v.com)));
export const faceDir = (v: Vessel, f: DockFace): V3 => qrot(v.q, f.dir);

/** The pair of ports that need the least travelling and turning. */
export function bestPorts(s: Sim, t: Vessel): { a: DockFace; b: DockFace } | null {
  let best: { a: DockFace; b: DockFace } | null = null;
  let bc = Infinity;
  const from = norm(sub(s.ship.pos, t.pos));
  for (const b of dockFaces(t)) {
    const out = faceDir(t, b);
    // Ports near the ground are no use from above.
    for (const a of dockFaces(s.ship)) {
      const turn = angleBetween(faceDir(s.ship, a), neg(out));
      const c = angleBetween(out, from) * 2 + turn * 0.6;
      if (c < bc) { bc = c; best = { a, b }; }
    }
  }
  return best;
}

/** Attitude that brings our port face to face with theirs, turning as little as possible about the port axis. */
function mateAttitude(v: Vessel, a: DockFace, out: V3): Quat {
  // Two axes on the ship (port direction and a reference) and where they should point.
  const ref = Math.abs(a.dir.y) > 0.9 ? v3(1, 0, 0) : v3(0, 1, 0);
  const want = neg(out);
  let side = reject(qrot(v.q, ref), want);
  side = len(side) > 0.05 ? norm(side) : anyPerp(want);
  const rl = norm(reject(ref, a.dir));
  const L = qbasis(rl, a.dir, cross(rl, a.dir));
  const W = qbasis(side, want, cross(side, want));
  const inv = { x: -L.x, y: -L.y, z: -L.z, w: L.w };
  return {
    x: W.w * inv.x + W.x * inv.w + W.y * inv.z - W.z * inv.y,
    y: W.w * inv.y - W.x * inv.z + W.y * inv.w + W.z * inv.x,
    z: W.w * inv.z + W.x * inv.y - W.y * inv.x + W.z * inv.w,
    w: W.w * inv.w - W.x * inv.x - W.y * inv.y - W.z * inv.z,
  };
}

export function finish(s: Sim, say: string): void {
  s.auto = null;
  s.ctl.throttle = 0;
  s.ctl.slide = v3();
  s.setHold('stability');
  s.events.push({ kind: 'note', text: say });
}

/** One physics step of whatever the autopilot has been asked to do. */
export function runAuto(s: Sim, dt = DT): void {
  const a = s.auto;
  if (!a) return;
  a.clock = (a.clock ?? 0) + dt;
  a.idle = false;
  if (trips(a.mode) && !s.over && s.controllable()) {
    if (a.mode === 'orbit') return flyUp(s, a);
    if (a.mode === 'home') return s.ship.rest ? finish(s, homeWords(s)) : flyHome(s, a);
    return s.ship.rest ? finish(s, landed(s)) : flyDown(s, a);
  }
  if (s.over || !s.controllable() || s.ship.rest) { s.auto = null; s.ctl.slide = v3(); s.ctl.throttle = 0; return; }
  if (a.mode === 'node') return flyNode(s, a);
  const t = s.targetShip();
  if (!t || t.body !== s.ship.body) return finish(s, 'The target is out of reach. Autopilot off.');
  if (engineForce(s) <= 0 && s.rcsForce() <= 0) return finish(s, 'Out of propellant. Autopilot off.');
  const rv = sub(s.ship.vel, t.vel);
  const to = sub(t.pos, s.ship.pos);
  const d = len(to);
  if (a.mode === 'match') {
    a.say = `Matching speed, ${len(rv).toFixed(1)} m/s to go`;
    if (trim(s, neg(rv), s.rcsForce() > 0 ? 0.05 : 0.25)) finish(s, `Holding still beside ${t.name}.`);
    return;
  }
  if (a.mode === 'approach') return approach(s, a, t, to, d, rv);
  dock(s, a, t, rv);
}

function flyNode(s: Sim, a: AutoState): void {
  if (!s.nodes.length) return finish(s, 'No maneuver to fly. Autopilot off.');
  const r = burnNode(s, a);
  if (r === 'dry') finish(s, 'The engine ran dry before the burn was finished. Autopilot off.');
  else if (r === 'done') finish(s, 'Burn complete.');
}

/** Wait for the next planned burn and fly it. `shed` drops empty stages on the way. */
export function burnNode(s: Sim, a: AutoState, shed?: () => void): 'busy' | 'done' | 'dry' {
  const n = s.nodes[0];
  if (!n) return 'done';
  if (s.ctl.hold !== 'maneuver') s.setHold('maneuver');
  const start = s.nodeStart(n);
  if (!n.rem && s.time < start) {
    a.say = 'Lined up and waiting for the burn';
    a.idle = s.time < start - 1;
    s.ctl.throttle = 0;
    return 'busy';
  }
  shed?.();
  const T = engineForce(s);
  // Solid motors cannot be throttled, but they do push.
  const solid = s.ship.parts.some((p) => p.lit && !p.off && PART[p.type].engine?.solid && s.hasFuel(s.ship, p));
  if (T <= 0 && !solid) return a.wait ? 'busy' : 'dry';
  const left = len(n.rem ?? s.nodeDelta(n));
  const tol = clamp(n.total * 0.002, 0.08, 0.5);
  const was = a.last ?? Infinity;
  a.last = Math.min(was, left);
  if (left < was - 0.01 || !n.rem) a.since = a.clock;
  // A last scrap the ship can no longer point at is not worth chasing.
  const stuck = left < 1.5 && (a.clock ?? 0) - (a.since ?? 0) > 6;
  a.say = `Burning, ${left.toFixed(1)} m/s to go`;
  if (n.rem && (left < tol || stuck || (left < 6 && left > was + 0.05))) {
    s.nodes.shift();
    s.ctl.throttle = 0;
    return 'done';
  }
  // Past the mark on a motor that cannot stop: look at the new path instead.
  if (T <= 0) { if (n.rem && left > was + 5) { s.nodes.shift(); return 'done'; } return 'busy'; }
  const off = angleBetween(nose(s.ship), norm(s.nodeDelta(n)));
  s.ctl.throttle = off < (left < 5 ? 0.6 : 0.15) ? clamp((left * s.ship.mass) / (T * 0.7), 0.004, 1) : 0;
  return 'busy';
}

function approach(s: Sim, a: AutoState, t: Vessel, to: V3, d: number, rv: V3): void {
  const stop = s.ship.size + t.size + 25;
  const gap = d - stop;
  if (gap < 8) {
    a.say = 'Slowing to a stop';
    if (trim(s, neg(rv), 0.15)) finish(s, `Parked ${Math.round(d)} m from ${t.name}. ${dockFaces(t).length && dockFaces(s.ship).length ? 'Ready to dock.' : ''}`.trim());
    return;
  }
  const acc = Math.max(engineForce(s), s.rcsForce()) / s.ship.mass;
  const v = Math.min(gap / 28 + 0.4, Math.sqrt(0.5 * acc * gap), 120);
  const want = scale(to, v / d);
  const e = sub(want, rv);
  a.say = `Closing in, ${Math.round(d)} m away`;
  // Fix the course when it has gone noticeably wrong, not all the time.
  const slack = Math.max(0.25, v * 0.12);
  const busy = s.ctl.throttle > 0 || len(s.ctl.slide) > 0;
  if (busy ? len(e) > slack * 0.3 : len(e) > slack) trim(s, e, slack * 0.3);
  else {
    s.ctl.throttle = 0;
    s.ctl.slide = v3();
    // Turn round early, ready to brake.
    s.ctl.hold = 'custom';
    s.holdDir = len(rv) > 0.5 ? neg(norm(rv)) : norm(to);
  }
}

function dock(s: Sim, a: AutoState, t: Vessel, rv: V3): void {
  const v = s.ship;
  if (s.rcsForce() <= 0) return finish(s, 'Out of propellant for the small thrusters. Autopilot off.');
  let mine = face(dockFaces(v), a.mine);
  let theirs = face(dockFaces(t), a.theirs);
  if (!mine || !theirs) {
    const b = bestPorts(s, t);
    if (!b) return finish(s, 'No free pair of docking ports. Autopilot off.');
    mine = b.a;
    theirs = b.b;
    a.mine = { id: mine.part.id, node: mine.node };
    a.theirs = { id: theirs.part.id, node: theirs.node };
  }
  s.ctl.throttle = 0;
  const out = faceDir(t, theirs);
  const goal = facePos(t, theirs);
  const at = facePos(v, mine);
  const rel = sub(at, goal);
  const along = dot(rel, out);
  const off = reject(rel, out);
  const wide = len(off);
  const tilt = angleBetween(faceDir(v, mine), neg(out));
  s.ctl.hold = 'pose';
  s.holdQ = mateAttitude(v, mine, out);
  const acc = s.rcsForce() / v.mass;
  const reach = v.size + t.size + 4;
  let want: V3;
  const speedFor = (x: number): number => Math.min(Math.sqrt(acc * 0.5 * x), x * 0.25, 6);
  const straight = wide < 0.35 + Math.max(0, along) * 0.05 && tilt < 0.12;
  if (along > 0 && straight) {
    a.say = `Moving in, ${along.toFixed(1)} m to go`;
    want = add(scale(out, -clamp(speedFor(along), CREEP, 2.5)), scale(off, -Math.min(0.5, 1.2 / Math.max(wide, 0.01)) * 0.6));
  } else {
    // Line up some way out in front of the port, going round the other ship if it is in the way.
    const standoff = clamp(v.size * 0.6 + 6, 8, 40);
    let aim = addS(goal, out, standoff);
    const centre = sub(v.pos, t.pos);
    a.say = 'Lining up with the port';
    if (along < standoff * 0.5 && wide < reach && len(centre) < reach * 1.6) {
      a.say = 'Backing off to line up';
      const side = wide > 0.5 ? norm(off) : anyPerp(out);
      aim = add(addS(goal, side, reach * 1.25), scale(out, Math.min(0, along)));
    } else if (along < 0) {
      const side = wide > 0.5 ? norm(off) : anyPerp(out);
      a.say = 'Going round to the port';
      aim = add(addS(goal, side, Math.max(wide, reach * 1.25)), scale(out, standoff));
    }
    const g = sub(aim, at);
    const m = len(g);
    // Turn first when close: a swinging ship is a wide ship.
    const sp = m < 0.2 ? 0 : speedFor(m) * (tilt > 0.5 && m < reach ? 0.4 : 1);
    want = m > 1e-6 ? scale(g, sp / m) : v3();
    if (m < 0.5 && tilt < 0.12) want = add(want, scale(out, -CREEP));
  }
  // The port moves as the ship turns; steer the port, not the balance point.
  const lever = cross(qrot(v.q, v.w), sub(at, v.pos));
  puff(s, sub(want, addS(rv, lever, tilt < 0.1 ? 1 : 0)));
}

/** True when a level enough spot is below, for landing helpers. */
export const slopeBelow = (s: Sim): number => {
  const p = toFixed(s.body, s.ship.pos, s.time);
  return angleBetween(groundAt(s.body, p).normal, p);
};
