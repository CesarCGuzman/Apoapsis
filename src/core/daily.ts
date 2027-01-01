/** One flight a day, the same for everybody, made up from the date. */
import { BODIES, BodyId } from './bodies';
import { Drill, beacon, capsuleDesign, face, landerDesign, lit, park, roverDesign, stationDesign, sunny } from './practice';
import { levelNear, placeInOrbit, setDown, shipFrom, simFor, tugDesign } from './scenario';
import type { Sim } from './sim';
import { PART } from './parts';
import { Builder } from './stock';
import type { Design } from './design';
import { V3, add, cross, len, norm, scale, sub, v3 } from './vec';
import type { Vessel } from './vessel';

export type DailyKind = 'land' | 'dock' | 'drive' | 'walk' | 'home';
export interface Daily extends Drill {
  day: number;
  kind: DailyKind;
  body: BodyId;
  /** what the second and the third star are for */
  goals: [string, string];
  /** which of the three stars this flight has earned, once it is won */
  stars(s: Sim): [boolean, boolean, boolean];
  /** the figure the second star is about, in words */
  tell(s: Sim): string;
}

export const isDaily = (d: Drill): d is Daily => 'day' in d;
const DAY = 86_400_000;
/** The player's own calendar day, counted from the start of 2026. */
export const dayOf = (d: Date): number => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / DAY);
export const dayName = (n: number): string => new Date(Date.UTC(2026, 0, 1) + n * DAY).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Numbers between 0 and 1 that are the same on every device. */
function dice(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ten days hold one of each, in an order of their own. */
const MIX: [DailyKind, BodyId][] = [
  ['land', 'cinder'], ['dock', 'tessel'], ['land', 'marl'], ['drive', 'cinder'], ['home', 'tessel'],
  ['land', 'wisp'], ['walk', 'tessel'], ['land', 'fen'], ['drive', 'wisp'], ['land', 'crumb'],
];
const mod = (n: number, m: number): number => ((n % m) + m) % m;
function pick(day: number): [DailyKind, BodyId] {
  const r = dice(Math.floor(day / MIX.length) + 7000);
  const list = [...MIX];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list[mod(day, MIX.length)];
}

const G0 = 9.80665;
/** What the ship could still do in empty space with its lit engine, m/s. */
export function left(v: Vessel): number {
  const e = v.parts.map((p) => PART[p.type].engine).find((q) => q && !q.solid);
  const fuel = v.parts.reduce((n, p) => n + p.fuel, 0);
  return e ? e.ispVac * G0 * Math.log(v.mass / (v.mass - fuel)) : 0;
}
/** Δv a tidy landing takes from a low orbit: m/s to start with, and more for every metre per second of orbit speed. */
const COST: Record<BodyId, number> = { tessel: 0, cinder: 1.5, wisp: 1.65, crumb: 2.1, fen: 0.65, marl: 0.72 };

function cabinLander(name: string): Design {
  const b = new Builder(name, 'cabin');
  b.over(b.root, 'chuteL');
  const t = b.under(b.root, 'tankM1');
  b.under(t, 'griddle');
  b.around(t, 'legL', 4, b.low(t, 'legL', -0.35), Math.PI / 4);
  return b.d;
}
const NAMES = ['Teacup', 'Marmalade', 'Butter Dish', 'Pepper Pot', 'Gravy Boat', 'Egg Timer', 'Rolling Pin', 'Soup Spoon', 'Jam Jar', 'Oven Glove'];

export function daily(day: number): Daily {
  const r = dice(day + 40_000);
  const [kind, body] = pick(day);
  const b = BODIES[body];
  const name = NAMES[Math.floor(r() * NAMES.length)];
  const between = (a: number, z: number): number => a + r() * (z - a);
  // These flights start at zero, and taking over another ship must not start the clock again.
  // Whole seconds, as shown, so that the stars and the figure agree.
  const time = (s: Sim): number => Math.floor(s.time);
  const quick = (limit: number): Pick<Daily, 'stars' | 'tell'> => ({ stars: (s) => [true, time(s) <= limit, !s.log.did.auto], tell: () => '' });
  const base = { day, kind, body, id: `day${day}` };
  const near = (s: Sim, m: number): boolean => s.fleet.some((t) => t.id === s.target && len(sub(t.pos, s.ship.pos)) < m);

  if (kind === 'land') {
    const big = r() < 0.4;
    const alt = Math.round((b.atmo ? b.atmo.top * between(1.25, 1.7) : b.maxTerrain + b.radius * between(0.08, 0.2)) / 1000) * 1000;
    const angle = between(2.2, 3);
    const tilt = between(-0.6, 0.6);
    const speed = Math.sqrt(b.mu / (b.radius + alt));
    const need = COST[body] * speed + (b.atmo ? 90 : 25);
    const spare = between(1.45, 2);
    const v0 = lit(shipFrom(big ? cabinLander(name) : landerDesign(name)), big ? 'griddle' : 'wick');
    const engine = PART[big ? 'griddle' : 'wick'].engine!;
    const ve = engine.ispVac * G0;
    const dry = v0.mass - v0.parts.reduce((n, p) => n + p.fuel, 0);
    const cap = v0.mass - dry;
    const fill = Math.min(1, (dry * (Math.exp((need * spare) / ve) - 1)) / cap);
    const have = ve * Math.log((dry + cap * fill) / dry);
    const keep = Math.max(10, Math.floor((have - need) / 10) * 10);
    const air = !!b.atmo;
    return {
      ...base, name: `Set down on ${b.name}`, brief: `Land ${name} on ${b.name} from ${Math.round(alt / 1000)} km up.`,
      goals: [`Have ${keep} m/s of Δv left in the tanks when you are down`, 'Fly it without the autopilot'],
      tips: [air ? 'Dip into the air and let it do most of the braking. The parachute is still packed.' : 'There is no air to help you. Every bit of speed has to go with the engine.',
        'Braking late and hard costs less than braking early and gently.', 'Legs out, and touch down slowly.'],
      make: () => {
        const v = face(placeInOrbit(lit(shipFrom(big ? cabinLander(name) : landerDesign(name)), big ? 'griddle' : 'wick'), body, alt, angle, tilt), -1);
        for (const p of v.parts) p.fuel *= fill;
        const s = simFor(v);
        s.setHold('retrograde');
        return s;
      },
      won: (s) => s.ship.body === body && !!s.ship.rest,
      stars: (s) => [true, left(s.ship) >= keep, !s.log.did.auto],
      tell: (s) => `${Math.floor(left(s.ship))} m/s left`,
    };
  }
  if (kind === 'dock') {
    const gap = Math.round(between(150, 600) / 10) * 10;
    const alt = Math.round(between(90, 200)) * 1000;
    const turn = between(0, Math.PI * 2);
    const limit = Math.round((90 + gap * 0.45) / 10) * 10;
    return {
      ...base, name: 'Special delivery', brief: `Dock ${name} with the station ${gap} metres away.`,
      goals: [`Be docked within ${mins(limit)}`, 'Fly it without the autopilot'],
      tips: ['Lantern Station is your target. It has four ports and any of them will do.', 'Push toward it, drift, and start slowing down in good time.', 'Come in below 0.5 m/s for the last few metres.'],
      make: () => {
        const v = face(placeInOrbit(shipFrom(tugDesign(name), ['halo']), 'tessel', alt, 2.3));
        const s = simFor(v);
        const st = face(placeInOrbit(shipFrom(stationDesign()), 'tessel', alt, 2.3), -1);
        const up = norm(v.pos);
        const side = norm(cross(v.vel, up));
        const way = norm(add(add(scale(norm(v.vel), Math.cos(turn)), scale(side, Math.sin(turn))), scale(up, 0.25 * Math.sin(turn * 2))));
        st.pos = add(st.pos, scale(way, gap));
        st.vel = { ...v.vel };
        park(s, st);
        s.target = st.id;
        s.speedFrame = 'target';
        return s;
      },
      won: (s) => (s.log.did.dock ?? 0) > 0, ...quick(limit), tell: (s) => mins(time(s)),
    };
  }
  if (kind === 'drive') {
    const far = between(500, 1500);
    const turn = between(0, Math.PI * 2);
    const at = between(3.4, 4);
    const lat = between(-0.3, 0.3);
    const metres = Math.round(far / 100) * 100;
    const slow = body === 'wisp' ? 0.17 : 0.13;
    const [fair, fast] = [slow * 1.5, slow].map((k) => Math.round((20 + far * k) / 5) * 5);
    return {
      ...base, name: 'Beacon run', brief: `Drive to the beacon ${metres.toLocaleString('en-US')} metres away on ${b.name}.`,
      goals: [`Get there within ${mins(fair)}`, `Get there within ${mins(fast)}`],
      tips: ['The pink marker shows where the beacon stands.', 'Go straight for it, but look where the ground drops away: wheels only grip while they touch it.', 'You need not stop. Passing within 30 metres is enough.'],
      make: () => {
        const from = levelNear(body, sunny(at, lat, body));
        const s = simFor(setDown(shipFrom(roverDesign(name)), body, from));
        s.log.landed[body] = true;
        const e = norm(cross(v3(0, 1, 0), from));
        const n = cross(from, e);
        let to: V3 = from;
        let mark = beacon('Lost beacon');
        for (let k = 0; k < 40; k++) {
          const a = turn + k * 0.7;
          to = levelNear(body, norm(add(from, scale(add(scale(e, Math.cos(a)), scale(n, Math.sin(a))), far / b.radius))));
          mark = setDown(mark, body, to);
          if (Math.abs(len(sub(mark.pos, s.ship.pos)) - far) < 60) break;
        }
        park(s, mark);
        s.target = mark.id;
        return s;
      },
      won: (s) => near(s, 30), stars: (s) => [true, time(s) <= fair, time(s) <= fast], tell: (s) => mins(time(s)),
    };
  }
  if (kind === 'walk') {
    const gap = Math.round(between(60, 220) / 10) * 10;
    const turn = between(0, Math.PI * 2);
    const [fair, fast] = [0.55, 0.38].map((k) => Math.round((25 + gap * k) / 5) * 5);
    return {
      ...base, name: 'Out of fuel', brief: `${name} has run dry. Cross ${gap} metres of space on foot to the station.`,
      goals: [`Be aboard within ${mins(fair)}`, `Be aboard within ${mins(fast)}`],
      tips: ['Press “Step outside”, then push toward the pink marker.', 'Push once, drift, and turn your push round at about half way.', 'The button to climb in appears when you are close and slow.'],
      make: () => {
        const v = face(placeInOrbit(shipFrom(tugDesign(name)), 'tessel', 120_000, 2.3));
        for (const p of v.parts) p.fuel = 0;
        const s = simFor(v);
        const st = face(placeInOrbit(shipFrom(stationDesign()), 'tessel', 120_000, 2.3), -1);
        for (const p of st.parts) if (p.type === 'cabin') p.crew = ['Mabel'];
        const up = norm(v.pos);
        const side = norm(cross(v.vel, up));
        st.pos = add(st.pos, scale(norm(add(add(scale(norm(v.vel), Math.cos(turn)), scale(side, Math.sin(turn))), scale(up, 0.2))), gap));
        st.vel = { ...v.vel };
        park(s, st);
        s.target = st.id;
        return s;
      },
      won: (s) => (s.log.did.board ?? 0) > 0 && s.ship.parts.some((p) => p.type === 'cabin'),
      stars: (s) => [true, time(s) <= fair, time(s) <= fast], tell: (s) => mins(time(s)),
    };
  }
  const alt = Math.round(between(80, 260)) * 1000;
  const angle = between(-0.6, 0.4);
  const tilt = between(-0.9, 0.9);
  const most = 6;
  return {
    ...base, name: 'Homeward bound', brief: `Bring ${name} down from ${Math.round(alt / 1000)} km and land on Tessel in one piece.`,
    goals: [`Never let the push go above ${most} g`, 'Fly it without the autopilot'],
    tips: ['Burn retrograde until the lowest point of your path is inside the air, then drop the engine.', 'A shallow way in is gentle on the crew but takes longer. Too shallow and you skip out again.', 'Heat shield first, parachute below 5 km.'],
    make: () => { const d = capsuleDesign(); d.name = name; return simFor(face(placeInOrbit(lit(shipFrom(d), 'halo'), 'tessel', alt, angle, tilt))); },
    won: (s) => s.ship.body === 'tessel' && !!s.ship.rest,
    stars: (s) => [true, s.log.maxG <= most, !s.log.did.auto], tell: (s) => `${s.log.maxG.toFixed(1)} g at the most`,
  };
}
export const mins = (t: number): string => `${Math.floor(Math.floor(t) / 60)}:${String(Math.floor(t) % 60).padStart(2, '0')}`;

// ---- what the player has done

export interface DailyBook {
  /** stars by day */
  days: Record<number, number>;
  /** days in a row on which that day's flight was flown, the last of them, and the longest run */
  run: number;
  last: number;
  best: number;
}
export function parseDaily(raw: unknown): DailyBook {
  const out: DailyBook = { days: {}, run: 0, last: -1e6, best: 0 };
  if (!raw || typeof raw !== 'object') return out;
  const o = raw as Partial<Record<keyof DailyBook, unknown>>;
  const whole = (x: unknown): x is number => Number.isInteger(x);
  if (o.days && typeof o.days === 'object') for (const [k, n] of Object.entries(o.days)) if (/^-?\d+$/.test(k) && whole(n) && n >= 1 && n <= 3) out.days[Number(k)] = n;
  if (whole(o.last) && whole(o.run) && o.run > 0) { out.last = o.last; out.run = o.run; }
  out.best = Math.max(out.run, whole(o.best) ? o.best : 0);
  return out;
}
/** How long the current run is today: a day missed ends it. Travelling west can put the last flight in tomorrow. */
export const streak = (b: DailyBook, today: number): number => (Math.abs(b.last - today) <= 1 ? b.run : 0);
export const starCount = (b: DailyBook): number => Object.values(b.days).reduce((a, n) => a + n, 0);
/** Write a result down; `today` is the day on which the flight was begun. True when it is that day's best. */
export function noteDaily(b: DailyBook, day: number, stars: number, today: number): boolean {
  const better = stars > (b.days[day] ?? 0);
  if (better) b.days[day] = stars;
  if (day === today && b.last !== today && b.last !== today + 1) {
    b.run = streak(b, today) + 1;
    b.last = today;
    b.best = Math.max(b.best, b.run);
  }
  return better;
}
/** Days that can still be flown, today first. */
export const OPEN_DAYS = 7;
