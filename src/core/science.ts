/** Field notes: what each instrument has to say about each place, and what it pays the first time. */
import { BODIES, BODY_LIST, BodyId, SITE_DIR, toFixed } from './bodies';
import { crewOf, isBolt } from './crew';
import { LOOK, ODDS, oddGap } from './odd';
import { PART } from './parts';
import { groundAt, inBite, inKettle } from './terrain';
import { dot, norm } from './vec';
import type { Sim } from './sim';

export type Gauge = 'thermo' | 'sniff' | 'ear' | 'eye' | 'scoop' | 'odd';
export type Where = 'ground' | 'air' | 'low' | 'high';

export const GAUGE: Record<Gauge, { name: string; verb: string }> = {
  thermo: { name: 'Toasty Thermometer', verb: 'Temperature' },
  sniff: { name: 'Air Sniffer', verb: 'Air sample' },
  ear: { name: 'Ground Ear', verb: 'Groundquake log' },
  eye: { name: 'Goggle Scope', verb: 'Picture' },
  scoop: { name: 'A Bolt with a scoop', verb: 'Soil sample' },
  odd: { name: 'A close look', verb: 'Oddity' },
};

/** [place, note]. The key of an entry is `gauge.body.place`. */
const RAW: Record<BodyId, Partial<Record<Gauge, [string, string][]>>> = {
  tessel: {
    thermo: [
      ['ground', 'Nice. The needle points at the picnic symbol.'],
      ['air', 'Colder with every kilometre. The Bolt who bet it would get warmer nearer the sun owes everyone soup.'],
      ['low', 'Hot side, cold side, hot side, cold side. The needle has asked for a rest.'],
      ['high', 'So far out that Tessel warms the ship about as much as a candle in the next room.'],
    ],
    sniff: [
      ['ground', 'Salt, wet grass, and a trace of launch smoke. The smoke is ours.'],
      ['air', 'Thin and clean. There is one feather in the filter, and nobody can explain it.'],
      ['low', 'Almost nothing, but not quite. These last few wisps are what slowly pulls low ships down.'],
    ],
    ear: [['ground', 'A steady hum, twice a minute. It turned out to be the hangar fridge. Below that: slow, deep and healthy.']],
    eye: [
      ['ground', 'A very sharp picture of the hangar roof. There is a kite on it. There has been a kite on it for years.'],
      ['low', 'You can see the launch pad from here. Somebody has painted HELLO on it in letters nobody was told about.'],
      ['high', 'The whole of Tessel in one frame: green, blue and a little lopsided. Three Bolts have asked for a copy.'],
    ],
    scoop: [
      ['shore', 'Sand, bits of shell and one very small crab, returned with an apology.'],
      ['plain', 'Good brown soil. It smells like every garden the Bolts have ever ruined.'],
      ['hill', 'Gravel with streaks of iron. Handy, if you are made of iron.'],
      ['peak', 'Bare rock, bent like toffee. These mountains are being pushed up from below, a fingernail a year.'],
      ['cap', 'Snow on snow on snow. The bottom layer is older than the hangar’s oldest sandwich.'],
      ['pad', 'Concrete, scorched on top. Under the scorch marks there are older scorch marks.'],
    ],
  },
  cinder: {
    thermo: [
      ['ground', 'Hot on top and freezing a hand’s width down. Keep moving and lift your feet.'],
      ['low', 'Warm rises off the day side like a pavement in summer.'],
      ['high', 'Cinder is a little warmer than sunlight alone can explain. Something inside is still cooling down.'],
    ],
    ear: [['ground', 'Tick. Tick. Tick. The crust is shrinking as it cools, like an oven after supper.']],
    eye: [
      ['ground', 'The horizon is so close that it looks drawn on. Tessel hangs above it and never sets.'],
      ['low', 'Old lava, smooth as poured gravy, with newer craters punched through it.'],
      ['high', 'One half dark, one half darker. Put together, the pictures show the lava came from a single huge spill.'],
    ],
    scoop: [
      ['flat', 'Fine black grit that sticks to everything. It is still coming out of the Bolts a week later.'],
      ['high', 'Pale, crumbly rock, much older than the lava below. This is what Cinder looked like before the spill.'],
      ['peak', 'Glass beads, thrown up by some long-ago splash and rained back down. They roll underfoot like marbles.'],
    ],
  },
  wisp: {
    thermo: [
      ['ground', 'The needle went to the bottom, looked for a way through and stayed there.'],
      ['low', 'Cold, with a thin warm line along each crack. The ice is leaking heat.'],
      ['high', 'Wisp throws back nearly all the sunlight that reaches it. That is why it shines so nicely and is so miserable to visit.'],
    ],
    ear: [['ground', 'Long groans and, far below, a slosh. There is water down there, and it is moving.']],
    eye: [
      ['ground', 'Ice towers, blue in the shade. One of them looks like a rabbit from this side only.'],
      ['low', 'The cracks line up on both sides like torn paper. The shell has slipped, and more than once.'],
      ['high', 'A faint halo of frost hangs round Wisp. The cracks have been puffing.'],
    ],
    scoop: [
      ['low', 'Clear ice with salt in it. Sea ice, then, from a sea with a lid on.'],
      ['plain', 'Frost as light as flour. One stamp and you stand in a cloud for five minutes.'],
      ['high', 'Ice so hard that the scoop bent. We are calling the scoop the sample.'],
    ],
  },
  crumb: {
    thermo: [
      ['ground', 'Lukewarm in the sun, bitter in the shade, and the shade is only ever a short walk away.'],
      ['low', 'It is too small to warm anything. The needle points at the ship instead, which is flattering.'],
      ['high', 'At this distance Crumb feels exactly like not having a moon there at all.'],
    ],
    ear: [['ground', 'Rattle. Rattle. It is not one rock but a great heap of them, leaning on each other and hoping for the best.']],
    eye: [
      ['ground', 'The horizon curves. You can see round the corner, and there is another corner behind it.'],
      ['low', 'One side has a bite out of it. Nobody has found the teeth.'],
      ['high', 'Lumpy, toasted and turning slowly. The picture has been filed under breakfast twice.'],
    ],
    scoop: [
      ['bite', 'Pale and dry, right from the middle. Whatever hit Crumb here nearly made it two crumbs.'],
      ['plain', 'Loose golden grit. Half the sample floated off while we were writing the label.'],
      ['high', 'Dark crust, baked hard by the sun over a very long time. It crunches.'],
    ],
  },
  fen: {
    thermo: [
      ['ground', 'Bitterly cold but perfectly even. The haze is a blanket, just not a warm one.'],
      ['air', 'The air warms a little half way up, where the haze drinks the sunlight.'],
      ['low', 'The night side is hardly colder than the day side. All that air takes the heat round with it.'],
      ['high', 'An orange ball with a soft edge. The needle reads the top of the haze and cannot see any deeper.'],
    ],
    sniff: [
      ['ground', 'Smells like a lamp that has just gone out. Do not strike a match. (It would not light. There is nothing to breathe.)'],
      ['air', 'Sticky brown specks. They clump, sink and fall as the slowest rain anyone has ever seen.'],
      ['low', 'Haze reaches all the way up here. The sniffer needed two washes.'],
    ],
    ear: [['ground', 'Wind over dunes, a low note that never stops. Beneath it, very faint: waves.']],
    eye: [
      ['ground', 'Everything is the colour of marmalade. The sun is a bright patch you can look straight at.'],
      ['low', 'A gap in the haze! Dunes in long straight rows, and a coast with a river running into it.'],
      ['high', 'Two layers of haze, one thin and blue, one thick and orange. The whole moon looks like a boiled sweet.'],
    ],
    scoop: [
      ['shore', 'Black sand, wet with something that is not water. It poured out of the scoop like syrup.'],
      ['dune', 'Dark grains, light as coffee. Every one of them fell out of the sky.'],
      ['high', 'Rounded pebbles of water ice, worn smooth by rivers. Here ice is what rocks are made of.'],
      ['peak', 'Old, clean ice with no dust on it. The rain washes the hilltops first.'],
    ],
  },
  marl: {
    thermo: [
      ['ground', 'Warm at the feet, freezing at the antenna. The air is too thin to share.'],
      ['air', 'Hot in front, cold behind, and all of it over in a few minutes.'],
      ['low', 'The canyon stays warm long after sunset. The volcano does not, whatever its name says.'],
      ['high', 'The rings are far colder than the world they go round. Nothing out there is in the sun for long.'],
    ],
    sniff: [
      ['ground', 'Rust and very old dust. About a sixth of the air we have at home, and none of the useful part.'],
      ['air', 'Fine red powder, all the way up. The filter now matches the ground.'],
      ['low', 'Something gritty. It appears the rings are falling in, one crumb at a time. No hurry.'],
    ],
    ear: [['ground', 'Tick. Tick. Tick. Small stones landing, somewhere, every few seconds, for ever.']],
    eye: [
      ['ground', 'A white arch from one horizon to the other. Nobody said anything for a while.'],
      ['low', 'The canyon goes down in steps, as if it had been built. It was not. Probably.'],
      ['high', 'Three rings and a gap. We counted twice, then just looked.'],
    ],
    scoop: [
      ['canyon', 'Pale layers, thin as pages. Water wrote these, a very long time ago.'],
      ['plain', 'Red dust, fine as flour. It will be in everything until we get home, and for some time after.'],
      ['high', 'Dark, heavy stone under a coat of red. A magnet picks up most of it.'],
      ['cap', 'Frost that smokes instead of melting. The sample is now an empty bag.'],
      ['kettle', 'Black glass from the mouth of Old Kettle. Stone cold. We checked with a hand first, then a thermometer.'],
    ],
  },
};

export interface Note { key: string; gauge: Gauge; body: BodyId; place: string; text: string; pay: number }

const PLACE: Record<string, string> = {
  ground: 'on the ground', air: 'in the air', low: 'from low above', shore: 'the shore', plain: 'the plains', hill: 'the hills', peak: 'the peaks', cap: 'the ice caps', pad: 'the launch pad', flat: 'the lava flats', dune: 'the dunes', bite: 'the great bite', canyon: 'the great canyon', kettle: 'inside Old Kettle',
};
export const placeName = (n: { gauge: Gauge; body: BodyId; place: string }): string =>
  n.gauge === 'odd' ? ODDS.find((o) => o.id === n.place)?.name ?? '' : n.gauge === 'scoop' && n.place === 'low' ? 'the hollows' : n.gauge === 'scoop' && n.place === 'high' ? 'the uplands' : n.place === 'high' ? 'from high above' : PLACE[n.place];

const WORTH: Record<Gauge, number> = { thermo: 1, sniff: 1.2, ear: 2, eye: 1.4, scoop: 1.6, odd: 4 };
const FAR: Record<BodyId, number> = { tessel: 250, cinder: 1500, wisp: 2000, crumb: 2400, fen: 2600, marl: 4000 };
export const NOTES: Note[] = BODY_LIST.flatMap((b) => (Object.entries(RAW[b.id]) as [Gauge, [string, string][]][]).flatMap(([gauge, list]) =>
  list.map(([place, text]) => ({ key: `${gauge}.${b.id}.${place}`, gauge, body: b.id, place, text, pay: Math.round((WORTH[gauge] * FAR[b.id]) / 50) * 50 }))));
const ODD_NOTES: Note[] = ODDS.map((o) => ({ key: o.key, gauge: 'odd', body: o.body, place: o.id, text: o.text, pay: o.pay }));
const BY_KEY = new Map([...NOTES, ...ODD_NOTES].map((n) => [n.key, n]));

/** Below this height above the ground counts as close to a world. */
const NEAR: Record<BodyId, number> = { tessel: 200_000, cinder: 60_000, wisp: 40_000, crumb: 15_000, fen: 100_000, marl: 150_000 };

export function whereIs(s: Sim): Where {
  const v = s.ship;
  if (v.rest || (isBolt(v) && s.walkGround)) return 'ground';
  const b = s.body;
  if (b.atmo && s.altitude < b.atmo.top) return 'air';
  return s.altitude < NEAR[b.id] ? 'low' : 'high';
}

/** The kind of country underfoot. Null on open water. */
export function countryAt(s: Sim): string | null {
  const b = s.body;
  const d = norm(toFixed(b, s.ship.pos, s.time));
  const g = groundAt(b, d);
  if (g.water) return null;
  const h = g.height;
  if (b.id === 'tessel') {
    if (dot(d, SITE_DIR) > 1 - 4e-10) return 'pad';
    if (Math.abs(d.y) > 0.86) return 'cap';
    return h < 25 ? 'shore' : h < 500 ? 'plain' : h < 1800 ? 'hill' : 'peak';
  }
  if (b.id === 'cinder') return h < 250 ? 'flat' : h < 1100 ? 'high' : 'peak';
  if (b.id === 'wisp') return h < -150 ? 'low' : h < 350 ? 'plain' : 'high';
  if (b.id === 'crumb') return inBite(d) ? 'bite' : h < 500 ? 'plain' : 'high';
  if (b.id === 'marl') return inKettle(d) ? 'kettle' : Math.abs(d.y) > 0.88 ? 'cap' : h < -1700 ? 'canyon' : h < 700 ? 'plain' : 'high';
  return h < 40 ? 'shore' : h < 450 ? 'dune' : h < 1000 ? 'high' : 'peak';
}

/** Notes that could be written from here right now and are not in the book yet. */
export function openNotes(s: Sim, book: ReadonlySet<string>): Note[] {
  const v = s.ship;
  if (s.over || s.launched === null || !v.parts.length) return [];
  const at = whereIs(s);
  const keys: string[] = [];
  if (isBolt(v)) {
    const land = at === 'ground' ? countryAt(s) : null;
    if (land) keys.push(`scoop.${v.body}.${land}`);
  } else {
    const have = new Set(v.parts.map((p) => PART[p.type].gauge).filter((g) => !!g));
    for (const g of have) keys.push(`${g}.${v.body}.${at}`);
  }
  if (at === 'ground') keys.push(...ODDS.filter((o) => oddGap(s, o) < LOOK).map((o) => o.key));
  return keys.filter((k) => !book.has(k)).map((k) => BY_KEY.get(k)).filter((n): n is Note => !!n);
}

/** What a set of notes earns: half as much again with a Bolt at work in a Study Cabin. */
export function noteBonus(s: Sim): number { return s.ship.parts.some((p) => p.type === 'lab' && crewOf(p).length) ? 1.5 : 1; }

/** Write the notes down in the flight's own log, where missions look. */
export function logNotes(s: Sim, list: Note[]): void {
  for (const n of list) {
    if (n.gauge === 'odd') { s.count('odd'); if (s.odd === n.key) s.odd = null; continue; }
    s.count('note');
    s.count(`note.${n.body}`);
    s.count(`note.${n.gauge}`);
    s.count(`note.${n.gauge}.${n.body}`);
  }
}
export const cleanBook = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter((k): k is string => typeof k === 'string' && BY_KEY.has(k)))] : []);
export const bodyNotes = (b: BodyId): Note[] => NOTES.filter((n) => n.body === b);
export const bodyName = (b: BodyId): string => BODIES[b].name;
