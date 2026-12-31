/** The list of practice flights and their records. */
import type { App } from '../app/app';
import { DRILLS, Drill, DrillBook } from '../core/practice';
import { DEMO, DEMO_DRILLS } from '../core/demo';
import { Dialog } from './dialog';
import { h, span } from './dom';
import { icon } from './icons';
import { phrase } from './layout';

export function showPractice(app: App, book: DrillBook, fly: (d: Drill) => void): void {
  let card: Dialog;
  const rows = DRILLS.slice(0, DEMO ? DEMO_DRILLS : undefined).map((d) => {
    const r = book[d.id];
    return h('button', { class: `drill${r ? ' done' : ''}`, 'data-drill': d.id, onclick: () => { card.close(false); fly(d); } },
      h('span', { class: 'mark-no' }, r ? icon('check', 18) as unknown as Node : ''),
      h('span', { class: 'mission-text' }, h('b', null, d.name), h('span', null, d.brief)),
      h('span', { class: 'drill-best' }, r ? h('b', null, span(r.time)) : null, r ? h('small', null, r.hand ? 'by hand' : 'autopilot') : null));
  });
  card = app.dialog({
    title: 'Practice flights', wide: true, cls: 'board', body: [h('p', null, 'Each one starts in the middle of things and teaches one skill. Nothing here touches your missions.'), ...(DEMO ? [h('p', { class: 'note' }, `The full game has ${DRILLS.length} of them, and a new flight every day.`)] : []), h('div', { class: 'missions' }, ...rows)],
    choices: [{ label: 'Close', primary: true }],
  });
}
export const tipList = (d: Drill): HTMLElement => h('ul', { class: 'tips' }, ...d.tips.map((t) => h('li', null, phrase(t))));
