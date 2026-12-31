/** The "Where can it go?" card: what the rocket on the bench has the Δv for. */
import type { App } from '../app/app';
import { BODIES, MOONS } from '../core/bodies';
import { goal, SPARE, TO_ORBIT } from '../core/reach';
import type { Trip } from '../core/reach';
import { h, speed } from './dom';

const TRIPS: [Trip, string][] = [['pass', 'Fly past'], ['land', 'Land'], ['home', 'And back']];

export function showReach(app: App, dv: number): void {
  const cell = (need: number): HTMLElement => {
    const short = Math.ceil((need - dv) / 10) * 10;
    return dv >= need * SPARE ? h('td', { class: 'yes' }, 'Yes') : dv >= need ? h('td', { class: 'tight' }, 'Just') : h('td', { class: 'no', title: `${speed(short)} short` }, `+${speed(short)}`);
  };
  const worlds = [...MOONS].sort((a, b) => goal(a.id, 'home').need - goal(b.id, 'home').need);
  app.dialog({
    title: 'Where can it go?',
    body: [
      dv < TO_ORBIT ? `This rocket has ${speed(dv)} of Δv. Getting into orbit takes about ${speed(TO_ORBIT)}, and every trip starts there.` : `This rocket has ${speed(dv)} of Δv. About ${speed(TO_ORBIT)} of it goes on reaching orbit.`,
      h('table', { class: 'reach' }, h('thead', null, h('tr', null, h('th', null, ''), ...TRIPS.map(([, n]) => h('th', { scope: 'col' }, n)))),
        h('tbody', null, ...worlds.map((m) => h('tr', null, h('th', { scope: 'row' }, BODIES[m.id].name), ...TRIPS.map(([t]) => cell(goal(m.id, t).need)))))),
      h('p', { class: 'note' }, '“Just” means a very tidy flight with nothing to spare. A number is the Δv still missing.'),
      h('p', { class: 'note' }, 'This only counts Δv. You also need legs to land, enough push to lift off again, a parachute for Fen, Marl and Tessel, and a heat shield to come home.'),
    ],
    choices: [{ label: 'Close', primary: true }],
  });
}
