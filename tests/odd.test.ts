/** Oddities: where they are, how they are found, and how a landing is aimed at them. */
import { describe, expect, test } from 'vitest';
import { BODIES, BODY_LIST, BodyId, SITE_DIR, toFixed, toInertial } from '../src/core/bodies';
import { addNotes, newCareer, NEARBY } from '../src/core/career';
import { look, newTally } from '../src/core/feats';
import { LOOK, NOTICE, ODDS, charted, oddFoot, oddGap, oddIn, oddNear, oddYard, pages } from '../src/core/odd';
import { rough } from '../src/core/pilot';
import { cleanBook, logNotes, openNotes } from '../src/core/science';
import { DT, Sim } from '../src/core/sim';
import { STOCK } from '../src/core/stock';
import { groundAt } from '../src/core/terrain';
import { angleBetween, len, norm, scale } from '../src/core/vec';
import { placeInOrbit, shipFrom, simFor } from '../src/core/scenario';

const lander = (body: BodyId, alt: number, angle = 0, tilt = 0): Sim => {
  const far = body === 'fen' || body === 'marl';
  const s = simFor(placeInOrbit(shipFrom(STOCK.find((k) => k.id === (far ? 'farewell' : 'lander'))!.make()), body, alt, angle, tilt));
  for (let i = 0; i < 2; i++) { s.stage(); for (let k = 0; k < 50; k++) s.tick(DT); }
  return s;
};
/** Put a ship on the ground a little way from a place. */
const standBy = (key: string): Sim => {
  const o = ODDS.find((x) => x.key === key)!;
  const b = BODIES[o.body];
  const s = Sim.launch(STOCK[0].make());
  s.launched = 0;
  const d = oddYard(o);
  s.ship.body = o.body;
  s.ship.pos = toInertial(b, scale(d, b.radius + groundAt(b, d).height + 2), s.time);
  s.ship.rest = s.ship.rest ?? ({ water: false } as never);
  return s;
};

describe('where they are', () => {
  test('two on every world and three on the last, all on dry and fairly level ground', () => {
    for (const b of BODY_LIST) expect(ODDS.filter((o) => o.body === b.id).length).toBe(b.id === 'marl' ? 3 : 2);
    expect(new Set(ODDS.map((o) => o.key)).size).toBe(ODDS.length);
    for (const o of ODDS) {
      expect(Math.abs(len(o.dir) - 1)).toBeLessThan(1e-5);
      expect(groundAt(BODIES[o.body], o.dir).water, o.key).toBe(false);
      expect(rough(BODIES[o.body], o.dir), o.key).toBeLessThan(0.22);
      expect(o.rumour.length).toBeGreaterThan(20);
    }
  });
  test('the teapot is a walk from the pad, but not on the doorstep', () => {
    const d = angleBetween(ODDS[0].dir, SITE_DIR) * BODIES.tessel.radius;
    expect(d).toBeGreaterThan(NOTICE);
    expect(d).toBeLessThan(3000);
    expect(d).toBeLessThan(NEARBY);
  });
});

describe('finding them', () => {
  test('standing beside one opens a page, once, and it pays', () => {
    for (const o of ODDS) {
      const s = standBy(o.key);
      expect(oddGap(s, o)).toBeLessThan(LOOK);
      expect(oddNear(s, new Set())?.key).toBe(o.key);
      const list = openNotes(s, new Set()).filter((n) => n.gauge === 'odd');
      expect(list.map((n) => n.key)).toEqual([o.key]);
      const c = newCareer();
      expect(addNotes(c, list)).toBe(o.pay);
      expect(cleanBook(c.notes)).toEqual([o.key]);
      expect(oddIn(c.notes)).toBe(1);
      expect(pages(c.notes)).toEqual([]);
      logNotes(s, list);
      expect(s.log.did.odd).toBe(1);
      expect(s.log.did.note).toBeUndefined();
      expect(openNotes(s, new Set(c.notes)).some((n) => n.gauge === 'odd')).toBe(false);
      expect(oddNear(s, new Set(c.notes))).toBeNull();
    }
  });
  test('a picture from low above puts them on the map', () => {
    for (const b of BODY_LIST) { expect(charted(new Set(), b.id)).toBe(false); expect(cleanBook([`eye.${b.id}.low`])).toHaveLength(1); expect(charted(new Set([`eye.${b.id}.low`]), b.id)).toBe(true); }
  });
  test('badges for the first and for all of them', () => {
    const t = newTally();
    t.odds = 1;
    expect(look(t, null, newCareer(), {}, 0).map((b) => b.id)).toContain('odd');
    t.odds = ODDS.length;
    expect(look(t, null, newCareer(), {}, 0).map((b) => b.id)).toContain('odds');
  });
});

describe('Land here aims for the one picked on the map', () => {
  const near = [['cinder', 'sock', 30_000], ['wisp', 'post', 15_000], ['marl', 'door', 60_000], ['fen', 'boat', 60_000]] as const;
  test.each(near)('%s: the %s', (body, id, alt) => {
    for (const angle of [0, 2, 4]) {
      const s = lander(body, alt, angle);
      s.odd = `odd.${body}.${id}`;
      const o = ODDS.find((x) => x.key === s.odd)!;
      expect(s.startAuto('land')).toBeNull();
      for (let i = 0; i < 900_000 && s.auto && !s.over; i++) { if (!s.warp && !s.warpBlock()) s.setWarp(4); s.tick(DT); }
      const d = angleBetween(norm(toFixed(BODIES[body], s.ship.pos, s.time)), norm(oddFoot(o))) * BODIES[body].radius;
      expect(s.ship.rest).not.toBeNull();
      expect(s.over).toBeNull();
      expect(d).toBeLessThan(LOOK);
      expect(openNotes(s, new Set()).some((n) => n.key === s.odd)).toBe(true);
    }
  }, 60_000);
  test('an orbit that goes nowhere near it still ends on flat ground, and says why', () => {
    const s = lander('cinder', 30_000);
    s.odd = 'odd.cinder.porridge';
    s.startAuto('land');
    let said = '';
    for (let i = 0; i < 900_000 && s.auto && !s.over; i++) { said ||= s.auto.note ?? ''; if (!s.warp && !s.warpBlock()) s.setWarp(4); s.tick(DT); }
    expect(said).toMatch(/km from it/);
    expect(s.over).toBeNull();
    expect(s.ship.rest).not.toBeNull();
  }, 60_000);
  test('a saved flight remembers the choice', () => {
    const s = lander('cinder', 30_000);
    s.odd = 'odd.cinder.sock';
    expect(Sim.restore(JSON.parse(JSON.stringify(s.snapshot()))).odd).toBe('odd.cinder.sock');
  });
});
