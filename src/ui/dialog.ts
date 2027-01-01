/** Modal cards: pause menu, results, confirmations and settings all use this one component. */
import { h } from './dom';
import { layout, phrase } from './layout';

export interface Choice { label: string; hint?: string; primary?: boolean; danger?: boolean; disabled?: boolean; run?: () => void; stay?: boolean }
export interface DialogSpec {
  title: string;
  body?: (Node | string)[];
  choices?: Choice[];
  /** Escape and the backdrop close it, then call this */
  onClose?: () => void;
  closable?: boolean;
  wide?: boolean;
  cls?: string;
}

const open: Dialog[] = [];
/** hints that only name a key */
const KEY = /^(Esc|H|F\d)$/;

export class Dialog {
  readonly root: HTMLElement;
  private back: Element | null = document.activeElement;
  constructor(private spec: DialogSpec, host: HTMLElement) {
    const closable = spec.closable !== false;
    const buttons = (spec.choices ?? []).map((c) =>
      h('button', {
        class: `btn${c.primary ? ' primary' : ''}${c.danger ? ' danger' : ''}`, disabled: c.disabled,
        onclick: () => { if (!c.stay) this.close(false); c.run?.(); },
      }, h('span', null, c.label), c.hint && !(layout.now.touch && KEY.test(c.hint)) ? h('small', null, phrase(c.hint)) : null));
    const card = h('div', { class: `card${spec.wide ? ' wide' : ''} ${spec.cls ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': spec.title },
      h('h2', null, spec.title), h('div', { class: 'card-body' }, ...(spec.body ?? []).map((b) => (typeof b === 'string' ? h('p', null, b) : b))),
      buttons.length ? h('div', { class: 'choices' }, ...buttons) : null);
    this.root = h('div', { class: 'veil hit', onpointerdown: (e: Event) => { if (closable && e.target === this.root) this.close(); } }, card);
    host.append(this.root);
    open.push(this);
    (buttons.find((b) => b.classList.contains('primary')) ?? buttons[0])?.focus({ preventScroll: true });
  }
  get closable(): boolean { return this.spec.closable !== false; }
  /** Move the focus on or back, round and round within this card. */
  next(by: 1 | -1): void {
    const all = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea')].filter((e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden');
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length]?.focus();
  }
  close(tell = true): void {
    const i = open.indexOf(this);
    if (i < 0) return;
    open.splice(i, 1);
    this.root.remove();
    if (this.back instanceof HTMLElement && this.back.isConnected && this.back.tagName !== 'BUTTON') this.back.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur?.();
    if (tell) this.spec.onClose?.();
  }
}

export const topDialog = (): Dialog | null => open[open.length - 1] ?? null;
export const closeDialogs = (): void => { while (open.length) open[open.length - 1].close(false); };
