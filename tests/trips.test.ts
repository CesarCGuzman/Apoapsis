import { describe, expect, it } from 'vitest';
import { BODIES, BodyId } from '../src/core/bodies';
import { offers } from '../src/core/planner';
import { Sim, WARPS } from '../src/core/sim';
import { placeInOrbit, shipFrom, simFor, tugDesign } from '../src/core/scenario';
import { norm, scale } from '../src/core/vec';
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

describe('nothing is missed at the fastest warp', () => {
  const wide = (body: BodyId, alt: number, ap: number, angle = 0): Sim => {
    // Round the far end of a long, thin orbit, on the way down.
    const b = BODIES[body];
    const s = simFor(placeInOrbit(shipFrom(tugDesign(), ['halo']), body, alt, angle));
    const r = b.radius + alt;
    s.ship.vel = scale(s.ship.vel, Math.sqrt((2 * (b.radius + ap)) / (r + b.radius + ap)));
    const o = s.orbit();
    const start = o.stateAt(o.nextAp(s.time) + 60);
    s.ship.pos = start.r;
    s.ship.vel = start.v;
    s.log.passed = {};
    return simFor(s.ship);
  };
  const lap = (s: Sim): void => {
    const end = s.time + s.orbit().el.period;
    while (s.time < end) { s.setWarp(WARPS.length - 1); s.tick(0.05); }
  };
  it('the closest point of a pass', () => {
    const s = wide('cinder', 40_000, 1_500_000);
    lap(s);
    expect(s.log.passed.cinder).toBeLessThan(40_100);
    expect(s.log.passed.cinder).toBeGreaterThan(39_900);
  });
  it('the rings of Marl', () => {
    const hit = wide('marl', 250_000, 20_000_000, 1.22); // crosses their plane about 2 radii out
    lap(hit);
    expect(hit.log.did['ring.marl']).toBe(1);
    const miss = wide('marl', 250_000, 20_000_000); // crosses at 2.9 and 4.7 radii, outside them
    lap(miss);
    expect(miss.log.did['ring.marl']).toBeUndefined();
  });  it('changing ships is not a pass through the rings', () => {
    const s = wide('marl', 250_000, 260_000);
    const o = s.orbit();
    const other = shipFrom(tugDesign(), ['halo']);
    const far = o.stateAt(s.time + o.el.period / 2);
    Object.assign(other, { id: 950, body: 'marl', pos: far.r, vel: far.v, rest: null, at: s.time });
    s.fleet.push(other);
    s.tick(0.05);
    expect(s.switchTo(950)).toBeNull();
    for (let i = 0; i < 5; i++) s.tick(0.05);
    expect(s.log.did['ring.marl']).toBeUndefined();
  });
  it('looking at the world does not hold falling pieces in the air', () => {
    const s = simFor(placeInOrbit(shipFrom(tugDesign(), ['halo']), 'cinder', 20_000));
    const pod = shipFrom(tugDesign());
    const u = norm(s.ship.pos);
    const ground = 20_000 - s.groundHeight();
    Object.assign(pod, { id: 951, body: 'cinder', pos: scale(u, BODIES.cinder.radius + ground + 30), vel: s.ship.vel, debris: true, meta: { log: s.log, launched: 0, flight: 1, nodes: [] } });
    s.debris.push(pod);
    expect(s.world().ships.some((v) => v.id === 951)).toBe(true);
    expect(pod.rest).toBeNull();
    expect(pod.debris).toBe(true);
  });
});
