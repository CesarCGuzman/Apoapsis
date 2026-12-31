import './ui/style.css';
import { App } from './app/app';
import { Game } from './app/game';
import { store } from './app/store';
import { h } from './ui/dom';

const ui = document.getElementById('ui')!;
store.wake();
let app: App | null = null;
try {
  app = new App(document.getElementById('view') as HTMLCanvasElement, ui);
} catch (e) {
  // No 3D graphics here: say so instead of showing nothing.
  console.error(e);
  ui.replaceChildren(h('div', { class: 'veil' }, h('div', { class: 'card' }, h('h2', null, 'No 3D graphics here'),
    h('p', null, 'Just Add Thrust draws in 3D with WebGL 2, and this device or browser does not offer it right now. Updating the browser, or switching hardware acceleration on, usually helps.'))));
}
if (app) {
  const game = new Game(app);
  game.menu();
  // Handy in the browser console, used by the automated play-through, and how the Android app passes on the Back button.
  Object.assign(window, { apoapsis: app, game });
}
