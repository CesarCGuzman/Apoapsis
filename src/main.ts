import './ui/style.css';
import { App } from './app/app';
import { Game } from './app/game';

const app = new App(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!);
const game = new Game(app);
game.menu();
// Handy in the browser console, and used by the automated play-through.
Object.assign(window, { apoapsis: app, game });
