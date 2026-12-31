import './ui/style.css';
import { App } from './app/app';
import { Game } from './app/game';
import { store } from './app/store';
import { h } from './ui/dom';

/** How often the game has failed to start in a row, in this tab. Without a place to count, one try has to do. */
function tries(set?: number): number {
  try {
    if (set !== undefined) sessionStorage.setItem('jat.tries', String(set));
    return Number(sessionStorage.getItem('jat.tries'));
  } catch { return 3; }
}

const ui = document.getElementById('ui')!;
store.wake();
let app: App | null = null;
try {
  app = new App(document.getElementById('view') as HTMLCanvasElement, ui);
} catch (e) {
  console.error(e);
  // A phone that has just been woken may not have its graphics ready yet, so look again a few times.
  if (tries() < 3) { tries(tries() + 1); setTimeout(() => location.reload(), 1200); }
  // No 3D graphics here: say so instead of showing nothing.
  else   ui.replaceChildren(h('div', { class: 'veil' }, h('div', { class: 'card' }, h('h2', null, 'No 3D graphics here'),
    h('p', null, 'Just Add Thrust draws in 3D with WebGL 2, and this device or browser does not offer it right now. Updating the browser, or switching hardware acceleration on, usually helps.'),
    h('div', { class: 'choices' }, h('button', { class: 'btn primary', onclick: () => { tries(0); location.reload(); } }, 'Try again')))));
}
if (app) {
  tries(0);
  const game = new Game(app);
  game.menu();
  // Handy in the browser console, used by the automated play-through, and how the Android app passes on the Back button.
  Object.assign(window, { apoapsis: app, game });
}
