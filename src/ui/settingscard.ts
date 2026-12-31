/** Settings, applied as you change them. */
import type { App } from '../app/app';
import type { Settings } from '../app/settings';
import { BODY_LIST } from '../core/bodies';
import type { Mood } from '../core/score';
import { h } from './dom';
import { canBuzz, inApp } from '../app/device';
import { canFill, toggleFull } from './fullscreen';
import { layout } from './layout';
import { showBackup } from './sharecard';

/** `safe`: no flight is running, so the saves can be swapped. */
export function showSettings(app: App, done?: () => void, safe = false): void {
  const s = app.settings;
  const save = (): void => app.saveSettings();
  const pick = <K extends keyof Settings>(name: string, key: K, opts: [Settings[K], string][], note = ''): HTMLElement => {
    const btns = opts.map(([v, label]) => h('button', { class: `pchip${s[key] === v ? ' on' : ''}`, 'aria-pressed': String(s[key] === v), onclick: (e: Event) => {
      s[key] = v;
      for (const b of btns) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }
      save();
    } }, label));
    return h('div', { class: 'setting' }, h('div', null, h('b', null, name), note ? h('small', null, note) : null), h('div', { class: 'chips' }, ...btns));
  };
  const slide = (name: string, key: 'volume' | 'music'): HTMLElement => {
    const out = h('span', { class: 'num' }, `${Math.round(s[key] * 100)}%`);
    const r = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(s[key] * 100)), 'aria-label': name });
    r.addEventListener('input', () => { s[key] = Number(r.value) / 100; out.textContent = `${r.value}%`; save(); if (key === 'volume') app.sound('click'); });
    return h('div', { class: 'setting' }, h('b', null, name), h('div', { class: 'slide' }, r, out));
  };
  const tunes = (): HTMLElement => {
    const all: [Mood, string][] = [['menu', 'Menu'], ['hangar', 'Hangar'], ...BODY_LIST.map((b): [Mood, string] => [b.id, b.name])];
    const btns = all.map(([m, label]) => h('button', { class: 'pchip', 'aria-pressed': 'false', onclick: (e: Event) => {
      const on = (e.currentTarget as HTMLElement).classList.contains('on');
      for (const b of btns) { const it = !on && b === e.currentTarget; b.classList.toggle('on', it); b.setAttribute('aria-pressed', String(it)); }
      app.audio.listen(on ? null : m);
    } }, label));
    return h('div', { class: 'setting' }, h('div', null, h('b', null, 'Listen to a tune'), h('small', null, 'It stops when you leave this card')), h('div', { class: 'chips wrap' }, ...btns));
  };
  const leave = (): void => { app.audio.listen(null); done?.(); };
  app.dialog({
    title: 'Settings', onClose: leave, cls: 'settings',
    body: [
      pick('Graphics', 'quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], 'Lower it if the game stutters'),
      pick('Frame rate', 'calm', [[false, 'Full'], [true, '30 a second']], 'Fewer pictures a second save battery and keep a phone cool'),
      pick('Text and panel size', 'ui', [[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large'], [1.3, 'Huge']]),
      slide('Sound effects', 'volume'), slide('Music', 'music'), tunes(),
      pick('Touch controls', 'touch', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], 'Auto follows what you use'),
      ...(layout.now.touch ? [pick('Stick up means', 'flip', [[false, 'Nose down'], [true, 'Nose up']]), pick('Stick on the', 'lefty', [[false, 'Left'], [true, 'Right']], 'The throttle goes to the other side')] : []),
      ...(canFill() && !inApp() ? [h('div', { class: 'setting' }, h('b', null, 'Full screen'), h('button', { class: 'pchip', onclick: () => void toggleFull() }, 'Switch'))] : []),
      pick('Camera shake', 'shake', [[true, 'On'], [false, 'Off']]),
      ...(layout.now.touch && canBuzz() ? [pick('Vibration', 'buzz', [[true, 'On'], [false, 'Off']])] : []),
      ...(inApp() ? [] : [pick('Ask before closing the tab', 'confirmLeave', [[true, 'Yes'], [false, 'No']], 'Only while a rocket is flying')]),
      ...(safe ? [h('div', { class: 'setting' }, h('div', null, h('b', null, 'Saved games'), h('small', null, 'Keep a copy, or move to another device')), h('button', { class: 'pchip', onclick: () => showBackup(app) }, 'Backup'))] : []),
    ],
    choices: [{ label: 'Done', primary: true, run: leave }],
  });
}
