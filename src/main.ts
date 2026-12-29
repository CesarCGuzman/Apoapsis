import './ui/style.css';
import { App } from './app/app';
import { Editor } from './app/editor';
import { FlightScreen } from './app/flight';
import type { Design } from './core/design';
import { helpBody } from './ui/help';

const app = new App(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!);
const hangar = (d: Design | null): void => {
  app.go(new Editor(app, {
    rules: { unlocked: () => true, lockNote: () => '', funds: () => null },
    launch: (x) => app.go(FlightScreen.start(app, x, { hangar })),
    menu: () => help(), help: () => help(),
  }, d));
};
const help = (): void => { app.dialog({ title: 'Controls', wide: true, body: helpBody(), choices: [{ label: 'Close', primary: true }] }); };
hangar(null);
(window as unknown as { apoapsis: App }).apoapsis = app;
