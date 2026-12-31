/** The game's tunes, written down as notes. `src/audio/music.ts` plays them. */
import type { BodyId } from './bodies';

export type Voice = 'box' | 'glass' | 'bell' | 'pluck' | 'reed' | 'horn';
export type Mood = 'menu' | 'hangar' | 'flight' | BodyId;
export interface Note { kind: 'pad' | 'bass' | 'tune'; /** semitones above A2 */ pitch: number; /** both in bars */ at: number; len: number; loud: number }

/** Four bars. Chords are steps of the scale. In a line each sign is one step of time: a letter or digit is a note (a is 10), - holds it, . is silence. */
interface Verse { chords: number[]; line: string[] }
export interface Tune {
  /** semitones above A2 */
  key: number;
  scale: number[];
  /** seconds in a bar */
  bar: number;
  voice: Voice;
  pad: number;
  /** when in the bar the low note sounds */
  bass: number[];
  /** a and b are verses; o is a's chords with only a few loose notes; _ is a bar of silence */
  form: string;
  a: Verse;
  b: Verse;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const MIXO = [0, 2, 4, 5, 7, 9, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];

/** The rising call 0 2 4 7 is the game's own theme. Every world's tune hides it somewhere. */
export const TUNES: Record<Exclude<Mood, 'flight'>, Tune> = {
  menu: {
    key: 0, scale: MAJOR, bar: 4.4, voice: 'box', pad: 0.8, bass: [0], form: 'oaabaob_',
    a: { chords: [0, 4, 5, 3], line: ['0.2.4.7-', '--6.4.--', '5.7.9.7-', '--5.4.2.'] },
    b: { chords: [3, 4, 0, 5], line: ['7-5-7-9-', '8-6-4---', '7.4.2.4.', '5---4-2-'] },
  },
  // Somebody whistling at the workbench.
  hangar: {
    key: 5, scale: MIXO, bar: 2.8, voice: 'pluck', pad: 0.45, bass: [0, 0.375, 0.5], form: 'oaabao_ba____',
    a: { chords: [0, 6, 3, 0], line: ['0.24..7.', '6.4..6..', '5.35..7.', '4..2.0..'] },
    b: { chords: [3, 0, 6, 4], line: ['7..75.3.', '4.24....', '6..64.1.', '4.5.6.8.'] },
  },
  // Home from above: wide and bright.
  tessel: {
    key: 3, scale: LYDIAN, bar: 6, voice: 'bell', pad: 0.8, bass: [0], form: 'oabo______',
    a: { chords: [0, 5, 0, 4], line: ['0-2-4---', '7---5---', '7-4-2---', '6-------'] },
    b: { chords: [5, 1, 3, 0], line: ['9---7---', '8-5-----', '7-6-5---', '4-------'] },
  },
  // Ash and old footprints.
  cinder: {
    key: 0, scale: DORIAN, bar: 6.8, voice: 'box', pad: 0.8, bass: [0], form: 'oaobo______',
    a: { chords: [0, 3, 0, 6], line: ['0-..2-4-', '7---5---', '7-..4-2-', '....1---'] },
    b: { chords: [5, 3, 4, 0], line: ['7---5---', '..5-3---', '6---4---', '..2-0---'] },
  },
  // Ice.
  wisp: {
    key: 7, scale: LYDIAN, bar: 5.6, voice: 'glass', pad: 0.6, bass: [], form: 'oabao______',
    a: { chords: [0, 4, 2, 1], line: ['7.4.2.0.', '8.6.4...', '9.6.4.2.', '8.5.....'] },
    b: { chords: [5, 2, 1, 0], line: ['0.2.4.7.', '....9---', '8...5...', '7-------'] },
  },
  // Too small to take seriously: a waltz.
  crumb: {
    key: 5, scale: MAJOR, bar: 2.4, voice: 'pluck', pad: 0.4, bass: [0], form: 'aabao___aaba____________',
    a: { chords: [0, 4, 3, 0], line: ['0.2.4.', '7.6.4.', '5.3.5.', '4...2.'] },
    b: { chords: [5, 1, 4, 4], line: ['9.7.5.', '8.5.3.', '6.4.6.', '8.....'] },
  },
  // Fog, slow water, something calling a long way off.
  fen: {
    key: -2, scale: PHRYGIAN, bar: 7.4, voice: 'reed', pad: 0.9, bass: [0, 0.75], form: 'oaobo______',
    a: { chords: [0, 1, 0, 6], line: ['....4---', '5---3---', '..2-0---', '1-------'] },
    b: { chords: [5, 0, 3, 0], line: ['0-2-4---', '7---4---', '7---5---', '4-------'] },
  },
  // Rust, canyons and a very long way home.
  marl: {
    key: -4, scale: MINOR, bar: 5.4, voice: 'horn', pad: 0.9, bass: [0, 0.5, 0.75], form: 'oaaboab________',
    a: { chords: [0, 5, 2, 6], line: ['0-2-4---', '7---5---', '6-4-2---', '1---3---'] },
    b: { chords: [3, 0, 5, 4], line: ['7-5-3---', '4-2-4---', '7-9-7---', '8---6---'] },
  },
};

/** Semitones above A2 of a step of the scale, any number of octaves up or down. */
const step = (t: Tune, n: number): number => t.key + t.scale[((n % 7) + 7) % 7] + 12 * Math.floor(n / 7);

/** How many bars until the tune starts again. */
export const bars = (t: Tune): number => [...t.form].reduce((n, c) => n + (c === '_' ? 1 : 4), 0);

/** Every note that begins in one bar. */
export function notes(t: Tune, bar: number, rnd: () => number = Math.random): Note[] {
  let b = ((bar % bars(t)) + bars(t)) % bars(t);
  let part = '_';
  for (const c of t.form) {
    part = c;
    const n = c === '_' ? 1 : 4;
    if (b < n) break;
    b -= n;
  }
  if (part === '_') return [];
  const v = part === 'b' ? t.b : t.a;
  const root = v.chords[b];
  const out: Note[] = [];
  // Root, fifth, tenth and, for colour, the seventh on every other bar.
  const chord = [root, root + 4, root + 9, ...(b % 2 ? [] : [root + 6])];
  chord.forEach((n, i) => out.push({ kind: 'pad', pitch: step(t, n), at: i * 0.008, len: 1, loud: 1 - i * 0.14 }));
  t.bass.forEach((at, i) => out.push({ kind: 'bass', pitch: step(t, root + (i === 1 ? 4 : 0)) - 12, at, len: (t.bass[i + 1] ?? 1) - at, loud: i ? 0.6 : 1 }));
  const line = v.line[b];
  const n = line.length;
  if (part === 'o') {
    for (let i = 0; i < n; i += 2) if (rnd() < 0.3) out.push({ kind: 'tune', pitch: step(t, chord[Math.floor(rnd() * chord.length)] % 7 + 7) + 24, at: i / n, len: 2 / n, loud: 0.45 });
    return out;
  }
  for (let i = 0; i < n; i++) {
    if (line[i] === '.' || line[i] === '-') continue;
    let j = i + 1;
    while (line[j] === '-') j++;
    out.push({ kind: 'tune', pitch: step(t, parseInt(line[i], 36)) + 24, at: i / n, len: (j - i) / n, loud: i ? 0.8 : 1 });
  }
  return out;
}
