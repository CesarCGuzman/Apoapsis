import { store } from './store';

export interface Settings {
  quality: 'low' | 'medium' | 'high';
  ui: number;
  volume: number;
  music: number;
  shake: boolean;
  confirmLeave: boolean;
  /** on-screen controls */
  touch: 'auto' | 'on' | 'off';
  /** pull the stick down to push the nose down */
  flip: boolean;
  /** a short buzz on touchdown, staging and trouble */
  buzz: boolean;
  /** draw thirty pictures a second at most, to save battery */
  calm: boolean;
  /** stick on the right, throttle on the left */
  lefty: boolean;
}
export const DEFAULTS: Settings = { quality: 'medium', ui: 1, volume: 0.7, music: 0.35, shake: true, confirmLeave: true, touch: 'auto', flip: false, buzz: true, calm: false, lefty: false };

/** Is a finger the main pointer here? The Android app always starts with touch controls, whatever the device says about itself. */
export const fingersFirst = (): boolean => window.matchMedia('(pointer: coarse)').matches || 'JustAddThrust' in window;

export function loadSettings(): Settings {
  const raw = store.get<Partial<Settings>>('settings') ?? {};
  const s = { ...DEFAULTS };
  // Start modest phones and tablets on Low.
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  if (fingersFirst() && (mem <= 4 || navigator.hardwareConcurrency <= 4)) s.quality = 'low';
  if (raw.quality === 'low' || raw.quality === 'medium' || raw.quality === 'high') s.quality = raw.quality;
  const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  s.ui = num(raw.ui, 0.8, 1.4, s.ui);
  s.volume = num(raw.volume, 0, 1, s.volume);
  s.music = num(raw.music, 0, 1, s.music);
  if (typeof raw.shake === 'boolean') s.shake = raw.shake;
  if (typeof raw.confirmLeave === 'boolean') s.confirmLeave = raw.confirmLeave;
  if (raw.touch === 'on' || raw.touch === 'off') s.touch = raw.touch;
  if (typeof raw.flip === 'boolean') s.flip = raw.flip;
  if (typeof raw.buzz === 'boolean') s.buzz = raw.buzz;
  if (typeof raw.calm === 'boolean') s.calm = raw.calm;
  if (typeof raw.lefty === 'boolean') s.lefty = raw.lefty;
  return s;
}
