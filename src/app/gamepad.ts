/** Game controllers. In flight they steer; everywhere else they move between the buttons on screen. */
import { stickCurve } from '../ui/pad';
import { topDialog } from '../ui/dialog';
import type { App } from './app';

/** Buttons of the standard layout, by their place on the controller. */
const FLY: Record<number, string> = { 0: 'Space', 1: 'KeyB', 2: 'KeyT', 3: 'KeyM', 8: 'KeyV', 9: 'Escape', 11: 'KeyX', 12: 'Period', 13: 'Comma', 14: 'KeyG', 15: 'KeyN' };
const MOVE: Record<number, [number, number]> = { 12: [0, -1], 13: [0, 1], 14: [-1, 0], 15: [1, 0] };

export class Controller {
  /** left stick, right positive and up positive */
  x = 0;
  y = 0;
  /** shoulder buttons */
  roll = 0;
  /** right trigger minus left trigger */
  push = 0;
  /** the bottom face button is held */
  jump = false;
  /** the stick slides the ship instead of turning it */
  slide = false;
  private was: boolean[] = [];
  private here = false;
  private next = 0;

  constructor(private app: App) {
    window.addEventListener('gamepadconnected', () => { this.here = true; app.toasts.say('Controller ready. The Controls card lists its buttons.'); });
    window.addEventListener('gamepaddisconnected', () => { this.here = [...navigator.getGamepads()].some((g) => g); this.rest(); app.ui.classList.remove('by-pad'); });
    window.addEventListener('pointerdown', () => app.ui.classList.remove('by-pad'), { capture: true });
  }
  private rest(): void { this.x = this.y = this.roll = this.push = 0; this.jump = false; }

  update(dt: number): void {
    if (!this.here) return;
    const g = [...navigator.getGamepads()].find((p) => p?.connected);
    this.rest();
    if (!g) return;
    const on = g.buttons.map((b) => b.pressed);
    const fresh = (i: number): boolean => !!on[i] && !this.was[i];
    const { app } = this;
    const L = stickCurve(g.axes[0] ?? 0, -(g.axes[1] ?? 0));
    const R = stickCurve(g.axes[2] ?? 0, g.axes[3] ?? 0);
    if (!topDialog() && app.screen?.flies?.()) {
      app.ui.classList.remove('by-pad');
      this.x = L.x;
      this.y = L.y;
      this.roll = Number(!!on[5]) - Number(!!on[4]);
      this.push = (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0);
      this.jump = !!on[0];
      if (fresh(10)) { this.slide = !this.slide; app.toasts.say(this.slide ? 'The stick slides the ship' : 'The stick turns the ship'); }
      if (R.x || R.y) app.screen.drag?.(-R.x * dt * 620, -R.y * dt * 420, new PointerEvent('pointermove'));
      for (const [i, code] of Object.entries(FLY)) if (fresh(Number(i))) { app.screen.key(code, new KeyboardEvent('keydown', { code })); break; }
    } else {
      this.next -= dt;
      const tilt = Math.hypot(L.x, L.y) > 0.35;
      const d = Object.entries(MOVE).find(([i]) => on[Number(i)])?.[1] ?? (tilt ? (Math.abs(L.x) > Math.abs(L.y) ? [Math.sign(L.x), 0] : [0, -Math.sign(L.y)]) : null);
      if (!d) this.next = 0;
      else if (this.next <= 0) { this.next = 0.24; this.step(d[0], d[1]); }
      if (R.y) this.scroller()?.scrollBy(0, R.y * dt * 900);
      if (fresh(0)) (document.activeElement as HTMLElement | null)?.click?.();
      else if (fresh(1) || fresh(9)) {
        const top = topDialog();
        if (top) { if (top.closable) top.close(); } else app.screen?.key('Escape', new KeyboardEvent('keydown', { code: 'Escape' }));
      }
    }
    this.was = on;
  }

  private box(): HTMLElement { return topDialog()?.root ?? this.app.ui; }
  private scroller(): HTMLElement | null { return [...this.box().querySelectorAll<HTMLElement>('.missions, .card, .card-body, .part-list')].find((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) ?? null; }
  /** Move to the closest button that way. */
  private step(dx: number, dy: number): void {
    const now = document.activeElement as HTMLElement | null;
    this.app.ui.classList.add('by-pad');
    if (dx && now instanceof HTMLInputElement && now.type === 'range') {
      now.value = String(Number(now.value) + dx * Number(now.step || 1));
      now.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const all = [...this.box().querySelectorAll<HTMLElement>('button:not(:disabled), input[type="range"]')].filter((e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden');
    if (!all.length) return;
    const mid = (e: HTMLElement): [number, number] => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    if (!now || !all.includes(now)) { (all.find((e) => e.classList.contains('primary')) ?? all[0]).focus(); return; }
    const [x, y] = mid(now);
    let best: HTMLElement | null = null;
    let least = Infinity;
    for (const e of all) {
      if (e === now) continue;
      const [ex, ey] = mid(e);
      const along = (ex - x) * dx + (ey - y) * dy;
      if (along < 4) continue;
      const off = Math.abs((ex - x) * dy) + Math.abs((ey - y) * dx);
      const cost = along + off * 2.2;
      if (cost < least) { least = cost; best = e; }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  }
}
