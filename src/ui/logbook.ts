/** The logbook: field notes from every world, with hints for the ones still missing. */
import type { App } from '../app/app';
import { BODY_LIST, BodyId } from '../core/bodies';
import { GAUGE, NOTES, Note, bodyNotes, placeName } from '../core/science';
import { h, money } from './dom';
import { icon } from './icons';

const title = (n: Note): string => `${GAUGE[n.gauge].verb}, ${placeName(n)}`;
export const fieldNote = (n: Note): HTMLElement => h('section', { class: 'fnote' }, h('b', null, title(n)), h('p', null, n.text));

export function showLogbook(app: App, books: { missions: string[]; sandbox: string[] }, mode: 'missions' | 'sandbox', onClose?: () => void, at: BodyId = 'tessel'): void {
  const have = new Set(books[mode]);
  const page = h('div', { class: 'missions' });
  const tabs = new Map<BodyId, HTMLElement>();
  const turn = (b: BodyId): void => {
    at = b;
    for (const [k, t] of tabs) { t.classList.toggle('on', k === b); t.setAttribute('aria-pressed', String(k === b)); }
    page.replaceChildren(...bodyNotes(b).map((n) => {
      const got = have.has(n.key);
      return h('div', { class: `mission entry${got ? ' done' : ''}` }, h('span', { class: 'mark-no' }, got ? icon('check', 18) as unknown as Node : '?'),
        h('div', { class: 'mission-text' }, h('b', null, title(n)), h('p', null, got ? n.text : `Needs: ${GAUGE[n.gauge].name}.`)),
        h('div', { class: 'mission-pay' }, got || mode !== 'missions' ? null : h('b', null, `${money(n.pay)} cogs`)));
    }));
    page.scrollTop = 0;
  };
  const row = h('div', { class: 'chips' }, ...BODY_LIST.map((b) => {
    const all = bodyNotes(b.id);
    const t = h('button', { class: 'chip', 'data-body': b.id, onclick: () => turn(b.id) }, `${b.name} ${all.filter((n) => have.has(n.key)).length}/${all.length}`);
    tabs.set(b.id, t);
    return t;
  }));
  turn(at);
  app.dialog({
    title: 'Logbook', wide: true, cls: 'board logbook', onClose,
    body: [h('p', null, have.size ? `${have.size} of ${NOTES.length} field notes, from the ${mode === 'missions' ? 'missions' : 'sandbox'}.` : 'Field notes go in here. Put an instrument on a ship, or send a Bolt outside, and a button appears whenever there is something new to write down.'), row, page],
    choices: [
      ...(books.missions.length || books.sandbox.length ? [{ label: mode === 'missions' ? 'Sandbox logbook' : 'Missions logbook', run: () => showLogbook(app, books, mode === 'missions' ? 'sandbox' : 'missions', onClose, at) }] : []),
      { label: 'Close', primary: true, run: onClose }],
  });
}
