/** What a rocket's Δv is good for: rough costs of trips from the launch pad, in m/s. */
import { BODIES, MOONS } from './bodies';
import type { BodyId } from './bodies';

/** From the pad to a low orbit round Tessel, air and gravity included. Test flights take 3,200 to 3,500. */
export const TO_ORBIT = 3300;
/** Little corrections on the way. */
const TRIM = 40;

export type Trip = 'pass' | 'land' | 'home';
export interface Goal { body: BodyId; trip: Trip; need: number }

/** Speed at `r` on an orbit between radii `r` and `far`. */
const speedAt = (mu: number, r: number, far: number): number => Math.sqrt(mu * (2 / r - 2 / (r + far)));

function legs(id: BodyId): { out: number; stop: number; down: number; up: number; back: number } {
  const T = BODIES.tessel;
  const b = BODIES[id];
  const low = T.radius + 80_000;
  const far = b.orbitRadius;
  const out = speedAt(T.mu, low, far) - Math.sqrt(T.mu / low);
  const rate = Math.sqrt(T.mu / far);
  const r = b.radius + (b.atmo ? b.atmo.top + 8000 : Math.min(25_000, b.radius * 0.3));
  const circle = Math.sqrt(b.mu / r);
  /** from a low orbit there to a drift speed `v` far away from it, or the other way round */
  const leave = (v: number): number => Math.sqrt(v * v + (2 * b.mu) / r) - circle;
  const stop = leave(rate - speedAt(T.mu, far, low));
  const back = leave(rate - speedAt(T.mu, far, T.radius + 28_000));
  // Hovering and flying round hills cost extra on the way down. Air and a parachute do most of it for nothing.
  const down = b.atmo ? 120 : circle * 1.6;
  const up = circle * (b.atmo ? 1.55 + 0.55 * b.atmo.rho0 : 1.33);
  return { out, stop, down, up, back };
}

/** Every trip and its price, cheapest first. A trip home ends under a parachute on Tessel. */
export const GOALS: Goal[] = MOONS.flatMap(({ id }) => {
  const l = legs(id);
  const pass = TO_ORBIT + l.out + TRIM;
  const land = pass + l.stop + l.down;
  return [{ body: id, trip: 'pass' as const, need: pass }, { body: id, trip: 'land' as const, need: land }, { body: id, trip: 'home' as const, need: land + l.up + l.back + TRIM }];
}).sort((a, b) => a.need - b.need);

export const goal = (body: BodyId, trip: Trip): Goal => GOALS.find((g) => g.body === body && g.trip === trip)!;

/** With less than this much to spare it takes a very tidy flight. */
export const SPARE = 1.08;

/** The most demanding thing this much Δv pays for, in a few words. */
export function goodFor(dv: number): string {
  if (dv < 1) return '';
  if (dv < TO_ORBIT) return 'Not enough for orbit yet';
  const g = GOALS.filter((x) => x.need <= dv).pop();
  if (!g) return dv < TO_ORBIT * SPARE ? 'Just enough for orbit' : 'Enough for orbit';
  const at = BODIES[g.body].name;
  return `${dv < g.need * SPARE ? 'Just enough' : 'Enough'} ${g.trip === 'pass' ? `to fly past ${at}` : g.trip === 'land' ? `to land on ${at}` : `for ${at} and back`}`;
}
