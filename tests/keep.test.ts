import { beforeEach, expect, it, vi } from 'vitest';
import { store } from '../src/app/store';

const disk = new Map<string, string>();
let file = '';
beforeEach(() => {
  disk.clear();
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { disk.set(k, v); }, removeItem: (k: string) => { disk.delete(k); } });
  vi.stubGlobal('JustAddThrust', { keep: (t: string) => { file = t; }, kept: () => file });
  store.flush();
  file = '';
});

it('brings back what the web view had not written to disk yet', () => {
  store.set('career', { funds: 1 });
  store.flush();
  const old = new Map(disk);
  vi.advanceTimersByTime(5000);
  store.set('career', { funds: 2 });
  store.set('auto.missions', { name: 'Taxi' });
  store.flush();
  // The app is swiped away and the last few seconds never reach the disk.
  disk.clear();
  for (const [k, v] of old) disk.set(k, v);
  expect(store.get('career')).toEqual({ funds: 1 });
  expect(store.wake()).toBe(true);
  expect(store.get('career')).toEqual({ funds: 2 });
  expect(store.get('auto.missions')).toEqual({ name: 'Taxi' });
});

it('leaves newer saves alone, writes by itself after a moment and shrugs off a damaged copy', () => {
  store.set('career', { funds: 5 });
  expect(file).toBe('');
  vi.advanceTimersByTime(1100);
  expect(file).toContain('funds');
  expect(store.wake()).toBe(false);
  file = '{"stamp":9e99,"text":"rubbish"}';
  expect(store.wake()).toBe(false);
  file = 'rubbish';
  expect(store.wake()).toBe(false);
  expect(store.get('career')).toEqual({ funds: 5 });
});

it('keeps what a lost flight left behind, and never brings an old one back', () => {
  store.set('world.sandbox', { ships: [] });
  store.flush();
  let old = new Map(disk);
  const die = (): void => { store.flush(); disk.clear(); for (const [k, v] of old) disk.set(k, v); expect(store.wake()).toBe(true); };
  vi.advanceTimersByTime(5000);
  store.set('after.sandbox', { ships: ['Anna'] });
  die();
  expect(store.get('after.sandbox')).toEqual({ ships: ['Anna'] });
  old = new Map(disk);
  vi.advanceTimersByTime(5000);
  // Taken back, and another ship parked since.
  store.remove('after.sandbox');
  store.set('world.sandbox', { ships: ['Bert'] });
  die();
  expect(store.get('after.sandbox')).toBeNull();
  expect(store.get('world.sandbox')).toEqual({ ships: ['Bert'] });
});

it('does nothing in a browser', () => {
  vi.stubGlobal('JustAddThrust', undefined);
  store.set('career', { funds: 5 });
  expect([...disk.keys()]).toEqual(['apoapsis.career']);
  expect(store.wake()).toBe(false);
});
