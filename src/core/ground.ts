/** Things a ship can do while it stands still: cook propellant out of the ground, and wait for the sun. */
import { BODIES, SUN_DIR, toInertial } from './bodies';
import type { BodyId } from './bodies';
import { isBolt } from './crew';
import { PART } from './parts';
import { WARPS, type Sim } from './sim';
import { add, dot, norm, qrot, sub } from './vec';
import { VPart, Vessel, updateMass } from './vessel';

/** How good the ground of each world is for soup. Ice is best; Fen's sand is half lamp oil. */
export const RICH: Record<BodyId, number> = { tessel: 0.5, cinder: 0.6, wisp: 1.6, crumb: 0.7, fen: 1.3, marl: 0.9 };

export const potsOf = (v: Vessel): VPart[] => v.parts.filter((p) => PART[p.type].brew);
const tanks = (v: Vessel): VPart[] => v.parts.filter((p) => PART[p.type].fuel > 0 && !PART[p.type].engine?.solid);
/** Room left in the tanks, kg. */
export const roomIn = (v: Vessel): number => tanks(v).reduce((n, p) => n + PART[p.type].fuel - p.fuel, 0);
/** Propellant a second, kg, with every pot that is switched on. */
export const brewRate = (v: Vessel): number => potsOf(v).reduce((n, p) => n + (p.off ? 0 : PART[p.type].brew!), 0) * RICH[v.body];

/** Why nothing is cooking, or null when it is. */
export function brewBlock(s: Sim): string | null {
  const v = s.ship;
  if (s.over || s.launched === null || isBolt(v) || !potsOf(v).length) return 'No pot';
  if (!v.rest) return 'The pot works only while the ship stands still';
  if (v.rest.water) return 'The pot needs solid ground';
  if (!brewRate(v)) return 'The pot is off';
  return roomIn(v) < 0.5 ? 'The tanks are full' : null;
}

/** Cook for a while. True at the moment the tanks fill up. */
export function brew(s: Sim, dt: number): boolean {
  if (brewBlock(s)) return false;
  const v = s.ship;
  const room = roomIn(v);
  const made = Math.min(room, brewRate(v) * dt);
  // Every tank fills at the same pace, so the ship stays balanced.
  for (const p of tanks(v)) p.fuel += ((PART[p.type].fuel - p.fuel) / room) * made;
  const was = v.com;
  updateMass(v, false);
  // The hull stays where it stands while the balance point moves inside it.
  v.rest!.pos = add(v.rest!.pos, qrot(v.rest!.q, sub(v.com, was)));
  s.count(`soup.${v.body}`, made);
  return room - made < 0.5;
}

export function setPots(v: Vessel, on: boolean): void {
  for (const p of potsOf(v)) if (on) delete p.off; else p.off = true;
}

/** Sine of the sun's height over the place where the ship stands. */
const sun = (v: Vessel, t: number): number => dot(norm(toInertial(BODIES[v.body], v.rest!.pos, t)), SUN_DIR);
export const isDark = (s: Sim): boolean => !!s.ship.rest && sun(s.ship, s.time) < 0;
/** When the sun next comes up here, or null where it never does. */
export function sunrise(s: Sim): number | null {
  const v = s.ship;
  const spin = Math.abs(BODIES[v.body].spin);
  if (!v.rest || !spin) return null;
  const day = (2 * Math.PI) / spin;
  // A hand's breadth over the horizon, so that there is something to see.
  const HIGH = 0.12;
  let was = sun(v, s.time);
  for (let i = 1; i <= 400; i++) {
    const t = s.time + (i / 400) * day * 1.01;
    const now = sun(v, t);
    if (was < HIGH && now >= HIGH) return t;
    was = now;
  }
  return null;
}

/** The slowest warp that fills the tanks within about ten seconds. */
export function brewWarp(s: Sim): number {
  const secs = roomIn(s.ship) / Math.max(1e-6, brewRate(s.ship));
  const i = WARPS.findIndex((w) => secs / w <= 10);
  return i < 0 ? WARPS.length - 1 : i;
}
