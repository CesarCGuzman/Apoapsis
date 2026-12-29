/** Covers the view while terrain is being generated. */
import { h } from './dom';

export class Curtain {
  private bar = h('i');
  private root: HTMLElement;
  private start = performance.now();
  private most = 1;
  private calm = 0;
  constructor(host: HTMLElement, label: string) {
    this.root = h('div', { class: 'curtain' }, h('div', null, label, this.bar));
    host.append(this.root);
  }
  /** Returns true once the scene is ready and the curtain is lifting. */
  update(pending: number): boolean {
    this.most = Math.max(this.most, pending);
    this.bar.style.setProperty('--k', String(1 - pending / this.most));
    this.calm = pending === 0 ? this.calm + 1 : 0;
    const waited = performance.now() - this.start;
    if ((this.calm < 3 && waited < 6000) || waited < 250) return false;
    this.drop();
    return true;
  }
  drop(): void {
    this.root.classList.add('gone');
    const r = this.root;
    setTimeout(() => r.remove(), 480);
  }
}
