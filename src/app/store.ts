/** localStorage that never throws: private windows, full disks and corrupt data all degrade to memory-only. */
/** The game's first name. Changing it would lose everyone's rockets and progress. */
const PREFIX = 'apoapsis.';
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
};
