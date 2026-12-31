/** Paid odd jobs that never run out: rescues, deliveries to orbit, visits to beacons and sightseeing trips. */
import { BODIES, BodyId, surfaceVel, toInertial } from './bodies';
import type { Career } from './career';
import { NAMES, crewList, isBolt } from './crew';
import { placeInOrbit } from './scenario';
import { Sim, World, newLog, strip } from './sim';
import { Builder } from './stock';
import { groundAt } from './terrain';
import { V3, dot, len, norm, qbasis, cross, scale, sub, v3 } from './vec';
import { ShipMeta, Vessel, vesselFromDesign } from './vessel';

export type JobKind = 'rescue' | 'orbit' | 'beacon' | 'tour';
export interface Contract {
  id: number;
  kind: JobKind;
  body: BodyId;
  taken: boolean;
  pay: number;
  /** who needs rescuing */
  who: string;
  /** lowest and highest height for an orbit, m; or [passengers, 0] for a tour */
  a: number;
  b: number;
  /** the wreck or beacon in the world, once the job is taken */
  ship: number;
}

const rand = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const km = (m: number): string => `${Math.round(m / 1000).toLocaleString('en-US')} km`;
const HOW_FAR: Record<BodyId, number> = { tessel: 1, cinder: 2.6, wisp: 3.2, fen: 3.6 };

/** Which worlds the player has shown they can work at. */
function reach(c: Career): BodyId[] {
  const out: BodyId[] = [];
  if (c.done.includes('home')) out.push('tessel');
  if (c.done.includes('cinder')) out.push('cinder');
  if (c.done.includes('wisp')) out.push('wisp');
  if (c.done.includes('fen')) out.push('fen');
  return out;
}

export function makeContract(c: Career, id: number): Contract | null {
  const worlds = reach(c);
  if (!worlds.length) return null;
  const body = worlds[Math.floor(rand(id + 0.3) * worlds.length)];
  const kinds: JobKind[] = body === 'tessel' ? ['rescue', 'orbit'] : ['rescue', 'orbit', 'beacon', 'tour'];
  const kind = kinds[id % kinds.length];
  const far = HOW_FAR[body];
  const floor = (BODIES[body].atmo?.top ?? 0) + 15_000;
  let a = 0;
  let b = 0;
  if (kind === 'orbit') {
    // A band wide enough to hit by hand.
    a = Math.round((floor + rand(id + 0.7) * BODIES[body].radius * 0.9) / 10_000) * 10_000;
    b = a + Math.round(Math.max(20_000, a * 0.18) / 5000) * 5000;
  } else if (kind === 'tour') a = 1 + Math.floor(rand(id + 0.9) * 3);
  const base = { rescue: 12_000, orbit: 8000, beacon: 13_000, tour: 9000 * Math.max(1, a * 0.8) }[kind];
  const pay = Math.round((base * far * (0.9 + rand(id + 0.1) * 0.3)) / 500) * 500;
  return { id, kind, body, taken: false, pay, who: NAMES[Math.floor(rand(id + 0.5) * NAMES.length)], a, b, ship: 0 };
}

/** Offers to top the board up to three, plus whatever has been taken. */
export function freshContracts(c: Career): Contract[] {
  const out: Contract[] = [];
  const busy = new Set(c.jobs.map((j) => j.who));
  for (let guard = 0; guard < 12 && c.jobs.filter((j) => !j.taken).length + out.length < 3; guard++) {
    const j = makeContract(c, ++c.jobNo);
    if (!j) break;
    if (j.kind === 'rescue' && busy.has(j.who)) continue;
    busy.add(j.who);
    out.push(j);
  }
  return out;
}

export function jobTitle(j: Contract): string {
  const b = BODIES[j.body].name;
  return j.kind === 'rescue' ? `Fetch ${j.who}` : j.kind === 'orbit' ? `Eyes over ${b}` : j.kind === 'beacon' ? `Beacon on ${b}` : `Sightseeing: ${b}`;
}
export function jobBrief(j: Contract): string {
  const b = BODIES[j.body].name;
  if (j.kind === 'rescue') return `${j.who} is stuck in orbit around ${b} with dry tanks. Bring them home to Tessel. The pod can stay.`;
  if (j.kind === 'orbit') return `Put a ship in orbit around ${b}, with all of its path between ${km(j.a)} and ${km(j.b)} up.`;
  if (j.kind === 'beacon') return `A beacon on ${b} has gone quiet. Land within 1 km of it and take a look.`;
  return `${j.a === 1 ? 'A Bolt wants' : `${j.a} Bolts want`} to see ${b} from up close. Bring ${j.a + 1} seats, pass within ${km(viewFrom(j.body))} of it and recover the ship at home.`;
}
export function jobTip(j: Contract): string {
  if (j.kind === 'rescue') return `Bring an empty seat. Match speed near the pod, open its card, switch to ${j.who} and let them step across, or dock.`;
  if (j.kind === 'orbit') return 'The job counts as soon as the engine is off and the path fits.';
  if (j.kind === 'beacon') return 'Set it as your target. The map and the marker in the picture show where it stands.';
  return 'A Trio Cabin holds three, a Study Cabin two. They count when the ship is recovered on Tessel.';
}
const viewFrom = (b: BodyId): number => (b === 'cinder' ? 100_000 : 60_000);

const quiet = (): ShipMeta => ({ log: newLog(), launched: 0, flight: 0, nodes: [] });

/** Put what the job needs into the world. */
export function openJob(w: World, j: Contract): World {
  if (j.kind !== 'rescue' && j.kind !== 'beacon') return w;
  const id = Math.max(1000, w.ids) + 1;
  let v: Vessel;
  if (j.kind === 'rescue') {
    const out = new Set(w.ships.flatMap((x) => (x.parts[0]?.type === 'bolt' ? [x.name] : crewList(x.parts))));
    if (out.has(j.who)) j.who = NAMES.find((n) => !out.has(n)) ?? j.who;
    const b = new Builder(`${j.who}’s pod`, 'pod');
    b.over(b.root, 'port');
    b.under(b.root, 'tankT');
    v = vesselFromDesign(b.d);
    for (const p of v.parts) { p.fuel = 0; if (p.type === 'pod') p.crew = [j.who]; }
    const body = BODIES[j.body];
    const alt = (body.atmo?.top ?? 8000) + 25_000 + rand(j.id + 2.2) * body.radius * 0.35;
    placeInOrbit(v, j.body, alt, rand(j.id + 1.7) * Math.PI * 2, (rand(j.id + 3.1) - 0.5) * 0.12);
    v.at = w.time;
  } else {
    const b = new Builder('Quiet beacon', 'probe');
    v = vesselFromDesign(b.d);
    v.body = j.body;
    const body = BODIES[j.body];
    const d = levelSpot(j.body, j.id);
    const up = norm(toInertial(body, d, w.time));
    const east = norm(cross(v3(0, 1, 0), up));
    v.q = qbasis(east, up, cross(east, up));
    v.pos = scale(up, body.radius + groundAt(body, d).height + 0.45);
    v.vel = surfaceVel(body, v.pos);
    const s = new Sim(v);
    s.time = w.time;
    s.fix(v);
    v.at = w.time;
  }
  v.id = id;
  v.meta = quiet();
  j.ship = id;
  return { ...w, ids: id + v.parts.length + 1, ships: [...w.ships, strip(v)] };
}
/** Flat, dry ground near the equator. */
function levelSpot(id: BodyId, seed: number): V3 {
  const b = BODIES[id];
  for (let i = 0; ; i++) {
    const lon = rand(seed * 7 + i * 1.3) * Math.PI * 2;
    const lat = (rand(seed * 5 + i * 2.1) - 0.5) * 0.7;
    const d = v3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
    const g = groundAt(b, d);
    if (i > 400 || (!g.water && dot(g.normal, d) > 0.998)) return d;
  }
}
/** Give a job up, taking its wreck or beacon out of the world. */
export function dropJob(w: World, j: Contract): World { return j.ship ? { ...w, ships: w.ships.filter((v) => v.id !== j.ship) } : w; }

/** Is the job done by the ship being flown right now? */
export function jobMet(j: Contract, s: Sim): boolean {
  if (!j.taken || s.over || s.launched === null) return false;
  const v = s.ship;
  if (j.kind === 'orbit') {
    if (v.body !== j.body || v.rest || isBolt(v) || v.id === j.ship || s.thrusting()) return false;
    const el = s.orbit().el;
    const R = BODIES[j.body].radius;
    return el.e < 1 && el.rp - R >= j.a && el.ra - R <= j.b;
  }
  if (j.kind === 'beacon') {
    const t = s.fleet.find((x) => x.id === j.ship);
    return !!t && !!v.rest && v.body === j.body && len(sub(v.pos, t.pos)) < 1000;
  }
  return false;
}
/** Is it done now that this ship has been recovered on Tessel? */
export function jobHome(j: Contract, s: Sim): boolean {
  if (!j.taken) return false;
  const aboard = isBolt(s.ship) ? [s.ship.name] : crewList(s.ship.parts);
  if (j.kind === 'rescue') return aboard.includes(j.who);
  if (j.kind === 'tour') return aboard.length >= j.a + 1 && ((s.log.passed[j.body] ?? Infinity) <= viewFrom(j.body) || !!s.log.landed[j.body]);
  return false;
}

const KINDS: JobKind[] = ['rescue', 'orbit', 'beacon', 'tour'];
export function parseContracts(raw: unknown): Contract[] {
  if (!Array.isArray(raw)) return [];
  const n = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  return raw.filter((j): j is Contract => !!j && typeof j === 'object' && KINDS.includes(j.kind) && Object.hasOwn(BODIES, j.body) && n(j.id) && n(j.pay) && n(j.a) && n(j.b) && n(j.ship) && typeof j.who === 'string' && typeof j.taken === 'boolean')
    .map((j) => ({ id: j.id, kind: j.kind, body: j.body, taken: j.taken, pay: Math.max(0, j.pay), who: j.who.slice(0, 20), a: j.a, b: j.b, ship: j.ship }));
}
