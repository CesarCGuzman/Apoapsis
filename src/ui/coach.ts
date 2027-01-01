/** The tutorial guide: a Bolt with a speech card, and a ring around whatever to use next. */
import type { Advice } from '../core/lesson';
import { flag, h, text } from './dom';
import { phrase } from './layout';

const FACE = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M31 11 28 3" stroke="#4a342b" stroke-width="2.6" stroke-linecap="round"/><circle cx="28" cy="3.6" r="3" fill="#d8402a"/>
<circle cx="32" cy="35" r="24" fill="#e8642c"/><path d="M9 43a24 24 0 0 0 46 0c-14 7-32 7-46 0Z" fill="#1f7f7a"/><ellipse cx="33" cy="30" rx="17" ry="13" fill="#241712"/>
<g class="eyes"><circle cx="27" cy="30" r="4.4" fill="#f0b344"/><circle cx="40" cy="30" r="4.4" fill="#f0b344"/></g></svg>`;

export class Coach {
  private title = h('b');
  private words = h('p');
  private bar = h('i');
  private go = h('button', { class: 'btn primary', onclick: () => (this.id === 'done' ? this.act.finish() : this.act.next()) });
  private root: HTMLElement;
  private ring = h('div', { class: 'coach-ring hidden' });
  private id = '';
  private mark = '';
  private timer = 0;
  private room = 0;

  constructor(private host: HTMLElement, private ask: () => Advice | null, private act: { next(): void; leave(): void; finish(): void }, private side = false) {
    this.root = h('div', { class: `coach paper hidden${side ? ' side' : ''}` }, h('div', { class: 'coach-face', html: FACE }),
      h('div', { class: 'coach-text' }, this.title, this.words, this.go, h('div', { class: 'track' }, this.bar)),
      h('button', { class: 'coach-x', title: 'Leave the tutorial', 'aria-label': 'Leave the tutorial', onclick: () => this.act.leave() }, 'Leave'));
    host.append(this.root, this.ring);
    if (!side) host.classList.add('coached');
    const tick = (): void => { this.timer = requestAnimationFrame(tick); this.update(); };
    tick();
  }

  private update(): void {
    const a = this.ask();
    flag(this.root, 'hidden', !a);
    if (!a) { flag(this.ring, 'hidden', true); this.room = 0; this.host.style.removeProperty('--coach'); return; }
    if (a.id !== this.id) {
      this.id = a.id;
      this.root.classList.remove('pop');
      void this.root.offsetWidth;
      this.root.classList.add('pop');
    }
    // The mark can move within a step, from a tab to a card in it.
    if ((a.mark ?? '') !== this.mark) {
      this.mark = a.mark ?? '';
      if (a.mark) document.querySelector(a.mark)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    text(this.title, phrase(a.title));
    text(this.words, phrase(a.text));
    this.bar.style.width = `${Math.round(a.at * 100)}%`;
    flag(this.go, 'hidden', !a.next && a.id !== 'done');
    text(this.go, a.id === 'done' ? 'Finish the tutorial' : 'Got it');
    // On an upright phone the cards below make room for this one.
    const tall = this.side ? this.root.offsetHeight : 0;
    if (tall !== this.room) { this.room = tall; this.host.style.setProperty('--coach', `${tall}px`); }
    // The same button can be on the map and in flight: ring the one that shows.
    const el = a.mark && !document.querySelector('.veil') ? a.mark.split(', ').flatMap((m) => [...document.querySelectorAll(m)]).find((x) => x.getBoundingClientRect().width > 0) : null;
    const r = el?.getBoundingClientRect();
    flag(this.ring, 'hidden', !r || r.width < 1);
    if (r && r.width) Object.assign(this.ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px`, borderRadius: r.width === r.height ? '50%' : '' });
  }

  drop(): void {
    cancelAnimationFrame(this.timer);
    this.root.remove();
    this.ring.remove();
    this.host.classList.remove('coached');
    this.host.style.removeProperty('--coach');
  }
}
