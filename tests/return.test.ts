/** Leaving flights, coming back to them and undoing them must never lose a ship or make money. */
import { beforeEach, expect, test } from 'vitest';
import type { Contract } from '../src/core/contracts';
import type { Sim as SimT } from '../src/core/sim';

/* eslint-disable @typescript-eslint/no-explicit-any */
const disk = new Map<string, string>();
let full = false;
const any = globalThis as any;
any.localStorage = {
  getItem: (k: string) => disk.get(k) ?? null,
  setItem: (k: string, v: string) => { if (full) throw new DOMException('full', 'QuotaExceededError'); disk.set(k, v); },
  removeItem: (k: string) => { disk.delete(k); },
};
// Just enough of a page for the screens to be loaded; none of them is shown.
const blank: any = new Proxy(() => {}, { get: (_t, p) => (p === Symbol.toPrimitive ? () => '' : p === 'length' ? 0 : p === Symbol.iterator ? function* () {} : blank), set: () => true, apply: () => blank, construct: () => blank });
any.document ??= blank;
any.window ??= globalThis;
any.matchMedia ??= () => ({ matches: false, addEventListener() {} });
any.addEventListener ??= () => {};
const { Game } = await import('../src/app/game');
const { FlightScreen } = await import('../src/app/flight');
const { store } = await import('../src/app/store');
const { DT, Sim } = await import('../src/core/sim');
const { levelNear, placeInOrbit, setDown } = await import('../src/core/scenario');
const { Builder, orbital } = await import('../src/core/stock');
const { dockFaces, dockLinks, vesselFromDesign } = await import('../src/core/vessel');
const { designCost } = await import('../src/core/design');
const { BODIES } = await import('../src/core/bodies');
const { stepOut } = await import('../src/core/crew');
const { len, scale, v3 } = await import('../src/core/vec');

type Play = InstanceType<typeof Game> & { now: { sim: SimT; flight: number; boarded: number }; left: boolean; said: string[] };
function play(funds = 1e6): Play {
  const said: string[] = [];
  const g = new Game({ toasts: { say: (m: string) => said.push(m), banner() {} }, sound() {}, screen: null } as any) as any;
  g.mode = 'missions';
  g.career.funds = funds;
  g.said = said;
  g.fly = (sim: SimT, flight: number, boarded = 0) => (g.now = { sim, flight, boarded });
  g.hangar = (m: string) => { g.mode = m; };
  g.menu = () => { g.left = true; };
  return g;
}
function toOrbit(g: Play, alt = 150_000): SimT {
  const s = g.now.sim;
  placeInOrbit(s.ship, 'tessel', alt);
  s.ship.rest = null;
  s.launched = s.time;
  s.tick(DT);
  return s;
}
const quit = (g: Play): void => { const f = Object.create(FlightScreen.prototype); Object.assign(f, { sim: g.now.sim, flight: g.now.flight, boarded: g.now.boarded, game: g, freeze: () => () => {} }); f.quit(); };
const names = (g: Play): string[] => g.world().ships.map((v) => v.name).sort();
const rescue = (): Contract => ({ id: 5, kind: 'rescue', body: 'tessel', taken: false, pay: 1, who: 'Tully', a: 0, b: 0, ship: 0 });
const take = (g: Play): Contract => { const j = rescue(); g.career.jobs = [j]; (g as any).job(j); return j; };
beforeEach(() => { disk.clear(); full = false; for (const k of ['career', 'world.missions', 'quick.missions']) store.remove(k); });

test('going back to an older flight keeps the ships launched since', () => {
  const g = play();
  g.launch({ ...orbital(), name: 'Anna' });
  g.quicksave(toOrbit(g), g.now.flight);
  g.commit(g.now.sim);
  g.launch({ ...orbital(), name: 'Bert' });
  g.commit(toOrbit(g, 300_000));
  const j = take(g);
  g.resume(g.latest()!.q);
  expect(g.now.sim.ship.name).toBe('Anna');
  g.commit(g.now.sim);
  expect(names(g)).toEqual(['Anna', 'Bert', 'Tully’s pod']);
  expect(g.world().ships.some((v) => v.id === j.ship)).toBe(true);
});

test('a flight whose ship has docked with a newer one cannot be gone back to', () => {
  const g = play();
  const b = new Builder('Anna', 'pod');
  b.over(b.root, 'port');
  g.launch(b.d);
  g.quicksave(toOrbit(g), g.now.flight);
  g.commit(g.now.sim);
  g.launch({ ...b.d, name: 'Bert' });
  const s = toOrbit(g);
  const t = s.fleet[0];
  Object.assign(s.ship, { pos: scale(t.pos, 1 + 3 / len(t.pos)), vel: { ...t.vel } });
  (s as any).dock(t, dockFaces(s.ship)[0], dockFaces(t)[0], s.ship.pos);
  g.commit(s);
  g.resume(g.latest()!.q);
  expect(g.said.at(-1)).toContain('has docked since then');
  expect(g.now.sim).toBe(s);
});

test('taking a launch back pays once and takes the rocket away', () => {
  const g = play(100_000);
  const d = orbital();
  g.launch(d);
  g.quicksave(toOrbit(g), g.now.flight);
  const old = g.latest()!.q;
  g.commit(g.now.sim);
  g.resume(old);
  g.revertToHangar(g.now.flight, d);
  expect(g.career.funds).toBe(100_000);
  expect(names(g)).toEqual([]);
  expect(g.latest()).toBeNull();
  g.resume(old);
  expect(g.recover(g.now.sim)).toBe(0);
  expect(g.career.funds).toBe(100_000);
});

test('a rocket that never left the pad costs nothing', () => {
  const g = play(100_000);
  g.launch(orbital());
  expect(g.career.funds).toBe(100_000 - designCost(orbital()));
  quit(g);
  expect(g.left).toBe(true);
  expect(g.career.funds).toBe(100_000);
  // Nor when the game is closed there.
  g.launch(orbital());
  expect(play(0).career.funds).toBe(0);
  expect(new Game({} as any).career.funds).toBe(100_000);
});

test('the parked ship is still there after its Bolt comes to grief', () => {
  const g = play();
  g.launch({ ...orbital(), name: 'Anna' });
  const s = toOrbit(g);
  expect(stepOut(s)).toBeNull();
  s.over = 'Bonk';
  quit(g);
  expect(names(g)).toEqual(['Anna']);
});

test('giving up a rescue leaves the ship that already docked with the pod', () => {
  const g = play();
  const j = take(g);
  const b = new Builder('Taxi', 'pod');
  b.over(b.root, 'port');
  b.under(b.root, 'tankS2');
  g.launch(b.d);
  const s = g.now.sim;
  const pod = s.fleet.find((v) => v.id === j.ship)!;
  const taxi = s.ship;
  const id = taxi.id;
  Object.assign(taxi, { body: 'tessel', pos: scale(pod.pos, 1 + 12 / len(pod.pos)), vel: { ...pod.vel }, rest: null });
  s.launched = s.time;
  expect(s.switchTo(j.ship)).toBeNull();
  (s as any).dock(taxi, dockFaces(s.ship)[0], dockFaces(taxi)[0], s.ship.pos);
  expect(s.ship.id).toBe(id);
  expect(s.flight).toBe(g.career.flight);
  g.commit(s);
  (g as any).job(g.career.jobs.find((x) => x.taken));
  expect(g.world().ships).toHaveLength(1);
});

test('a full disk does not bring old saves back', () => {
  store.set('world.missions', { n: 1 });
  full = true;
  expect(store.set('world.missions', { n: 2 }).ok).toBe(false);
  expect(store.get('world.missions')).toEqual({ n: 2 });
});

for (const body of ['cinder', 'tessel'] as const) test(`a ship undocked on the ground of ${body} stays on the ground`, () => {
  const b = new Builder('Lander', 'pod');
  b.over(b.root, 'port');
  const p = b.under(b.under(b.root, 'tankS2'), 'port');
  b.under(b.under(p, 'probe'), 'tankS1');
  for (const x of b.d.parts) if (x.type === 'probe') (x as any).joint = { ...x.joint, kind: 'dock', a: 'Lander', b: 'Rover' };
  const v = setDown(vesselFromDesign(b.d), body, levelNear(body, v3(1, 0.1, 0.2)), 0);
  v.id = 1001;
  const s = Sim.board({ time: 0, ids: 2000, ships: [v] } as any, 1001)!;
  s.launched = 0;
  const run = (sec: number): void => { for (let i = 0; i < sec / DT; i++) s.tick(DT); };
  run(2);
  const o = s.undock(dockLinks(s.ship)[0].child)!;
  for (let k = 0; k < 20 && !s.ship.rest; k++) run(10);
  run(20);
  expect(s.over).toBeNull();
  expect(s.fleet).toContain(o);
  expect(o.rest).toBeTruthy();
  expect(Math.abs(len(o.pos) - len(s.ship.pos))).toBeLessThan(6);
  expect(s.world().ships.map((x) => x.name).sort()).toEqual(['Lander', 'Rover']);
  expect(s.world().ships.every((x) => x.rest && len(x.pos) > BODIES[body].radius - 5)).toBe(true);
});
