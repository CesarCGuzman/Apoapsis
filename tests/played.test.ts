/** Things that went wrong when the game was played through, so that they stay right. */
import { describe, expect, test } from 'vitest';
import { autoBlock } from '../src/core/auto';
import { BODIES } from '../src/core/bodies';
import { boardable, floatPlaces, stepOut } from '../src/core/crew';
import { daily } from '../src/core/daily';
import { Design, attach, byId, detach, restage } from '../src/core/design';
import { flightAdvice, hangarAdvice, lessonRocket } from '../src/core/lesson';
import { planCircle, planHome, planMoon } from '../src/core/planner';
import { DRILLS, roverDesign } from '../src/core/practice';
import { levelNear, placeInOrbit, setDown, shipFrom, simFor } from '../src/core/scenario';
import { DT, Sim, newWorld } from '../src/core/sim';
import { liteParts, stageParts } from '../src/core/staging';
import { Builder, STOCK, skitterbug } from '../src/core/stock';
import { predict } from '../src/core/trajectory';
import { add, addS, cross, dot, len, norm, qaxis, qmul, qrot, reject, scale, sub, v3 } from '../src/core/vec';
import { dockLinks, reviveVessel, vesselFromDesign } from '../src/core/vessel';
import { lookAhead } from '../src/core/fall';
import { pieceName } from '../src/core/pieces';
import { PART } from '../src/core/parts';
import { parseWorld } from '../src/core/world';

const make = (id: string): Design => STOCK.find((x) => x.id === id)!.make();
const drill = (id: string): Sim => DRILLS.find((d) => d.id === id)!.make();
const node = (t: number, pro: number): Sim['nodes'][number] => ({ t, pro, nrm: 0, rad: 0, rem: null, total: 0 });
function inOrbit(): Sim {
  const s = simFor(vesselFromDesign(make(STOCK[0].id)));
  placeInOrbit(s.ship, 'tessel', 120_000, 0);
  return s;
}

describe('out in space', () => {
  test('ships stay still when they dock, and part gently', () => {
    const s = drill('dock');
    expect(s.startAuto('dock')).toBeNull();
    for (let i = 0; i < 900 / DT && !s.log.did.dock; i++) s.tick(DT);
    expect(s.log.did.dock).toBe(1);
    expect((len(s.ship.w) * 60) / (2 * Math.PI)).toBeLessThan(1);
    const other = s.undock(dockLinks(s.ship)[0].child)!;
    expect(len(sub(other.vel, s.ship.vel))).toBeLessThan(2);
  });

  test('a drifting Bolt is stopped by a hull', () => {
    for (const hands of [false, true]) {
      const s = drill('step');
      expect(stepOut(s)).toBeNull();
      const [t] = floatPlaces(s);
      s.floating = t.id;
      let near = Infinity;
      for (let i = 0; i < 45 / DT; i++) {
        s.tick(DT);
        near = Math.min(near, s.gapTo(t, s.ship.pos));
        if (hands && near < 11) s.floating = null;
      }
      expect(s.over).toBeFalsy();
      expect(near).toBeLessThan(1.5);
      expect(near).toBeGreaterThan(0);
      if (!hands) expect(boardable(s)?.ship.id).toBe(t.id);
    }
  });

  test('warp stops for the next burn even when an earlier one was missed', () => {
    const s = inOrbit();
    s.nodes = [node(s.time + 300, 20), node(s.time + 3000, 20)];
    const second = s.nodes[1];
    s.time += 420;
    placeInOrbit(s.ship, 'tessel', 120_000, 0);
    s.setWarp(9);
    for (let i = 0; i < 20_000 && (i < 2 || s.warp); i++) s.tick(DT);
    expect(s.nodes).toEqual([second]);
    expect(s.time).toBeGreaterThan(second.t - 60);
    expect(s.time).toBeLessThan(second.t);
    expect(s.events.some((e) => e.kind === 'note' && /missed/.test(e.text))).toBe(true);
  });

  test('a burn whose moment has passed is not started, and one flown by hand is forgotten', () => {
    const s = inOrbit();
    s.nodes = [node(s.time - 500, 20)];
    expect(s.missed(s.nodes[0])).toBe(true);
    expect(autoBlock(s, 'node')).toMatch(/passed/);
    s.tick(DT);
    expect(s.nodes).toHaveLength(1);
    s.nodes = [{ ...node(s.time - 500, 400), rem: { x: 0.8, y: 0, z: 0 }, total: 400 }];
    s.tick(DT);
    expect(s.nodes).toHaveLength(0);
  });

  test('a burn stopped short stays on the plan for a minute after the last push', () => {
    const s = inOrbit();
    s.nodes = [{ ...node(s.time - 500, 400), rem: { x: 60, y: 0, z: 0 }, total: 400, last: s.time - 5 }, node(s.time + 5000, 20)];
    s.tick(DT);
    expect(s.nodes).toHaveLength(2);
    s.time += 120;
    placeInOrbit(s.ship, 'tessel', 120_000, 0);
    s.tick(DT);
    expect(s.nodes).toHaveLength(1);
  });

  test('warp ends before a ship or Bolt would go through another ship', () => {
    const s = drill('step');
    expect(stepOut(s)).toBeNull();
    const [to] = floatPlaces(s);
    const t = s.fleet.find((v) => v.id === to.id)!;
    const way = sub(t.pos, s.ship.pos);
    s.ship.vel = add(t.vel, scale(way, 3 / len(way)));
    s.setWarp(3);
    let near = Infinity;
    for (let i = 0; i < 60 / DT; i++) { s.tick(DT); near = Math.min(near, s.gapTo(t, s.ship.pos)); }
    expect(s.warp).toBe(0);
    expect(near).toBeGreaterThan(0);
  });

  test('the way home from a tilted orbit round a moon really leads home', () => {
    for (const moon of ['cinder', 'fen', 'marl'] as const) for (const tilt of [0, 1.1, 1.55]) {
      const s = inOrbit();
      placeInOrbit(s.ship, moon, 60_000, 0.7, tilt);
      const p = planHome(s);
      if ('why' in p) throw new Error(`${moon} ${tilt}: ${p.why}`);
      const low = predict(s.state(), moon, s.time, p.nodes, 4).find((q, i) => i > 0 && q.body === 'tessel')!.orbit.el.rp - BODIES.tessel.radius;
      expect(low).toBeLessThan(70_000);
      expect(low).toBeGreaterThan(0);
    }
  });
});

describe('down on a moon', () => {
  const land = (s: Sim): void => {
    expect(s.startAuto('land')).toBeNull();
    for (let i = 0; i < 30_000 / DT && !s.over && !s.ship.rest; i++) { if (s.auto?.idle && !s.warp) s.setWarp(4); s.tick(DT); }
    expect(s.over).toBeFalsy();
    expect(s.ship.rest).toBeTruthy();
  };
  test('Land here comes down beside the base that is the target', () => {
    const s = drill('near');
    expect(s.startAuto('approach')).toMatch(/ground/);
    const t = s.targetShip()!;
    land(s);
    expect(len(sub(t.pos, s.ship.pos))).toBeLessThan(1000);
  }, 60_000);
  test('Crumb can be landed on from the orbits that ships arrive in', () => {
    const s = drill('crumb');
    placeInOrbit(s.ship, 'crumb', 50_000, 0.3, 0.2);
    land(s);
  }, 60_000);

  test('a rover keeps driving through a hop and stays upright', () => {
    const s = drill('drive');
    for (let i = 0; i < 20 / DT; i++) s.tick(DT);
    const up = (): number => dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos));
    const go = reject(sub(s.targetShip()?.pos ?? add(s.ship.pos, s.facing()), s.ship.pos), norm(s.ship.pos));
    s.ctl.walk = norm(go);
    for (let i = 0; i < 5 / DT; i++) s.tick(DT);
    s.ship.vel = add(s.ship.vel, scale(norm(s.ship.pos), 3));
    let high = 0;
    for (let i = 0; i < 6 / DT; i++) { s.tick(DT); high = Math.max(high, s.groundHeight()); expect(s.canDrive()).toBe(true); expect(up()).toBeGreaterThan(0.6); }
    expect(high).toBeGreaterThan(1.5);
  });
});

describe('in the hangar', () => {
  /** One chute on each of two boosters. */
  function twins(): { b: Builder; chute: number; booster: number } {
    const b = new Builder('Twins', 'pod');
    const tank = b.under(b.root, 'tankS3');
    const latch = b.around(tank, 'decR', 2, 0);
    const booster = b.around(latch, 'tankS2', 1, 0);
    return { b, booster, chute: b.around(booster, 'finS', 1, 0) };
  }
  test('a part lifted off one of two boosters goes back in the same number', () => {
    const { b, chute, booster } = twins();
    const count = (): number => b.d.parts.filter((p) => p.type === 'finS').length;
    expect(count()).toBe(2);
    let id = chute;
    for (let i = 0; i < 3; i++) {
      const f = detach(b.d, id)!;
      expect(f.copies).toBe(1);
      [id] = attach(b.d, f, { kind: 'side', parent: booster, y: 0, angle: 0, count: f.copies });
      expect(count()).toBe(2);
    }
  });

  test('parts added to a hand-made order fire where they belong', () => {
    const d = make('orbital');
    d.custom = true;
    const kinds = (): string[] => d.stages.map((s) => s.map((id) => byId(d, id)!.type).sort().join('+'));
    const before = kinds();
    const engine = d.stages[0][0];
    const at = byId(d, engine)!;
    const joint = at.joint;
    const parent = at.parent!;
    const f = detach(d, engine)!;
    if (joint.kind !== 'stack') throw new Error('the first engine should hang under a tank');
    attach(d, f, { kind: 'stack', parent, pn: joint.pn, cn: joint.cn });
    expect(kinds()).toEqual(before);
    d.stages = d.stages.slice(1);
    restage(d);
    expect(kinds()).toEqual(before);
  });

  test('tanks belong to the stage that empties them, not to parachutes in between', () => {
    const d = make('supper');
    const rows = stageParts(liteParts(d.parts), d.stages);
    expect(rows.flat().sort((a, b) => a - b)).toEqual(d.parts.map((p) => p.id).sort((a, b) => a - b));
    d.stages.forEach((s, i) => {
      if (s.every((id) => byId(d, id)!.type.startsWith('chute')) && i < d.stages.length - 1) expect(rows[i]).toEqual([]);
    });
  });
});

test('the tutorial copes with a missing top half', () => {
  const d = lessonRocket();
  const halo = d.parts.find((p) => p.type === 'halo')!;
  detach(d, halo.id);
  expect(hangarAdvice({ design: d, held: null, sym: 1, tab: 'command', looked: true, read: true }).text).toMatch(/Undo/);
});

test('an unfinished tutorial rocket is sent back to the hangar', () => {
  const s = Sim.launch(lessonRocket(), newWorld());
  s.ctl.throttle = 1;
  s.stage();
  for (let i = 0; i < 5 / DT; i++) s.tick(DT);
  expect(flightAdvice(s, false).text).toMatch(/Revert to hangar/);
});

test('the flight of the day judges the time it shows', () => {
  for (let day = 20_000, left = 3; left; day++) {
    const d = daily(day);
    if (d.kind !== 'walk') continue;
    left--;
    const [, m, sec] = /within (\d+):(\d+)/.exec(d.goals[0])!;
    const limit = Number(m) * 60 + Number(sec);
    const s = d.make();
    s.time = limit + 0.7;
    expect(d.stars(s)[1]).toBe(true);
    s.time = limit + 1;
    expect(d.stars(s)[1]).toBe(false);
  }
});

describe('third round', () => {
  test('a wreck that tumbles over the ground never breaks the sums', () => {
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 80; i++) {
      const s = simFor(setDown(shipFrom(skitterbug()), 'cinder', levelNear('cinder', v3(1, 0.1, 0))));
      const v = s.ship;
      v.rest = null;
      const up = norm(v.pos);
      v.pos = addS(v.pos, up, 20 + rnd() * 20);
      v.vel = addS(addS(v.vel, up, -10 - rnd() * 20), norm(cross(up, v3(0, 1, 0))), rnd() * 15);
      v.w = v3(rnd() * 8 - 4, rnd() * 8 - 4, rnd() * 8 - 4);
      let most = 0;
      for (let t = 0; t < 40 && !s.over; t += DT) { s.tick(DT); most = Math.max(most, len(s.surfaceVelocity(s.ship))); }
      // Math.max keeps a NaN, and nothing may be flung away faster than it came.
      expect(most, `fall ${i}`).toBeLessThan(60);
      if (!s.over) expect(() => Sim.restore(JSON.parse(JSON.stringify(s.snapshot())))).not.toThrow();
    }
  }, 60_000);

  test('a rover on its side or its back gets back on its wheels', () => {
    for (const turn of [90, 180, -90]) {
      const s = simFor(setDown(shipFrom(roverDesign()), 'cinder', levelNear('cinder', v3(1, 0.1, 0))));
      const v = s.ship;
      v.rest = null;
      v.pos = addS(v.pos, norm(v.pos), 1.5);
      v.q = qmul(v.q, qaxis(v3(1, 0, 0), (turn * Math.PI) / 180));
      const tilt = (): number => dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos));
      for (let t = 0; t < 15; t += DT) s.tick(DT);
      if (tilt() < 0.4) s.ctl.pitch = 1;
      // Let go as soon as it could drive: it still finishes the roll.
      for (let t = 0; t < 15 && !s.canDrive(); t += DT) s.tick(DT);
      s.ctl.pitch = 0;
      for (let t = 0; t < 5; t += DT) s.tick(DT);
      expect(tilt(), `${turn}`).toBeGreaterThan(0.9);
    }
  });

  test('the rest of a burn that was given up is missed in the end, but not while it is being flown', () => {
    const s = inOrbit();
    const n = node(s.time + 100, 50);
    n.rem = v3(0, 20, 0);
    n.last = s.time + 300;
    s.nodes = [n];
    s.time += 320;
    expect(s.missed(n)).toBe(false);
    s.time += 3600;
    expect(s.missed(n)).toBe(true);
    expect(lookAhead(s).burn).toBeNull();
  });

  test('no correction at the very edge of a moon, and Stay here lifts a path that hits it', () => {
    const s = inOrbit();
    const go = planMoon(s, 'cinder');
    if ('why' in go) throw new Error(go.why);
    const at = predict(s.state(), 'tessel', s.time, go.nodes, 5).find((p) => p.body === 'cinder')!;
    // As a path straight at the ground, just before and just after the pull changes over.
    const inside = inOrbit();
    inside.time = at.t0;
    const b = BODIES.cinder;
    inside.ship.body = 'cinder';
    const o = at.orbit.stateAt(at.t0);
    inside.ship.pos = o.r;
    inside.ship.vel = scale(norm(o.r), -len(o.v));
    inside.ship.vel = addS(inside.ship.vel, norm(cross(o.r, v3(0, 1, 0))), 3);
    expect(inside.orbit().el.rp).toBeLessThan(b.radius);
    const up = planCircle(inside);
    if ('why' in up) throw new Error(up.why);
    expect(up.say).toMatch(/lifts the low point/);
    const after = predict(inside.state(), 'cinder', inside.time, up.nodes, 2).at(-1)!.orbit.el.rp;
    expect(after).toBeGreaterThan(b.radius + b.maxTerrain);
    const before = predict(s.state(), 'tessel', s.time, go.nodes, 5);
    const k = before.findIndex((p) => p.body === 'cinder');
    const edge = before[k - 1].orbit.stateAt(at.t0 - 5);
    s.time = at.t0 - 5;
    s.ship.pos = edge.r;
    s.ship.vel = edge.v;
    s.nodes = [];
    expect(planMoon(s, 'cinder')).toMatchObject({ why: expect.stringMatching(/Too close to Cinder/) });
  });

  test('Land here says how far to the side of the target it ends in air', () => {
    const s = drill('dock');
    const t = s.fleet[0];
    const body = BODIES.fen;
    placeInOrbit(s.ship, 'fen', 50_000, 0);
    const side = norm(add(v3(0, 20_000 / body.radius, 0), norm(cross(norm(s.ship.pos), s.orbit().el.n))));
    setDown(t, 'fen', side, s.time);
    s.target = t.id;
    expect(s.startAuto('land')).toBeNull();
    const said = new Set<string>();
    for (let i = 0; i < 4000 / DT && s.auto && s.altitude > body.atmo!.top - 1000; i++) { s.tick(DT); if (s.auto) said.add(s.auto.say); }
    expect([...said].some((x) => /km from/.test(x)), [...said].slice(-3).join()).toBe(true);
  });

  test('damage deep inside a saved ship leaves that ship out, or is mended', () => {
    const s = inOrbit();
    const ship = (): Record<string, any> => JSON.parse(JSON.stringify(s.snapshot().ship));
    const load = (spoil: (v: Record<string, any>) => void) => { const v = ship(); spoil(v); return parseWorld({ ...newWorld(), ships: [v, ship()] }).ships; };
    expect(load((v) => { v.parts[0].joint = null; })).toHaveLength(1);
    expect(load((v) => { v.rest = {}; })).toHaveLength(1);
    expect(load((v) => { v.q.w = null; })).toHaveLength(1);
    expect(reviveVessel(load((v) => { v.meta = {}; })[0]).meta).toBeUndefined();
    const save = (): Record<string, any> => JSON.parse(JSON.stringify(s.snapshot()));
    expect(() => Sim.restore({ ...save(), ctl: {} } as never)).toThrow(/damaged/);
    expect(Sim.restore({ ...save(), target: 'x' } as never).target).toBeNull();
    const lit = save();
    lit.ship.parts[0].lit = 'x';
    expect(Sim.restore(lit as never).ship.parts[0].lit).toBe(false);
  });

  test('a kept booster is not called a booster twice', () => {
    const name = pieceName({ parts: [{ type: Object.values(PART).find((p) => p.name === 'Bonfire Booster')!.id }], copies: 2 } as never);
    expect(name).toBe('Bonfire booster');
  });
});
