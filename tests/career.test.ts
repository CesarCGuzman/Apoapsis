import { describe, expect, test } from 'vitest';
import { BODIES, localFrame } from '../src/core/bodies';
import { MISSIONS, beginFlight, floorFunds, isUnlocked, newCareer, orphanParts, parseCareer, recover, settle, topUp, undoFlight } from '../src/core/career';
import { attach, checkDesign, designCost, singlePart } from '../src/core/design';
import { climbPitch, flightAdvice, hangarAdvice, lessonRocket } from '../src/core/lesson';
import { PART } from '../src/core/parts';
import { NOTES } from '../src/core/science';
import { DT, FlightLog, Sim } from '../src/core/sim';
import { Builder, cinderLander, orbital, suborbital } from '../src/core/stock';
import { add, scale } from '../src/core/vec';
import { coastTo } from './pilots';

const log = (o: Partial<FlightLog>): FlightLog => ({ maxAlt: 0, space: false, orbited: false, passed: {}, landed: {}, home: false, homeFromCinder: false, maxSpeed: 0, maxG: 0, did: {}, ...o });

describe('missions and money', () => {
  test('each mission pays once and unlocks its parts', () => {
    const c = newCareer();
    expect(isUnlocked(c, 'halo')).toBe(false);
    expect(settle(c, log({ maxAlt: 9_999 }))).toHaveLength(0);
    const before = c.funds;
    expect(settle(c, log({ maxAlt: 70_000, space: true })).map((m) => m.id)).toEqual(['high', 'space']);
    expect(c.funds).toBe(before + 8000);
    expect(settle(c, log({ maxAlt: 70_000, space: true }))).toHaveLength(0);
    expect(isUnlocked(c, 'halo')).toBe(true);
    const did: Record<string, number> = { spacewalk: 1, board: 1, dock: 1, station: 1, bullseye: 1, 'note.scoop.tessel': 1, 'home.far': 1, 'sea.fen': 1, 'ring.marl': 1 };
    for (const m of ['tessel', 'cinder', 'wisp', 'crumb', 'fen', 'marl']) for (const k of ['dock', 'station', 'flag', 'near', 'home', 'drive', 'solo', 'soup']) did[`${k}.${m}`] = 5000;
    c.notes = NOTES.map((n) => n.key);
    settle(c, log({ maxAlt: 9e6, space: true, orbited: true, home: true, homeFromCinder: true, landed: { cinder: true, wisp: true, crumb: true, fen: true, marl: true, tessel: true }, passed: { marl: 1e6 }, did }));
    expect(c.done).toHaveLength(MISSIONS.length);
    expect(orphanParts()).toEqual([]);
  });

  test('the game can always be finished: the next mission is affordable with what is unlocked', () => {
    // First rocket: only starter parts.
    const b = new Builder('First', 'pod');
    b.over(b.root, 'chute');
    const t = b.under(b.under(b.root, 'decS'), 'tankS2');
    b.under(t, 'ember');
    b.around(t, 'fin', 4, b.low(t, 'fin'));
    const plan: [number, ReturnType<typeof orbital>][] = [[0, b.d], [1, suborbital()], [3, orbital()], [6, orbital()], [8, orbital()], [13, cinderLander()], [15, cinderLander()]];
    for (const [n, d] of plan) {
      const c = newCareer();
      c.done = MISSIONS.slice(0, n).map((m) => m.id);
      c.funds = 0;
      topUp(c);
      expect(d.parts.filter((p) => !isUnlocked(c, p.type)).map((p) => p.type)).toEqual([]);
      expect(designCost(d)).toBeLessThanOrEqual(floorFunds(c));
    }
    // And that first rocket really does pass 10 km.
    const s = Sim.launch(b.d);
    s.ctl.throttle = 1;
    s.stage();
    while (s.time < 150 && s.log.maxAlt < 10_000 && !s.over) s.tick(DT);
    expect(s.log.maxAlt).toBeGreaterThanOrEqual(10_000);
  });

  test('reverting gives the money back and undoes that flight only; recovery pays once', () => {
    const c = newCareer();
    settle(c, log({ maxAlt: 12_000 }));
    const funds = c.funds;
    const f = beginFlight(c, 3000);
    settle(c, log({ space: true, maxAlt: 70_000 }));
    expect(undoFlight(c, f)).toBe(true);
    expect(c.funds).toBe(funds);
    expect(c.done).toEqual(['high']);
    expect(undoFlight(c, f)).toBe(false);
    const g = beginFlight(c, 3000);
    const back = recover(c, g, ['pod', 'chute']);
    expect(back).toBe(Math.round((PART.pod.cost + PART.chute.cost) * 0.8));
    expect(recover(c, g, ['pod', 'chute'])).toBe(0);
    expect(undoFlight(c, g)).toBe(false);
  });

  test('damaged career saves fall back to something playable', () => {
    for (const bad of [null, 3, 'x', [], { funds: -5, done: 'all' }, { funds: NaN, done: ['nope', 'high'], flight: '7', recovered: [1.5, 'a'], before: 9 }]) {
      const c = parseCareer(bad);
      expect(c.funds).toBeGreaterThanOrEqual(5000);
      expect(c.done.every((d) => MISSIONS.some((m) => m.id === d))).toBe(true);
    }
    const c = newCareer();
    beginFlight(c, 100);
    settle(c, log({ maxAlt: 20_000 }));
    expect(parseCareer(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });
});

/** Build exactly what the hangar lesson asks for. */
function build() {
  const s = { design: lessonRocket(), held: null as string | null, sym: 1, tab: 'command', looked: false, read: false };
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    const a = hangarAdvice(s);
    seen.push(a.id);
    const last = (t: string): number => [...s.design.parts].reverse().find((p) => p.type === t)!.id;
    if (a.id === 'look') s.looked = true;
    else if (a.id.startsWith('pick-')) { const m = /data-(part|tab)=(\w+)/.exec(a.mark!)!; if (m[1] === 'tab') s.tab = m[2]; else s.held = m[2]; }
    else if (a.id === 'place-finS') { attach(s.design, singlePart('finS'), { kind: 'side', parent: last('tankS2'), y: -0.2, angle: 0, count: s.sym }); s.held = null; }
    else if (a.id.startsWith('place-')) {
      const at: Record<string, string> = { decS: 'halo', tankS3: 'decS', tankS2: 'tankS3', ember: 'tankS2' };
      attach(s.design, singlePart(s.held!), { kind: 'stack', parent: last(at[s.held!]), pn: 'bottom', cn: 'top' });
      s.held = null;
    } else if (a.id === 'sym') s.sym = 4;
    else if (a.id === 'stages') s.read = true;
    else break;
  }
  expect(seen.at(-1)).toBe('launch');
  return s.design;
}

test('doing exactly what the tutorial says builds a rocket and reaches orbit', () => {
  const d = build();
  expect(checkDesign(d)).toEqual([]);
  const s = Sim.launch(d);
  let map = false;
  const seen: string[] = [];
  let guard = 0;
  while (guard++ < 200_000) {
    const a = flightAdvice(s, map);
    if (seen.at(-1) !== a.id) seen.push(a.id);
    if (a.id === 'done' || a.id === 'lost' || a.id === 'dry') break;
    const { up, east } = localFrame(s.ship.pos);
    if (a.pitch !== undefined) { s.setHold('custom'); const p = (climbPitch(s.altitude) * Math.PI) / 180; s.holdDir = add(scale(up, Math.sin(p)), scale(east, Math.cos(p))); }
    if (a.id === 'throttle' || a.id === 'push' || a.id === 'burn') s.ctl.throttle = 1;
    else if (a.id === 'light' || a.id === 'stage') s.stage();
    else if (a.id === 'cut') s.ctl.throttle = 0;
    else if (a.id === 'map') map = true;
    else if (a.id === 'plan') s.nodes = [{ t: s.orbit().nextAp(s.time), pro: 100, nrm: 0, rad: 0, rem: null, total: 0 }];
    else if (a.id === 'pull') s.nodes[0].pro += 10;
    else if (a.id === 'aim') s.setHold('maneuver');
    else if (a.id === 'wait' && s.altitude > 60_000) coastTo(s, s.nodeStart(s.nodes[0]) - 20);
    else if (a.id === 'burning') { const n = s.nodeDelta(s.nodes[0]); if (Math.hypot(n.x, n.y, n.z) < 2) s.ctl.throttle = 0; }
    for (let i = 0; i < 5; i++) s.tick(DT);
    s.events.length = 0;
  }
  expect(seen.at(-1)).toBe('done');
  for (const id of ['throttle', 'light', 'turn', 'stage', 'cut', 'map', 'plan', 'pull', 'aim', 'ready', 'burn']) expect(seen).toContain(id);
  expect(s.orbit().el.rp - BODIES.tessel.radius).toBeGreaterThan(60_000);
});

test('missing the planned burn still leads to orbit with the fallback advice', () => {
  const s = Sim.launch(build());
  let guard = 0;
  while (guard++ < 200_000) {
    const a = flightAdvice(s, false);
    if (a.id === 'done' || a.id === 'lost' || a.id === 'dry') break;
    const { up, east } = localFrame(s.ship.pos);
    if (a.pitch !== undefined) { s.setHold('custom'); const p = (climbPitch(s.altitude) * Math.PI) / 180; s.holdDir = add(scale(up, Math.sin(p)), scale(east, Math.cos(p))); }
    if (a.id === 'throttle' || a.id === 'push') s.ctl.throttle = 1;
    else if (a.id === 'light' || a.id === 'stage') s.stage();
    else if (a.id === 'cut') s.ctl.throttle = 0;
    else if (a.id === 'direct') { if (s.ctl.hold !== 'prograde') s.setHold('prograde'); else s.ctl.throttle = 1; }
    else if (a.id === 'burning') s.ctl.throttle = 0;
    for (let i = 0; i < 5; i++) s.tick(DT);
    s.events.length = 0;
  }
  expect(s.log.orbited).toBe(true);
});
