/** The mission board. */
import type { App } from '../app/app';
import { Career, MISSIONS, nextMission } from '../core/career';
import { PART } from '../core/parts';
import { partIcons } from '../render/icons3d';
import { h, money } from './dom';
import { icon } from './icons';

export function showMissions(app: App, c: Career, onClose?: () => void): void {
  const pics = partIcons(app.renderer);
  const next = nextMission(c);
  const rows = MISSIONS.map((m, i) => {
    const done = c.done.includes(m.id);
    const now = m === next;
    return h('div', { class: `mission${done ? ' done' : ''}${now ? ' now' : ''}` },
      h('span', { class: 'mark-no' }, done ? icon('check', 18) as unknown as Node : String(i + 1)),
      h('div', { class: 'mission-text' }, h('b', null, m.name), h('p', null, m.brief), now ? h('p', { class: 'note' }, m.tip) : null),
      h('div', { class: 'mission-pay' }, h('b', null, `${money(m.reward)} cogs`), h('div', null, ...m.unlocks.map((u) => {
        const src = pics.get(u)!;
        const cv = h('canvas', { width: src.width, height: src.height, title: PART[u].name, role: 'img', 'aria-label': PART[u].name });
        cv.getContext('2d')!.drawImage(src, 0, 0);
        return cv;
      }))));
  });
  app.dialog({
    title: 'Mission board', wide: true, cls: 'board', onClose,
    body: [h('p', null, next ? `You have ${money(c.funds)} cogs. Missions can be done in any order, and one flight can finish several.` : `Every mission is done, and there are ${money(c.funds)} cogs in the tin. Tessel is proud of you.`), h('div', { class: 'missions' }, ...rows)],
    choices: [{ label: 'Close', primary: true, run: onClose }],
  });
}
