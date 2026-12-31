import { describe, expect, test } from 'vitest';
import { bestPorts } from '../src/core/auto';
import { BODIES } from '../src/core/bodies';
import { circularState } from '../src/core/orbit';
import { DT, Sim, newWorld } from '../src/core/sim';
import { Builder } from '../src/core/stock';
import { add, dist, len, qaxis, qmul, sub, v3 } from '../src/core/vec';
import { Vessel, dockLinks, totalFuel, vesselFromDesign } from '../src/core/vessel';

function tug(name = 'Tug'): Vessel {
  const b = new Builder(name, 'pod');
  b.over(b.root, 'port');
  const t = b.under(b.root, 'tankS2');
  b.under(t, 'halo');
  b.around(t, 'rcs', 4, 0.3);
  const v = vesselFromDesign(b.d);
  v.stages = [];
  for (const p of v.parts) if (p.type === 'halo') p.lit = true;
  return v;
}
function station(): Vessel {
  const b = new Builder('Porch', 'probe');
  b.over(b.root, 'port');
  const t = b.under(b.root, 'tankS3');
  b.under(t, 'port');
  b.around(t, 'portR', 2, 0);
  return vesselFromDesign(b.d);
}
/** Two ships on the same circular orbit, `gap` metres apart. */
function pair(gap: { x: number; y: number; z: number }, a = tug(), b = station()): Sim {
  const s = new Sim(a);
  s.launched = 0;
  const c = circularState(BODIES.tessel.mu, 600_000);
  Object.assign(a, { body: 'tessel', pos: c.r, vel: c.v });
  a.id = s.nextId();
  b.id = s.nextId();
  const o = add(c.r, gap);
  const k = Math.sqrt(BODIES.tessel.mu / len(o)) / len(o);
  Object.assign(b, { body: 'tessel', pos: o, vel: v3(o.z * k, 0, -o.x * k), at: 0 });
  s.fleet = [b];
  s.target = b.id;
  return s;
}
const fly = (s: Sim, sec: number, stop: () => boolean): string[] => {
  const says: string[] = [];
  for (let i = 0; i < sec / DT && !stop(); i++) {
    s.tick(DT);
    for (const e of s.events) if (e.kind === 'note') says.push(e.text);
    s.events.length = 0;
  }
  return says;
};

describe('several ships', () => {
  test('approach, dock, share fuel, and let go again', () => {
    const s = pair(v3(300, 120, -2500));
    const m0 = s.ship.mass + s.fleet[0].mass;
    expect(s.startAuto('approach')).toBeNull();
    fly(s, 900, () => !s.auto);
    const t = s.fleet[0];
    expect(dist(s.ship.pos, t.pos)).toBeLessThan(120);
    expect(len(sub(s.ship.vel, t.vel))).toBeLessThan(0.6);
    expect(s.startAuto('dock')).toBeNull();
    fly(s, 900, () => s.fleet.length === 0);
    expect(s.fleet).toHaveLength(0);
    expect(s.log.did.dock).toBe(1);
    expect(s.ship.mass).toBeLessThan(m0);
    expect(s.ship.mass).toBeGreaterThan(m0 - 600);
    // One hull now: the engine drinks from the station's tank as well.
    const halo = s.ship.parts.find((p) => p.type === 'halo')!;
    expect(s.ship.fuelGroups.get(halo.id)!.length).toBe(2);
    const r0 = s.orbit().el;
    fly(s, 60, () => false);
    expect(Math.abs(s.orbit().el.a - r0.a)).toBeLessThan(1);
    // A save in between must not hurt.
    const c = Sim.restore(JSON.parse(JSON.stringify(s.snapshot())));
    const links = dockLinks(c.ship);
    expect(links).toHaveLength(1);
    const other = c.undock(links[0].child)!;
    expect(other.name).toBe('Porch');
    expect(c.ship.name).toBe('Tug');
    expect(c.ship.parts.some((p) => p.fq)).toBe(false);
    expect(c.ship.parts.map((p) => p.type).sort()).toEqual(tug().parts.map((p) => p.type).sort());
    fly(c, 60, () => false);
    expect(c.fleet).toHaveLength(1);
    expect(dist(c.ship.pos, c.fleet[0].pos)).toBeGreaterThan(12);
    expect(c.switchTo(other.id)).toBeNull();
    expect(c.ship.name).toBe('Porch');
  });

  test('docks with a ship that lies askew, starting from its far side', () => {
    const b = station();
    b.q = qmul(qaxis(v3(0.3, 0.8, 0.52), 2.1), b.q);
    const s = pair(v3(-14, 30, 9), tug(), b);
    expect(bestPorts(s, b)).not.toBeNull();
    expect(s.startAuto('dock')).toBeNull();
    fly(s, 1200, () => s.fleet.length === 0);
    expect(s.fleet).toHaveLength(0);
    // Everything still hangs together the right way round.
    expect(s.ship.parts.filter((p) => p.parent === null)).toHaveLength(1);
    expect(totalFuel(s.ship)).toBeGreaterThan(3500);
  });

  test('a gentle bump pushes both ships and a hard one breaks things', () => {
    const s = pair(v3(0, 0, -30));
    const n = s.ship.parts.length;
    s.ship.vel = add(s.ship.vel, v3(0, 0, -1.2));
    fly(s, 60, () => false);
    expect(s.ship.parts).toHaveLength(n);
    const h = pair(v3(0, 0, -60));
    h.ship.vel = add(h.ship.vel, v3(0, 0, -40));
    fly(h, 6, () => false);
    expect(h.ship.parts.length).toBeLessThan(n);
  });

  test('parked ships keep their orbits between launches, and the clock moves on', () => {
    const s = pair(v3(0, 0, -5000));
    s.time = 0;
    fly(s, 5, () => false);
    const w = s.world();
    expect(w.ships).toHaveLength(2);
    const b = new Builder('Next', 'pod');
    b.under(b.root, 'tankS1');
    const n = Sim.launch(b.d, JSON.parse(JSON.stringify(w)));
    expect(n.time).toBe(21_600);
    expect(n.fleet).toHaveLength(2);
    for (const v of n.fleet) expect(Math.abs(len(v.pos) - 600_000)).toBeLessThan(3000);
    const back = Sim.board(n.world(false), n.fleet[1].id)!;
    expect(back.time).toBe(21_600);
    expect(back.ship.name).toBe('Tug');
    expect(Sim.board(newWorld(), 5)).toBeNull();
  });
});
