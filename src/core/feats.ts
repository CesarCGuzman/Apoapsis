/** Badges and records: the things players tell their friends about. */
import { BODIES, BodyId, MOONS, SITE_DIR, SUN_DIR, toFixed } from './bodies';
import type { Career } from './career';
import { CHALLENGES } from './challenge';
import { NAMES, crewList, isBolt, isFlag } from './crew';
import { designCost } from './design';
import { ODDS } from './odd';
import { DRILLS, DrillBook } from './practice';
import { RANKS } from './roster';
import { NOTES } from './science';
import { roomIn } from './ground';
import type { Sim } from './sim';
import { dot, len, norm, sub } from './vec';

export interface Tally {
  badges: string[];
  launches: number;
  home: number;
  lost: number;
  docked: number;
  /** challenges won with a gold medal */
  golds: number;
  /** most oddities found in one mode */
  odds: number;
  /** most flights of the day in a row */
  run: number;
  /** Bolts that have flown, and the highest rank any of them has */
  hands: number;
  rank: number;
  /** seconds spent flying, on the player's own clock */
  flown: number;
  far: number;
  fast: number;
  push: number;
  /** moons landed on, and moons with a flag, over every flight */
  landed: BodyId[];
  flags: BodyId[];
}
export const newTally = (): Tally => ({ badges: [], launches: 0, home: 0, lost: 0, docked: 0, golds: 0, odds: 0, run: 0, hands: 0, rank: 0, flown: 0, far: 0, fast: 0, push: 0, landed: [], flags: [] });

export interface Badge {
  id: string;
  name: string;
  /** what it takes, shown before and after */
  how: string;
  /** earned by the flight under way */
  now?(s: Sim, t: Tally): boolean;
  /** earned by everything so far */
  all?(t: Tally, c: Career, book: DrillBook, notes: number): boolean;
}

export const CHEAP = 3500;
const did = (s: Sim, k: string): number => s.log.did[k] ?? 0;
const total = (s: Sim, k: string): number => MOONS.reduce((n, m) => n + did(s, `${k}.${m.id}`), 0);
const up = (s: Sim): number => norm(s.ship.pos).x * SUN_DIR.x + norm(s.ship.pos).y * SUN_DIR.y + norm(s.ship.pos).z * SUN_DIR.z;
/** The rocket on the pad at launch, still in the player's hands and not joined to anything. */
const own = (s: Sim): boolean => s.design !== null && s.design.name === s.ship.name && !isBolt(s.ship) && !did(s, 'dock');
const circling = (s: Sim): boolean => s.log.orbited && s.body.id === 'tessel' && !s.ship.rest;

export const BADGES: Badge[] = [
  { id: 'first', name: 'It moved!', how: 'Launch something.', all: (t) => t.launches > 0 },
  { id: 'boom', name: 'Learning experience', how: 'Lose a whole ship.', all: (t) => t.lost > 0 },
  { id: 'dunk', name: 'Unplanned bath', how: 'Splash down in one piece.', now: (s) => did(s, 'sea.tessel') + did(s, 'sea.fen') > 0 && !s.over },
  { id: 'round', name: 'Round tripper', how: 'Go to orbit and come home.', now: (s) => s.log.home },
  { id: 'hands', name: 'No autopilot, thanks', how: 'Reach orbit without the autopilot touching anything.', now: (s) => circling(s) && own(s) && !did(s, 'auto') },
  { id: 'cheap', name: 'Loose change', how: `Reach orbit with a rocket that costs under ${CHEAP.toLocaleString('en-US')} cogs.`, now: (s) => circling(s) && own(s) && designCost(s.design!) < CHEAP },
  { id: 'whole', name: 'Leave nothing behind', how: 'Reach orbit without dropping or breaking a single part.', now: (s) => circling(s) && own(s) && s.ship.parts.length === s.design!.parts.length },
  { id: 'empty', name: 'Nobody at the wheel', how: 'Reach orbit with no Bolts aboard.', now: (s) => circling(s) && own(s) && !crewList(s.ship.parts).length },
  { id: 'crowd', name: 'Bring your friends', how: 'Fly six Bolts in space in one ship.', now: (s) => s.altitude > 60_000 && crewList(s.ship.parts).length >= 6 },
  { id: 'push', name: 'Flat as a pancake', how: 'Live through a push of 9 g.', now: (s) => s.log.maxG >= 9 && !s.over && !isBolt(s.ship) && crewList(s.ship.parts).length > 0 },
  { id: 'photo', name: 'Wish you were here', how: 'Take a picture on or above a moon.', now: (s) => total(s, 'photo') > 0 },
  { id: 'far', name: 'Postcard distance', how: 'Get 12,000 km away from Tessel.', now: (s) => s.log.maxAlt >= 12e6 },
  { id: 'night', name: 'Mind the step', how: 'Land on a moon at night.', now: (s) => s.body.id !== 'tessel' && !!s.ship.rest && !isBolt(s.ship) && !isFlag(s.ship) && !!s.log.landed[s.body.id] && up(s) < -0.15 },
  { id: 'step', name: 'Doorstep delivery', how: 'Come home from orbit to within 3 km of the launch pad.', now: (s) => s.log.home && s.body.id === 'tessel' && !!s.ship.rest && !isBolt(s.ship) && dot(norm(toFixed(BODIES.tessel, s.ship.pos, s.time)), SITE_DIR) > Math.cos(3000 / BODIES.tessel.radius) },
  { id: 'drive', name: 'Sunday drive', how: 'Drive 2 km on a moon in one trip.', now: (s) => total(s, 'drive') >= 2000 },
  { id: 'camp', name: 'Neighbours', how: 'Stand two ships side by side on a moon.', now: (s) => MOONS.some((m) => did(s, `near.${m.id}`) > 0) },
  { id: 'busy', name: 'Rush hour', how: 'Have five ships of your own out there at once.', now: (s) => s.fleet.filter((v) => !isBolt(v) && !isFlag(v)).length >= 4 && !isBolt(s.ship) },
  { id: 'lonely', name: 'Wait for me', how: 'Float half a kilometre from the nearest ship in nothing but a jetpack.', now: (s) => isBolt(s.ship) && !s.ship.rest && s.altitude > 60_000 && s.fleet.every((v) => isFlag(v) || v.body !== s.ship.body || len(sub(v.pos, s.ship.pos)) > 500) },
  { id: 'solo', name: 'I am the satellite', how: 'Jump off a moon and go into orbit with nothing but a jetpack.', now: (s) => total(s, 'solo') > 0 },
  { id: 'ring', name: 'Ring bearer', how: 'Fly through Marl’s rings.', now: (s) => did(s, 'ring.marl') > 0 },
  { id: 'three', name: 'Moon collector', how: 'Land on every world there is.', all: (t) => MOONS.every((m) => t.landed.includes(m.id)) },
  { id: 'flags', name: 'Interior decorator', how: 'Plant a flag on every world but Tessel.', all: (t) => MOONS.every((m) => t.flags.includes(m.id)) },
  { id: 'pilot', name: 'Practice makes perfect', how: 'Finish every practice flight.', all: (_t, _c, b) => DRILLS.every((d) => b[d.id]) },
  { id: 'notes', name: 'Bookworm', how: `Fill half the logbook: ${Math.ceil(NOTES.length / 2)} field notes in one mode.`, all: (_t, _c, _b, n) => n >= NOTES.length / 2 },
  { id: 'gold', name: 'Teacher’s pet', how: 'Win a gold medal in a challenge.', all: (t) => t.golds > 0 },
  { id: 'golds', name: 'Trophy cabinet', how: 'Win gold in every challenge.', all: (t) => t.golds >= CHALLENGES.length },
  { id: 'habit', name: 'Creature of habit', how: 'Fly the flight of the day seven days in a row.', all: (t) => t.run >= 7 },
  { id: 'odd', name: 'That should not be here', how: 'Find an oddity.', all: (t) => t.odds > 0 },
  { id: 'odds', name: 'Nobody will believe us', how: 'Find every oddity on all six worlds, in one mode.', all: (t) => t.odds >= ODDS.length },
  { id: 'soup', name: 'Compliments to the chef', how: 'Fill every tank on another world with a Stone Soup Pot.', now: (s) => s.body.id !== 'tessel' && !!s.ship.rest && did(s, `soup.${s.body.id}`) > 0 && roomIn(s.ship) < 0.5 },
  { id: 'everybody', name: 'Everybody gets a turn', how: `Take each of the ${NAMES.length} Bolts on a flight.`, all: (t) => t.hands >= NAMES.length },
  { id: 'torque', name: 'Torque of the town', how: `Fly one Bolt often and far enough to be “${RANKS.at(-1)!.name}”.`, all: (t) => t.rank >= RANKS.length - 1 },
  { id: 'jobs', name: 'Regular customer', how: 'Finish five odd jobs.', all: (_t, c) => c.jobsDone >= 5 },
];

/** Keep the records up to date and return the badges just earned. */
export function look(t: Tally, s: Sim | null, c: Career, book: DrillBook, notes: number): Badge[] {
  if (s && s.launched !== null) {
    const L = s.log;
    t.far = Math.max(t.far, L.maxAlt);
    t.fast = Math.max(t.fast, L.maxSpeed);
    t.push = Math.max(t.push, L.maxG);
    for (const m of MOONS) {
      if (L.landed[m.id] && !t.landed.includes(m.id)) t.landed.push(m.id);
      if (did(s, `flag.${m.id}`) && !t.flags.includes(m.id)) t.flags.push(m.id);
    }
  }
  const fresh = BADGES.filter((b) => !t.badges.includes(b.id) && ((s && s.launched !== null && b.now?.(s, t)) || b.all?.(t, c, book, notes)));
  t.badges.push(...fresh.map((b) => b.id));
  return fresh;
}

export function parseTally(raw: unknown): Tally {
  const t = newTally();
  if (!raw || typeof raw !== 'object') return t;
  const r = raw as Record<string, unknown>;
  for (const k of ['launches', 'home', 'lost', 'docked', 'golds', 'odds', 'run', 'hands', 'rank', 'flown', 'far', 'fast', 'push'] as const) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) t[k] = v;
  }
  const only = <T extends string>(v: unknown, all: T[]): T[] => (Array.isArray(v) ? all.filter((x) => v.includes(x)) : []);
  t.badges = only(r.badges, BADGES.map((b) => b.id));
  t.landed = only(r.landed, MOONS.map((m) => m.id));
  t.flags = only(r.flags, MOONS.map((m) => m.id));
  return t;
}
