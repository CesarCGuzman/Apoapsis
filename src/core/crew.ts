/** Who is aboard, and what a Bolt can do once it steps outside. */
import { BODIES, airDensity, surfaceVel, toFixed, toInertial } from './bodies';
import { PART } from './parts';
import { groundAt } from './terrain';
import { trunkAt } from './plants';
import { wallAt } from './yard';
import { V3, add, addS, cross, dot, len, norm, qbasis, qnorm, qrot, qslerp, reject, scale, sub, v3 } from './vec';
import type { Sim } from './sim';
import { VPart, Vessel, makeVessel } from './vessel';

export const NAMES = [
  'Nib', 'Tansy', 'Rivet', 'Ozzle', 'Pim', 'Clunk', 'Marzi', 'Dot', 'Fennick', 'Widget', 'Sprocket', 'Hob', 'Juno', 'Tock', 'Biscuit', 'Quill',
  'Pepper', 'Gasket', 'Moss', 'Tilly', 'Bramble', 'Zip', 'Olive', 'Cotter', 'Thimble', 'Rusty', 'Button', 'Wren', 'Pickle', 'Mabel',
];

/** Half a Bolt's height: its middle rides this far above its feet. */
export const HALF = 0.32;
/** Jetpack propellant, kg, and the acceleration it gives. */
export const PUFF = PART.bolt.fuel;
const PACK = 5;
/** m/s² of push per kg/s, so a full pack is worth about 150 m/s. */
const WORTH = 150 / PUFF;
const RUN = 3.6;
const HOP = 2.6;
/** the hardest landing a Bolt bounces back from, m/s */
export const TOUGH = 24;

export const seats = (p: { type: string }): number => (p.type === 'bolt' ? 0 : PART[p.type].crew ?? 0);
/** Names of the Bolts in a cabin. Ships from before names were kept count as full. */
export const crewOf = (p: VPart): string[] => p.crew ?? (seats(p) ? NAMES.slice(p.id % 9, (p.id % 9) + seats(p)) : []);
export const crewList = (parts: VPart[]): string[] => parts.flatMap(crewOf);
/** A ship can be flown from a core, or from a cabin with somebody in it. */
export const canSteer = (p: VPart): boolean => !!PART[p.type].command && (!seats(p) || crewOf(p).length > 0);
export const isBolt = (v: { parts: { type: string }[] }): boolean => v.parts.length === 1 && v.parts[0].type === 'bolt';
export const isFlag = (v: { parts: { type: string }[] }): boolean => v.parts.length === 1 && v.parts[0].type === 'flag';

/** Fill every seat with somebody who is not already out in space. */
export function seatCrew(parts: VPart[], away: string[], start: number): void {
  const used = new Set(away);
  let i = start;
  const next = (): string => {
    for (let k = 0; k < NAMES.length; k++) {
      const n = NAMES[(i + k) % NAMES.length];
      if (!used.has(n)) { used.add(n); i += k + 1; return n; }
    }
    const n = `${NAMES[i % NAMES.length]} ${Math.floor(i++ / NAMES.length) + 2}`;
    used.add(n);
    return n;
  };
  for (const p of parts) if (seats(p)) p.crew = Array.from({ length: seats(p) }, next);
}
export const emptySeats = (parts: VPart[]): number => parts.reduce((n, p) => n + (seats(p) ? seats(p) - crewOf(p).length : 0), 0);
/** Leave `n` seats empty before launch by sending some of the crew home, last cabins first, as long as somebody or something can still steer. */
export function freeSeats(parts: VPart[], n: number): string[] {
  const gone: string[] = [];
  n -= emptySeats(parts);
  for (const p of parts.filter((x) => seats(x)).reverse()) while (gone.length < n && p.crew?.length) {
    const who = p.crew.pop()!;
    if (!parts.some(canSteer)) { p.crew.push(who); break; }
    gone.push(who);
  }
  return gone;
}
/** Is the ship still waiting on the pad, where people can come and go? */
export const boarding = (s: Sim): boolean => s.launched === null && !!s.ship.rest;
export function sendHome(s: Sim, name: string): void {
  if (boarding(s)) for (const p of s.ship.parts) if (p.crew) p.crew = p.crew.filter((n) => n !== name);
}
/** Everybody who cannot be asked: in space already, waiting to be fetched, or seated in this ship. */
export const taken = (s: Sim): string[] => [...s.absent, ...inShips(s.fleet), ...crewList(s.ship.parts)];
const inShips = (all: Vessel[]): string[] => all.flatMap((x) => (isBolt(x) ? [x.name] : crewList(x.parts)));
/** Everybody who is out there but not in this ship, in pieces that are still falling as well. */
export const elsewhere = (s: Sim): string[] => inShips([...s.fleet, ...s.debris]);
/** Put somebody in a seat on the pad, in place of `old` or in an empty one. */
export function seat(s: Sim, part: number, name: string, old?: string): boolean {
  const p = s.ship.parts.find((x) => x.id === part);
  if (!p || !boarding(s) || taken(s).includes(name)) return false;
  const now = crewOf(p);
  if (old === undefined ? now.length >= seats(p) : !now.includes(old)) return false;
  p.crew = old === undefined ? [...now, name] : now.map((n) => (n === old ? name : n));
  return true;
}
/** The seating at launch, to go with the design. */
export const seating = (parts: VPart[]): Record<number, string[]> => Object.fromEntries(parts.filter(seats).map((p) => [p.id, [...crewOf(p)]]));
/** Seat the same people again, apart from any who have left since. */
export function reseat(parts: VPart[], plan: Record<number, string[]>, away: string[]): void {
  const used = new Set(away);
  for (const p of parts) if (seats(p) && plan[p.id]) p.crew = plan[p.id].filter((n) => !used.has(n) && used.add(n)).slice(0, seats(p));
  // A ship nobody can steer is no use on the pad.
  if (!parts.some(canSteer)) seatCrew(parts, away, 0);
}
/** Nobody is in two places: whoever sits in one of the `real` ships is swapped for somebody else in the others. */
export function untwin(real: Vessel[], others: Vessel[]): void {
  const names = (v: Vessel): string[] => (isBolt(v) ? [v.name] : crewList(v.parts));
  const out = new Set(real.flatMap(names));
  const all = new Set([...out, ...others.flatMap(names)]);
  const other = (n: string): string => {
    if (!out.has(n)) return n;
    let x = NAMES.find((k) => !all.has(k));
    for (let k = 2; !x; k++) x = NAMES.map((q) => `${q} ${k}`).find((q) => !all.has(q));
    all.add(x);
    return x;
  };
  for (const v of others) {
    if (isBolt(v)) v.name = other(v.name);
    else for (const p of v.parts) if (seats(p)) p.crew = crewOf(p).map(other);
  }
}
export function fillSeats(s: Sim): void {
  if (!boarding(s)) return;
  const out = taken(s);
  for (const p of s.ship.parts) while (seats(p) && crewOf(p).length < seats(p)) {
    let n = NAMES.find((x) => !out.includes(x));
    for (let k = 2; !n; k++) n = NAMES.map((x) => `${x} ${k}`).find((x) => !out.includes(x));
    out.push(n);
    p.crew = [...crewOf(p), n];
  }
}

const lonePart = (id: number, type: string, fuel = 0): VPart => ({
  id, type, parent: null, joint: { kind: 'root' }, pos: v3(), yaw: 0, fuel, ablator: 0, temp: 290, lit: false, chute: 'stowed', open: 0, leg: 0, squash: 0,
});

/** Facing `ahead` with its head toward `up`. */
const stand = (ahead: V3, up: V3) => {
  let x = reject(ahead, up);
  if (len(x) < 1e-3) x = reject(Math.abs(up.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0), up);
  x = norm(x);
  return qbasis(x, up, cross(x, up));
};

export function newBolt(id: number, name: string): Vessel { return makeVessel(id, name, [lonePart(id, 'bolt', PUFF)], [], 'tessel'); }

/** Why nobody can leave the ship now, or null. */
export function stepOutBlock(s: Sim): string | null {
  if (s.over || isBolt(s.ship)) return 'Nobody to send';
  if (s.launched === null) return 'Fly somewhere first';
  if (!crewList(s.ship.parts).length) return 'There are no Bolts aboard';
  if (s.auto) return 'Not while the autopilot is flying';
  if (s.ship.rest?.water) return 'Bolts do not care for deep water';
  return s.unsafe();
}

/** Send a Bolt outside. The ship stays where it is. Returns why not, or null. */
export function stepOut(s: Sim, name?: string): string | null {
  const why = stepOutBlock(s);
  if (why) return why;
  const ship = s.ship;
  const cabin = ship.parts.find((p) => (name ? crewOf(p).includes(name) : crewOf(p).length))!;
  const who = name ?? crewOf(cabin)[0];
  const bolt = newBolt(s.nextId(), who);
  const b = s.body;
  const up = norm(ship.pos);
  const door = s.partPos(ship, cabin);
  const f = v3(-up.z, 0, up.x);
  const out = norm(reject(add(scale(f, len(f) > 1e-6 ? 1 / len(f) : 0), v3(0, 1e-3, 0)), up));
  bolt.body = ship.body;
  bolt.from = ship.from ?? ship.id;
  if (ship.rest) {
    // Down the ladder: walk out from the hull until there is room to stand.
    for (let d = PART[cabin.type].r + 0.7; d < ship.size + 6; d += 0.25) {
      const p = add(door, scale(out, d));
      const dir = norm(p);
      const g = groundAt(b, toFixed(b, dir, s.time));
      bolt.pos = scale(dir, b.radius + g.height + HALF);
      if (s.gapTo(ship, bolt.pos) > 0.35) break;
    }
    bolt.vel = surfaceVel(b, bolt.pos);
  } else {
    // Out through the side of the cabin, wherever nothing is in the way.
    let best = -1;
    let way = out;
    for (let i = 0; i < 24; i++) {
      const a = (i % 8) * (Math.PI / 4);
      const side = qrot(ship.q, v3(Math.cos(a), 0, Math.sin(a)));
      const p = add(door, scale(side, PART[cabin.type].r + 0.75 + Math.floor(i / 8) * 1.2));
      const gap = Math.min(s.gapTo(ship, p), ...[...s.fleet, ...s.debris.filter((d) => d.rest && d.parts.length)].filter((t) => t.body === ship.body && len(sub(t.pos, p)) < t.size + 4).map((t) => s.gapTo(t, p)));
      if (gap > best + 0.05) { best = gap; way = side; bolt.pos = p; }
      if (best > 0.35) break;
    }
    if (best < 0) bolt.pos = add(door, scale(out, ship.size * 2 + 1));
    bolt.vel = addS(ship.vel, way, 0.25);
  }
  bolt.q = stand(sub(bolt.pos, door), norm(bolt.pos));
  cabin.crew = crewOf(cabin).filter((n) => n !== who);
  s.leaveFor(bolt);
  s.count('eva');
  s.count(ship.rest ? `walk.${b.id}` : 'spacewalk');
  return null;
}

/** The nearest ship within reach of the Bolt, with the reason it cannot climb in, if any. */
export function boardable(s: Sim): { ship: Vessel; why: string | null } | null {
  if (!isBolt(s.ship) || s.over) return null;
  let best: Vessel | null = null;
  let gap = 3;
  for (const v of s.fleet) {
    if (v.body !== s.ship.body || isBolt(v) || isFlag(v) || len(sub(v.pos, s.ship.pos)) > v.size + 5) continue;
    const g = s.gapTo(v, s.ship.pos);
    if (g < gap) { gap = g; best = v; }
  }
  if (!best) return null;
  const room = best.parts.some((p) => seats(p) > crewOf(p).length);
  return { ship: best, why: !best.parts.some(seats) ? `${best.name} has no cabin` : !room ? `${best.name} is full` : null };
}

/** Climb into a ship that is within reach. */
export function climbIn(s: Sim, id: number): string | null {
  const at = boardable(s);
  if (!at || at.ship.id !== id) return 'Get closer first';
  if (at.why) return at.why;
  const name = s.ship.name;
  const cabin = at.ship.parts.find((p) => seats(p) > crewOf(p).length)!;
  s.enter(at.ship);
  cabin.crew = [...crewOf(cabin), name];
  s.count('board');
  return null;
}

/** Shuffle a Bolt into another cabin of the same ship. */
export function moveCrew(v: Vessel, name: string, to: number): boolean {
  const from = v.parts.find((p) => crewOf(p).includes(name));
  const dest = v.parts.find((p) => p.id === to);
  if (!from || !dest || from === dest || crewOf(dest).length >= seats(dest)) return false;
  dest.crew = [...crewOf(dest), name];
  from.crew = crewOf(from).filter((n) => n !== name);
  return true;
}

/** Are the feet on the ground itself, and not up on a hull? */
export const onSoil = (s: Sim): boolean => s.walkGround && s.groundHeight() < HALF + 0.5;
/** Plant a flag in front of the Bolt. */
export function plantFlag(s: Sim): string | null {
  const v = s.ship;
  if (!isBolt(v) || s.over) return 'Only a Bolt can do that';
  if (!onSoil(s) || !v.rest && len(s.surfaceVelocity()) > 6) return 'Stand on solid ground first';
  const b = s.body;
  const id = s.nextId();
  const flag = makeVessel(id, `${v.name}’s flag`, [lonePart(id, 'flag')], [], v.body);
  const ahead = stand(s.facing(), norm(v.pos));
  const spot = norm(addS(v.pos, s.facing(), 0.9));
  const g = groundAt(b, toFixed(b, spot, s.time));
  if (g.water) return 'It would float away';
  flag.pos = scale(spot, b.radius + g.height + PART.flag.h / 2 - 0.08);
  flag.q = ahead;
  s.fix(flag);
  s.fleet.push(flag);
  // A crowded moon loses its oldest flag.
  const all = s.fleet.filter(isFlag);
  if (all.length > 40) s.fleet = s.fleet.filter((x) => x !== all[0]);
  s.count('flag');
  s.count(`flag.${b.id}`);
  s.events.push({ kind: 'flag', pos: flag.pos });
  return null;
}

/** How far a Bolt can be sent across to another ship, metres. */
const REACH = 500;
/** Why the jetpack cannot find its own way to that ship, or null. */
export function floatBlock(s: Sim, id: number): string | null {
  const t = s.fleet.find((x) => x.id === id);
  if (!isBolt(s.ship) || s.over || !t || t.body !== s.ship.body || isFlag(t)) return 'There is nothing to float to';
  if (s.ship.rest || t.rest || s.groundHeight() < 30) return 'Bolts walk down here';
  if (len(sub(t.pos, s.ship.pos)) > REACH) return `${t.name} is too far away`;
  return s.ship.parts[0].fuel > 0 ? null : 'The jetpack is empty';
}
/** Ships a drifting Bolt could be sent to: the target first, then the nearest one with a free seat. */
export function floatPlaces(s: Sim): Vessel[] {
  if (!isBolt(s.ship)) return [];
  const by = (t: Vessel): number => (t.id === s.target ? -1 : len(sub(t.pos, s.ship.pos)));
  const near = s.fleet.filter((t) => !floatBlock(s, t.id) && s.gapTo(t, s.ship.pos) > 3).sort((a, b) => by(a) - by(b));
  return near.filter((t, i) => (i === 0 && t.id === s.target) || t.parts.some((p) => seats(p) > crewOf(p).length)).slice(0, 2);
}
/** Which way to push so as to arrive gently beside the ship the Bolt was sent to. */
function floatPush(s: Sim): V3 {
  const v = s.ship;
  const t = s.fleet.find((x) => x.id === s.floating);
  if (!t || floatBlock(s, t.id)) { s.floating = null; return v3(); }
  const { gap, n } = s.nearestHull(t, v.pos);
  const rel = sub(v.vel, t.vel);
  if (gap < 1 && len(rel) < 0.04) { s.floating = null; return v3(); }
  const goal = scale(n, -Math.min(5, Math.sqrt(3 * Math.max(0, gap - 0.6))));
  const push = scale(sub(goal, rel), 1 / (PACK * 0.3));
  return scale(push, 1 / Math.max(1, len(push)));
}

/** One step of a Bolt walking, hopping, puffing about or drifting. Returns false when it only coasts. */
export function walk(s: Sim, dt: number): boolean {
  const v = s.ship;
  const b = BODIES[v.body];
  const lift = s.ctl.lift ?? 0;
  let want = s.ctl.walk ?? v3();
  // A hand on the stick takes over.
  if (s.floating !== null) { if (len(want) > 0.02 || lift) s.floating = null; else want = floatPush(s); }
  const pack = v.parts[0];
  const asked = len(want) > 0.02 || lift !== 0;
  if (v.rest) {
    v.stood = v.body;
    if (!asked) { pack.fuel = Math.min(PUFF, pack.fuel + dt); s.walkGround = true; return true; }
    s.wake();
  }
  const up = norm(v.pos);
  const g = groundAt(b, toFixed(b, v.pos, s.time));
  const alt = len(v.pos) - b.radius;
  const gap = alt - g.height - HALF;
  const sv = surfaceVel(b, v.pos);
  // Beside a ship a drifting Bolt has to be moved step by step, or it would coast right through the hull.
  const beside = s.fleet.some((t) => t.body === v.body && t.parts.length > 0 && !isBolt(t) && !isFlag(t) && len(sub(t.pos, v.pos)) < t.size + 3 + len(sub(v.vel, t.vel)) * dt);
  if (!asked && gap > 30 && !beside && s.free(v, dt)) { s.walkGround = false; return false; }
  let rel = sub(v.vel, sv);
  const rho = airDensity(b, alt);
  const pull = b.mu / len(v.pos) ** 2;
  const on = (gap < 0.04 && dot(rel, up) < 0.4) || s.standing;
  s.walkGround = on && !g.water;
  if (s.walkGround) v.stood = v.body;
  let thrust = 0;
  if (on || (g.water && gap < 0.1)) {
    const flat = reject(want, up);
    const top = g.water ? 1.1 : RUN * Math.min(1, 0.55 + pull / 4);
    const goal = scale(flat, top / Math.max(1, len(flat)));
    const old = reject(rel, up);
    const d = sub(goal, old);
    const step = (g.water ? 3 : 12) * dt;
    rel = add(add(old, scale(d, Math.min(1, step / Math.max(1e-6, len(d))))), scale(up, dot(rel, up)));
    if (lift > 0) rel = addS(rel, up, Math.max(0, HOP - dot(rel, up)));
    pack.fuel = Math.min(PUFF, pack.fuel + dt * 0.5);
  } else if (asked && pack.fuel > 0) {
    let a = add(scale(want, 1), scale(up, lift));
    if (len(a) > 1) a = norm(a);
    a = scale(a, PACK);
    thrust = len(a);
    rel = addS(rel, a, dt);
    pack.fuel = Math.max(0, pack.fuel - (thrust * dt) / WORTH);
  }
  s.puff = thrust / PACK;
  rel = addS(rel, up, -pull * dt);
  const sp = len(rel);
  if (rho > 0 && sp > 0.1) {
    if (sp > 1100 && rho > 1e-4) { s.fail(`${v.name} came into the air far too fast.`); return true; }
    rel = scale(rel, 1 / (1 + rho * sp * 0.025 * dt));
  }
  v.vel = add(rel, sv);
  v.pos = addS(v.pos, v.vel, dt);
  s.standing = false;
  // The hull of a ship is solid.
  for (const t of [...s.fleet, ...s.debris.filter((d) => d.rest)]) {
    if (t.body !== v.body || !t.parts.length || isBolt(t) || isFlag(t)) continue;
    // The Bolt has moved already and the ship has not, which in orbit is a gap of tens of metres.
    const here = addS(v.pos, t.vel, -dt);
    if (len(sub(t.pos, here)) > t.size + 1.5) continue;
    const hit = s.nearestHull(t, here);
    const over = 0.24 - hit.gap;
    if (over <= 0) continue;
    if (len(sub(v.vel, t.vel)) > TOUGH) { s.fail(`${v.name} flew into ${t.name}.`); return true; }
    v.pos = addS(v.pos, hit.n, Math.min(over, 3 * dt + 0.02));
    const into = dot(sub(v.vel, t.vel), hit.n);
    if (into < 0) v.vel = addS(v.vel, hit.n, -into);
    if (t.rest && dot(hit.n, up) > 0.6) s.standing = true;
  }
  // The Bolt has moved already, so the walls have to have moved with the ground as well.
  const here = toFixed(b, v.pos, s.time + dt);
  for (const wall of [wallAt(b, here), s.woods ? trunkAt(b, here) : null]) {
    if (!wall || wall.gap >= HALF) continue;
    const n = toInertial(b, wall.n, s.time + dt);
    v.pos = addS(v.pos, n, Math.min(HALF - wall.gap, 6 * dt + 0.02));
    const into = dot(sub(v.vel, surfaceVel(b, v.pos)), n);
    if (into < 0) v.vel = addS(v.vel, n, -into);
    if (dot(n, up) > 0.6) s.standing = true;
  }
  const at = norm(v.pos);
  const g2 = groundAt(b, toFixed(b, v.pos, s.time + dt));
  const sink = g2.water ? 0.16 : 0;
  const floor = b.radius + g2.height + HALF - sink;
  const h2 = len(v.pos) - floor;
  rel = sub(v.vel, surfaceVel(b, v.pos));
  const vr = dot(rel, at);
  if (h2 <= 0 || (on && lift <= 0 && h2 < 0.35 && vr < 1)) {
    if (-vr > TOUGH && !g2.water || -vr > TOUGH * 1.6) { s.fail(`${v.name} hit ${g2.water ? 'the water' : 'the ground'} too hard, even for a Bolt.`); return true; }
    if (vr < -3) s.events.push({ kind: 'touchdown', pos: v.pos, size: 0.5 });
    v.pos = scale(at, floor);
    // Bolts bounce a little.
    v.vel = addS(v.vel, at, (vr < -4 ? -0.25 * vr : 0) - vr);
    s.walkGround = !g2.water;
    if (!asked && len(sub(v.vel, surfaceVel(b, v.pos))) < 0.08) { s.settleBolt(g2.water, dt); return true; }
  }
  const face = len(reject(want, at)) > 0.1 ? want : s.facing();
  v.q = qnorm(qslerp(v.q, stand(face, at), Math.min(1, dt * 9)));
  v.w = v3();
  return true;
}
