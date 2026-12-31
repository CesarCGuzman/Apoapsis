/** The card for everything attached to the ship, and for hopping to another one. */
import type { Sim } from '../core/sim';
import { boarding, crewOf, fillSeats, isBolt, isFlag, moveCrew, seat, seats, sendHome, stepOutBlock, taken } from '../core/crew';
import { PART } from '../core/parts';
import { shipNote } from '../core/world';
import { dockLinks, dockSides, fuelOf, pump } from '../core/vessel';
import type { App } from '../app/app';
import { Dialog } from './dialog';
import { h } from './dom';
import { RANKS, Roster, rankOf, serviceOf } from '../core/roster';
import { pickBolt, portrait } from './bolts';
import { shipFacts } from './ships';

export interface ShipCardActions {
  undock(child: number): void;
  fly(id: number): void;
  target(id: number): void;
  /** send a Bolt outside */
  out?(name: string): void;
  /** what the Bolts have done, for choosing between them */
  roster: Roster;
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
  const cabins = isBolt(v) ? [] : v.parts.filter((p) => seats(p));
  const pad = boarding(sim);
  const free = cabins.reduce((n, p) => n + seats(p) - crewOf(p).length, 0);
  const stay = stepOutBlock(sim);
  const crew = cabins.flatMap((p) => crewOf(p).map((n) => {
    const free = cabins.find((q) => q !== p && crewOf(q).length < seats(q));
    return h('li', { class: 'ship-row' }, portrait(n), h('div', null, h('b', null, n), h('span', null, `${RANKS[rankOf(serviceOf(act.roster, n))].name}, in the ${PART[p.type].name}`)),
      ...(free ? [small('Change seats', () => {
        // Go round the cabins in order, so every seat can be reached.
        const at = cabins.indexOf(p);
        const next = [...cabins.slice(at + 1), ...cabins.slice(0, at)].find((q) => crewOf(q).length < seats(q))!;
        moveCrew(v, n, next.id);
        app.sound('save');
        again();
      })] : []),
      ...(pad ? [small('Swap', () => pickBolt(app, act.roster, taken(sim), `Who flies instead of ${n}?`, (who) => { if (who && seat(sim, p.id, who, n)) app.sound('save'); again(); }))] : []),
      ...(pad ? [small('Stay home', () => { sendHome(sim, n); app.sound('remove'); again(); })] : []),
      ...(act.out ? [small('Step outside', () => { act.out!(n); act.done(); }, !!stay)] : []));
  }));
  const others = pad ? [] : sim.fleet.filter((t) => !isFlag(t)).map((t) => shipNote(t)).sort((x, y) => far(x.id) - far(y.id)).map((n) =>
    h('li', { class: 'ship-row' }, h('div', null, h('b', null, n.name), h('span', null, shipFacts(n))),
      small('Target', () => { act.target(n.id); act.done(); }), small('Fly', () => { act.fly(n.id); act.done(); }, !n.flyable)));
  card = app.dialog({
    title: v.name, wide: true, onClose: act.done,
    body: [...(crew.length ? [h('h3', null, 'Crew'), h('ul', { class: 'ship-list' }, ...crew), ...(stay && act.out ? [h('p', { class: 'note' }, `Nobody can step outside: ${stay[0].toLowerCase()}${stay.slice(1)}.`)] : [])] : cabins.length ? ['Nobody is aboard.'] : []),
      ...(free && cabins.length ? [h('p', { class: 'note' }, `${free} empty ${free === 1 ? 'seat' : 'seats'}.`), ...(pad ? [h('div', { class: 'row' }, small('Choose somebody', () => pickBolt(app, act.roster, taken(sim), 'Who comes along?', (who) => { const p = cabins.find((x) => crewOf(x).length < seats(x)); if (who && p && seat(sim, p.id, who)) app.sound('save'); again(); })), small('Fill every seat', () => { fillSeats(sim); app.sound('save'); again(); }))] : [])] : []),
      ...(links.length ? [h('h3', null, 'Docked'), ...links] : isBolt(v) ? [] : pad ? [] : [h('p', { class: 'note' }, 'Nothing is docked to this ship.')]), ...(others.length ? [h('h3', null, 'Other ships'), h('ul', { class: 'ship-list' }, ...others)] : [])],
    choices: [{ label: 'Close', primary: true, run: act.done }],
  });
}
