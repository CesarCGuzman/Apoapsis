/** Badges and personal records. */
import type { App } from '../app/app';
import { MOONS } from '../core/bodies';
import { BADGES, Tally } from '../core/feats';
import { dist, h, speed } from './dom';
import { icon } from './icons';

const long = (s: number): string => (s < 5400 ? `${Math.round(s / 60)} minutes` : `${(s / 3600).toFixed(s < 36_000 ? 1 : 0)} hours`);

export function showFeats(app: App, t: Tally, bolts: () => void): void {
  const row = (a: string, b: string): HTMLElement[] => [h('dt', null, a), h('dd', null, b)];
  const badge = (b: (typeof BADGES)[number]): HTMLElement => {
    const got = t.badges.includes(b.id);
    return h('div', { class: `badge${got ? ' got' : ''}` }, h('span', { class: 'mark-no' }, got ? icon('check', 18) as unknown as Node : '?'), h('div', null, h('b', null, b.name), h('p', null, b.how)));
  };
  const d = app.dialog({
    title: 'Badges and records', wide: true, cls: 'feats',
    body: [
      h('p', null, `${t.badges.length} of ${BADGES.length} badges. They count in missions and in the sandbox.`),
      h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => { d.close(false); bolts(); } }, 'The Bolts and their records')),
      h('div', { class: 'badges' }, ...BADGES.map(badge)),
      h('h3', null, 'Records'),
      h('dl', { class: 'facts' }, ...row('Launches', String(t.launches)), ...row('Brought home', String(t.home)), ...row('Ships lost', String(t.lost)), ...row('Dockings', String(t.docked)),
        ...row('Moons landed on', `${t.landed.length} of ${MOONS.length}`), ...row('Farthest from Tessel', dist(t.far)), ...row('Top speed', speed(t.fast)), ...row('Hardest push', `${t.push.toFixed(1)} g`), ...row('Time in the air', long(t.flown))),
    ],
    choices: [{ label: 'Close', primary: true }],
  });
}
