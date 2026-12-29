/** The flight screen: controls, clock, dashboard and the view of the rocket. */
import { BODIES } from '../core/bodies';
import type { Design } from '../core/design';
import { Hold, Sim, SimEvent, WARPS } from '../core/sim';
import { clamp } from '../core/vec';
import { Ball } from '../ui/ball';
import { Hud } from '../ui/hud';
import type { App, Screen } from './app';
import { Curtain } from '../ui/curtain';
import { helpBody } from '../ui/help';
import { FlightView } from './flightview';
import { MapView } from './map';
import { store } from './store';

let ball: Ball | null = null;

export interface FlightHooks {
  /** return to the hangar with this design */
  hangar(d: Design | null): void;
}

export class FlightScreen implements Screen {
  readonly view: FlightView;
  readonly hud: Hud;
  readonly map: MapView;
  mapOpen = false;
  paused = false;
  private warned = 0;
  private curtain: Curtain | null;

  constructor(readonly app: App, public sim: Sim, readonly hooks: FlightHooks) {
    ball ??= new Ball();
    this.view = new FlightView(app.world, sim);
    this.view.shakeScale = app.settings.shake ? 1 : 0;
    this.hud = new Hud({
      hold: (h) => this.hold(h), warp: (d) => this.warp(this.sim.warp + d), warpTo: (i) => this.warp(i),
      stage: () => this.stage(), legs: () => this.sim.toggleLegs(), map: () => this.toggleMap(), save: () => this.quicksave(), load: () => this.quickload(), pause: () => this.pause(), help: () => this.help(),
      frame: () => this.frameSwitch(), dropNode: () => { this.sim.nodes.shift(); }, warpNext: () => this.warp(WARPS.length - 1),
    });
    this.map = new MapView(app.world, sim, (m) => app.toasts.say(m));
    this.map.close();
    app.ui.append(this.map.layer, this.hud.root);
    this.hud.side.append(this.map.panel);
    this.curtain = new Curtain(app.ui, sim.launched === null ? 'Rolling out to the pad' : 'Picking up where you left off');
  }

  static start(app: App, d: Design, hooks: FlightHooks): FlightScreen { return new FlightScreen(app, Sim.launch(d), hooks); }

  private hold(h: Hold): void { this.sim.setHold(this.sim.ctl.hold === h ? 'off' : h); }
  private warp(i: number): void {
    const why = this.sim.setWarp(i);
    if (why && i > 0) this.app.toasts.say(why);
  }
  toggleMap(): void {
    this.mapOpen = !this.mapOpen;
    this.view.show(!this.mapOpen);
    if (this.mapOpen) this.map.open();
    else this.map.close();
    this.app.renderer.shadowMap.autoUpdate = !this.mapOpen;
    this.hud.setMap(this.mapOpen);
  }
  private frameSwitch(): void {
    const s = this.sim;
    s.speedFrame = s.usesSurfaceFrame() ? 'orbit' : 'surface';
  }
  private stage(): void {
    if (this.sim.over) return;
    if (!this.view.act(() => this.sim.stage())) this.app.toasts.say('No stages left');
    this.events();
  }

  private events(): void {
    const list = this.sim.events.splice(0);
    for (const e of list) {
      this.view.fx.event(e, this.sim, this.sim.ship.pos);
      this.tell(e);
    }
  }

  private tell(e: SimEvent): void {
    if (e.kind === 'soi') this.app.toasts.say(e.to === 'tessel' ? 'Back in Tessel’s pull' : `Entering the pull of ${BODIES[e.to].name}`);
    else if (e.kind === 'warpDown') this.app.toasts.say(`Warp stopped: ${e.why}`);
    else if (e.kind === 'broke') this.app.toasts.say('The rocket snapped under side load', 'bad');
    else if (e.kind === 'chuteLost') this.app.toasts.say('A parachute was torn away', 'bad');
    else if (e.kind === 'landed') this.app.toasts.say(`${e.water ? 'Splashdown' : 'Touchdown'} on ${BODIES[e.body].name}`, 'good');
    else if (e.kind === 'explode' && performance.now() - this.warned > 1500) { this.warned = performance.now(); this.app.toasts.say(`${e.part} destroyed: ${e.cause}`, 'bad'); }
  }

  // ---- saving, pausing and starting over

  private quicksave(): void {
    if (this.sim.over) { this.app.toasts.say('Nothing left to save'); return; }
    const r = store.set('quick', this.sim.snapshot());
    this.app.toasts.say(r.ok ? 'Quicksaved' : `Quicksaved for now. ${r.why}`, r.ok ? 'good' : 'bad');
  }
  private quickload(): void {
    const raw = store.get('quick');
    if (!raw) { this.app.toasts.say('No quicksave yet. Press F6 to make one.'); return; }
    try {
      const sim = Sim.restore(raw);
      this.app.go(new FlightScreen(this.app, sim, this.hooks));
    } catch (e) { this.app.toasts.say((e as Error).message, 'bad'); }
  }
  relaunch(): void {
    if (this.sim.design) this.app.go(FlightScreen.start(this.app, this.sim.design, this.hooks));
  }
  private pause(): void {
    this.paused = true;
    const resume = (): void => { this.paused = false; };
    this.app.dialog({
      title: 'Paused', onClose: resume,
      choices: [
        { label: 'Resume', hint: 'Esc', primary: true, run: resume },
        { label: 'Quicksave', hint: 'F6', disabled: !!this.sim.over, run: () => { resume(); this.quicksave(); } },
        { label: 'Quickload', hint: 'F8', disabled: !store.get('quick'), run: () => { resume(); this.quickload(); } },
        { label: 'Revert to launch', hint: 'Back to the pad with a full tank', run: () => this.relaunch() },
        { label: 'Revert to hangar', hint: 'Change the rocket', run: () => this.hooks.hangar(this.sim.design) },
        { label: 'Controls', hint: 'H', run: () => { resume(); this.help(); } },
      ],
    });
  }
  private help(): void {
    this.paused = true;
    const resume = (): void => { this.paused = false; };
    this.app.dialog({ title: 'Controls', wide: true, body: helpBody(), onClose: resume, choices: [{ label: 'Back to the flight', primary: true, run: resume }] });
  }

  key(code: string): boolean {
    const s = this.sim;
    if (this.curtain) return true;
    switch (code) {
      case 'Space': this.stage(); return true;
      case 'KeyZ': if (!s.over) s.ctl.throttle = 1; return true;
      case 'KeyX': s.ctl.throttle = 0; return true;
      case 'KeyT': s.setHold(s.ctl.hold === 'off' ? 'stability' : 'off'); return true;
      case 'KeyG': s.toggleLegs(); return true;
      case 'KeyM': this.toggleMap(); return true;
      case 'KeyH': this.help(); return true;
      case 'Escape': if (this.mapOpen) this.toggleMap(); else this.pause(); return true;
      case 'F6': this.quicksave(); return true;
      case 'F8': this.quickload(); return true;
      case 'Comma': this.warp(s.warp - 1); return true;
      case 'Period': this.warp(s.warp + 1); return true;
    }
    return false;
  }

  drag(dx: number, dy: number): void { if (this.mapOpen) this.map.orbit(dx, dy); else this.view.orbit(dx, dy); }
  wheel(f: number): void { if (this.mapOpen) this.map.zoom(f); else this.view.zoom(f); }
  pointer(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean { return this.mapOpen && this.map.pointer(kind, e); }

  frame(dt: number): void {
    const s = this.sim;
    const k = this.app.input;
    if (this.curtain) {
      // Build the ground before showing it.
      if (this.curtain.update(this.app.world.pending)) this.curtain = null;
    } else if (!this.paused) {
      const c = s.ctl;
      c.pitch = k.axis('KeyS', 'KeyW');
      c.yaw = k.axis('KeyA', 'KeyD');
      c.roll = k.axis('KeyE', 'KeyQ');
      if (!s.over) {
        const up = k.held('ShiftLeft', 'ShiftRight', 'KeyR') ? 1 : 0;
        const dn = k.held('ControlLeft', 'ControlRight', 'KeyF') ? 1 : 0;
        c.throttle = clamp(c.throttle + (up - dn) * dt * 0.55, 0, 1);
      }
      this.view.step(dt, () => this.events());
    }
    const w = this.app.world;
    w.camera.aspect = this.app.width / this.app.height;
    // Lift the picture so the ship sits above the dashboard.
    w.camera.setViewOffset(this.app.width, this.app.height, 0, this.app.height * (this.mapOpen ? 0.13 : 0.1), this.app.width, this.app.height);
    if (this.mapOpen) {
      this.view.interpolate(dt);
      this.map.frame(dt, this.app.width, this.app.height, this.view.time, this.view.origin, 4, this.view.wind);
    } else this.view.draw(dt, !this.paused && !this.curtain, this.curtain ? 60 : 5);
    this.hud.update(s, dt);
    this.app.renderer.render(w.scene, w.camera);
    ball!.update(s, this.view.q, this.view.origin);
    ball!.render(this.app.renderer, this.hud.ballRect());
  }

  busy(): boolean { return this.sim.launched !== null && !this.sim.over; }

  leave(): void {
    this.curtain?.drop();
    this.app.renderer.shadowMap.autoUpdate = true;
    this.map.dispose();
    this.hud.root.remove();
    this.view.dispose();
  }
}
