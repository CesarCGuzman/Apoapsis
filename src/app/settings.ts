import { store } from './store';

export interface Settings {
  quality: 'low' | 'medium' | 'high';
  ui: number;
  volume: number;
  music: number;
  shake: boolean;
  confirmLeave: boolean;
}
export const DEFAULTS: Settings = { quality: 'medium', ui: 1, volume: 0.7, music: 0.35, shake: true, confirmLeave: true };

export function loadSettings(): Settings {
  const raw = store.get<Partial<Settings>>('settings') ?? {};
  const s = { ...DEFAULTS };
  if (raw.quality === 'low' || raw.quality === 'medium' || raw.quality === 'high') s.quality = raw.quality;
  const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  s.ui = num(raw.ui, 0.8, 1.4, s.ui);
  s.volume = num(raw.volume, 0, 1, s.volume);
  s.music = num(raw.music, 0, 1, s.music);
  if (typeof raw.shake === 'boolean') s.shake = raw.shake;
  if (typeof raw.confirmLeave === 'boolean') s.confirmLeave = raw.confirmLeave;
  return s;
}
