/** localStorage that never throws: private windows, full disks and corrupt data all degrade to memory-only. */
/** The game's first name. Changing it would lose everyone's rockets and progress. */
const PREFIX = 'apoapsis.';
const MARK = 'just-add-thrust';
/** Everything the player has made or done. Settings stay behind, as they suit the device. */
export const KEYS = ['career', 'practice', 'tally', 'designs', 'notes.sandbox', ...['sandbox', 'missions', 'tutorial'].map((m) => `bench.${m}`),
  ...['sandbox', 'missions'].flatMap((m) => [`quick.${m}`, `auto.${m}`, `world.${m}`])];
const memory = new Map<string, string>();

export interface SaveResult { ok: boolean; why?: string }

export const store = {
  get<T>(key: string): T | null {
    let raw: string | null = null;
    try { raw = localStorage.getItem(PREFIX + key); } catch { /* storage blocked */ }
    raw ??= memory.get(key) ?? null;
    if (raw === null) return null;
    try { return JSON.parse(raw) as T; } catch { return null; }
  },
  set(key: string, value: unknown): SaveResult {
    const raw = JSON.stringify(value);
    memory.set(key, raw);
    try {
      localStorage.setItem(PREFIX + key, raw);
      memory.delete(key);
      return { ok: true };
    } catch (e) {
      const full = e instanceof DOMException && /quota/i.test(e.name);
      return { ok: false, why: full ? 'Browser storage is full. It is kept only until you close this tab.' : 'This browser is blocking storage. It is kept only until you close this tab.' };
    }
  },
  remove(key: string): void {
    memory.delete(key);
    try { localStorage.removeItem(PREFIX + key); } catch { /* storage blocked */ }
  },
  /** Every save, as text the player can keep somewhere else. */
  export(): string {
    const data: Record<string, unknown> = {};
    for (const k of KEYS) {
      const v = store.get<unknown>(k);
      if (v !== null) data[k] = v;
    }
    return JSON.stringify({ game: MARK, version: 1, saved: new Date().toISOString(), data });
  },
  /** Put a backup back, replacing what is here. Says what is wrong when it cannot, and then changes nothing. */
  import(raw: string): SaveResult {
    type Backup = { game?: unknown; data?: unknown } | null;
    let all = null as Backup;
    try { all = JSON.parse(raw) as Backup; } catch { /* handled below */ }
    if (!all || typeof all !== 'object' || all.game !== MARK || !all.data || typeof all.data !== 'object') return { ok: false, why: 'That is not a Just Add Thrust backup.' };
    const data = all.data as Record<string, unknown>;
    const before = new Map(KEYS.map((k) => [k, store.get<unknown>(k)]));
    for (const k of KEYS) {
      const r = Object.hasOwn(data, k) && data[k] !== null ? store.set(k, data[k]) : (store.remove(k), { ok: true });
      if (r.ok) continue;
      for (const [q, v] of before) if (v === null) store.remove(q); else store.set(q, v);
      return { ok: false, why: 'There is not enough room for it here. Nothing was changed.' };
    }
    return { ok: true };
  },
};
