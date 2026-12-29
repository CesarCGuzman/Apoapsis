/** Quiet generative music: slow electric-organ chords with a sparse music-box line on top. */
type Mood = 'menu' | 'hangar' | 'flight' | 'space';

// Chords as semitones above A2. Each mood drifts through its own loop.
const LOOPS: Record<Mood, { chords: number[][]; bar: number; box: number; pad: number }> = {
  menu: { chords: [[0, 7, 11, 16], [5, 12, 16, 21], [9, 16, 19, 24], [7, 14, 17, 21]], bar: 6.4, box: 0.5, pad: 0.8 },
  hangar: { chords: [[3, 10, 14, 19], [8, 12, 15, 22], [1, 8, 12, 17], [10, 14, 17, 20]], bar: 4.6, box: 0.65, pad: 0.55 },
  flight: { chords: [], bar: 4, box: 0, pad: 0 },
  space: { chords: [[0, 7, 14, 19], [-2, 5, 12, 17], [-4, 3, 10, 19], [-2, 7, 10, 15]], bar: 9.5, box: 0.35, pad: 0.8 },
};
const hz = (semi: number): number => 110 * Math.pow(2, semi / 12);

export class Music {
  private out: GainNode;
  private fade: GainNode;
  private echo: DelayNode;
  private mood: Mood = 'flight';
  private bar = 0;
  private next = 0;
  private timer = 0;

  constructor(private c: AudioContext, to: AudioNode) {
    this.out = c.createGain();
    this.out.connect(to);
    this.fade = c.createGain();
    this.fade.gain.value = 0;
    this.fade.connect(this.out);
    // A short dub-style echo makes the plucks float.
    this.echo = c.createDelay(2);
    this.echo.delayTime.value = 0.46;
    const back = c.createGain();
    back.gain.value = 0.42;
    const dull = c.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1500;
    this.echo.connect(dull);
    dull.connect(back);
    back.connect(this.echo);
    dull.connect(this.fade);
  }

  setVolume(v: number): void { this.out.gain.setTargetAtTime(v * 0.55, this.c.currentTime, 0.1); }

  play(m: Mood): void {
    this.mood = m;
    const t = this.c.currentTime;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setTargetAtTime(LOOPS[m].chords.length ? 1 : 0, t, LOOPS[m].chords.length ? 1.6 : 0.9);
    this.bar = 0;
    this.next = Math.max(this.next, t + 0.4);
    if (!this.timer) this.timer = window.setInterval(() => this.plan(), 400);
  }

  /** Queue up a little ahead of the clock. */
  private plan(): void {
    const L = LOOPS[this.mood];
    const t = this.c.currentTime;
    if (this.next < t) this.next = t + 0.1;
    if (!L.chords.length || this.c.state !== 'running') return;
    while (this.next < t + 1.2) {
      const chord = L.chords[this.bar % L.chords.length];
      chord.forEach((n, i) => this.pad(hz(n), this.next + i * 0.05, L.bar, (0.052 - i * 0.007) * L.pad));
      this.pad(hz(chord[0] - 12), this.next, L.bar, 0.07 * L.pad);
      const steps = 8;
      for (let s = 0; s < steps; s++) {
        if (Math.random() > L.box * (s % 2 ? 0.6 : 1)) continue;
        const n = chord[1 + Math.floor(Math.random() * (chord.length - 1))] + 24 + (Math.random() < 0.2 ? 12 : 0);
        this.pluck(hz(n), this.next + (s / steps) * L.bar + Math.random() * 0.02, 0.05 + Math.random() * 0.03);
      }
      this.next += L.bar;
      this.bar++;
    }
  }

  private pad(f: number, t: number, len: number, v: number): void {
    const c = this.c;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + len * 0.35);
    g.gain.linearRampToValueAtTime(v * 0.7, t + len * 0.8);
    g.gain.linearRampToValueAtTime(0, t + len * 1.35);
    const x = c.createBiquadFilter();
    x.type = 'lowpass';
    x.frequency.setValueAtTime(420, t);
    x.frequency.linearRampToValueAtTime(980, t + len * 0.5);
    x.frequency.linearRampToValueAtTime(420, t + len * 1.35);
    x.connect(g);
    g.connect(this.fade);
    for (const [type, cents] of [['triangle', -5], ['sawtooth', 4]] as [OscillatorType, number][]) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = cents;
      o.connect(x);
      o.start(t);
      o.stop(t + len * 1.4);
    }
  }
  private pluck(f: number, t: number, v: number): void {
    const c = this.c;
    for (const [k, a, d] of [[1, 1, 1.4], [3.01, 0.22, 0.5]]) {
      const o = c.createOscillator();
      o.frequency.value = f * k;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * a, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g);
      g.connect(this.fade);
      g.connect(this.echo);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }
}
