/** Things that went wrong when the game was played through, so that they stay right. */
import { describe, expect, test } from 'vitest';
import { autoBlock } from '../src/core/auto';
import { boardable, floatPlaces, stepOut } from '../src/core/crew';
import { daily } from '../src/core/daily';
import { Design, attach, byId, detach, restage } from '../src/core/design';
import { flightAdvice, lessonRocket } from '../src/core/lesson';
import { DRILLS } from '../src/core/practice';
import { placeInOrbit, simFor } from '../src/core/scenario';
import { DT, Sim, newWorld } from '../src/core/sim';
import { liteParts, stageParts } from '../src/core/staging';
import { Builder, STOCK } from '../src/core/stock';
import { len, sub } from '../src/core/vec';
import { dockLinks, vesselFromDesign } from '../src/core/vessel';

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
