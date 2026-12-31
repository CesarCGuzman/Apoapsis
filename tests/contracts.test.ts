import { expect, test } from 'vitest';
import { BODIES, SITE_DIR, toFixed } from '../src/core/bodies';
import { addNotes, beginFlight, fillJobs, finishJob, newCareer, parseCareer, undoFlight } from '../src/core/career';
import { Contract, dropJob, jobBrief, jobHome, jobMet, jobTitle, makeContract, openJob } from '../src/core/contracts';
import { boardable, climbIn, crewList, stepOut, fillSeats, floatPlaces, freeSeats, sendHome } from '../src/core/crew';
import { placeInOrbit } from '../src/core/scenario';
import { NOTES } from '../src/core/science';
import { DT, Sim, newWorld } from '../src/core/sim';
import { Builder, orbital } from '../src/core/stock';
import { add, dot, len, norm, scale, sub } from '../src/core/vec';
import { groundAt } from '../src/core/terrain';
import { vesselFromDesign } from '../src/core/vessel';
import { parseWorld } from '../src/core/world';

const veteran = () => { const c = newCareer(); c.funds = 40_000; c.done = ['high', 'space', 'orbit', 'home', 'cinder', 'wisp', 'fen']; return c; };
const job = (o: Partial<Contract>): Contract => ({ id: 5, kind: 'orbit', body: 'cinder', taken: true, pay: 1000, who: 'Tully', a: 0, b: 0, ship: 0, ...o });

test('the job board opens after the first trip home and stays full', () => {
  const c = newCareer();
  c.funds = 40_000;
  expect(fillJobs(c)).toBe(false);
  c.done = ['high', 'space', 'orbit', 'home'];
  expect(fillJobs(c)).toBe(true);
  expect(c.jobs).toHaveLength(3);
  expect(c.jobs.every((j) => j.body === 'tessel')).toBe(true);
  c.jobs[0].taken = true;
  fillJobs(c);
  expect(c.jobs).toHaveLength(4);
  expect(parseCareer(JSON.parse(JSON.stringify(c)))).toEqual(c);
  const v = veteran();
  const kinds = new Set<string>();
  for (let i = 1; i < 200; i++) {
    const j = makeContract(v, i)!;
    kinds.add(`${j.kind}.${j.body}`);
    expect(j.pay).toBeGreaterThan(5000);
    expect(jobTitle(j) + jobBrief(j)).not.toMatch(/undefined|NaN/);
    if (j.kind === 'orbit') expect(j.b - j.a).toBeGreaterThanOrEqual(20_000);
  }
  expect(kinds.size).toBe(14);
});

test('going back to the pad undoes notes and finished jobs too', () => {
  const c = veteran();
  fillJobs(c);
  const jobs = structuredClone(c.jobs);
  const funds = c.funds;
  const f = beginFlight(c, 100);
  expect(addNotes(c, [NOTES[0], NOTES[0]])).toBeGreaterThan(0);
  expect(addNotes(c, [NOTES[0]])).toBe(0);
  finishJob(c, c.jobs[0].id);
  expect(c.jobsDone).toBe(1);
  undoFlight(c, f);
  expect([c.funds, c.notes, c.jobs, c.jobsDone]).toEqual([funds, [], jobs, 0]);
});

test('an orbit job counts once the path fits', () => {
  const sim = (alt: number): Sim => {
    const v = vesselFromDesign(orbital());
    placeInOrbit(v, 'cinder', alt, 1);
    const s = new Sim(v);
    s.launched = 0;
    s.tick(DT);
    return s;
  };
  const j = job({ a: 40_000, b: 60_000 });
  expect(jobMet(j, sim(50_000))).toBe(true);
  expect(jobMet(j, sim(70_000))).toBe(false);
  expect(jobMet({ ...j, taken: false }, sim(50_000))).toBe(false);
});

test('beacons stand still on level ground of every world and can be found', () => {
  for (const body of ['cinder', 'wisp', 'crumb', 'fen', 'marl'] as const) for (const id of [3, 11, 27]) {
    const j = job({ kind: 'beacon', body, id });
    const w = openJob({ ...newWorld(), time: 5000 }, j);
    const b = parseWorld(JSON.parse(JSON.stringify(w))).ships.find((v) => v.id === j.ship)!;
    expect(b.rest).toBeTruthy();
    // Come and stand beside it: another craft 300 m away on the same ground.
    const lander = new Builder('Visitor', 'pod');
    const s = Sim.launch(lander.d, w);
    const t = s.fleet.find((x) => x.id === j.ship)!;
    const v = s.ship;
    v.body = body; v.rest = null;
    const side = norm(sub(SITE_DIR, scale(norm(t.pos), dot(SITE_DIR, norm(t.pos)))));
    const dir = norm(add(t.pos, scale(side, 300)));
    v.pos = scale(dir, BODIES[body].radius + groundAt(BODIES[body], toFixed(BODIES[body], dir, s.time)).height + 1.5);
    v.vel = { ...t.vel };
    s.launched = s.time;
    expect(jobMet(j, s)).toBe(false);
    s.fix(v);
    expect(jobMet(j, s)).toBe(true);
    expect(dropJob(w, j).ships).toHaveLength(0);
  }
});

test('a stranded Bolt can cross to another ship and be brought home', () => {
  const j = job({ kind: 'rescue', body: 'cinder', who: 'Tully' });
  const w = openJob(newWorld(), j);
  const b = new Builder('Taxi', 'cabin');
  const s = Sim.launch(b.d, w);
  const t = s.fleet.find((x) => x.id === j.ship)!;
  expect(crewList(t.parts)).toEqual([j.who]);
  s.ship.body = t.body; s.ship.rest = null;
  s.ship.pos = add(t.pos, { x: 0, y: 6, z: 0 });
  s.ship.vel = { ...t.vel };
  s.launched = s.time;
  const taxi = s.ship.id;
  // Every seat of the taxi is taken unless somebody stays behind.
  s.ship.parts[0].crew = crewList(s.ship.parts).slice(0, 1);
  s.switchTo(j.ship);
  expect(stepOut(s, j.who)).toBeNull();
  expect(jobHome(j, s)).toBe(true);
  for (let i = 0; i < 60 * 40 && boardable(s)?.ship.id !== taxi; i++) {
    const d = sub(s.fleet.find((x) => x.id === taxi)!.pos, s.ship.pos);
    s.ctl.walk = scale(norm(d), 0.4);
    s.tick(DT);
  }
  expect(climbIn(s, taxi)).toBeNull();
  expect(crewList(s.ship.parts)).toContain(j.who);
  expect(jobHome(j, s)).toBe(true);
  expect(len(s.ship.pos)).toBeGreaterThan(BODIES.cinder.radius);
});

test('seats can be freed for a rescue, but a ship is never left without a pilot', () => {
  const cabin = Sim.launch(new Builder('Taxi', 'cabin').d);
  expect(crewList(cabin.ship.parts)).toHaveLength(3);
  expect(freeSeats(cabin.ship.parts, 1)).toHaveLength(1);
  expect(freeSeats(cabin.ship.parts, 5)).toHaveLength(1);
  expect(crewList(cabin.ship.parts)).toHaveLength(1);
  const solo = Sim.launch(new Builder('Solo', 'pod').d);
  expect(freeSeats(solo.ship.parts, 1)).toEqual([]);
  expect(crewList(solo.ship.parts)).toHaveLength(1);
});

test('the crew can be changed on the pad only', () => {
  const s = Sim.launch(new Builder('Taxi', 'cabin').d);
  const [first] = crewList(s.ship.parts);
  sendHome(s, first);
  expect(crewList(s.ship.parts)).not.toContain(first);
  fillSeats(s);
  expect(new Set(crewList(s.ship.parts)).size).toBe(3);
  s.launched = s.time;
  sendHome(s, crewList(s.ship.parts)[0]);
  expect(crewList(s.ship.parts)).toHaveLength(3);
});

test('the jetpack finds its own way to another ship and arrives gently', () => {
  for (const [dx, drift] of [[12, 0], [60, 1.5], [300, -1]]) {
    const j = job({ kind: 'rescue', body: 'cinder', who: 'Tully' });
    const s = Sim.launch(new Builder('Taxi', 'cabin').d, openJob(newWorld(), j));
    const t = s.fleet.find((x) => x.id === j.ship)!;
    s.ship.body = t.body; s.ship.rest = null;
    s.ship.pos = add(t.pos, { x: 0, y: dx, z: 0 });
    s.ship.vel = add(t.vel, { x: drift, y: 0, z: 0 });
    s.launched = s.time;
    const taxi = s.ship.id;
    freeSeats(s.ship.parts, 1);
    s.switchTo(j.ship);
    expect(stepOut(s, j.who)).toBeNull();
    expect(floatPlaces(s).map((v) => v.name)).toContain('Taxi');
    s.floating = taxi;
    let left = 60 * 240;
    while (s.floating !== null && left-- > 0) s.tick(DT);
    expect(s.floating).toBeNull();
    expect(left).toBeGreaterThan(0);
    expect(s.over).toBeFalsy();
    expect(len(sub(s.ship.vel, s.fleet.find((x) => x.id === taxi)!.vel))).toBeLessThan(0.5);
    expect(climbIn(s, taxi)).toBeNull();
    expect(jobHome(j, s)).toBe(true);
  }
});
