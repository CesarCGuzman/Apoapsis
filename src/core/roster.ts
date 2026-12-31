/** The Bolts themselves: who they are, what each has done, and how far up the ladder that puts them. */
import { BODY_LIST, BodyId } from './bodies';
import { NAMES, crewList, isBolt } from './crew';
import type { Sim } from './sim';

/** One line about everybody. */
export const ABOUT: Record<string, string> = {
  Nib: 'Writes everything down, then loses the notebook.',
  Tansy: 'Grows moss in a spare helmet. The moss has a name.',
  Rivet: 'Has never once been late, and mentions it.',
  Ozzle: 'Hums during re-entry. Louder when it gets hot.',
  Pim: 'Smallest of the crew, with the biggest lunch box.',
  Clunk: 'Learned to land by reading about it.',
  Marzi: 'Bakes for every flight. Crumbs in every panel.',
  Dot: 'Counts the stars out loud. Has to start over a lot.',
  Fennick: 'Can hear a loose screw from two rooms away.',
  Widget: 'Pressed the red button once. Just the once.',
  Sprocket: 'Repairs things that were working.',
  Hob: 'Always cold. Volunteers for the seat near the engine.',
  Juno: 'Reads the manual for fun, last page first.',
  Tock: 'Knows what time it is on every moon.',
  Biscuit: 'Afraid of heights, but only small ones.',
  Quill: 'Writes postcards to people who are on the same ship.',
  Pepper: 'Says “easy” before every burn.',
  Gasket: 'Keeps the ship tidy by throwing things out of it.',
  Moss: 'Naps through countdowns.',
  Tilly: 'Collects pebbles. The ship gets heavier every trip.',
  Bramble: 'Has argued with every autopilot, and won twice.',
  Zip: 'First out of the door, sometimes before it opens.',
  Olive: 'Believes the giant teapot is out there somewhere.',
  Cotter: 'Holds things together, mostly by hand.',
  Thimble: 'Knits scarves for the whole crew. They are all the same length.',
  Rusty: 'Went for a swim on Fen. Would not do it again.',
  Button: 'Waves at every ship, including the empty ones.',
  Wren: 'Whistles when things go wrong, so everyone knows.',
  Pickle: 'Gets into trouble and out of it at the same speed.',
  Mabel: 'The oldest hand in the hangar. Taught the others to fall.',
};

/** Body and scarf colours, outside on foot and in the picture on the list. */
export const SUITS: [number, number][] = [[0xe0642f, 0x2f8f8a], [0x2f8f8a, 0xe3a72f], [0xe3a72f, 0xc2402b], [0xf3e4c8, 0xe0642f], [0xc2402b, 0xf3e4c8], [0x9c958c, 0xe3a72f]];
export function mix(name: string): number {
  let n = 7;
  for (const ch of name) n = (n * 31 + ch.charCodeAt(0)) % 9973;
  return n;
}
export const suitOf = (name: string): number => mix(name) % SUITS.length;

export interface Service {
  trips: number;
  /** flights that ended with a walk back to the hangar */
  home: number;
  /** ships broken under them. Bolts are hard to break. */
  bumps: number;
  /** times outside */
  walks: number;
  worlds: BodyId[];
}
export type Roster = Record<string, Service>;
const fresh = (): Service => ({ trips: 0, home: 0, bumps: 0, walks: 0, worlds: [] });
export const serviceOf = (r: Roster, name: string): Service => r[name] ?? fresh();

export const RANKS: { at: number; name: string }[] = [{ at: 0, name: 'Still in the box' }, { at: 1, name: 'Finger-tight' }, { at: 6, name: 'Snug' }, { at: 14, name: 'Well torqued' }, { at: 26, name: 'Load-bearing' }, { at: 40, name: 'Holds it all together' }];
/** A trip counts one, coming home two, and every new world four. */
export const points = (s: Service): number => s.trips + s.home * 2 + s.worlds.length * 4;
export const rankOf = (s: Service): number => RANKS.reduce((k, r, i) => (points(s) >= r.at ? i : k), 0);

/** Everybody on the ship, or the one outside. Only the regulars have a record. */
const who = (s: Sim): string[] => [...new Set(isBolt(s.ship) ? [s.ship.name] : crewList(s.ship.parts))].filter((n) => n in ABOUT);
const add = (r: Roster, names: string[], fn: (x: Service) => void): boolean => {
  for (const n of names) fn((r[n] ??= fresh()));
  return names.length > 0;
};
export const wentUp = (r: Roster, s: Sim): boolean => add(r, who(s), (x) => { x.trips++; });
export const cameHome = (r: Roster, s: Sim): boolean => add(r, who(s), (x) => { x.home++; });
export const steppedOut = (r: Roster, name: string): boolean => name in ABOUT && add(r, [name], (x) => { x.walks++; });
export const bumped = (r: Roster, names: string[]): boolean => add(r, names.filter((n) => n in ABOUT), (x) => { x.bumps++; });
/** Standing on another world counts from the first time. True when somebody has a new one. */
export function stoodOn(r: Roster, s: Sim): boolean {
  const b = s.ship.body;
  if (b === 'tessel' || !s.ship.rest || s.launched === null || s.over) return false;
  return add(r, who(s).filter((n) => !r[n]?.worlds.includes(b)), (x) => { x.worlds.push(b); });
}
export const flown = (r: Roster): number => Object.values(r).filter((s) => s.trips > 0).length;
export const topRank = (r: Roster): number => Object.values(r).reduce((k, s) => Math.max(k, rankOf(s)), 0);
/** Everybody, the most experienced first. */
export const inOrder = (r: Roster): string[] => [...NAMES].sort((a, b) => points(serviceOf(r, b)) - points(serviceOf(r, a)));

export function parseRoster(raw: unknown): Roster {
  const out: Roster = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const n of NAMES) {
    const x = (raw as Record<string, unknown>)[n] as Partial<Service> | undefined;
    if (!x || typeof x !== 'object') continue;
    const s = fresh();
    for (const k of ['trips', 'home', 'bumps', 'walks'] as const) if (Number.isInteger(x[k]) && x[k]! >= 0) s[k] = x[k]!;
    if (Array.isArray(x.worlds)) s.worlds = BODY_LIST.map((b) => b.id).filter((b) => b !== 'tessel' && (x.worlds as unknown[]).includes(b));
    out[n] = s;
  }
  return out;
}
