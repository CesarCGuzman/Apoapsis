/** Short messages near the top of the screen, shared by every screen. */
import { h } from './dom';

export class Toasts {
  readonly root = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  say(msg: string, kind: '' | 'good' | 'bad' = '', ms = 4200): void {
    for (const t of [...this.root.children]) if (t.textContent === msg) t.remove();
    const el = h('div', { class: `toast ${kind}` }, msg);
    this.root.append(el);
    while (this.root.children.length > 3) this.root.firstElementChild!.remove();
    setTimeout(() => el.classList.add('gone'), ms);
    setTimeout(() => el.remove(), ms + 500);
  }
  clear(): void { this.root.replaceChildren(); }
}
