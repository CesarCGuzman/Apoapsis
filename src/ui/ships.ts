/** The list of ships waiting in space. */
import { isFlag } from '../core/crew';
import type { World } from '../core/sim';
import { ShipNote, shipNote } from '../core/world';
import type { App } from '../app/app';
import { Dialog } from './dialog';
import { h } from './dom';

export const shipFacts = (n: ShipNote): string =>
  [n.bolt ? n.where.replace('Standing', 'On foot') : n.where, n.crew ? `${n.crew} ${n.crew === 1 ? 'Bolt' : 'Bolts'} aboard` : '', n.cap ? `propellant ${Math.round((n.fuel / n.cap) * 100)}%` : ''].filter(Boolean).join(' · ');

export function showShips(app: App, world: World, act: { fly(id: number): void; scrap(id: number): void; /** the odd job that would end with it */ ends(id: number): string }): void {
  let card: Dialog;
  const rows = world.ships.filter((v) => !isFlag(v)).map((v) => {
    const n = shipNote(v);
    return h('li', { class: 'ship-row' }, h('div', null, h('b', null, n.name), h('span', null, shipFacts(n))),
      h('button', { class: 'small', disabled: !n.flyable, title: n.flyable ? '' : 'Nobody is aboard to steer it. Another ship can still dock with it, or a Bolt can climb in.', onclick: () => { card.close(false); act.fly(n.id); } }, 'Fly'),
      h('button', { class: 'small', onclick: () => {
        card.close(false);
        app.dialog({
          title: n.bolt ? `Bring ${n.name} home?` : `Scrap ${n.name}?`, body: [n.bolt ? `${n.name} is picked up safely, and whatever they were doing out there ends.` : n.crew ? 'Its crew is picked up safely, but the ship is gone for good and nothing is paid for it.' : 'The ship is gone for good and nothing is paid for it.', ...(act.ends(n.id) ? [`The odd job ${act.ends(n.id)} ends unpaid.`] : [])],
          choices: [{ label: n.bolt ? 'Leave them there' : 'Keep it', primary: true, run: () => showShips(app, world, act) }, { label: n.bolt ? 'Pick up' : 'Scrap it', danger: !n.bolt, run: () => act.scrap(n.id) }],
        });
      } }, n.bolt ? 'Pick up' : 'Scrap'));
  });
  card = app.dialog({
    title: 'Ships', wide: true, body: rows.length ? [h('ul', { class: 'ship-list' }, ...rows)] : ['Ships you leave in orbit or on the ground wait here, ready to be flown again.'],
    choices: [{ label: 'Close', primary: true }],
  });
}
