/** Plays the tunes in `src/core/score.ts` on synthesised instruments. */
import { notes, TUNES, type Mood, type Voice } from '../core/score';

/** Partials as [pitch, loudness, seconds to fade], or a held note through a filter. */
const VOICES: Record<Voice, { ring?: [number, number, number][]; hold?: { type: OscillatorType; tone: number; attack: number }; loud: number }> = {
  box: { ring: [[1, 1, 1.5], [3.01, 0.22, 0.5]], loud: 0.085 },
  glass: { ring: [[1, 1, 2.6], [2.76, 0.2, 1.2], [5.4, 0.07, 0.4]], loud: 0.07 },
  bell: { ring: [[1, 1, 3], [2, 0.45, 2], [2.99, 0.2, 1.1], [4.2, 0.1, 0.5]], loud: 0.06 },
  pluck: { ring: [[1, 1, 0.5], [2, 0.4, 0.25], [4, 0.12, 0.1]], loud: 0.1 },
  reed: { hold: { type: 'square', tone: 2.4, attack: 0.22 }, loud: 0.034 },
  horn: { hold: { type: 'sawtooth', tone: 3, attack: 0.12 }, loud: 0.046 },
};
const hz = (semi: number): number => 110 * Math.pow(2, semi / 12);

export class Music {
  private out: GainNode;
  /** the tune playing now, with its own echo, so that the last one can fade away underneath */
  private now: { in: GainNode; echo: DelayNode } | null = null;
  private mood: Mood = 'flight';
  private bar = 0;
  private next = 0;
  private timer = 0;

  constructor(private c: BaseAudioContext, to: AudioNode) {
    this.out = c.createGain();
    this.out.connect(to);
  }

  setVolume(v: number): void { this.out.gain.setTargetAtTime(v * 0.55, this.c.currentTime, 0.1); }

  play(m: Mood): void {
    const c = this.c;
    const t = c.currentTime;
    this.mood = m;
    if (this.now) {
      const old = this.now;
      old.in.gain.cancelScheduledValues(t);
      old.in.gain.setTargetAtTime(0, t, 0.9);
      window.setTimeout(() => { old.in.disconnect(); old.echo.disconnect(); }, 9000);
      this.now = null;
    }
    if (m === 'flight') return;
    const fade = c.createGain();
    fade.gain.setValueAtTime(0, t);
    fade.gain.setTargetAtTime(1, t, 1.2);
    fade.connect(this.out);
    // A short dub-style echo makes the notes float.
    const echo = c.createDelay(2);
    echo.delayTime.value = Math.min(0.7, TUNES[m].bar / 8 * 1.5 % 0.75 + 0.2);
    const back = c.createGain();
    back.gain.value = 0.38;
    const dull = c.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1500;
    echo.connect(dull);
    dull.connect(back);
    back.connect(echo);
    dull.connect(fade);
    this.now = { in: fade, echo };
    this.bar = 0;
    this.next = t + 0.6;
  }

  /** Look at the clock now and then, and queue what is due. */
  run(): void { if (!this.timer) this.timer = window.setInterval(() => { if (this.c.state === 'running') this.queue(this.c.currentTime + 1.2); }, 400); }

  /** Queue every bar that begins before this time. */
  queue(until: number): void {
    if (this.mood === 'flight' || !this.now) return;
    const T = TUNES[this.mood];
    const { in: to, echo } = this.now;
    if (this.next < this.c.currentTime) this.next = this.c.currentTime + 0.1;
    while (this.next < until) {
      for (const n of notes(T, this.bar)) {
        const t = this.next + n.at * T.bar;
        const len = n.len * T.bar;
        const f = hz(n.pitch);
        if (n.kind === 'pad') this.pad(to, f, t, len, 0.05 * n.loud * T.pad);
        else if (n.kind === 'bass') this.ring(to, null, f, t + 0.01, 0.12 * n.loud, [[1, 1, Math.max(0.6, len)], [2, 0.3, len * 0.5]]);
        else {
          const v = VOICES[T.voice];
          if (v.ring) this.ring(to, echo, f, t + Math.random() * 0.012, v.loud * n.loud, v.ring);
          else if (v.hold) this.hold(to, echo, f / 2, t, len, v.loud * n.loud, v.hold);
        }
      }
      this.next += T.bar;
      this.bar++;
    }
  }

  /** An oscillator that cleans up after itself. */
  private osc(type: OscillatorType, f: number, t: number, end: number, to: AudioNode, cents = 0): void {
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = cents;
    o.connect(to);
    o.start(t);
    o.stop(end);
  }
  private low(f: number, to: AudioNode): BiquadFilterNode {
    const x = this.c.createBiquadFilter();
    x.type = 'lowpass';
    x.frequency.value = f;
    x.connect(to);
    return x;
  }

  private pad(to: AudioNode, f: number, t: number, len: number, v: number): void {
    const g = this.c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + len * 0.35);
    g.gain.linearRampToValueAtTime(v * 0.7, t + len * 0.8);
    g.gain.linearRampToValueAtTime(0, t + len * 1.35);
    g.connect(to);
    const x = this.low(420, g);
    x.frequency.setValueAtTime(420, t);
    x.frequency.linearRampToValueAtTime(980, t + len * 0.5);
    x.frequency.linearRampToValueAtTime(420, t + len * 1.35);
    this.osc('triangle', f, t, t + len * 1.4, x, -5);
    this.osc('sawtooth', f, t, t + len * 1.4, x, 4);
  }
  /** Struck: a bell, a string, a bar of glass. */
  private ring(to: AudioNode, echo: AudioNode | null, f: number, t: number, v: number, parts: [number, number, number][]): void {
    for (const [k, a, d] of parts) {
      const g = this.c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * a, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      g.connect(to);
      if (echo) g.connect(echo);
      this.osc('sine', f * k, t, t + d + 0.05, g);
    }
  }
  /** Blown: it swells, holds and lets go. */
  private hold(to: AudioNode, echo: AudioNode, f: number, t: number, len: number, v: number, how: { type: OscillatorType; tone: number; attack: number }): void {
    const g = this.c.createGain();
    const end = t + Math.max(len, how.attack * 2);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + how.attack);
    g.gain.linearRampToValueAtTime(v * 0.75, end - how.attack * 0.5);
    g.gain.linearRampToValueAtTime(0, end + 0.35);
    g.connect(to);
    g.connect(echo);
    const x = this.low(f * how.tone, g);
    this.osc(how.type, f, t, end + 0.4, x, -4);
    this.osc('triangle', f, t, end + 0.4, x, 5);
  }
}
