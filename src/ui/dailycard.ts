/** The flight of the day: today's, the ones from the days before, and the stars. */
import type { App } from '../app/app';
import { Daily, DailyBook, OPEN_DAYS, daily, dayName, dayOf, starCount, streak } from '../core/daily';
import { h } from './dom';

const today = (): number => dayOf(new Date());
const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
export const stars = (n: number): HTMLElement => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} of 3 stars` }, ...[1, 2, 3].map((i) => h('i', { class: i <= n ? 'got' : '' }, '★')));

/** What each star is for, ticked off after the flight. */
export const goalList = (d: Daily, got?: boolean[]): HTMLElement => h('ul', { class: 'goals' }, ...['Do it', ...d.goals].map((g, i) =>
  h('li', { class: got?.[i] ? 'got' : '' }, h('i', { 'aria-hidden': 'true' }, '★'), h('span', null, g), got ? h('small', null, got[i] ? 'Yes' : 'Not yet') : null)));

export function streakLine(b: DailyBook): string {
  const n = streak(b, today());
  return n > 1 ? `${n} days in a row.` : b.last === today() ? 'Come back tomorrow for another.' : '';
}
/** One line for the main menu. */
export function dailyLine(b: DailyBook): string {
  const n = today();
  const got = b.days[n];
  const run = streak(b, n);
  if (got) return `Done today with ${count(got, 'star')}${run > 1 ? `, ${run} days in a row` : ''}`;
  return `${daily(n).name}${run ? `. ${count(run, 'day')} in a row so far` : ''}`;
}

export function showDaily(app: App, book: DailyBook, fly: (d: Daily) => void): void {
  const n = today();
  const now = daily(n);
  const start = (d: Daily) => (): void => { card.close(false); fly(d); };
  const older = Array.from({ length: OPEN_DAYS - 1 }, (_, i) => daily(n - 1 - i));
  const run = streak(book, n);
  const card = app.dialog({
    title: 'Flight of the day', wide: true, cls: 'board',
    body: [
      h('div', { class: 'today' }, h('small', null, dayName(n)), h('h3', null, now.name, ' ', stars(book.days[n] ?? 0)), h('p', null, now.brief), goalList(now),
        h('button', { class: 'btn primary', 'data-day': String(n), onclick: start(now) }, book.days[n] ? 'Fly it again' : 'Fly')),
      h('p', { class: 'note' }, `Everybody gets the same flight, and there is a new one every day. ${count(starCount(book), 'star')} so far${run > 1 ? `, ${run} days in a row` : ''}${book.best > Math.max(run, 1) ? `, ${book.best} at best` : ''}.`),
      h('h3', null, 'The days before'),
      h('div', { class: 'missions' }, ...older.map((d) => h('button', { class: `drill${book.days[d.day] ? ' done' : ''}`, 'data-day': String(d.day), onclick: start(d) },
        h('span', { class: 'mission-text' }, h('b', null, d.name), h('span', null, `${dayName(d.day).split(',')[0]}. ${d.brief}`)), stars(book.days[d.day] ?? 0)))),
    ],
    choices: [{ label: 'Close' }],
  });
}
