/** The card for everything attached to the ship, and for hopping to another one. */
import type { Sim } from '../core/sim';
import { shipNote } from '../core/world';
import { dockLinks, dockSides, fuelOf, pump } from '../core/vessel';
import type { App } from '../app/app';
import { Dialog } from './dialog';
import { h } from './dom';
import { shipFacts } from './ships';

export interface ShipCardActions {
  undock(child: number): void;
  fly(id: number): void;
  target(id: number): void;
  done(): void;
}

export function showShipCard(app: App, sim: Sim, act: ShipCardActions): void {
  let card: Dialog;
  const small = (label: string, run: () => void, off = false): HTMLElement => h('button', { class: 'small', disabled: off, onclick: () => { card.close(false); run(); } }, label);
  const again = (): void => showShipCard(app, sim, act);
  const v = sim.ship;
  const pct = (f: { fuel: number; cap: number }): string => (f.cap ? `${Math.round((f.fuel / f.cap) * 100)}% propellant` : 'no tanks');
  const links = dockLinks(v).map((l) => {
    const s = dockSides(v, l.child);
    const [a, b] = l.a === l.b ? ['Main part', 'Docked part'] : [l.a, l.b];
    const A = fuelOf(s.a);
    const B = fuelOf(s.b);
    const move = (how: 'a' | 'b' | 'even') => (): void => { pump(sim.ship, l.child, how); app.sound('save'); again(); };
    return h('section', { class: 'docked' }, h('p', null, h('b', null, a), `, ${pct(A)}`), h('p', null, h('b', null, b), `, ${pct(B)}`),
      h('div', { class: 'row' },
        ...(A.cap && B.cap && !sim.thrusting() ? [small(`Fill ${a}`, move('a'), A.fuel > A.cap * 0.999 || B.fuel < 0.5), small(`Fill ${b}`, move('b'), B.fuel > B.cap * 0.999 || A.fuel < 0.5), small('Even out', move('even'))] : []),
        small('Undock', () => { act.undock(l.child); act.done(); })));
  });
  const far = (id: number): number => { const t = sim.fleet.find((x) => x.id === id)!; return t.body === v.body ? Math.hypot(t.pos.x - v.pos.x, t.pos.y - v.pos.y, t.pos.z - v.pos.z) : 1e12; };
  const others = sim.fleet.map((t) => shipNote(t)).sort((x, y) => far(x.id) - far(y.id)).map((n) =>
    h('li', { class: 'ship-row' }, h('div', null, h('b', null, n.name), h('span', null, shipFacts(n))),
      small('Target', () => { act.target(n.id); act.done(); }), small('Fly', () => { act.fly(n.id); act.done(); }, !n.flyable)));
  card = app.dialog({
    title: v.name, wide: true, onClose: act.done,
    body: [...(links.length ? links : ['Nothing is docked to this ship.']), ...(others.length ? [h('h3', null, 'Other ships'), h('ul', { class: 'ship-list' }, ...others)] : [])],
    choices: [{ label: 'Close', primary: true, run: act.done }],
  });
}
