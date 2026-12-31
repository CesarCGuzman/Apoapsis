/** Mission mode: objectives, money and part unlocks. Plain data in and out, so it can be tested and saved. */
import { DEMO, playable } from './demo';
import { BodyId, MOONS } from './bodies';
import { Contract, freshContracts, parseContracts } from './contracts';
import { PART, PARTS } from './parts';
import { NOTES, Note, cleanBook } from './science';
import { pages } from './odd';
import type { FlightLog } from './sim';

export type Chapter = 'sparks' | 'round' | 'cinder' | 'wisp' | 'crumb' | 'fen' | 'marl' | 'far';
export const CHAPTERS: { id: Chapter; name: string }[] = [
  { id: 'sparks', name: 'First sparks' }, { id: 'round', name: 'Round Tessel' }, { id: 'cinder', name: 'Cinder' },
  { id: 'wisp', name: 'Wisp' }, { id: 'crumb', name: 'Crumb' }, { id: 'fen', name: 'Fen' }, { id: 'marl', name: 'Marl' }, { id: 'far', name: 'Showing off' },
];

export interface Mission {
  id: string;
  ch: Chapter;
  name: string;
  brief: string;
  tip: string;
  reward: number;
  unlocks: string[];
  /** something other than parts that comes with it */
  gift?: string;
  /** the flight's log, and the keys of every field note written so far */
  met(l: FlightLog, notes: string[]): boolean;
}

/** What the autopilot learns by watching: missions whose flying it can take over afterwards. */
export const knows = (done: string[], job: 'orbit' | 'land' | 'home'): boolean => (job !== 'land' ? [job] : ['cinder', 'wisp', 'crumb', 'fen', 'marl']).some((id) => done.includes(id));

export const STARTER = ['pod', 'chute', 'tankS1', 'tankS2', 'ember', 'srbS', 'decS', 'fin', 'nose', 'strut'];

/** The moons that count for “The whole set”. */
export const BIG: BodyId[] = ['cinder', 'wisp', 'fen'];
const did = (l: FlightLog, k: string): number => l.did[k] ?? 0;
const near = (l: FlightLog, b: BodyId, m: number): boolean => (l.passed[b] ?? Infinity) <= m || !!l.landed[b];
const about = (notes: string[], b: BodyId): number => pages(notes).filter((n) => n.split('.')[1] === b).length;

export const MISSIONS: Mission[] = [
  // ---- the main road, in the order most players will take it, with side trips in between
  {
    id: 'high', ch: 'sparks', name: 'Above the clouds', brief: 'Reach an altitude of 10 km.', reward: 3000, unlocks: ['tankS3', 'decR', 'truss'],
    tip: 'A pod, a chute, a split ring, a Flask Tank, an Ember Engine and four fins will do it.', met: (l) => l.maxAlt >= 10_000,
  },
  {
    id: 'soft', ch: 'sparks', name: 'What goes up', brief: 'Climb past 10 km, then land on Tessel in one piece.', reward: 2000, unlocks: ['thermo', 'chuteR', 'tankT'],
    tip: 'Drop the empty tank with a split ring, then open the parachute on the way down. It fills out by itself once the air is thick enough.', met: (l) => l.maxAlt >= 10_000 && !!l.landed.tessel,
  },
  {
    id: 'space', ch: 'sparks', name: 'Out of the blue', brief: 'Leave the atmosphere by passing 60 km.', reward: 5000, unlocks: ['halo', 'finS', 'shieldS', 'wheel', 'probe'],
    tip: 'Skipping Stone, one of the ready-made rockets, goes straight up past 60 km.', met: (l) => l.space,
  },
  {
    id: 'warm', ch: 'sparks', name: 'Is it warm out?', brief: 'Read the Toasty Thermometer in the air and in space over Tessel.', reward: 3000, unlocks: ['sniff', 'spark', 'adapt'],
    tip: 'Stick a thermometer on the pod. A button to take readings appears whenever there is something new to write down.', met: (_, n) => n.includes('thermo.tessel.air') && n.includes('thermo.tessel.low'),
  },
  {
    id: 'stroll', ch: 'sparks', name: 'Fresh air', brief: 'Land somewhere on Tessel, step outside and scoop up some soil.', reward: 3000, unlocks: ['roller'],
    tip: 'Once the ship stands still, a button lets a Bolt step outside. Another one appears when there is something worth scooping.', met: (l) => did(l, 'note.scoop.tessel') > 0,
  },
  {
    id: 'orbit', ch: 'round', name: 'All the way round', brief: 'Reach orbit around Tessel, with the whole path above 60 km.', reward: 8000, unlocks: ['srbL', 'tankMS', 'tankM1', 'decM', 'noseM'],
    tip: 'Going sideways fast matters more than going high. Porch Light has the reach, and the tutorial shows how to fly it.', met: (l) => l.orbited, gift: 'The autopilot has been watching. From now on it can fly a rocket to orbit for you.',
  },
  {
    id: 'float', ch: 'round', name: 'Nothing underfoot', brief: 'Send a Bolt outside in space and get them back aboard.', reward: 5000, unlocks: ['rcs', 'port'],
    tip: 'Open the ship card and pick who goes. The stick puffs the jetpack toward the way the picture faces. Stay close, and climb in when the button appears.', met: (l) => did(l, 'spacewalk') > 0 && did(l, 'board') > 0,
  },
  {
    id: 'home', ch: 'round', name: 'Home for supper', brief: 'Orbit Tessel, then land back on it in one piece.', reward: 8000, unlocks: ['tankM2', 'kiln', 'corona', 'shieldM'],
    tip: 'Burn retrograde until your periapsis is near 20 km, drop everything below the heat shield, and hold retrograde through the heat.', met: (l) => l.home,
    gift: 'The autopilot has been watching. From now on it can bring a ship home from orbit and aim for the hangar.',
  },
  {
    id: 'far', ch: 'round', name: 'The long view', brief: 'Climb 1,000 km above Tessel.', reward: 7000, unlocks: ['eye', 'drogue'],
    tip: 'From low orbit, burn prograde for about 450 m/s and coast up to the top.', met: (l) => l.maxAlt >= 1e6,
  },
  {
    id: 'shake', ch: 'round', name: 'Shaking hands', brief: 'Dock two ships in orbit around Tessel.', reward: 14_000, unlocks: ['portR', 'hub'],
    tip: 'Put a ship with a Button Port into orbit and leave it there. Then send another one, choose the first as its destination on the map, and let the map suggest a burn to meet it.', met: (l) => did(l, 'dock.tessel') > 0,
  },
  {
    id: 'station', ch: 'round', name: 'Room for five', brief: 'Build a station in orbit: three or more docked pieces with room for five Bolts.', reward: 20_000, unlocks: ['lab', 'tankL'],
    tip: 'A Crossroads Hub with ports all round makes a good middle. Launch it first, then bring the cabins one at a time.', met: (l) => did(l, 'station') > 0,
  },
  {
    id: 'bull', ch: 'round', name: 'Back where we started', brief: 'Come home from orbit and land within 15 km of the launch pad.', reward: 12_000, unlocks: [],
    tip: 'Tessel turns under you. Burn on the far side of the world from the pad, and use the marked path on the map to judge where you will come down.', met: (l) => l.orbited && did(l, 'bullseye') > 0,
  },
  {
    id: 'flyby', ch: 'cinder', name: 'A wave at Cinder', brief: 'Pass within 500 km of Cinder.', reward: 14_000, unlocks: ['wick', 'leg'],
    tip: 'In low orbit, choose Cinder as your destination on the map and pull a prograde burn of about 750 m/s around the orbit until the paths meet.', met: (l) => near(l, 'cinder', 500_000),
  },
  {
    id: 'cinder', ch: 'cinder', name: 'Ash on your boots', brief: 'Land softly on Cinder.', reward: 25_000, unlocks: ['cabin', 'ear'],
    tip: 'Capture into a low orbit first. Kill your sideways speed, then keep the descent under control and touch down below 5 m/s with the legs out.', met: (l) => !!l.landed.cinder,
    gift: 'The autopilot has been watching. From now on it can land on other worlds for you.',
  },
  {
    id: 'flagC', ch: 'cinder', name: 'Somebody was here', brief: 'Walk on Cinder and plant a flag.', reward: 8000, unlocks: [],
    tip: 'Step outside after landing. Walk a little way off first, or the flag will be blown flat when you leave.', met: (l) => did(l, 'flag.cinder') > 0,
  },
  {
    id: 'return', ch: 'cinder', name: 'Long way back', brief: 'Land on Cinder, then land back on Tessel.', reward: 30_000, unlocks: ['legL'],
    tip: 'Leave Cinder backwards along its orbit so you fall toward Tessel, and aim for a periapsis near 25 km.', met: (l) => l.homeFromCinder,
  },
  {
    id: 'driveC', ch: 'cinder', name: 'Sunday drive', brief: 'Drive 2 km across Cinder.', reward: 18_000, unlocks: ['kettle'],
    tip: 'Four Skate Wheels under anything a Bolt can sit in make a rover. The wheels have to be the lowest part of it when it lands.', met: (l) => did(l, 'drive.cinder') >= 2000,
  },
  {
    id: 'earC', ch: 'cinder', name: 'Heart of ash', brief: 'Listen to the inside of Cinder with a Ground Ear.', reward: 9000, unlocks: [],
    tip: 'Fix a Ground Ear to a lander, set down gently and take a reading.', met: (_, n) => n.includes('ear.cinder.ground'),
  },
  {
    id: 'soilC', ch: 'cinder', name: 'Three kinds of rock', brief: 'Bring notes on all three kinds of ground on Cinder: flats, uplands and peaks.', reward: 20_000, unlocks: [],
    tip: 'Dark ground is lava, low and flat. Look at the height in the dashboard: uplands start at 250 m and peaks at 1,100 m. The rover saves a lot of walking.', met: (_, n) => ['flat', 'high', 'peak'].every((k) => n.includes(`scoop.cinder.${k}`)),
  },
  {
    id: 'nextC', ch: 'cinder', name: 'Good neighbours', brief: 'Land within 1 km of another ship that already stands on Cinder.', reward: 22_000, unlocks: [],
    tip: 'Choose the parked ship as your destination on the map. Come down steeply over it, and keep an eye on the pink marker in the picture.', met: (l) => did(l, 'near.cinder') > 0,
  },
  {
    id: 'dockC', ch: 'cinder', name: 'Lunch over the lava', brief: 'Dock two ships in orbit around Cinder.', reward: 24_000, unlocks: ['seat'],
    tip: 'Leave the way home in orbit and take only a small lander down. This saves so much propellant that everybody should do it.', met: (l) => did(l, 'dock.cinder') > 0,
  },
  {
    id: 'byWisp', ch: 'wisp', name: 'Is that ice?', brief: 'Pass within 300 km of Wisp.', reward: 16_000, unlocks: [],
    tip: 'Getting there takes about 800 m/s from low orbit, hardly more than Cinder, but the trip is much longer.', met: (l) => near(l, 'wisp', 300_000),
  },
  {
    id: 'wisp', ch: 'wisp', name: 'Walking on ice', brief: 'Land on Wisp, the far, icy moon.', reward: 40_000, unlocks: ['griddle'],
    tip: 'Wisp’s pull is so weak that you land at a crawl. Getting there takes a little more than Cinder does.', met: (l) => !!l.landed.wisp,
  },
  {
    id: 'flagW', ch: 'wisp', name: 'Small jump', brief: 'Plant a flag on Wisp.', reward: 10_000, unlocks: [],
    tip: 'One hop here lasts half a minute. Tap down on the jetpack if you would like to get on with your day.', met: (l) => did(l, 'flag.wisp') > 0,
  },
  {
    id: 'earW', ch: 'wisp', name: 'A lid on the sea', brief: 'Find out what is under the ice with a Ground Ear on Wisp.', reward: 14_000, unlocks: ['soup'],
    tip: 'Take a Ground Ear along and set down anywhere.', met: (_, n) => n.includes('ear.wisp.ground'),
  },
  {
    id: 'soupW', ch: 'wisp', name: 'Stone soup', brief: 'Cook one tonne of propellant on any moon.', reward: 26_000, unlocks: [],
    tip: 'The Stone Soup Pot goes on the side of a lander. Set down, let it work and speed time up. Wisp’s ice makes the best soup.', met: (l) => MOONS.some((m) => did(l, `soup.${m.id}`) >= 1000),
  },
  {
    id: 'homeW', ch: 'wisp', name: 'Snow in the hangar', brief: 'Land on Wisp, then come home to Tessel.', reward: 45_000, unlocks: ['trumpet'],
    tip: 'Leaving Wisp takes less than 200 m/s and falling back to Tessel takes a few hundred more. You will hit the air fast, so bring a full heat shield.', met: (l) => did(l, 'home.wisp') > 0,
  },
  {
    id: 'byCrumb', ch: 'crumb', name: 'Needle, meet haystack', brief: 'Pass within 100 km of Crumb.', reward: 18_000, unlocks: [],
    tip: 'Crumb is so small that you have to aim for it. Let the map suggest the burn, then suggest again half way to tidy it up.', met: (l) => near(l, 'crumb', 100_000),
  },
  {
    id: 'crumb', ch: 'crumb', name: 'Parking on a potato', brief: 'Land on Crumb.', reward: 40_000, unlocks: [],
    tip: 'You weigh about as much as a sandwich here. Stop above the ground, let the ship sink, and touch down slowly or it will bounce.', met: (l) => !!l.landed.crumb,
  },
  {
    id: 'soloC', ch: 'crumb', name: 'Look, no ship', brief: 'Put a Bolt into orbit around Crumb with nothing but the jetpack.', reward: 50_000, unlocks: [],
    tip: 'Hop, rise to about 3 km, then push sideways until you do 45 m/s. The orbit has to clear the hills all the way round. Save half the pack for coming down.', met: (l) => did(l, 'solo.crumb') > 0,
  },
  {
    id: 'biteC', ch: 'crumb', name: 'Something bit it', brief: 'Scoop up some soil from the floor of Crumb’s great bite.', reward: 24_000, unlocks: [],
    tip: 'The bite is the wide, pale hollow on one side. If you land outside, a Bolt can fly there with the jetpack.', met: (_, n) => n.includes('scoop.crumb.bite'),
  },
  {
    id: 'homeC', ch: 'crumb', name: 'Crumbs in the cockpit', brief: 'Land on Crumb, then come home to Tessel.', reward: 50_000, unlocks: ['cauldron'],
    tip: 'A cough is enough to leave Crumb. The way home costs about 250 m/s, and you will hit the air fast.', met: (l) => did(l, 'home.crumb') > 0,
  },
  {
    id: 'byFen', ch: 'fen', name: 'Orange blossom', brief: 'Pass within 300 km of Fen.', reward: 20_000, unlocks: ['boulder'],
    tip: 'Fen is the far moon with a thick coat of air. The trip takes days, so let the map suggest the burn and warp.', met: (l) => near(l, 'fen', 300_000),
  },
  {
    id: 'fen', ch: 'fen', name: 'Marmalade skies', brief: 'Land on Fen.', reward: 45_000, unlocks: [],
    tip: 'Fen’s air does the braking. Come in with a heat shield, open a parachute and you hardly need the engine at all.', met: (l) => !!l.landed.fen,
  },
  {
    id: 'driveF', ch: 'fen', name: 'Dune buggy', brief: 'Drive 3 km across Fen.', reward: 26_000, unlocks: [],
    tip: 'The dunes are long and smooth. Hold on to your antenna.', met: (l) => did(l, 'drive.fen') >= 3000,
  },
  {
    id: 'seaF', ch: 'fen', name: 'Not water', brief: 'Splash down in one of Fen’s seas.', reward: 30_000, unlocks: [],
    tip: 'The seas show up as dark patches on the map. A ship with a parachute floats down gently, and floats afterwards too.', met: (l) => did(l, 'sea.fen') > 0,
  },
  {
    id: 'homeF', ch: 'fen', name: 'Smells of lamp oil', brief: 'Land on Fen, then come home to Tessel.', reward: 60_000, unlocks: ['chuteL'],
    tip: 'The climb out through Fen’s thick air costs about 1,500 m/s. Engines made for space do badly near the ground there, so check the numbers under Fen in the hangar.', met: (l) => did(l, 'home.fen') > 0,
  },
  {
    id: 'byMarl', ch: 'marl', name: 'The far red dot', brief: 'Pass within 1,500 km of Marl.', reward: 30_000, unlocks: [],
    tip: 'Marl is more than twice as far away as Fen, and hardly costs more to reach. Pack a good book and warp.', met: (l) => near(l, 'marl', 1_500_000),
  },
  {
    id: 'hoop', ch: 'marl', name: 'Through the hoop', brief: 'Fly through Marl’s rings.', reward: 25_000, unlocks: [],
    tip: 'Any path that crosses the rings will do. The gravel is spread so thin that you will not feel a thing.', met: (l) => did(l, 'ring.marl') > 0,
  },
  {
    id: 'marl', ch: 'marl', name: 'End of the line', brief: 'Land on Marl.', reward: 70_000, unlocks: [],
    tip: 'The air is thin. It will take most of your speed and a parachute will take some more, but the last 20 m/s are up to the engine.', met: (l) => !!l.landed.marl,
  },
  {
    id: 'canyonM', ch: 'marl', name: 'Mind the step', brief: 'Scoop up some soil from the floor of Marl’s great canyon.', reward: 45_000, unlocks: [],
    tip: 'The canyon shows from orbit as a long, pale scar with steps down both sides. Its floor is wide, so aim for the middle.', met: (_, n) => n.includes('scoop.marl.canyon'),
  },
  {
    id: 'kettleM', ch: 'marl', name: 'Is it still warm?', brief: 'Scoop up some soil inside the mouth of Old Kettle.', reward: 60_000, unlocks: [],
    tip: 'Old Kettle is the giant volcano, more than 8 km tall. There is hardly any air up there, so save fuel for the landing.', met: (_, n) => n.includes('scoop.marl.kettle'),
  },
  {
    id: 'homeM', ch: 'marl', name: 'There and back again', brief: 'Land on Marl, then come home to Tessel.', reward: 150_000, unlocks: [],
    tip: 'Leaving costs about 1,700 m/s from the ground to the way home. Long Goodbye, one of the ready-made rockets, can do it with a little to spare.', met: (l) => did(l, 'home.marl') > 0,
  },
  {
    id: 'notes', ch: 'far', name: 'Dear diary', brief: 'Fill 20 pages of the logbook.', reward: 20_000, unlocks: [],
    tip: 'Every instrument has something different to say on the ground, in the air, close above a world and far from it. The logbook shows what is missing.', met: (_, n) => pages(n).length >= 20,
  },
  {
    id: 'knowT', ch: 'far', name: 'Home, thoroughly', brief: 'Fill in everything there is to know about Tessel.', reward: 25_000, unlocks: [],
    tip: 'The ice caps and the peaks are the hard ones. Fly there, or drop in from orbit.', met: (_, n) => about(n, 'tessel') >= NOTES.filter((x) => x.body === 'tessel').length,
  },
  {
    id: 'two', ch: 'far', name: 'While we’re out here', brief: 'Land on two different moons in one flight.', reward: 60_000, unlocks: [],
    tip: 'Going from moon to moon costs less than going home in between. A drink at a station on the way helps too.', met: (l) => MOONS.filter((m) => l.landed[m.id]).length >= 2,
  },
  {
    id: 'moonbase', ch: 'far', name: 'Somewhere to hang a hat', brief: 'Build a station around any moon: three docked pieces with room for five Bolts.', reward: 50_000, unlocks: [],
    tip: 'It can fly there in one piece if the engine is strong enough and you are patient.', met: (l) => MOONS.some((m) => did(l, `station.${m.id}`) > 0),
  },
  {
    id: 'three', ch: 'far', name: 'The whole set', brief: 'Land on Cinder, Wisp and Fen in one flight, then come home.', reward: 120_000, unlocks: [],
    tip: 'Nobody in the hangar thinks this can be done, and they have started baking a cake just in case.', met: (l) => BIG.every((m) => l.landed[m]) && did(l, 'home.far') > 0,
  },
  {
    id: 'all', ch: 'far', name: 'The last page', brief: 'Fill the whole logbook.', reward: 150_000, unlocks: [],
    tip: 'When this is done there is nothing left to teach you.', met: (_, n) => pages(n).length >= NOTES.length,
  },
];

/** The hangar fund tops the player up to this much between flights, so a string of crashes never ends the game. */
const FLOOR: [string, number][] = [['wisp', 32_000], ['cinder', 26_000], ['flyby', 22_000], ['home', 20_000], ['orbit', 12_000], ['space', 9000], ['high', 6000]];
export const floorFunds = (c: Career): number => FLOOR.find(([id]) => c.done.includes(id))?.[1] ?? 5000;
export const REFUND = 0.8;
/** Less carting, more cogs: what a ship is worth that lands within reach of the hangar, metres. */
export const NEARBY = 30_000;
export const REFUND_NEAR = 0.95;

export interface Career {
  funds: number;
  done: string[];
  /** number of the latest launch */
  flight: number;
  /** flights already paid out for recovery, so an old quicksave cannot be cashed in twice */
  recovered: number[];
  /** how things stood just before the latest launch, for reverting */
  before: { /** false until it leaves the pad */ flown?: boolean; flight: number; funds: number; done: string[]; notes: string[]; jobs: Contract[] } | null;
  /** field notes in the logbook */
  notes: string[];
  /** jobs on offer or taken */
  jobs: Contract[];
  jobNo: number;
  jobsDone: number;
  /** the mission shown while flying, when the player picked one */
  pin: string | null;
}

export const newCareer = (): Career => ({ funds: 5000, done: [], flight: 0, recovered: [], before: null, notes: [], jobs: [], jobNo: 0, jobsDone: 0, pin: null });

/** Rebuild a career from storage, ignoring anything that does not make sense. */
export function parseCareer(raw: unknown): Career {
  const c = newCareer();
  if (!raw || typeof raw !== 'object') return c;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
  const ids = (v: unknown): string[] => (Array.isArray(v) ? MISSIONS.filter((m) => v.includes(m.id)).map((m) => m.id) : []);
  c.funds = num(r.funds, c.funds);
  c.done = ids(r.done);
  c.flight = num(r.flight, 0);
  if (Array.isArray(r.recovered)) c.recovered = r.recovered.filter((x): x is number => Number.isInteger(x));
  const b = r.before as Record<string, unknown> | null | undefined;
  if (b && typeof b === 'object') c.before = { flown: b.flown !== false, flight: num(b.flight, -1), funds: num(b.funds, c.funds), done: ids(b.done), notes: cleanBook(b.notes), jobs: parseContracts(b.jobs) };
  c.notes = cleanBook(r.notes);
  c.jobs = parseContracts(r.jobs);
  c.jobNo = num(r.jobNo, 0);
  c.jobsDone = num(r.jobsDone, 0);
  c.pin = typeof r.pin === 'string' && MISSIONS.some((m) => m.id === r.pin) && !c.done.includes(r.pin) ? r.pin : null;
  topUp(c);
  return c;
}

export function isUnlocked(c: Career, part: string): boolean {
  return STARTER.includes(part) || MISSIONS.some((m) => c.done.includes(m.id) && m.unlocks.includes(part));
}
export function lockNote(part: string): string {
  const m = MISSIONS.find((x) => x.unlocks.includes(part));
  if (m && !playable(m)) return `${PART[part].name} is in the full game`;
  return m ? `${PART[part].name} unlocks with the mission “${m.name}”` : '';
}
export const nextMission = (c: Career): Mission | null => MISSIONS.find((m) => m.id === c.pin && !c.done.includes(m.id)) ?? MISSIONS.find((m) => playable(m) && !c.done.includes(m.id)) ?? null;
/** Write new field notes in the logbook. Returns what they earn. */
export function addNotes(c: Career, list: Note[], bonus = 1): number {
  const fresh = list.filter((n) => !c.notes.includes(n.key));
  const pay = Math.round(fresh.reduce((s, n) => s + n.pay, 0) * bonus);
  c.notes.push(...fresh.map((n) => n.key));
  c.funds += pay;
  return pay;
}
/** Keep the job board full. True when something was added. */
export function fillJobs(c: Career): boolean {
  const list = freshContracts(c);
  c.jobs.push(...list);
  return list.length > 0;
}
export function finishJob(c: Career, id: number): Contract | null {
  const j = c.jobs.find((x) => x.id === id);
  if (!j) return null;
  c.jobs = c.jobs.filter((x) => x !== j);
  c.funds += j.pay;
  c.jobsDone++;
  return j;
}

/** Pay for a rocket. Returns the flight number. */
export function beginFlight(c: Career, cost: number): number {
  c.flight++;
  c.before = { flown: false, flight: c.flight, funds: c.funds, done: [...c.done], notes: [...c.notes], jobs: structuredClone(c.jobs) };
  c.funds -= cost;
  return c.flight;
}
/** One launch can become several ships, and each of them may come home. */
export const homeKey = (flight: number, ship: number): number => (flight ? flight * 1e6 + (ship % 1e6) : 0);
/** Has anything from this launch been paid out already? */
export const cashedIn = (c: Career, flight: number): boolean => c.recovered.some((r) => r === flight || Math.floor(r / 1e6) === flight);

/** Make the latest flight never have happened. False when it is too long ago for that. */
export function undoFlight(c: Career, flight: number): boolean {
  if (c.before?.flight !== flight || cashedIn(c, flight)) return false;
  c.funds = c.before.funds;
  c.done = [...c.before.done];
  c.jobsDone -= c.before.jobs.filter((j) => !c.jobs.some((k) => k.id === j.id)).length;
  c.jobs = structuredClone(c.before.jobs);
  c.notes = [...c.before.notes];
  c.before = null;
  // An old save of this flight can still be flown, but its rocket was refunded, so it pays nothing.
  c.recovered = [...c.recovered.slice(-199), flight];
  topUp(c);
  return true;
}
/** Tick off whatever the flight has achieved and pay for it. */
export function settle(c: Career, log: FlightLog, demo = DEMO): Mission[] {
  const fresh = MISSIONS.filter((m) => playable(m, demo) && !c.done.includes(m.id) && m.met(log, c.notes));
  for (const m of fresh) { c.done.push(m.id); c.funds += m.reward; }
  return fresh;
}
/** Money back for the parts that came home. */
export function recover(c: Career, key: number, types: string[], near = false): number {
  // Saves from before ships could be parked wrote down the bare flight number.
  if (c.recovered.includes(key) || c.recovered.includes(Math.floor(key / 1e6))) return 0;
  const back = Math.round(types.reduce((s, t) => s + PART[t].cost, 0) * (near ? REFUND_NEAR : REFUND));
  c.recovered = [...c.recovered.slice(-199), key];
  c.funds += back;
  return back;
}
/** `parked`: what the ships standing at home would fetch. */
export function topUp(c: Career, parked = 0): number {
  const add = Math.max(0, floorFunds(c) - c.funds - parked);
  c.funds += add;
  return add;
}
/** Every part is either free from the start or tied to a mission. */
export const orphanParts = (): string[] => PARTS.map((p) => p.id).filter((id) => !STARTER.includes(id) && !MISSIONS.some((m) => m.unlocks.includes(id)));
