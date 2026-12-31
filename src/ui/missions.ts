/** The mission board: chapters of missions, and odd jobs. */
import type { App } from '../app/app';
import { CHAPTERS, Career, Chapter, MISSIONS, Mission, nextMission } from '../core/career';
import { Contract, jobBrief, jobTip, jobTitle } from '../core/contracts';
import { DEMO, playable } from '../core/demo';
import { PART } from '../core/parts';
import { partIcons } from '../render/icons3d';
import type { Dialog } from './dialog';
import { h, money } from './dom';
import { icon } from './icons';

export interface BoardActions {
  done?(): void;
  pin(id: string): void;
  /** take or drop a job; missing while flying */
  job?(j: Contract): void;
}
type Page = Chapter | 'jobs';

export function showMissions(app: App, c: Career, act: BoardActions, at?: Page): void {
  let card: Dialog;
  const pics = partIcons(app.renderer);
  const next = nextMission(c);
  let page: Page = at ?? next?.ch ?? (DEMO ? 'round' : 'jobs');
  const list = h('div', { class: 'missions' });
  const again = (): void => { card.close(false); showMissions(app, c, act, page); };
  const small = (label: string, run: () => void): HTMLElement => h('button', { class: 'small', onclick: run }, label);
  const row = (m: Mission, i: number): HTMLElement => {
    const done = c.done.includes(m.id);
    const now = m === next;
    return h('div', { class: `mission${done ? ' done' : ''}${now ? ' now' : ''}`, 'data-mission': m.id },
      h('span', { class: 'mark-no' }, done ? icon('check', 18) as unknown as Node : String(i + 1)),
      h('div', { class: 'mission-text' }, h('b', null, m.name), h('p', null, m.brief), now ? h('p', { class: 'note' }, m.tip) : null,
        m.gift && !done ? h('p', { class: 'note' }, m.id === 'orbit' ? 'Also teaches the autopilot to fly to orbit.' : m.id === 'home' ? 'Also teaches the autopilot to come home.' : 'Also teaches the autopilot to land.') : null,
        !playable(m) ? h('p', { class: 'note' }, 'In the full game') : done || now ? null : small('Show this one while flying', () => { act.pin(m.id); again(); })),
      h('div', { class: 'mission-pay' }, h('b', null, `${money(m.reward)} cogs`), h('div', null, ...m.unlocks.map((u) => {
        const src = pics.get(u)!;
        const cv = h('canvas', { width: src.width, height: src.height, title: PART[u].name, role: 'img', 'aria-label': PART[u].name });
        cv.getContext('2d')!.drawImage(src, 0, 0);
        return cv;
      }))));
  };
  const job = (j: Contract): HTMLElement => h('div', { class: `mission${j.taken ? ' now' : ''}`, 'data-job': String(j.id) },
    h('span', { class: 'mark-no' }, icon(j.kind === 'orbit' ? 'map' : j.kind === 'beacon' ? 'target' : j.kind === 'tour' ? 'focus' : 'toward', 18) as unknown as Node),
    h('div', { class: 'mission-text' }, h('b', null, jobTitle(j)), h('p', null, jobBrief(j)), j.taken ? h('p', { class: 'note' }, jobTip(j)) : null,
      act.job ? small(j.taken ? 'Give it up' : 'Take the job', () => { act.job!(j); app.sound(j.taken ? 'save' : 'remove'); again(); }) : null),
    h('div', { class: 'mission-pay' }, h('b', null, `${money(j.pay)} cogs`)));
  const tabs = new Map<Page, HTMLElement>();
  const turn = (p: Page): void => {
    page = p;
    for (const [k, t] of tabs) { t.classList.toggle('on', k === p); t.setAttribute('aria-pressed', String(k === p)); }
    if (p === 'jobs') {
      list.replaceChildren(...(c.jobs.length
        ? [...c.jobs].sort((x, y) => Number(y.taken) - Number(x.taken)).map(job)
        : [h('p', { class: 'note' }, 'Odd jobs turn up once you have come home from orbit: people to fetch, ships to place, beacons to visit. There is always another one.')]),
      ...(c.jobs.length && !act.job ? [h('p', { class: 'note' }, 'Jobs are taken in the hangar.')] : []));
    } else list.replaceChildren(...MISSIONS.filter((m) => m.ch === p).map(row));
    list.scrollTop = 0;
  };
  const chip = (p: Page, label: string): HTMLElement => {
    const t = h('button', { class: 'chip', 'data-page': p, onclick: () => turn(p) }, label);
    tabs.set(p, t);
    return t;
  };
  const chips = h('div', { class: 'chips' }, ...CHAPTERS.map((k) => {
    const all = MISSIONS.filter((m) => m.ch === k.id);
    return chip(k.id, `${k.name} ${all.filter((m) => c.done.includes(m.id)).length}/${all.length}`);
  }), DEMO ? null : chip('jobs', `Odd jobs${c.jobs.some((j) => j.taken) ? ` (${c.jobs.filter((j) => j.taken).length})` : ''}`));
  turn(page);
  card = app.dialog({
    title: 'Mission board', wide: true, cls: 'board', onClose: act.done,
    body: [h('p', null, next ? `You have ${money(c.funds)} cogs. Missions can be done in any order, and one flight can finish several.` : DEMO ? 'You have done every mission in the demo. There are six more chapters in the full game, and your progress can move there with Settings, Backup.' : `Every mission is done, and there are ${money(c.funds)} cogs in the tin. Tessel is proud of you.`), chips, list],
    choices: [{ label: 'Close', primary: true, run: act.done }],
  });
}
