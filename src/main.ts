import './ui/style.css';
import { App } from './app/app';
import { FlightScreen } from './app/flight';
import { orbital } from './core/stock';

const app = new App(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!);
app.go(FlightScreen.start(app, orbital()));
(window as unknown as { apoapsis: App }).apoapsis = app;
