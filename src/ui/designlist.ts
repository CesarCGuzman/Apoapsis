/** The "Open" card: saved rockets plus the ones that come with the game. */
import type { App } from '../app/app';
import type { Rules } from '../app/editor';
import { BODIES } from '../core/bodies';
import { Design, designCost, parseDesign } from '../core/design';
import { PART } from '../core/parts';
import { launchStats, liteParts } from '../core/staging';
import { goodFor } from '../core/reach';
import { STOCK } from '../core/stock';
import { designPicture } from '../render/icons3d';
import type { Dialog } from './dialog';
import { h, money, speed } from './dom';
import { pasteCode, showCode } from './sharecard';

export function showDesigns(app: App, o: { saved: Record<string, unknown>; rules: Rules; open(d: Design, name: string): void; remove(name: string): void }): void {
  let dlg: Dialog;
  const card = (d: Design, blurb: string, name: string, own: boolean): HTMLElement => {
    const st = launchStats(liteParts(d.parts), d.stages, BODIES.tessel.g);
    const dv = st.reduce((s, x) => s + x.dv, 0);
    const locked = new Set(d.parts.filter((p) => !o.rules.unlocked(p.type)).map((p) => PART[p.type].name));
    const open = (): void => { dlg.close(); o.open(d, own ? name : ''); };
    const el = h('div', { class: 'design', onclick: (e: Event) => { if (!(e.target as HTMLElement).closest('button')) open(); } }, designPicture(app.renderer, d),
      h('div', { class: 'design-text' }, h('b', null, d.name), blurb ? h('p', null, blurb) : null,
        h('p', { class: 'note' }, `${speed(dv)} of Δv`, h('br', null), goodFor(dv), h('br', null), `${d.parts.length} parts, ${money(designCost(d))} cogs`),
        locked.size ? h('p', { class: 'lock' }, `Needs ${[...locked].slice(0, 3).join(', ')}${locked.size > 3 ? ' and more' : ''}`) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: open }, 'Open'),
          own ? h('button', { class: 'btn', onclick: () => showCode(app, d) }, 'Share') : null,
          own ? h('button', { class: 'btn danger', onclick: () => { o.remove(name); el.remove(); } }, 'Delete') : null)));
    return el;
  };
  const mine: HTMLElement[] = [];
  let broken = 0;
  for (const [name, raw] of Object.entries(o.saved)) {
    const d = parseDesign(raw);
    if (d) mine.push(card(d, '', name, true));
    else broken++;
  }
  dlg = app.dialog({
    title: 'Open a rocket', wide: true,
    body: [
      h('h3', null, 'Ready-made'), h('div', { class: 'designs' }, ...STOCK.map((s) => card(s.make(), s.blurb, '', false))),
      h('h3', null, 'Yours'), mine.length ? h('div', { class: 'designs' }, ...mine) : h('p', { class: 'note' }, 'Rockets you save appear here.'),
      broken ? h('p', { class: 'note' }, `${broken} saved rocket${broken > 1 ? 's are' : ' is'} damaged and cannot be opened.`) : '',
    ],
    choices: [{ label: 'Paste a code', stay: true, run: () => pasteCode(app, (d) => { dlg.close(); o.open(d, ''); app.toasts.say(`${d.name} is on the bench`, 'good'); }) }, { label: 'Close' }],
  });
}
