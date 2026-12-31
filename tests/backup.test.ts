import { beforeAll, describe, expect, it, vi } from 'vitest';
import { store } from '../src/app/store';

describe('backups', () => {
  let room = Infinity;
  beforeAll(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => m.delete(k),
      setItem: (k: string, v: string) => { if (v.length > room) throw new Error('full'); m.set(k, v); },
    });
  });
  it('bring everything back but the settings, and clear what the backup did not have', () => {
    store.set('career', { funds: 7 });
    store.set('designs', { A: { name: 'A' } });
    store.set('settings', { quality: 'high' });
    const file = store.export();
    expect(file).not.toContain('quality');
    store.set('career', { funds: 1 });
    store.set('quick.sandbox', { x: 1 });
    expect(store.import(file).ok).toBe(true);
    expect(store.get('career')).toEqual({ funds: 7 });
    expect(store.get('designs')).toEqual({ A: { name: 'A' } });
    expect(store.get('quick.sandbox')).toBeNull();
    expect(store.get('settings')).toEqual({ quality: 'high' });
  });
  it('leave everything alone when the file is something else', () => {
    store.set('career', { funds: 7 });
    for (const bad of ['', '{', 'null', '3', '[]', '{}', '{"game":"other","data":{}}', '{"game":"just-add-thrust"}']) {
      expect(store.import(bad).ok, bad).toBe(false);
      expect(store.get('career')).toEqual({ funds: 7 });
    }
  });
  it('change nothing when there is no room', () => {
    store.set('career', { funds: 7 });
    store.set('designs', { long: 'x'.repeat(500) });
    const file = store.export();
    store.set('career', { funds: 1 });
    store.set('designs', { short: 1 });
    room = 200;
    expect(store.import(file).ok).toBe(false);
    room = Infinity;
    expect(store.get('career')).toEqual({ funds: 1 });
    expect(store.get('designs')).toEqual({ short: 1 });
  });
});
