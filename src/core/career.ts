/** Mission mode: objectives, money and part unlocks. Plain data in and out, so it can be tested and saved. */
import { PART, PARTS } from './parts';
import type { FlightLog } from './sim';

export interface Mission {
  id: string;
  name: string;
  brief: string;
  tip: string;
  reward: number;
  unlocks: string[];
  met(l: FlightLog): boolean;
}

export const STARTER = ['pod', 'chute', 'tankS1', 'tankS2', 'ember', 'srbS', 'decS', 'fin', 'nose', 'strut'];

export const MISSIONS: Mission[] = [
  {
    id: 'high', name: 'Above the clouds', brief: 'Reach an altitude of 10 km.', reward: 3000, unlocks: ['tankS3', 'decR', 'truss'],
    tip: 'A pod, a chute, a split ring, a Flask Tank, an Ember Engine and four fins will do it.', met: (l) => l.maxAlt >= 10_000,
  },
  {
    id: 'space', name: 'Out of the blue', brief: 'Leave the atmosphere by passing 60 km.', reward: 5000, unlocks: ['halo', 'finS', 'shieldS', 'wheel', 'chuteR', 'probe'],
    tip: 'Skipping Stone, one of the ready-made rockets, goes straight up past 60 km.', met: (l) => l.space,
  },
  {
    id: 'orbit', name: 'All the way round', brief: 'Reach orbit around Tessel, with the whole path above 60 km.', reward: 8000, unlocks: ['srbL', 'tankMS', 'tankM1', 'decM', 'noseM'],
    tip: 'Going sideways fast matters more than going high. Porch Light has the reach, and the tutorial shows how to fly it.', met: (l) => l.orbited,
  },
  {
    id: 'home', name: 'Home for supper', brief: 'Orbit Tessel, then land back on it in one piece.', reward: 8000, unlocks: ['tankM2', 'kiln', 'corona', 'shieldM'],
    tip: 'Burn retrograde until your periapsis is near 20 km, drop everything below the heat shield, and hold retrograde through the heat.', met: (l) => l.home,
  },
  {
    id: 'flyby', name: 'A wave at Cinder', brief: 'Pass within 500 km of Cinder.', reward: 14_000, unlocks: ['wick', 'leg'],
    tip: 'In low orbit, set Cinder as your target on the map and pull a prograde burn of about 990 m/s around the orbit until the paths meet.', met: (l) => (l.passed.cinder ?? Infinity) <= 500_000 || !!l.landed.cinder,
  },
  {
    id: 'cinder', name: 'Ash on your boots', brief: 'Land softly on Cinder.', reward: 25_000, unlocks: ['cabin'],
    tip: 'Capture into a low orbit first. Kill your sideways speed, then keep the descent under control and touch down below 5 m/s with the legs out.', met: (l) => !!l.landed.cinder,
  },
  {
    id: 'return', name: 'Long way back', brief: 'Land on Cinder, then land back on Tessel.', reward: 30_000, unlocks: [],
    tip: 'Leave Cinder backwards along its orbit so you fall toward Tessel, and aim for a periapsis near 25 km.', met: (l) => l.homeFromCinder,
  },
  {
    id: 'wisp', name: 'Walking on ice', brief: 'Land on Wisp, the far, icy moon.', reward: 40_000, unlocks: [],
    tip: 'Wisp’s pull is so weak that you land at a crawl. Getting there takes a little more than Cinder does.', met: (l) => !!l.landed.wisp,
  },
];

/** The hangar fund tops the player up to this much between flights, so a string of crashes never ends the game. */
const FLOOR = [5000, 6000, 9000, 9000, 20_000, 22_000, 24_000, 24_000, 24_000];
export const floorFunds = (c: Career): number => FLOOR[Math.min(c.done.length, FLOOR.length - 1)];
export const REFUND = 0.8;

export interface Career {
  funds: number;
  done: string[];
  /** number of the latest launch */
  flight: number;
  /** flights already paid out for recovery, so an old quicksave cannot be cashed in twice */
  recovered: number[];
  /** how things stood just before the latest launch, for reverting */
  before: { flight: number; funds: number; done: string[] } | null;
}

export const newCareer = (): Career => ({ funds: FLOOR[0], done: [], flight: 0, recovered: [], before: null });

/** Rebuild a career from storage, ignoring anything that does not make sense. */
export function parseCareer(raw: unknown): Career {
  const c = newCareer();
  if (!raw || typeof raw !== 'object') return c;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
  const ids = (v: unknown): string[] => (Array.isArray(v) ? MISSIONS.filter((m) => v.includes(m.id)).map((m) => m.id) : []);
  c.funds = num(r.funds, c.funds);
  c.done = ids(r.done);
  c.flight = num(r.flight, 0);
  if (Array.isArray(r.recovered)) c.recovered = r.recovered.filter((x): x is number => Number.isInteger(x));
  const b = r.before as Record<string, unknown> | null | undefined;
  if (b && typeof b === 'object') c.before = { flight: num(b.flight, -1), funds: num(b.funds, c.funds), done: ids(b.done) };
  topUp(c);
  return c;
}

export function isUnlocked(c: Career, part: string): boolean {
  return STARTER.includes(part) || MISSIONS.some((m) => c.done.includes(m.id) && m.unlocks.includes(part));
}
export function lockNote(part: string): string {
  const m = MISSIONS.find((x) => x.unlocks.includes(part));
  return m ? `${PART[part].name} unlocks with the mission “${m.name}”` : '';
}
export const nextMission = (c: Career): Mission | null => MISSIONS.find((m) => !c.done.includes(m.id)) ?? null;

/** Pay for a rocket. Returns the flight number. */
export function beginFlight(c: Career, cost: number): number {
  c.flight++;
  c.before = { flight: c.flight, funds: c.funds, done: [...c.done] };
  c.funds -= cost;
  return c.flight;
}
/** One launch can become several ships, and each of them may come home. */
export const homeKey = (flight: number, ship: number): number => (flight ? flight * 1e6 + (ship % 1e6) : 0);
/** Has anything from this launch been paid out already? */
export const cashedIn = (c: Career, flight: number): boolean => c.recovered.some((r) => r === flight || Math.floor(r / 1e6) === flight);

/** Make the latest flight never have happened. False when it is too long ago for that. */
export function undoFlight(c: Career, flight: number): boolean {
  if (c.before?.flight !== flight || cashedIn(c, flight)) return false;
  c.funds = c.before.funds;
  c.done = [...c.before.done];
  c.before = null;
  topUp(c);
  return true;
}
/** Tick off whatever the flight has achieved and pay for it. */
export function settle(c: Career, log: FlightLog): Mission[] {
  const fresh = MISSIONS.filter((m) => !c.done.includes(m.id) && m.met(log));
  for (const m of fresh) { c.done.push(m.id); c.funds += m.reward; }
  return fresh;
}
/** Money back for the parts that came home. */
export function recover(c: Career, key: number, types: string[]): number {
  // Saves from before ships could be parked wrote down the bare flight number.
  if (c.recovered.includes(key) || c.recovered.includes(Math.floor(key / 1e6))) return 0;
  const back = Math.round(types.reduce((s, t) => s + PART[t].cost, 0) * REFUND);
  c.recovered = [...c.recovered.slice(-199), key];
  c.funds += back;
  return back;
}
export function topUp(c: Career): number {
  const add = Math.max(0, floorFunds(c) - c.funds);
  c.funds += add;
  return add;
}
/** Every part is either free from the start or tied to a mission. */
export const orphanParts = (): string[] => PARTS.map((p) => p.id).filter((id) => !STARTER.includes(id) && !MISSIONS.some((m) => m.unlocks.includes(id)));
