import { describe, expect, it } from 'vitest';
import { BODIES, BodyId } from '../src/core/bodies';
import { offers } from '../src/core/planner';
import { Sim, WARPS } from '../src/core/sim';
import { starship } from './fly';

/** Press the button with this id on the map, as a player would. */
function press(s: Sim, id: string): string {
  const o = offers(s).find((x) => x.id === id);
  if (!o) return 'no button';
  const r = o.run(s);
  if ('why' in r) return r.why;
  s.nodes = r.nodes;
  return '';
}
/** Let the autopilot fly every planned burn, warping whenever that is allowed. */
function flyIt(s: Sim): void {
  for (let n = 0; s.nodes.length && n < 6; n++) {
    expect(s.startAuto('node')).toBeNull();
    for (let i = 0; i < 4e5 && s.auto; i++) { if (!s.thrusting()) s.setWarp(WARPS.length - 1); s.tick(0.05); }
    expect(s.auto).toBeNull();
  }
}

describe('whole trips with the map buttons', () => {
  for (const id of ['cinder', 'wisp', 'crumb', 'fen', 'marl'] as BodyId[]) it(`goes to ${id} and home`, () => {
    const s = starship(100_000);
    s.target = id;
    const wait = (f: () => boolean, max: number): void => { const t = s.time + max; while (!f() && s.time < t && !s.over) { s.setWarp(WARPS.length - 1); s.tick(0.05); } };
    expect(press(s, 'moon')).toBe('');
    flyIt(s);
    // A long burn is never perfect, so correct it on the way, as the game tells you to.
    for (let k = 0; k < 4 && s.ship.body !== id; k++) {
      if (!press(s, 'moon')) flyIt(s);
      wait(() => s.ship.body === id, k < 2 ? 4000 : 2e6);
    }
    expect(s.ship.body).toBe(id);
    expect(s.orbit().el.rp).toBeGreaterThan(s.body.radius + s.body.maxTerrain);
    expect(press(s, 'circle')).toBe('');
    flyIt(s);
    expect(s.orbit().el.e).toBeLessThan(0.05);
    expect(press(s, 'home')).toBe('');
    flyIt(s);
    wait(() => s.ship.body === 'tessel', 2e6);
    if (!press(s, 'home')) flyIt(s);
    const low = s.orbit().el.rp - BODIES.tessel.radius;
    expect(low).toBeGreaterThan(18_000);
    expect(low).toBeLessThan(45_000);
  }, 60_000);
});
