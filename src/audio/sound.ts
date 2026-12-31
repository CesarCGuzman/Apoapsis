/** Every sound in the game, synthesised on the fly. Nothing plays until the first click or key press. */
import type { Mood } from '../core/score';
import { Music } from './music';

export type UiSound = 'click' | 'pick' | 'place' | 'remove' | 'deny' | 'mission' | 'soi' | 'warp' | 'save' | 'alarm' | 'shutter';
export type WorldSound = 'ignite' | 'flameout' | 'decouple' | 'chute' | 'chuteOpen' | 'explode' | 'touchdown' | 'splash' | 'legs' | 'broke' | 'dock' | 'undock' | 'bump' | 'puff' | 'flag';

/** What the flight sounds like right now. */
export interface Mix {
  /** 0..1 thrust of liquid engines and of solids, scaled by size */
  liquid: number;
  solid: number;
  /** how much air there is to carry sound, 0 in vacuum to 1 at sea level */
  air: number;
  /** dynamic pressure, Pa */
  wind: number;
  /** 0..1 reentry heating */
  plasma: number;
}

const SILENT: Mix = { liquid: 0, solid: 0, air: 0, wind: 0, plasma: 0 };

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** sound that travels through air */
  private outside!: GainNode;
  /** sound that reaches the crew through the hull, even in vacuum */
  private hull!: GainNode;
  private uiBus!: GainNode;
  private noise!: AudioBuffer;
  private rumble!: AudioBuffer;
  private engine!: { gain: GainNode; tone: BiquadFilterNode; sub: GainNode; hiss: GainNode };
  private booster!: { gain: GainNode };
  private windGain!: GainNode;
  private windTone!: BiquadFilterNode;
  private plasmaGain!: GainNode;
  private music: Music | null = null;
  private volume = 0.7;
  private musicVolume = 0.35;
  private mood: Mood = 'menu';
  private trying: Mood | null = null;
  private lastMix = SILENT;

  constructor() {
    const wake = (): void => {
      this.start();
      // iPhones also report "interrupted", after a call for example.
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume();
    };
    window.addEventListener('pointerdown', wake, { capture: true });
    // A finger only counts as permission to play sound once it lifts.
    window.addEventListener('pointerup', wake, { capture: true });
    window.addEventListener('touchend', wake, { capture: true, passive: true });
    window.addEventListener('keydown', wake, { capture: true });
    // Stay quiet while the tab is hidden.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private start(): void {
    if (this.ctx) return;
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx;
    const gain = (v: number, to: AudioNode): GainNode => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -14;
    squash.ratio.value = 5;
    squash.connect(c.destination);
    this.master = gain(this.volume, squash);
    this.outside = gain(1, this.master);
    const muffle = c.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 130;
    muffle.connect(this.master);
    this.hull = gain(0.16, muffle);
    this.uiBus = gain(0.55, this.master);

    // White noise, and brown noise for deep rumbles.
    const n = c.sampleRate * 3;
    this.noise = c.createBuffer(1, n, c.sampleRate);
    this.rumble = c.createBuffer(1, n, c.sampleRate);
    const w = this.noise.getChannelData(0);
    const b = this.rumble.getChannelData(0);
    let y = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      y = y * 0.985 + w[i] * 0.12;
      b[i] = y;
    }
    // Fold the end into the start so the loops have no click.
    const f = Math.floor(c.sampleRate * 0.2);
    for (const d of [w, b]) for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * Math.sqrt(k) + d[n - f + i] * Math.sqrt(1 - k); }
    const loop = (buf: AudioBuffer, rate = 1): AudioBufferSourceNode => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.loopEnd = (n - f) / c.sampleRate;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * 2);
      return s;
    };
    const filter = (type: BiquadFilterType, freq: number, q: number, to: AudioNode): BiquadFilterNode => {
      const x = c.createBiquadFilter();
      x.type = type; x.frequency.value = freq; x.Q.value = q; x.connect(to);
      return x;
    };

    // Liquid engines: a deep body, a midrange roar and a little hiss.
    const eg = gain(0, this.outside);
    eg.connect(this.hull);
    const tone = filter('lowpass', 420, 0.6, eg);
    loop(this.rumble, 1).connect(gain(1.5, tone));
    const sub = gain(0.8, eg);
    loop(this.rumble, 0.36).connect(filter('lowpass', 90, 0.8, sub));
    const hiss = gain(0.05, eg);
    loop(this.noise, 1).connect(filter('bandpass', 1500, 0.5, hiss));
    this.engine = { gain: eg, tone, sub, hiss };
    // Solids crackle.
    const bg = gain(0, this.outside);
    bg.connect(this.hull);
    loop(this.rumble, 1.7).connect(filter('lowpass', 900, 0.7, gain(1.3, bg)));
    const crackle = c.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.abs(x) > 0.55 ? Math.sign(x) * (Math.abs(x) - 0.55) * 2.2 : 0; }
    crackle.curve = curve;
    loop(this.rumble, 5.2).connect(crackle);
    crackle.connect(filter('bandpass', 1100, 0.6, gain(1.1, bg)));
    this.booster = { gain: bg };

    this.windGain = gain(0, this.outside);
    this.windTone = filter('bandpass', 500, 0.7, this.windGain);
    loop(this.noise, 0.8).connect(this.windTone);
    this.plasmaGain = gain(0, this.master);
    loop(this.rumble, 2.3).connect(filter('bandpass', 260, 0.5, this.plasmaGain));

    this.music = new Music(c, squash);
    this.music.setVolume(this.musicVolume);
    this.music.play(this.trying ?? this.mood);
    this.music.run();
    this.flight(this.lastMix);
  }

  setVolumes(sfx: number, music: number): void {
    this.volume = sfx;
    this.musicVolume = music;
    if (this.ctx) this.master.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05);
    this.music?.setVolume(music);
  }
  setMood(m: Mood): void {
    if (m === this.mood) return;
    this.mood = m;
    if (!this.trying) this.music?.play(m);
  }
  /** Play one tune from its start, whatever is going on, or `null` for the one that belongs here. */
  listen(m: Mood | null): void {
    if (m === this.trying) return;
    this.trying = m;
    this.music?.play(m ?? this.mood);
  }

  /** Update the continuous sounds. */
  flight(m: Mix): void {
    this.lastMix = m;
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const to = (p: AudioParam, v: number, k = 0.08): void => { p.setTargetAtTime(v, t, k); };
    to(this.outside.gain, m.air, 0.12);
    to(this.engine.gain.gain, m.liquid * 0.95, 0.06);
    to(this.engine.tone.frequency, 160 + 520 * m.liquid * (0.35 + 0.65 * m.air));
    to(this.booster.gain.gain, m.solid * 0.8, 0.08);
    const q = Math.min(1, m.wind / 26_000);
    to(this.windGain.gain, Math.sqrt(q) * 0.24, 0.2);
    to(this.windTone.frequency, 260 + 900 * q, 0.2);
    to(this.plasmaGain.gain, m.plasma * 0.7, 0.25);
  }
  quiet(): void { this.flight(SILENT); }

  // ---- one-shots

  private env(peak: number, attack: number, decay: number, to: AudioNode, at = 0): GainNode {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(to);
    return g;
  }
  private burst(buf: AudioBuffer, type: BiquadFilterType, f0: number, f1: number, peak: number, attack: number, decay: number, to: AudioNode, at = 0, rate = 1): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const x = c.createBiquadFilter();
    x.type = type;
    x.frequency.setValueAtTime(f0, t);
    x.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    s.connect(x);
    x.connect(this.env(peak, attack, decay, to, at));
    s.start(t, Math.random() * 1.5, attack + decay + 0.1);
  }
  private tone(type: OscillatorType, f0: number, f1: number, peak: number, attack: number, decay: number, to: AudioNode, at = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    o.connect(this.env(peak, attack, decay, to, at));
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  /** Something happening to the rocket. Heard through the air, and faintly through the hull. */
  world(s: WorldSound, size = 1, loud = 1): void {
    if (!this.ctx) return;
    const both = this.ctx.createGain();
    both.gain.value = loud;
    both.connect(this.outside);
    both.connect(this.hull);
    setTimeout(() => both.disconnect(), 5000);
    const k = Math.min(1.6, Math.max(0.4, size));
    switch (s) {
      case 'ignite': this.burst(this.rumble, 'lowpass', 1400, 200, 1.2, 0.02, 0.55, both); this.burst(this.noise, 'highpass', 900, 2400, 0.12, 0.01, 0.3, both); break;
      case 'flameout': for (const [i, a] of [0, 0.09, 0.2].entries()) this.burst(this.rumble, 'lowpass', 700 - i * 160, 160, 0.7 - i * 0.18, 0.01, 0.12, both, a); break;
      case 'decouple': this.tone('square', 170, 60, 0.35, 0.004, 0.09, both); this.burst(this.noise, 'bandpass', 2600, 700, 0.5, 0.004, 0.22, both); this.burst(this.rumble, 'lowpass', 500, 90, 1, 0.005, 0.35, both); break;
      case 'chute': this.burst(this.noise, 'bandpass', 700, 2600, 0.45, 0.03, 0.4, both); break;
      case 'chuteOpen': this.burst(this.rumble, 'lowpass', 900, 120, 1.5, 0.05, 0.5, both); this.burst(this.noise, 'bandpass', 1400, 400, 0.3, 0.04, 0.35, both); break;
      case 'explode': this.tone('sine', 95, 28, 0.9 * k, 0.005, 0.7, both); this.burst(this.rumble, 'lowpass', 2400, 90, 2.2 * k, 0.005, 1.1 + k * 0.5, both); this.burst(this.noise, 'bandpass', 1800, 300, 0.45 * k, 0.004, 0.4, both); break;
      case 'touchdown': this.tone('sine', 88, 38, 0.8 * k, 0.005, 0.2, both); this.burst(this.rumble, 'lowpass', 420, 90, 1.2 * k, 0.004, 0.3, both); break;
      case 'splash': this.burst(this.noise, 'bandpass', 900, 2400, 0.5, 0.03, 0.9, both); this.burst(this.rumble, 'lowpass', 700, 140, 1, 0.02, 0.6, both); break;
      case 'legs': this.tone('sawtooth', 140, 210, 0.09, 0.04, 0.5, both); this.tone('square', 95, 70, 0.2, 0.004, 0.06, both, 0.52); break;
      case 'dock': this.tone('square', 120, 70, 0.4, 0.004, 0.1, both); this.burst(this.rumble, 'lowpass', 500, 100, 1.1, 0.004, 0.3, both); this.tone('sawtooth', 90, 180, 0.1, 0.05, 0.6, both, 0.2); this.tone('square', 140, 90, 0.3, 0.004, 0.08, both, 0.85); break;
      case 'undock': this.tone('sawtooth', 180, 90, 0.1, 0.03, 0.35, both); this.tone('square', 150, 80, 0.3, 0.004, 0.08, both, 0.36); this.burst(this.noise, 'bandpass', 2200, 900, 0.35, 0.004, 0.25, both, 0.36); break;
      case 'bump': this.tone('sine', 130, 60, 0.6 * k, 0.004, 0.15, both); this.burst(this.rumble, 'lowpass', 700, 150, 1 * k, 0.003, 0.2, both); break;
      case 'flag': this.tone('triangle', 300, 90, 0.4, 0.003, 0.12, both); this.burst(this.rumble, 'lowpass', 600, 150, 0.6, 0.003, 0.16, both); this.burst(this.noise, 'bandpass', 1200, 500, 0.12, 0.05, 0.5, both, 0.1); break;
      case 'puff': this.burst(this.noise, 'bandpass', 2400, 1700, 0.16, 0.02, 0.14, both); break;
      case 'broke': for (const a of [0, 0.05, 0.12]) this.burst(this.noise, 'bandpass', 1900, 600, 0.6, 0.002, 0.09, both, a); break;
    }
  }

  /** The interface. Always audible. */
  ui(s: UiSound): void {
    if (!this.ctx) return;
    const u = this.uiBus;
    const note = (f: number, at: number, len = 0.4, v = 0.22, type: OscillatorType = 'triangle'): void => this.tone(type, f, f * 0.999, v, 0.008, len, u, at);
    switch (s) {
      case 'click': this.tone('triangle', 640, 480, 0.2, 0.003, 0.05, u); break;
      case 'shutter': this.burst(this.noise, 'bandpass', 3200, 1800, 0.4, 0.001, 0.03, u); this.burst(this.noise, 'bandpass', 1700, 900, 0.35, 0.001, 0.05, u, 0.09); break;
      case 'pick': this.tone('triangle', 420, 620, 0.22, 0.004, 0.07, u); break;
      case 'place': this.tone('square', 240, 120, 0.13, 0.002, 0.05, u); this.burst(this.noise, 'bandpass', 2200, 1200, 0.3, 0.002, 0.05, u); this.tone('triangle', 330, 320, 0.2, 0.004, 0.12, u, 0.03); break;
      case 'remove': this.tone('triangle', 420, 190, 0.24, 0.004, 0.14, u); break;
      case 'deny': this.tone('triangle', 210, 180, 0.28, 0.005, 0.1, u); this.tone('triangle', 180, 150, 0.28, 0.005, 0.14, u, 0.12); break;
      case 'warp': this.tone('sine', 880, 1100, 0.12, 0.003, 0.06, u); break;
      case 'save': note(523, 0, 0.12); note(784, 0.09, 0.2); break;
      case 'soi': note(392, 0, 0.9, 0.16, 'sine'); note(587, 0.16, 1.1, 0.16, 'sine'); note(880, 0.32, 1.4, 0.12, 'sine'); break;
      case 'alarm': this.tone('square', 740, 735, 0.1, 0.004, 0.11, u); this.tone('square', 560, 555, 0.1, 0.004, 0.11, u, 0.16); break;
      case 'mission': [392, 494, 587, 784, 740, 988].forEach((f, i) => { note(f, i * 0.11, 0.55, 0.2); note(f / 2, i * 0.11, 0.6, 0.12, 'sine'); }); break;
    }
  }

  /** Current output level, for the automated checks. */
  meter(): AnalyserNode | null {
    if (!this.ctx) return null;
    const a = this.ctx.createAnalyser();
    a.fftSize = 4096;
    this.master.connect(a);
    return a;
  }
}

/** How well the air carries sound at this density compared with sea level. */
export const carry = (ratio: number): number => (ratio <= 2e-4 ? 0 : Math.min(1, Math.pow(ratio, 0.35)));
