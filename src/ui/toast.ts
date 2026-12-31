/** Short messages near the top of the screen, shared by every screen. */
import { h } from './dom';
import { phrase } from './layout';

export class Toasts {
  readonly root = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  say(msg: string, kind: '' | 'good' | 'bad' = '', ms = 4200): void {
    msg = phrase(msg);
    for (const t of [...this.root.children]) if (t.textContent === msg) t.remove();
    const el = h('div', { class: `toast ${kind}` }, msg);
    this.root.append(el);
    const plain = this.root.querySelectorAll('.toast:not(.banner)');
    for (let i = 0; i < plain.length - 3; i++) plain[i].remove();
    setTimeout(() => el.classList.add('gone'), ms);
    setTimeout(() => el.remove(), ms + 500);
  }
  /** A larger card for finished missions. */
  banner(title: string, words: string, ms = 9000): void {
    const el = h('div', { class: 'toast banner', onclick: () => el.remove() }, h('b', null, title), h('span', null, words));
    this.root.append(el);
    setTimeout(() => el.classList.add('gone'), ms);
    setTimeout(() => el.remove(), ms + 500);
  }
  clear(): void { this.root.replaceChildren(); }
}
