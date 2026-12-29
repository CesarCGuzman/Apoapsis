/** Tiny DOM helpers and number formatting shared by every screen. */
type Kid = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') el.style.cssText = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el && k !== 'list' && typeof v !== 'string') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c) el.append(c);
  return el;
}

/** Only touch the page when the text really changed. */
export function text(el: HTMLElement, s: string): void {
  if (el.textContent !== s) el.textContent = s;
}
export function flag(el: Element, cls: string, on: boolean): void {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

const group = (n: number): string => Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const sign = (n: number): string => (n < 0 ? '−' : '');

export function dist(m: number): string {
  if (!Number.isFinite(m)) return '—';
  const a = Math.abs(m);
  if (a < 9999.5) return `${sign(Math.round(m))}${group(Math.round(a))} m`;
  if (a < 999_950) return `${sign(m)}${(a / 1000).toFixed(1)} km`;
  return `${sign(m)}${group(a / 1000)} km`;
}
export function speed(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  return `${sign(v)}${a < 99.95 ? a.toFixed(1) : group(a)} m/s`;
}
export const signed = (v: number, unit = 'm/s'): string => `${v < -0.05 ? '−' : v > 0.05 ? '+' : ''}${Math.abs(v) < 99.95 ? Math.abs(v).toFixed(1) : group(v)} ${unit}`;

export function span(s: number): string {
  if (!Number.isFinite(s)) return '—';
  const n = s < 0 ? '−' : '';
  let t = Math.round(Math.abs(s));
  if (t < 60) return `${n}${t}s`;
  const m = Math.floor(t / 60);
  t %= 60;
  if (m < 60) return `${n}${m}m ${String(t).padStart(2, '0')}s`;
  return `${n}${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
export function clock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`;
}
export const mass = (kg: number): string => (kg < 999.5 ? `${Math.round(kg)} kg` : `${(kg / 1000).toFixed(kg < 99_950 ? 2 : 1)} t`);
export const money = (n: number): string => `${sign(n)}${group(n)}`;
