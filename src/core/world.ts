/** The ships waiting in space: how to read them back from storage and describe them. */
import { BODIES } from './bodies';
import { Orbit } from './orbit';
import { canSteer, crewOf, isBolt, isFlag, seats as seatsOf } from './crew';
import { PART } from './parts';
import { World, newWorld } from './sim';
import { Vessel, fuelOf } from './vessel';

/** Rebuild the parked ships from storage, leaving out anything damaged. */
export function parseWorld(raw: unknown): World {
  const w = newWorld();
  if (!raw || typeof raw !== 'object') return w;
  const r = raw as Partial<World>;
  if (typeof r.time === 'number' && Number.isFinite(r.time) && r.time >= 0) w.time = r.time;
  if (Number.isInteger(r.ids)) w.ids = Math.max(1000, r.ids!);
  const ok = (v: unknown): boolean => !!v && typeof v === 'object' && ['x', 'y', 'z'].every((k) => Number.isFinite((v as Record<string, number>)[k]));
  if (Array.isArray(r.ships)) w.ships = r.ships.filter((s) => s && Object.hasOwn(BODIES, s.body) && ok(s.pos) && ok(s.vel) && ok(s.w) && ok(s.q) && Array.isArray(s.stages) && Array.isArray(s.parts) && s.parts.length > 0
    && s.parts.every((p) => p && Object.hasOwn(PART, p.type) && ok(p.pos) && Number.isFinite(p.fuel)));
  return w;
}

export interface ShipNote { id: number; name: string; where: string; crew: number; seats: number; fuel: number; cap: number; flyable: boolean; body: string; flag: boolean; bolt: boolean }
type Any = { id: number; name: string; parts: World['ships'][number]['parts']; body: World['ships'][number]['body']; pos: World['ships'][number]['pos']; vel: World['ships'][number]['vel']; rest: World['ships'][number]['rest'] };

const km = (m: number): string => (m < 9.95e5 ? `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km` : `${Math.round(m / 1000).toLocaleString('en-US')} km`);

export function shipNote(v: Any): ShipNote {
  const b = BODIES[v.body];
  let where: string;
  if (v.rest) where = `${v.rest.water ? 'Afloat' : 'Standing'} on ${b.name}`;
  else {
    const el = new Orbit(b.mu, v.pos, v.vel, 0).el;
    if (el.e >= 1 || el.ra > b.soi) where = `Passing ${b.name}`;
    else {
      const lo = km(el.rp - b.radius);
      const hi = km(el.ra - b.radius);
      where = `Around ${b.name}, ${lo === hi ? lo : `${lo} by ${hi}`} up`;
    }
  }
  const seats = v.parts.reduce((n, p) => n + seatsOf(p), 0);
  const crew = v.parts.flatMap(crewOf).length;
  return { id: v.id, name: v.name, where, crew, seats, ...fuelOf(v.parts), flyable: v.parts.some(canSteer), body: b.name, flag: isFlag(v), bolt: isBolt(v as Vessel) };
}

