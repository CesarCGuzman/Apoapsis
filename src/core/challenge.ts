/** Building challenges: the same goal every time, with the best result kept and three medals to go for. */
import { BODIES, SITE_DIR, toFixed } from './bodies';
import { crewList, isBolt } from './crew';
import { designCost } from './design';
import type { Sim } from './sim';
import { dot, norm } from './vec';
import { vesselFromDesign } from './vessel';

export type Unit = 'cogs' | 'mass' | 'parts' | 'time' | 'dist';
export interface Challenge {
  id: string;
  name: string;
  how: string;
  unit: Unit;
  /** gold, silver, bronze */
  medals: [number, number, number];
  /** the biggest number wins */
  more?: boolean;
  /** the result so far, or null while the goal is not met */
  score(s: Sim): number | null;
}
export interface Best { score: number; ship: string }
export type ChallengeBook = Record<string, Best>;

/** The rocket that left the pad, still in the player's hands and not joined to anything. */
const own = (s: Sim): boolean => s.design !== null && s.launched !== null && s.design.name === s.ship.name && !isBolt(s.ship) && !s.log.did.dock;
const circling = (s: Sim): boolean => s.log.orbited && s.body.id === 'tessel' && !s.ship.rest;
const crewed = (s: Sim): boolean => crewList(s.ship.parts).length > 0;
const cost = (s: Sim): number => designCost(s.design!);
const weighed = new WeakMap<object, number>();
const launchMass = (s: Sim): number => {
  const d = s.design!;
  if (!weighed.has(d)) weighed.set(d, vesselFromDesign(d).mass);
  return weighed.get(d)!;
};
const clock = (s: Sim): number => s.time - s.launched!;

const km = 1000;
export const CHALLENGES: Challenge[] = [
  { id: 'thrift', name: 'Penny pincher', how: 'Reach orbit around Tessel with the cheapest rocket you can.', unit: 'cogs', medals: [2900, 3500, 5000], score: (s) => (circling(s) ? cost(s) : null) },
  { id: 'light', name: 'Skin and bones', how: 'Reach orbit with the lightest rocket on the pad.', unit: 'mass', medals: [6000, 7500, 10_500], score: (s) => (circling(s) ? launchMass(s) : null) },
  { id: 'few', name: 'Some assembly required', how: 'Reach orbit with as few parts as possible.', unit: 'parts', medals: [4, 7, 12], score: (s) => (circling(s) ? s.design!.parts.length : null) },
  { id: 'quick', name: 'Express delivery', how: 'Go from the pad to orbit in the shortest time.', unit: 'time', medals: [220, 260, 400], score: (s) => (circling(s) ? clock(s) : null) },
  { id: 'heavy', name: 'Heavy lifting', how: 'Put the heaviest ship you can into orbit in one launch, with nothing cooked on the way.', unit: 'mass', more: true, medals: [30 * km, 15 * km, 6 * km], score: (s) => (circling(s) && !Object.keys(s.log.did).some((k) => k.startsWith('soup.')) ? s.ship.mass : null) },
  { id: 'throw', name: 'Good arm', how: 'Throw something 1,000 km above Tessel with the cheapest rocket.', unit: 'cogs', medals: [2400, 3000, 5000], score: (s) => (s.log.maxAlt >= 1e6 ? cost(s) : null) },
  { id: 'trip', name: 'Day return', how: 'Take a Bolt to orbit and bring them home, on the smallest budget.', unit: 'cogs', medals: [4000, 4800, 7000], score: (s) => (s.log.home && crewed(s) ? cost(s) : null) },
  { id: 'step', name: 'Right on the doorstep', how: 'Come home from orbit and land as close to the launch pad as you can.', unit: 'dist', medals: [km, 5 * km, 20 * km], score: (s) => (s.log.home && s.body.id === 'tessel' && s.ship.rest ? Math.acos(Math.min(1, dot(norm(toFixed(BODIES.tessel, s.ship.pos, s.time)), SITE_DIR))) * BODIES.tessel.radius : null) },
  { id: 'moon', name: 'Moon on a shoestring', how: 'Land on any moon with the cheapest rocket. Bolts are optional.', unit: 'cogs', medals: [7000, 9000, 18_500], score: (s) => (s.ship.rest && s.body.id !== 'tessel' && s.log.landed[s.body.id] ? cost(s) : null) },
  { id: 'cinder', name: 'Budget expedition', how: 'Land a Bolt on Cinder and bring them home, on the smallest budget.', unit: 'cogs', medals: [14_000, 16_000, 20_000], score: (s) => (s.log.homeFromCinder && crewed(s) ? cost(s) : null) },
];

const of = (id: string): Challenge | undefined => CHALLENGES.find((c) => c.id === id);
export const beats = (c: Challenge, a: number, b: number): boolean => (c.more ? a > b : a < b);
/** 3 gold, 2 silver, 1 bronze, 0 none */
export const medal = (c: Challenge, score: number | undefined): number => (score === undefined ? 0 : 3 - (c.medals.findIndex((m) => !beats(c, m, score)) + 4) % 4);
export const goldCount = (b: ChallengeBook): number => CHALLENGES.filter((c) => medal(c, b[c.id]?.score) === 3).length;
export const medalCount = (b: ChallengeBook): number => CHALLENGES.reduce((n, c) => n + medal(c, b[c.id]?.score), 0);

/** Write down any new bests and return them. */
export function judge(book: ChallengeBook, s: Sim): Challenge[] {
  if (!own(s) || s.over) return [];
  return CHALLENGES.filter((c) => {
    const n = c.score(s);
    if (n === null || !Number.isFinite(n) || (book[c.id] && !beats(c, n, book[c.id].score))) return false;
    book[c.id] = { score: n, ship: s.ship.name };
    return true;
  });
}

export function parseChallenges(raw: unknown): ChallengeBook {
  const out: ChallengeBook = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const r = v as Partial<Best> | null;
    if (of(k) && r && typeof r.score === 'number' && Number.isFinite(r.score) && r.score >= 0) out[k] = { score: r.score, ship: typeof r.ship === 'string' ? r.ship.slice(0, 40) : '' };
  }
  return out;
}
