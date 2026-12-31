import { describe, expect, test } from 'vitest';
import { BODIES, BodyId, spinQuat, surfaceVel, toInertial } from '../src/core/bodies';
import { boardable, climbIn, crewList, isBolt, isFlag, plantFlag, stepOut } from '../src/core/crew';
import { placeInOrbit, simFor } from '../src/core/scenario';
import { NOTES, openNotes, logNotes } from '../src/core/science';
import { DT, Sim } from '../src/core/sim';
import { Builder } from '../src/core/stock';
import { groundAt } from '../src/core/terrain';
import { add, cross, dot, len, neg, norm, qbasis, qmul, qrot, scale, sub, v3 } from '../src/core/vec';
import { Vessel, vesselFromDesign } from '../src/core/vessel';

function lander(): Vessel {
  const b = new Builder('Hopper', 'pod');
  const t = b.under(b.root, 'tankS1');
  b.under(t, 'wick');
  b.around(t, 'leg', 4, b.low(t, 'leg', -0.1), Math.PI / 4);
  const v = vesselFromDesign(b.d);
  v.legsDown = true;
  for (const p of v.parts) p.leg = 1;
  return v;
}
function rover(): Vessel {
  const b = new Builder('Skitter', 'pod');
  const t = b.under(b.root, 'tankT');
  b.around(t, 'roller', 4, 0, Math.PI / 4);
  b.around(b.root, 'thermo', 1, 0);
  return vesselFromDesign(b.d);
}
/** Set a ship down on level ground. */
function stand(v: Vessel, body: BodyId, dir = v3(0.3, 0.1, 0.9)): Sim {
  const b = BODIES[body];
  let d = norm(dir);
  for (let i = 0; i < 4000; i++) {
    const g = groundAt(b, d);
    if (!g.water && dot(g.normal, d) > 0.999) break;
    d = norm(add(d, v3(0.0021, 0.0013, -0.0007)));
  }
  const s = new Sim(v);
  s.launched = 0;
  v.body = body;
  const up = norm(toInertial(b, d, 0));
  const east = norm(cross(v3(0, 1, 0), up));
  v.q = qbasis(east, up, cross(east, up));
  v.pos = scale(up, b.radius + groundAt(b, d).height + 4);
  v.pos = add(v.pos, scale(up, -s.groundHeight() + 0.15));
  v.vel = surfaceVel(b, v.pos);
  run(s, 12, () => !!v.rest);
  return s;
}
const run = (s: Sim, sec: number, stop: () => boolean = () => false): void => { for (let i = 0; i < sec / DT && !stop(); i++) s.tick(DT); };

describe('outside', () => {
  test.each(['cinder', 'wisp', 'crumb', 'fen', 'marl', 'tessel'] as BodyId[])('a Bolt walks away on %s, plants a flag and climbs back in', (body) => {
    const s = stand(lander(), body);
    expect(s.ship.rest).toBeTruthy();
    const ship = s.ship.id;
    const who = crewList(s.ship.parts)[0];
    expect(stepOut(s)).toBeNull();
    expect(isBolt(s.ship)).toBe(true);
    expect(s.ship.name).toBe(who);
    run(s, 6, () => !!s.ship.rest);
    expect(s.ship.rest).toBeTruthy();
    expect(boardable(s)?.ship.id).toBe(ship);
    const from = s.fleet[0].pos;
    const away = norm(sub(s.ship.pos, from));
    s.ctl.walk = away;
    run(s, 10);
    s.ctl.walk = v3();
    run(s, 4, () => !!s.ship.rest);
    expect(s.ship.rest).toBeTruthy();
    const far = len(sub(s.ship.pos, s.fleet[0].pos));
    expect(far).toBeGreaterThan(12);
    expect(far).toBeLessThan(45);
    expect(boardable(s)).toBeNull();
    expect(plantFlag(s)).toBeNull();
    expect(s.fleet.some(isFlag)).toBe(true);
    const notes = openNotes(s, new Set());
    expect(notes.map((n) => n.gauge)).toEqual(['scoop']);
    logNotes(s, notes);
    // Hop: up, then safely down again.
    s.ctl.lift = 1;
    run(s, 0.1);
    s.ctl.lift = 0;
    run(s, 0.3);
    expect(s.ship.rest).toBeNull();
    run(s, 30, () => !!s.ship.rest);
    expect(s.over).toBeNull();
    // A save half way through carries on.
    const r = Sim.restore(s.snapshot());
    for (let i = 0; i < 2000 && !boardable(r); i++) { r.ctl.walk = norm(sub(r.fleet[0].pos, r.ship.pos)); r.tick(DT); }
    expect(climbIn(r, ship)).toBeNull();
    expect(crewList(r.ship.parts)).toEqual([who]);
    expect(r.log.did[`flag.${body}`]).toBe(1);
    expect(r.log.did['note.scoop']).toBe(1);
    expect(r.fleet.every(isFlag)).toBe(true);
  });

  test('a Bolt cannot walk through the ship', () => {
    const s = stand(lander(), 'cinder');
    stepOut(s);
    run(s, 4, () => !!s.ship.rest);
    const v = s.fleet[0];
    for (let i = 0; i < 400; i++) { s.ctl.walk = norm(sub(v.pos, s.ship.pos)); s.tick(DT); }
    expect(s.gapTo(v, s.ship.pos)).toBeGreaterThan(0.1);
  });

  test('a spacewalk drifts with the ship, puffs back and climbs in', () => {
    const s = simFor(placeInOrbit(lander(), 'cinder', 40_000, 3.1));
    const id = s.ship.id;
    expect(stepOut(s)).toBeNull();
    s.tick(DT);
    expect(s.fleet[0].id).toBe(id);
    run(s, 20);
    const gap = len(sub(s.ship.pos, s.fleet[0].pos));
    expect(gap).toBeGreaterThan(3);
    expect(gap).toBeLessThan(12);
    for (let i = 0; i < 3000 && !boardable(s); i++) {
      const to = sub(s.fleet[0].pos, s.ship.pos);
      const rel = sub(s.ship.vel, s.fleet[0].vel);
      const w = sub(scale(norm(to), 0.8), rel);
      s.ctl.walk = len(w) > 1 ? norm(w) : w;
      s.tick(DT);
    }
    expect(climbIn(s, id)).toBeNull();
    expect(s.ship.id).toBe(id);
    expect(s.log.did.spacewalk).toBe(1);
  });

  test('an empty pod cannot be flown', () => {
    const s = stand(lander(), 'cinder');
    const id = s.ship.id;
    stepOut(s);
    run(s, 6, () => !!s.ship.rest);
    expect(s.switchTo(id)).toMatch(/Nobody/);
    expect(Sim.board(s.world(), id)).toBeNull();
    expect(Sim.board(s.world(), s.ship.id)?.ship.name).toBe(s.ship.name);
  });

  test.each(['cinder', 'wisp', 'crumb', 'fen', 'marl', 'tessel'] as BodyId[])('a rover drives where it is told on %s and stops upright', (body) => {
    const s = stand(rover(), body);
    expect(s.ship.rest).toBeTruthy();
    const from = s.ship.rest!.pos;
    const up = (): number => dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos));
    const east = norm(cross(v3(0, 1, 0), s.ship.pos));
    let low = 1;
    for (let i = 0; i < 20 / DT; i++) { s.ctl.walk = east; s.tick(DT); low = Math.min(low, up()); }
    const v = len(s.surfaceVelocity());
    expect(v).toBeGreaterThan(body === 'crumb' ? 2.5 : 5);
    s.ctl.walk = v3();
    run(s, 120, () => !!s.ship.rest);
    expect(s.over).toBeNull();
    expect(s.ship.rest).toBeTruthy();
    expect(low).toBeGreaterThan(0.75);
    expect(len(sub(s.ship.rest!.pos, from))).toBeGreaterThan(60);
    expect(openNotes(s, new Set()).map((n) => n.key)).toEqual([`thermo.${body}.ground`]);
  });

  test('a chair on Boulder Wheels goes faster than a pod on Skate Wheels, and its Bolt can hop off and on', () => {
    const b = new Builder('Dust Devil', 'probe');
    const t = b.under(b.root, 'tankT');
    b.over(b.root, 'seat');
    b.around(t, 'boulder', 4, 0, Math.PI / 4);
    const top = (v: Vessel): number => {
      const s = stand(v, 'marl');
      const east = norm(cross(v3(0, 1, 0), s.ship.pos));
      for (let i = 0; i < 25 / DT; i++) { s.ctl.walk = east; s.tick(DT); expect(dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos))).toBeGreaterThan(0.7); }
      return len(s.surfaceVelocity());
    };
    expect(top(vesselFromDesign(b.d))).toBeGreaterThan(top(rover()) * 1.3);
    const s = stand(vesselFromDesign(b.d), 'fen');
    const chair = s.ship;
    expect(stepOut(s)).toBeNull();
    expect(crewList(chair.parts)).toHaveLength(0);
    run(s, 3);
    expect(climbIn(s, chair.id)).toBeNull();
    expect(crewList(s.ship.parts)).toHaveLength(1);
  });

  test('every note has something to say and pays', () => {
    expect(NOTES.length).toBeGreaterThan(50);
    expect(new Set(NOTES.map((n) => n.key)).size).toBe(NOTES.length);
    for (const n of NOTES) { expect(n.text.length).toBeGreaterThan(20); expect(n.pay).toBeGreaterThan(0); }
  });
  void neg; void qmul; void spinQuat;
});
