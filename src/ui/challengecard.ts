/** Building challenges: the goal, the three medals and the best so far. */
import type { App } from '../app/app';
import { CHALLENGES, Challenge, ChallengeBook, Unit, medal, medalCount } from '../core/challenge';
import { dist, h, mass, money, span } from './dom';

export const MEDALS = ['', 'bronze', 'silver', 'gold'];
const say: Record<Unit, (n: number) => string> = { cogs: (n) => `${money(n)} cogs`, mass, parts: (n) => `${n} parts`, time: span, dist };
export const showScore = (c: Challenge, n: number): string => say[c.unit](n);

/** a target, in as few characters as will do */
const aim = (c: Challenge, n: number): string => showScore(c, n).replace(/\.(\d*?)0+(?= )/, (_, d: string) => (d ? `.${d}` : '')).replace(/^(\d+),000 m$/, '$1 km').replace(' cogs', '');

export function showChallenges(app: App, book: ChallengeBook): void {
  const row = (c: Challenge): HTMLElement => {
    const best = book[c.id];
    const got = medal(c, best?.score);
    return h('div', { class: 'challenge', 'data-challenge': c.id },
      h('div', null, h('b', null, c.name), h('p', null, c.how)),
      h('div', { class: 'medals' }, ...([1, 2, 3].map((m) => h('span', { class: `medal ${MEDALS[m]}${got >= m ? ' got' : ''}` }, h('i', { 'aria-hidden': 'true' }), h('span', null, aim(c, c.medals[3 - m])))))),
      h('p', { class: 'best' }, best ? `Your best: ${showScore(c, best.score)}${best.ship ? `, ${best.ship}` : ''}` : 'Not done yet'));
  };
  app.dialog({
    title: 'Challenges', wide: true, cls: 'feats',
    body: [h('p', null, `${medalCount(book)} of ${CHALLENGES.length * 3} medals. Every flight in the sandbox and in missions counts, as long as you fly the rocket you launched and dock with nothing.`),
      h('div', { class: 'challenges' }, ...CHALLENGES.map(row))],
    choices: [{ label: 'Close', primary: true }],
  });
}
