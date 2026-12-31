/** The crew list: a picture, a line and a record for every Bolt, and picking one for a seat. */
import type { App } from '../app/app';
import { BODIES } from '../core/bodies';
import { ABOUT, RANKS, Roster, SUITS, inOrder, mix, points, rankOf, serviceOf, suitOf } from '../core/roster';
import { h } from './dom';

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
/** A small portrait in the colours the Bolt wears outside. */
export function portrait(name: string, asleep = false): HTMLElement {
  const [body, scarf] = SUITS[suitOf(name)];
  const n = Math.floor(mix(name) / SUITS.length);
  const eye = asleep ? '<path d="M15 21h6M27 21h6" stroke="#e3a72f" stroke-width="2" stroke-linecap="round"/>'
    : ['<circle cx="18" cy="21" r="3"/><circle cx="30" cy="21" r="3"/>', '<circle cx="18" cy="21" r="3.6"/><circle cx="30" cy="21" r="2.4"/>', '<rect x="15.4" y="18.4" width="5" height="5" rx="1.4"/><rect x="27.6" y="18.4" width="5" height="5" rx="1.4"/>', '<path d="M14.6 22.5a3.6 3.6 0 0 1 7 0zM26.4 22.5a3.6 3.6 0 0 1 7 0z"/>'][n % 4];
  const mouth = ['M20 27.5q4 3 8 0', 'M20 28h8', 'M21 27.5q3 4 6 0z', 'M20.5 28.5q2-2 3.5 0t3.5 0'][Math.floor(n / 4) % 4];
  const top = ['<path d="M24 9V4"/><circle cx="24" cy="3.6" r="2" fill="#c2402b" stroke="none"/>', '<path d="M20 9l-3-5M28 9l3-5"/>', '<path d="M24 9q0-5 5-5"/><circle cx="30" cy="4" r="1.8" fill="#e3a72f" stroke="none"/>'][Math.floor(n / 16) % 3];
  return h('span', { class: `portrait${asleep ? ' new' : ''}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 48 48"><g fill="none" stroke="#2d2a2e" stroke-width="2" stroke-linecap="round">${top}</g><circle cx="24" cy="24" r="16" fill="${hex(body)}"/><rect x="11.5" y="14.5" width="25" height="17" rx="8" fill="#1c1a1d"/><g fill="#e3a72f">${eye}</g><path d="${mouth}" fill="none" stroke="#e3a72f" stroke-width="1.6" stroke-linecap="round"/><path d="M10.4 33.4q13.600 9.500 27.200 0l1.600 4.200q-15.200 10.400-30.400 0z" fill="${hex(scarf)}"/><path d="M31 38l5 7 4-3-4-6z" fill="${hex(scarf)}"/></svg>` });
}
const times = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** What somebody has done, in one line. */
export function record(r: Roster, name: string): string {
  const s = serviceOf(r, name);
  if (!points(s) && !s.walks && !s.bumps) return 'Has not flown yet';
  return [s.trips ? times(s.trips, 'flight', 'flights') : '', s.home ? s.home === 1 ? 'home once' : `home ${s.home} times` : '', s.walks ? times(s.walks, 'walk outside', 'walks outside') : '', s.bumps ? times(s.bumps, 'crash', 'crashes') : '', s.worlds.length ? `stood on ${s.worlds.map((b) => BODIES[b].name).join(', ')}` : ''].filter(Boolean).join(' · ');
}
const card = (r: Roster, n: string, extra?: HTMLElement): HTMLElement => {
  const s = serviceOf(r, n);
  const k = rankOf(s);
  return h('div', { class: 'bolt-row', 'data-bolt': n }, portrait(n, !points(s) && !s.walks), h('div', null, h('b', null, n, h('small', null, RANKS[k].name)), h('p', null, ABOUT[n]), h('p', { class: 'did' }, record(r, n))), extra);
};

export function showBolts(app: App, r: Roster, onClose?: () => void): void {
  app.dialog({
    title: 'The Bolts', wide: true, cls: 'board bolts', onClose,
    body: [h('p', null, 'Flights, safe returns and new worlds move a Bolt up the ranks. Before a launch you can choose who flies.'), h('div', { class: 'missions' }, ...inOrder(r).map((n) => card(r, n)))],
    choices: [{ label: 'Close', primary: true, run: onClose }],
  });
}
/** Pick somebody who is at home. `done` gets the name, or null when the card was closed. */
export function pickBolt(app: App, r: Roster, out: string[], title: string, done: (name: string | null) => void): void {
  const free = inOrder(r).filter((n) => !out.includes(n));
  const d = app.dialog({
    title, wide: true, cls: 'board bolts', onClose: () => done(null),
    body: [free.length ? h('div', { class: 'missions' }, ...free.map((n) => card(r, n, h('button', { class: 'small', onclick: () => { d.close(false); done(n); } }, 'Pick')))) : 'Everybody is out there already.'],
    choices: [{ label: 'Back', primary: true, run: () => done(null) }],
  });
}
