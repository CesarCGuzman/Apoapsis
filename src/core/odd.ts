/** Oddities: things that have no business being where they are. Found by going there. */
import { BODIES, BodyId, SITE_DIR, toFixed } from './bodies';
import type { Sim } from './sim';
import { groundAt } from './terrain';
import { V3, addS, cross, norm, scale, sub, v3, len } from './vec';

export interface Odd {
  key: string;
  body: BodyId;
  id: string;
  name: string;
  /** what the logbook says before it is found */
  rumour: string;
  text: string;
  /** direction from the middle of the world, fixed to it */
  dir: V3;
  pay: number;
}

const DEG = Math.PI / 180;
const ll = (lat: number, lon: number): V3 => v3(Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.sin(lat * DEG), -Math.cos(lat * DEG) * Math.sin(lon * DEG));
/** A place some way from another, in metres north and east. */
function beside(b: BodyId, d: V3, north: number, east: number): V3 {
  const e = norm(cross(v3(0, 1, 0), d));
  const n = cross(d, e);
  return norm(addS(addS(d, n, north / BODIES[b].radius), e, east / BODIES[b].radius));
}
const RAW: [BodyId, string, string, V3, string, string][] = [
  ['tessel', 'teapot', 'The Great Teapot', beside('tessel', SITE_DIR, 1900, -1700), 'People in the hangar swear they can smell tea when the wind is from the north-west.',
    'Eleven metres to the lid and still warm. There is a visitors’ book. Every entry says “Who built this?” in the same handwriting.'],
  ['tessel', 'stones', 'Nine Stones and a Chair', v3(-0.7184275, -0.0137979, -0.695465), 'An hour’s walk south-west of the pad, says an old map, there is a circle. The map also says “bring a cushion”.',
    'Nine old stones in a ring, set out to follow the stars. In the tenth place there is a folding chair. It follows the stars as well.'],
  ['cinder', 'sock', 'The Other Sock', ll(0.4, 35), 'On the middle line of Cinder something is flapping, on a world with no wind.',
    'A washing line, two poles, one sock. So this is where they go.'],
  ['cinder', 'porridge', 'Porridge 1', v3(-0.8365275, -0.4156643, 0.3569944), 'The south of Cinder hums in B flat. Nobody has a machine there. Nobody admits to one.',
    'A very old probe with its nose in the ground and a biscuit tin for a hull. The paint says PORRIDGE 1. It is still counting something. It has got to nine million.'],
  ['wisp', 'post', 'The Letterbox', v3(-0.5086235, -0.0067263, -0.8609628), 'Every few years a postcard from Wisp turns up at the hangar. Nobody has ever sent one.',
    'A letterbox, freshly painted. The plate says: next collection, Tuesday. There is one card inside. It is addressed to you, and it says “Bring a coat”.'],
  ['wisp', 'harp', 'The Ice Harp', v3(0.2777866, 0.4976957, 0.8216651), 'A thin high note in the northern ice of Wisp, loudest at sunrise.',
    'Seventeen needles of ice, tallest in the middle. They crack a little as the sun warms them, always in the same order. It is a tune. It is not a very good tune.'],
  ['crumb', 'spoon', 'The Spoon', v3(0.927937, 0.3075893, 0.2105273), 'Something shiny stands beside the great bite in Crumb.',
    'A spoon, fourteen metres tall, stuck in the ground next to the biggest bite in the sky. Nobody said anything on the way back to the ship.'],
  ['crumb', 'mat', 'The Doormat', v3(-0.9360825, 0.0174515, 0.3513474), 'Pictures of the far side of Crumb show a perfect rectangle.',
    'It says WIPE YOUR FEET. Everybody did.'],
  ['fen', 'boat', 'The Rowing Boat', v3(0.7183692, 0, -0.6956621), 'Fishing is said to be very good on Fen, along the middle line. Who says so is not clear.',
    'A rowing boat pulled up on dry land, two oars, two mugs. One mug is empty. The other is full, and not frozen, and not explained.'],
  ['fen', 'lamp', 'The Street Lamp', v3(-0.2999905, 0.2802332, 0.9118525), 'A light in the northern dunes of Fen. It does not blink. It does not move. It is quite cosy.',
    'One street lamp, lit, with no street. A Bolt stood under it for a while and reports feeling very much like a detective.'],
  ['marl', 'door', 'The Door', v3(-0.9455186, 0, -0.3255682), 'Low over the middle line of Marl, a long shadow with four straight sides.',
    'A door in a frame, with nothing behind it but more Marl. It is locked. From the other side.'],
  ['marl', 'whistle', 'The Whistle', v3(-0.5606603, 0.2007596, 0.8033402), 'If the volcano is called Old Kettle, where is the whistle?',
    'Found it. Brass, nine metres long, blown off some time ago by the look of it. So the tea at home was no coincidence.'],
  ['marl', 'table', 'A Table for Six', ll(86, 0), 'The oldest rumour of all: at the top of Marl, somebody has laid a table.',
    'Six places, and six cards: Tessel, Cinder, Wisp, Crumb, Fen, Marl. The tea is cold, the cups are used, and there is a note. “Lovely to have had you all. Same time next billion years? Bring the spoon back.”'],
];
const PAY: Record<BodyId, number> = { tessel: 1000, cinder: 6000, wisp: 8000, crumb: 9600, fen: 10_400, marl: 16_000 };
export const ODDS: Odd[] = RAW.map(([body, id, name, dir, rumour, text]) => ({ key: `odd.${body}.${id}`, body, id, name, dir, rumour, text, pay: PAY[body] }));
export const oddIn = (book: Iterable<string>): number => { let n = 0; for (const k of book) if (k.startsWith('odd.')) n++; return n; };
/** Pages of the logbook proper. Oddities are extra. */
export const pages = (book: string[]): string[] => book.filter((k) => !k.startsWith('odd.'));

/** Close enough to look at it properly, metres. */
export const LOOK = 150;
/** Close enough to notice something without knowing where to look. */
export const NOTICE = 2500;
/** Feet of it relative to the middle of its world, fixed to the world. */
export const oddFoot = (o: Odd): V3 => scale(o.dir, BODIES[o.body].radius + groundAt(BODIES[o.body], o.dir).height);
export const oddGap = (s: Sim, o: Odd): number => (s.ship.body === o.body ? len(sub(toFixed(BODIES[o.body], s.ship.pos, s.time), oddFoot(o))) : Infinity);
/** Whether a picture from low above has shown where they are. */
export const charted = (book: ReadonlySet<string>, b: BodyId): boolean => book.has(`eye.${b}.low`);
/** What there is to see from here: near enough to notice, or shown by a picture and picked on the map. One right beside the ship comes first. */
export function oddNear(s: Sim, book: ReadonlySet<string>): Odd | null {
  let best: Odd | null = null;
  let bd = NOTICE;
  let picked: Odd | null = null;
  for (const o of ODDS) {
    if (o.body !== s.ship.body) continue;
    if (s.odd === o.key) picked = o;
    const d = book.has(o.key) ? Infinity : oddGap(s, o);
    if (d < bd) { bd = d; best = o; }
  }
  return bd < LOOK ? best : picked ?? best;
}
/** Flat ground beside an oddity, close enough to look and far enough to be polite. */
export const oddYard = (o: Odd): V3 => beside(o.body, o.dir, 60, 60);
