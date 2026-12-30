/** The flight screen: controls, clock, dashboard and the view of the rocket. */
import { carry } from '../audio/sound';
import { BODIES, airDensity } from '../core/bodies';
import { Hold, Sim, SimEvent, WARPS } from '../core/sim';
import { clamp, len, sub } from '../core/vec';
import { Ball } from '../ui/ball';
import { Hud } from '../ui/hud';
import { nextMission } from '../core/career';
import { dist, h, money, span, speed } from '../ui/dom';
import { showMissions } from '../ui/missions';
import type { App, Screen } from './app';
import type { Game } from './game';
import { Curtain } from '../ui/curtain';
import { Choice, topDialog } from '../ui/dialog';
import { fovFor, layout, standBack } from '../ui/layout';
import { Pad } from '../ui/pad';
import { PART } from '../core/parts';
import { FlightView } from './flightview';
import { MapView } from './map';

let ball: Ball | null = null;

export class FlightScreen implements Screen {
  readonly view: FlightView;
  readonly hud: Hud;
  readonly map: MapView;
  readonly pad: Pad;
  mapOpen = false;
  paused = false;
  private warned = 0;
  private curtain: Curtain | null;

  readonly app: App;
  private ended = 0;
  private told = false;
  private check = 0;

  constructor(readonly game: Game, public sim: Sim, readonly flight: number) {
    const app = game.app;
    this.app = app;
    ball ??= new Ball();
    this.view = new FlightView(app.world, sim);
    this.view.shakeScale = app.settings.shake ? 1 : 0;
    this.pad = new Pad((k) => { if (!this.sim.over && !this.paused && !this.curtain) this.sim.ctl.throttle = k; });
    this.hud = new Hud({
      hold: (h) => this.hold(h), warp: (d) => this.warp(this.sim.warp + d), warpTo: (i) => this.warp(i),
      stage: () => this.stage(), legs: () => this.sim.toggleLegs(), map: () => this.toggleMap(), save: () => this.quicksave(), load: () => this.quickload(), pause: () => this.pause(), help: () => this.help(),
      frame: () => this.frameSwitch(), dropNode: () => { this.sim.nodes.shift(); }, warpNext: () => this.warp(WARPS.length - 1),
      recover: () => this.recover(), missions: () => this.board(),
    }, this.pad);
    this.map = new MapView(app.world, sim, (m) => app.toasts.say(m));
    this.map.close();
    app.ui.append(this.map.layer, this.hud.root);
    this.hud.side.append(this.map.panel);
    this.curtain = new Curtain(app.ui, sim.launched === null ? 'Rolling out to the pad' : 'Picking up where you left off');
  }

  get loading(): boolean { return !!this.curtain; }

  private hold(h: Hold): void { this.sim.setHold(this.sim.ctl.hold === h ? 'off' : h); }
  private warp(i: number): void {
    const was = this.sim.warp;
    const why = this.sim.setWarp(i);
    if (this.sim.warp !== was) this.app.sound('warp');
    if (why && i > 0) this.app.toasts.say(why);
  }
  toggleMap(): void {
    this.mapOpen = !this.mapOpen;
    this.view.show(!this.mapOpen);
    this.map.back = layout.now.touch ? standBack(this.app.width, this.app.height, this.hud.covered(true), 0.85) : 1;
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
      this.hear(e);
      this.tell(e);
    }
  }

  private hear(e: SimEvent): void {
    const a = this.app.audio;
    if (e.kind === 'soi') a.ui('soi');
    else if (e.kind === 'warpDown') a.ui('warp');
    else if (e.kind === 'landed' || e.kind === 'lost' || e.kind === 'chuteLost') return;
    else {
      const far = 'pos' in e ? len(sub(e.pos, this.sim.ship.pos)) : 0;
      // A dropped stage landing kilometres away is not worth a bang.
      if (far < 4000) a.world(e.kind, 'size' in e ? e.size : 1, 1 / (1 + far / 500));
    }
  }
  /** Feed the continuous engine, wind and plasma sounds. */
  private listen(): void {
    const s = this.sim;
    let liquid = 0;
    let solid = 0;
    if (!this.paused && !this.curtain && !s.warp) {
      for (const p of s.ship.parts) {
        const e = PART[p.type].engine;
        if (!e || !p.lit || !s.hasFuel(s.ship, p)) continue;
        if (e.solid) solid += Math.sqrt(e.thrust / 400_000);
        else liquid += s.ctl.throttle * Math.sqrt(e.thrust / 500_000);
      }
    }
    const still = this.paused || !!this.curtain;
    this.app.audio.flight({
      liquid: Math.min(1.1, liquid), solid: Math.min(1.1, solid), air: carry(airDensity(s.body, s.altitude) / 1.225),
      wind: still ? 0 : s.q, plasma: still ? 0 : this.view.fx.plasma,
    });
    this.app.audio.setMood(s.over || s.altitude < 60_000 && s.body.id === 'tessel' ? 'flight' : 'space');
    // Two-tone warning while something is about to give way.
    if (this.hud.alarming && !still && performance.now() - this.rang > 900) { this.rang = performance.now(); this.app.sound('alarm'); }
  }
  private rang = 0;

  private tell(e: SimEvent): void {
    if (e.kind === 'soi') this.app.toasts.say(e.to === 'tessel' ? 'Back in Tessel’s pull' : `Entering the pull of ${BODIES[e.to].name}`);
    else if (e.kind === 'warpDown') this.app.toasts.say(`Warp stopped: ${e.why}`);
    else if (e.kind === 'broke') this.app.toasts.say('The rocket snapped under side load', 'bad');
    else if (e.kind === 'chuteLost') this.app.toasts.say('A parachute was torn away', 'bad');
    else if (e.kind === 'landed') this.app.toasts.say(`${e.water ? 'Splashdown' : 'Touchdown'} on ${BODIES[e.body].name}`, 'good');
    else if (e.kind === 'explode' && e.own && performance.now() - this.warned > 1500) { this.warned = performance.now(); this.app.toasts.say(`${e.part} destroyed: ${e.cause}`, 'bad'); }
  }

  // ---- saving, pausing and starting over

  private quicksave(): void {
    if (this.sim.over) { this.app.toasts.say('Nothing left to save'); return; }
    const r = this.game.quicksave(this.sim, this.flight);
    this.app.sound(r.ok ? 'save' : 'deny');
    this.app.toasts.say(r.ok ? 'Quicksaved' : `Quicksaved for now. ${r.why}`, r.ok ? 'good' : 'bad');
  }
  private quickload(): void { this.game.quickload(); }

  private freeze(): () => void {
    this.paused = true;
    this.pad.release();
    return () => { this.paused = false; };
  }
  /** Ways to start over, with their price in mission mode. */
  private ways(): Choice[] {
    const g = this.game;
    const d = this.sim.design;
    if (!d) return [{ label: 'Back to the hangar', run: () => g.hangar(g.mode) }];
    const lost = g.missionsThisFlight(this.flight).length;
    const undo = g.undoable(this.flight);
    const money = g.mode !== 'missions' ? '' : !undo ? '' : lost ? 'Money back, new missions undone' : 'Money back';
    const list: Choice[] = [];
    if (undo) list.push({ label: 'Revert to launch', hint: money || 'Tanks full again', run: () => g.revertToLaunch(this.flight, d) });
    if (undo) list.push({ label: 'Revert to hangar', hint: money || 'Change the rocket', run: () => g.revertToHangar(this.flight, d) });
    if (g.mode === 'missions') list.push({ label: 'End this flight', hint: 'Keep missions, lose the ship', run: () => g.hangar('missions', d) });
    return list;
  }
  private pause(): void {
    const go = this.freeze();
    const g = this.game;
    this.app.dialog({
      title: 'Paused', onClose: go, wide: true, cls: 'pause',
      choices: [
        { label: 'Resume', hint: 'Esc', primary: true, run: go },
        { label: 'Quicksave', hint: 'F6', disabled: !!this.sim.over, run: () => { go(); this.quicksave(); } },
        { label: 'Quickload', hint: 'F8', disabled: !g.savedFlight(), run: () => { go(); this.quickload(); } },
        ...this.ways(),
        { label: 'Controls', hint: 'H', run: () => g.help(go) },
        { label: 'Settings', run: () => g.settings(() => { this.view.shakeScale = this.app.settings.shake ? 1 : 0; go(); }) },
        { label: 'Main menu', hint: this.busy() ? 'Leaves this flight' : '', run: () => this.quit() },
      ],
    });
  }
  private quit(): void {
    const go = this.freeze();
    if (!this.busy()) { this.game.menu(); return; }
    this.app.dialog({
      title: 'Leave this flight?', onClose: go, body: ['Without a quicksave this flight is gone for good.'],
      choices: [
        { label: 'Quicksave and leave', primary: true, run: () => { this.quicksave(); this.game.menu(); } },
        { label: 'Leave without saving', danger: true, run: () => this.game.menu() },
        { label: 'Stay', run: go },
      ],
    });
  }
  private help(): void { this.game.help(this.freeze()); }
  private board(): void { showMissions(this.app, this.game.career, this.freeze()); }

  private facts(): HTMLElement {
    const s = this.sim;
    const L = s.log;
    const row = (a: string, b: string): HTMLElement[] => [h('dt', null, a), h('dd', null, b)];
    const moons = (['cinder', 'wisp'] as const).filter((m) => L.passed[m] !== undefined);
    const far = moons.map((m) => (L.landed[m] ? `Landed on ${BODIES[m].name}` : `Passed ${BODIES[m].name} at ${dist(L.passed[m]!)}`));
    return h('dl', { class: 'facts' }, ...row('Flight time', span(s.time - (s.launched ?? s.time))), ...row('Highest point over Tessel', dist(L.maxAlt)),
      ...row('Top speed', speed(L.maxSpeed)), ...row('Hardest push', `${L.maxG.toFixed(1)} g`),
      ...(L.orbited ? row('Tessel', 'Orbited') : []), ...far.flatMap((f) => row('Moon', f)));
  }
  /** The ship is gone: offer the ways to go on. */
  private lost(): void {
    const g = this.game;
    this.app.dialog({
      title: 'Flight over', cls: 'result', body: [this.sim.over ?? '', this.facts()],
      choices: [...this.ways().map((c, i) => (i === 0 ? { ...c, primary: true } : c)),
        ...(g.savedFlight() ? [{ label: 'Quickload', hint: 'F8', run: () => this.quickload() }] : []),
        { label: 'Look around first', hint: '[[Esc|Pause]] brings the menu back' }],
    });
  }
  private recover(): void {
    const g = this.game;
    const go = this.freeze();
    const s = this.sim;
    const crew = s.ship.parts.reduce((n, p) => n + (PART[p.type].crew ?? 0), 0);
    const d = s.design;
    const back = g.recover(s, this.flight);
    const words = crew ? `${crew === 1 ? 'The Bolt climbs' : `All ${crew} Bolts climb`} out, a little singed and very pleased.` : 'The ground crew wheels it back to the hangar.';
    this.app.dialog({
      title: s.log.home ? 'Welcome home' : 'Back on the ground', cls: 'result', closable: back === null, onClose: go,
      body: [words, this.facts(), ...(back ? [h('p', { class: 'refund' }, `The parts that came back are worth ${money(back)} cogs.`)] : [])],
      choices: [
        { label: 'To the hangar', primary: true, run: () => g.hangar(g.mode, d) },
        ...(back === null && d ? [{ label: 'Launch it again', run: () => g.revertToLaunch(this.flight, d) }] : []),
        { label: 'Main menu', run: () => g.menu() },
      ],
    });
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

  /** The tab is going away, perhaps for good: keep the flight, and wait for the player on a phone. */
  hidden(): void {
    if (!this.busy()) return;
    this.game.autosave(this.sim, this.flight);
    if (layout.now.touch && !this.paused && !this.curtain && !topDialog()) this.pause();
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
      const p = this.pad;
      p.flip = this.app.settings.flip;
      c.pitch = clamp(k.axis('KeyS', 'KeyW') + p.pitch, -1, 1);
      c.yaw = clamp(k.axis('KeyA', 'KeyD') + p.yaw, -1, 1);
      c.roll = clamp(k.axis('KeyE', 'KeyQ') + p.roll, -1, 1);
      if (!s.over) {
        const up = k.held('ShiftLeft', 'ShiftRight', 'KeyR') ? 1 : 0;
        const dn = k.held('ControlLeft', 'ControlRight', 'KeyF') ? 1 : 0;
        c.throttle = clamp(c.throttle + (up - dn) * dt * 0.55, 0, 1);
      }
      this.view.step(dt, () => this.events());
      if ((this.check += dt) > 0.4) {
        this.check = 0;
        this.game.progress(s);
        const m = this.game.mode === 'missions' && !this.mapOpen ? nextMission(this.game.career) : null;
        this.hud.setGoal(m?.name ?? '', m?.brief ?? '');
      }
      if (s.over && !this.told && (this.ended += dt) > 2.6) { this.told = true; this.lost(); }
    }
    const w = this.app.world;
    const W = this.app.width;
    const H = this.app.height;
    w.camera.aspect = W / H;
    w.camera.fov = fovFor(W, H);
    // Move the picture so the ship sits in the middle of what the controls leave free.
    const free = this.hud.covered(this.mapOpen);
    this.view.back = layout.now.touch ? standBack(W, H, free, 0.62) : 1;
    w.camera.setViewOffset(W, H, (free.right - free.left) / 2, (free.bottom - free.top) / 2, W, H);
    if (this.mapOpen) {
      this.view.interpolate(dt);
      this.map.frame(dt, this.app.width, this.app.height, this.view.time, this.view.origin, 4, this.view.wind);
    } else this.view.draw(dt, !this.paused && !this.curtain, this.curtain ? 60 : 5);
    this.hud.update(s, dt);
    this.listen();
    this.app.renderer.render(w.scene, w.camera);
    ball!.update(s, this.view.q, this.view.origin);
    const at = this.hud.ballRect();
    if (at.width > 1) ball!.render(this.app.renderer, at);
  }

  busy(): boolean { return this.sim.launched !== null && !this.sim.over; }

  leave(): void {
    this.game.forgetAuto();
    this.curtain?.drop();
    this.app.renderer.shadowMap.autoUpdate = true;
    this.map.dispose();
    this.hud.root.remove();
    this.view.dispose();
  }
}
