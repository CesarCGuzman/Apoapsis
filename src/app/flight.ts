/** The flight screen: controls, clock, dashboard and the view of the rocket. */
import { carry } from '../audio/sound';
import { AutoMode, PAST, autoBlock } from '../core/auto';
import { away, hangarGap, homeward } from '../core/fall';
import { NO_ENGINE, lowOver } from '../core/pilot';
import { BODIES, MOONS, airDensity, toInertial } from '../core/bodies';
import { Hold, Sim, SimEvent, WARPS } from '../core/sim';
import { Vector3 } from 'three';
import { add, addS, clamp, len, norm, scale, sub, v3 } from '../core/vec';
import { Ball } from '../ui/ball';
import { Deed, Hud } from '../ui/hud';
import { boardable, boarding, climbIn, crewList, floatPlaces, isBolt, isFlag, plantFlag, seats, stepOut, stepOutBlock, elsewhere, onSoil } from '../core/crew';
import { brewBlock, brewRate, brewWarp, isDark, potsOf, setPots, sunrise } from '../core/ground';
import { NEARBY, knows, nextMission } from '../core/career';
import type { Drill } from '../core/practice';
import { isDaily } from '../core/daily';
import { dist, flag, h, money, span, speed, text } from '../ui/dom';
import { LOOK, ODDS, Odd, oddFoot } from '../core/odd';
import { fieldNote } from '../ui/logbook';
import type { App, Screen } from './app';
import { buzz } from './device';
import type { Game } from './game';
import { Curtain } from '../ui/curtain';
import { Choice, topDialog } from '../ui/dialog';
import { fovFor, layout, standBack } from '../ui/layout';
import { Pad } from '../ui/pad';
import { PART } from '../core/parts';
import { FlightView } from './flightview';
import { Photo } from './photo';
import { tipList } from '../ui/practicecard';
import { goalList, streakLine } from '../ui/dailycard';
import { showShipCard } from '../ui/shipcard';
import { MapView } from './map';
import { QUALITY } from '../render/world';

/** Offers in flight that only show up once they can be taken. */
const QUIET = ['land', 'home'];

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
  /** said once the curtain is up */
  greet = '';

  readonly app: App;
  private ended = 0;
  private told = false;
  private check = 0;

  /** points out the target ship in the picture */
  private blip = h('div', { class: 'blip hidden' }, h('i'), h('span'));

  constructor(readonly game: Game, public sim: Sim, readonly flight: number, /** the parked ship this visit began with, or 0 */ readonly boarded = 0) {
    const app = game.app;
    this.app = app;
    ball ??= new Ball();
    this.view = new FlightView(app.world, sim);
    this.view.shakeScale = app.settings.shake ? 1 : 0;
    this.pad = new Pad((k) => { if (!this.sim.over && !this.paused && !this.curtain) { this.takeOver(); this.sim.ctl.throttle = k; } });
    this.hud = new Hud({
      hold: (h) => this.hold(h), warp: (d) => this.warp(this.sim.warp + d), warpTo: (i) => this.warp(i),
      stage: () => this.stage(), legs: () => this.sim.toggleLegs(), map: () => this.toggleMap(), save: () => this.quicksave(), load: () => this.quickload(), pause: () => this.pause(), help: () => this.help(),
      frame: () => this.frameSwitch(), dropNode: () => { this.sim.nodes.shift(); }, warpNext: () => this.warpNext(),
      missions: () => this.board(),
      auto: (m) => this.auto(m), ship: () => this.shipCard(),
    }, this.pad);
    this.hud.lesson = game.mode === 'tutorial';
    this.map = new MapView(app.world, sim, { say: (m) => app.toasts.say(m), auto: (m) => this.auto(m), warpNext: () => this.warpNext() });
    this.map.close();
    app.ui.append(this.map.layer, this.blip, this.hud.root);
    this.hud.side.append(this.map.panel);
    this.curtain = new Curtain(app.ui, sim.launched === null ? 'Rolling out to the pad' : 'Picking up where you left off');
  }

  get loading(): boolean { return !!this.curtain; }

  /** A hand on the controls: the autopilot lets go. */
  private takeOver(): void {
    if (!this.sim.auto) return;
    this.sim.stopAuto();
    this.app.toasts.say('You have control');
  }
  /** Speed time up as far as the next thing to do, and not at all when nothing would end it. */
  private warpNext(): void {
    const s = this.sim;
    if (s.ship.rest) this.app.toasts.say('That burn was planned for a ship in flight. Take off first, or remove the plan.');
    else if (!s.auto?.idle && s.nodes.length && !s.nodes.some((n) => n.t > s.time)) this.app.toasts.say(PAST);
    else this.warp(WARPS.length - 1);
  }
  private hold(h: Hold): void { this.takeOver(); this.sim.setHold(this.sim.ctl.hold === h ? 'off' : h); }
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
    if (this.mapOpen) {
      const any = this.game.mode === 'missions' || this.game.mode === 'sandbox';
      this.map.book = new Set(any ? this.game.notes() : []);
      this.map.odds = any ? ODDS : [];
      this.map.open();
    }
    else this.map.close();
    this.app.renderer.shadowMap.autoUpdate = !this.mapOpen;
    this.hud.setMap(this.mapOpen);
  }
  private frameSwitch(): void {
    const s = this.sim;
    const near = !!s.nearTarget();
    s.speedFrame = s.speedFrame === 'target' && near ? 'surface' : s.usesSurfaceFrame() ? 'orbit' : near ? 'target' : 'surface';
  }
  private auto(m: AutoMode | null): void {
    if (!m) { this.sim.stopAuto(); return; }
    const why = this.sim.startAuto(m);
    if (why) { this.app.toasts.say(why); this.app.sound('deny'); } else this.app.sound('save');
  }
  /** On the pad the ship's card is there to choose who flies. */
  private crewCall(): boolean { return this.game.mode !== 'tutorial' && boarding(this.sim) && this.sim.ship.parts.some((p) => seats(p)); }
  private shipCard(): void {
    const s = this.sim;
    if (s.over || (s.launched === null && !this.crewCall())) return;
    showShipCard(this.app, s, {
      roster: this.game.roster,
      done: this.freeze(),
      undock: (id) => { this.view.act(() => s.undock(id)); this.events(); },
      target: (id) => this.map.setTarget(id),
      out: this.game.mode === 'tutorial' || s.launched === null ? undefined : (name) => this.stepOut(name),
      fly: (id) => {
        const why = s.switchTo(id);
        if (why) { this.app.toasts.say(why, 'bad'); this.app.sound('deny'); return; }
        this.view.jump();
        this.map.follow();
        this.app.toasts.say(`Flying ${s.ship.name}`);
      },
    });
  }

  private no(why: string | null): boolean {
    if (!why) return false;
    this.app.toasts.say(why, 'bad');
    this.app.sound('deny');
    return true;
  }
  private stepOut(name?: string): void {
    if (this.no(stepOut(this.sim, name))) return;
    this.game.outside(this.sim.ship.name);
    this.view.jump();
    this.map.follow();
    this.app.sound('pick');
    this.app.toasts.say(`${this.sim.ship.name} steps outside. ${this.sim.ship.rest || this.sim.groundHeight() < 30 ? '[[WASD walks, Space jumps|The stick walks]]' : '[[WASD, Space and C work the jetpack|The stick works the jetpack]]'}`);
    this.deedClock = 0;
  }
  private climbIn(id: number): void {
    const who = this.sim.ship.name;
    if (this.no(climbIn(this.sim, id))) return;
    this.view.jump();
    this.map.follow();
    this.app.sound('place');
    this.app.toasts.say(`${who} is back aboard ${this.sim.ship.name}`, 'good');
    this.deedClock = 0;
  }
  private read(): void {
    const list = this.game.open(this.sim);
    if (!list.length) return;
    const pay = this.game.take(this.sim, list);
    this.app.sound('save');
    this.app.dialog({
      title: list.length === 1 && list[0].gauge === 'odd' ? 'Well, look at that' : list.length === 1 ? 'A new field note' : `${list.length} new field notes`, onClose: this.freeze(), cls: 'field',
      body: [...list.map((n) => fieldNote(n)), ...(pay ? [h('p', { class: 'refund' }, `Worth ${money(pay)} cogs to the hangar.`)] : [])],
      choices: [{ label: 'Good to know', primary: true, run: () => { this.paused = false; } }],
    });
  }
  private deedClock = 0;
  /** has it been off the ground since the last touchdown? */
  private flown = false;
  /** What the player can do right here, besides flying. */
  private deeds(): Deed[] {
    const s = this.sim;
    const out: Deed[] = [];
    if (s.over || s.warp || this.mapOpen) return out;
    const foot = isBolt(s.ship);
    const lesson = this.game.mode === 'tutorial';
    const helps = (job: 'orbit' | 'land' | 'home'): boolean => !foot && !lesson && !s.auto && (this.game.mode !== 'missions' || knows(this.game.career.done, job));
    // Offered on the ground, or to pick up a climb again after taking over from it.
    if (helps('orbit') && (s.ship.rest || (s.log.did.auto && !s.thrusting() && s.orbit().el.rp < s.body.radius))) {
      const why = autoBlock(s, 'orbit');
      if (why === null || (why !== NO_ENGINE && s.ship.rest)) out.push({ id: 'orbit', label: 'Fly to orbit', tip: 'The autopilot flies the climb, drops empty stages and rounds off the orbit', off: why ?? undefined, run: () => this.auto('orbit') });
    }
    if (!lesson && isDark(s)) {
      const at = sunrise(s);
      if (at !== null) out.push({ id: 'dawn', label: 'Wait for sunrise', tip: 'Speeds time up until the sun is over the hills', run: () => { if (!this.no(s.waitUntil(at, 'good morning'))) this.app.sound('warp'); } });
    }
    if (s.launched === null) return out;
    if (potsOf(s.ship).length && s.ship.rest && !s.ship.rest.water && !foot) {
      if (!brewBlock(s)) {
        out.push({ id: 'soup', label: 'Wait for full tanks', tip: 'Speeds time up until the Stone Soup Pot has filled every tank', run: () => { if (!this.no(s.setWarp(brewWarp(s)))) this.app.sound('warp'); } });
        out.push({ id: 'pot', label: 'Stop cooking', run: () => { setPots(s.ship, false); this.app.sound('remove'); } });
      } else if (!brewRate(s.ship)) out.push({ id: 'pot', label: 'Start cooking', tip: 'The Stone Soup Pot makes propellant out of the ground', run: () => { setPots(s.ship, true); this.app.sound('save'); } });
    }
    if (s.ship.rest && s.ship.body === 'tessel' && this.game.mode !== 'practice') out.push({ id: 'recover', label: foot ? `Pick up ${s.ship.name}` : 'Recover the ship', main: true, run: () => this.recover() });
    if (foot) {
      const at = boardable(s);
      if (at) out.push({ id: 'board', label: `Climb into ${at.ship.name}`, key: 'B', off: at.why ?? undefined, main: !at.why && s.ship.body !== 'tessel', run: () => this.climbIn(at.ship.id) });
    }
    if (foot && s.floating !== null) out.push({ id: 'float', label: 'Stop floating', run: () => { s.floating = null; } });
    else if (foot) for (const t of floatPlaces(s)) out.push({ id: 'float', label: `Float to ${t.name}`, run: () => { s.floating = s.target = t.id; } });
    if (helps('land') && lowOver(s)) out.push({ id: 'land', label: 'Land here', tip: 'The autopilot flies the landing: beside a target on the ground if the orbit passes close by, or else on flat ground', off: autoBlock(s, 'land') ?? undefined, run: () => this.auto('land') });
    if (helps('home') && homeward(s)) out.push({ id: 'home', label: 'Come home', tip: 'The autopilot brakes, drops everything below the heat shield and comes down as near the hangar as it can', off: autoBlock(s, 'home') ?? undefined, run: () => this.auto('home') });
    const open = lesson ? [] : this.game.open(s);
    const n = open.length;
    const odd = open.some((q) => q.gauge === 'odd');
    if (n) out.push({ id: 'read', main: odd, label: odd ? 'Have a closer look' : foot ? 'Scoop up some soil' : n === 1 ? 'Take a reading' : `Take ${n} readings`, key: 'N', run: () => this.read() });
    if (foot && onSoil(s) && !s.fleet.some((f) => isFlag(f) && f.body === s.ship.body && len(sub(f.pos, s.ship.pos)) < 12)) {
      out.push({ id: 'flag', label: 'Plant a flag', key: 'P', run: () => { if (!this.no(plantFlag(s))) this.events(); } });
    }
    const beside = !s.ship.rest && !s.thrusting() && s.fleet.some((t) => t.body === s.ship.body && !isFlag(t) && len(sub(t.pos, s.ship.pos)) < (t.id === s.target ? 250 : 80));
    if (!foot && !lesson && (s.ship.rest || beside) && !stepOutBlock(s)) out.push({ id: 'out', label: 'Step outside', key: 'B', run: () => this.stepOut() });
    return out;
  }
  private deed(...ids: string[]): boolean {
    const d = this.deeds().find((x) => ids.includes(x.id));
    d?.run();
    return !!d;
  }

  private stage(): void {
    if (this.sim.over) return;
    if (this.sim.launched === null && !this.sim.controllable()) {
      this.app.toasts.say('Nobody is aboard to fly it. [[Press V|Tap the crew button at the top]] and choose somebody.');
      this.app.sound('deny');
      return;
    }
    if (!this.view.act(() => this.sim.stage())) this.app.toasts.say('No stages left');
    else buzz(18);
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
    else if (e.kind === 'landed' || e.kind === 'lost' || e.kind === 'chuteLost' || e.kind === 'note') return;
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
    this.app.audio.setMood(s.over || s.altitude < 60_000 && s.body.id === 'tessel' ? 'flight' : s.body.id);
    // Two-tone warning while something is about to give way.
    if (this.hud.alarming && !still && performance.now() - this.rang > 900) { this.rang = performance.now(); this.app.sound('alarm'); }
  }
  private rang = 0;
  private hiss = 0;

  private tell(e: SimEvent): void {
    if (e.kind === 'soi') this.app.toasts.say(e.to === 'tessel' ? 'Back in Tessel’s pull' : `Entering the pull of ${BODIES[e.to].name}`);
    else if (e.kind === 'warpDown') this.app.toasts.say(`Warp stopped: ${e.why}`);
    else if (e.kind === 'note') this.app.toasts.say(e.text);
    else if (e.kind === 'dock') { buzz(30); if (this.game.mode !== 'practice') this.game.tick('docked'); this.app.toasts.say(`${e.a} and ${e.b} are docked`, 'good'); }
    else if (e.kind === 'undock') this.app.toasts.say(`Let go of ${e.name}`);
    else if (e.kind === 'broke') this.app.toasts.say('The rocket snapped under side load', 'bad');
    else if (e.kind === 'chuteLost') this.app.toasts.say('A parachute was torn away', 'bad');
    else if (e.kind === 'landed') { if (this.flown) buzz(40); if (this.flown) this.app.toasts.say(`${e.water ? 'Splashdown' : 'Touchdown'} on ${BODIES[e.body].name}`, 'good'); this.flown = false; }
    else if (e.kind === 'explode' && e.own && performance.now() - this.warned > 1500) { this.warned = performance.now(); buzz([60, 40, 90]); this.app.toasts.say(`${e.part} destroyed: ${e.cause}`, 'bad'); }
  }

  // ---- saving, pausing and starting over

  private quicksave(): void {
    if (this.game.mode === 'practice') { this.app.toasts.say('Practice flights are not saved. Pause to start over'); return; }
    if (this.sim.over) { this.app.toasts.say('Nothing left to save'); return; }
    const r = this.game.quicksave(this.sim, this.flight, this.boarded);
    this.app.sound(r.ok ? 'save' : 'deny');
    this.app.toasts.say(r.ok ? 'Quicksaved' : `Quicksaved for now. ${r.why}`, r.ok ? 'good' : 'bad');
  }
  private quickload(): void { if (this.game.mode === 'practice') this.game.startDrill(this.game.drill!, false); else this.game.quickload(); }

  private freeze(): () => void {
    this.paused = true;
    this.pad.release();
    return () => { this.paused = false; };
  }
  /** A card with a few words before the flight begins. */
  brief(title: string, body: (Node | string)[]): void {
    const go = this.freeze();
    this.app.dialog({ title, body, onClose: go, choices: [{ label: 'Fly', primary: true, run: go }] });
  }
  /** Ways to start over, with their price in mission mode. */
  private ways(): Choice[] {
    const g = this.game;
    const drill = g.mode === 'practice' ? g.drill : null;
    if (drill) return [{ label: 'Start over', hint: drill.name, run: () => g.startDrill(drill, false) }, { label: 'How to do it', stay: true, run: () => this.app.dialog({ title: drill.name, body: [drill.brief, ...(isDaily(drill) ? [goalList(drill)] : []), tipList(drill)], choices: [{ label: 'Got it', primary: true }] }) }, { label: 'Pick another', run: () => { g.menu(); if (isDaily(drill)) g.daily(); else g.practice(); } }];
    const d = this.sim.design;
    const lost = g.missionsThisFlight(this.flight).length;
    const undo = !!d && !this.boarded && g.undoable(this.flight);
    const money = g.mode !== 'missions' ? '' : !undo ? '' : lost ? 'Money back, new missions undone' : 'Money back';
    const list: Choice[] = [];
    if (undo) list.push({ label: 'Revert to launch', hint: money || 'Tanks full again', run: () => g.revertToLaunch(this.flight, d!) });
    if (undo) list.push({ label: 'Revert to hangar', hint: money || 'Change the rocket', run: () => g.revertToHangar(this.flight, d) });
    if (this.boarded && g.canBoard(this.boarded)) list.push({ label: 'Start this visit over', hint: 'Everything as you found it', run: () => g.board(this.boarded) });
    if (g.mode !== 'tutorial' && this.sim.launched !== null) {
      const gone = this.sim.over ? null : this.sim.unsafe();
      list.push({ label: this.sim.over ? 'To the hangar' : 'Leave the ship here', hint: this.sim.over ? 'Go on from here' : gone ? 'It would be lost' : 'Find it later under Ships', run: () => this.park(gone, () => g.hangar(g.mode, d)) });
    }
    return list;
  }
  /** Put the ship down where it is and go elsewhere. */
  private park(risk: string | null, then: () => void): void {
    const go = (): void => { this.game.commit(this.sim); then(); };
    if (!risk) { go(); return; }
    this.app.dialog({
      title: 'Leave this ship?', onClose: this.freeze(), body: [`${risk}, so it cannot wait for you. Get it into a stable orbit or down on the ground to keep it.`],
      choices: [{ label: 'Stay with it', primary: true, run: () => { this.paused = false; } }, { label: 'Leave and lose it', danger: true, run: go }],
    });
  }
  private pause(): void {
    const go = this.freeze();
    const g = this.game;
    this.app.dialog({
      title: 'Paused', onClose: go, wide: true, cls: 'pause',
      choices: [
        { label: 'Resume', hint: 'Esc', primary: true, run: go },
        { label: 'Quicksave', hint: 'F6', disabled: !!this.sim.over, run: () => { go(); this.quicksave(); } },
        { label: 'Quickload', hint: 'F8', disabled: g.mode === 'practice' || !g.savedFlight(), run: () => { go(); this.quickload(); } },
        ...this.ways(),
        { label: 'Take a picture', hint: 'F2', run: () => { go(); this.shoot(); } },
        { label: 'Logbook', hint: 'Field notes', run: () => g.logbook(go) },
        { label: 'Controls', hint: 'H', run: () => g.help(go) },
        { label: 'Settings', run: () => g.settings(() => { this.view.shakeScale = this.app.settings.shake ? 1 : 0; go(); }) },
        { label: 'Main menu', hint: this.busy() ? 'Leaves this flight' : '', run: () => this.quit() },
      ],
    });
  }
  private photo: Photo | null = null;
  /** Stop the clock and hand over the camera. */
  shoot(): void {
    if (this.curtain || this.photo) return;
    if (this.mapOpen) this.toggleMap();
    const go = this.freeze();
    this.view.shakeScale = 0;
    this.photo = new Photo(this.app, this.sim, () => {
      this.photo?.close();
      this.photo = null;
      this.view.shakeScale = this.app.settings.shake ? 1 : 0;
      go();
    });
  }
  private quit(): void {
    const go = this.freeze();
    if (!this.busy() || this.game.mode === 'practice') {
      if (this.sim.launched === null && this.game.mode === 'missions' && !this.boarded) this.game.undo(this.flight);
      else if (this.game.mode !== 'practice' && !this.paid) this.settle();
      this.game.menu();
      return;
    }
    this.app.dialog({
      title: 'Leave this flight?', onClose: go, body: [this.keeps() ? 'The ship can wait for you here. You will find it under Ships in the hangar.' : 'Without a quicksave this ship is gone for good.'],
      choices: [
        { label: 'Quicksave and leave', hint: 'Continue from the main menu', primary: true, run: () => { this.quicksave(); this.settle(); this.game.menu(); } },
        { label: this.keeps() ? 'Leave the ship here' : 'Leave without saving', danger: !this.keeps(), run: () => { this.settle(); this.game.menu(); } },
        { label: 'Stay', run: go },
      ],
    });
  }
  private keeps(): boolean { return this.plays() &&  !this.sim.over && !this.sim.unsafe(); }
  /** Ships are only kept in the two real modes. */
  private plays(): boolean { return this.game.mode === 'missions' || this.game.mode === 'sandbox'; }
  private settle(): void { if (this.plays()) this.game.commit(this.sim); }
  private help(): void { this.game.help(this.freeze()); }
  private board(): void { this.game.missions(this.freeze()); }

  private facts(): HTMLElement {
    const s = this.sim;
    const L = s.log;
    const row = (a: string, b: string): HTMLElement[] => [h('dt', null, a), h('dd', null, b)];
    const moons = MOONS.map((m) => m.id).filter((m) => L.passed[m] !== undefined);
    const far = moons.map((m) => (L.landed[m] ? `Landed on ${BODIES[m].name}` : s.over && s.ship.body === m && L.passed[m]! < BODIES[m].maxTerrain ? `Crashed on ${BODIES[m].name}` : `Passed ${BODIES[m].name} at ${dist(L.passed[m]!)}`));
    return h('dl', { class: 'facts' }, ...row('Flight time', span(s.time - (s.launched ?? s.time))), ...(L.maxAlt > 0 ? row('Highest point over Tessel', dist(L.maxAlt)) : []),
      ...row('Top speed', speed(L.maxSpeed)), ...row('Hardest push', `${L.maxG.toFixed(1)} g`),
      ...(L.orbited && L.maxAlt > 0 ? row('Tessel', 'Orbited') : []), ...far.flatMap((f) => row('Moon', f)));
  }
  /** The ship is gone: offer the ways to go on. */
  /** who was on the ship when it was last in one piece */
  private aboard: string[] = [];
  private wrecked = false;
  /** Write down crashes as they happen: the player may leave before the result card comes up. */
  private muster(): void {
    const s = this.sim;
    if (s.over) {
      if (this.wrecked) return;
      this.wrecked = true;
      const safe = elsewhere(s);
      this.game.crashed(this.aboard.filter((n) => !safe.includes(n)));
      if (this.game.mode !== 'practice') this.game.tick('lost');
      return;
    }
    // Somebody who is in no ship any more was in a cabin that broke.
    if (s.launched !== null) { const all = [...elsewhere(s), ...crewList(s.ship.parts)]; this.game.crashed(this.aboard.filter((n) => !all.includes(n) && n !== s.ship.name)); }
    // Those in a piece coming down by itself still have to land.
    this.aboard = [...(isBolt(s.ship) ? [s.ship.name] : crewList(s.ship.parts)), ...s.debris.filter((d) => d.meta).flatMap((d) => crewList(d.parts))];
  }
  private lost(): void {
    const g = this.game;
    this.app.dialog({
      title: 'Flight over', cls: 'result', body: [this.sim.over ?? '', this.facts()],
      choices: [...this.ways().map((c, i) => (i === 0 ? { ...c, primary: true } : c)),
        ...(g.mode !== 'practice' && g.savedFlight() ? [{ label: 'Quickload', hint: 'F8', run: () => this.quickload() }] : []),
        { label: 'Look around first', hint: '[[Esc|Pause]] brings the menu back' }],
    });
  }
  /** the ship has been handed in */
  private paid = false;
  private recover(): void {
    const g = this.game;
    const thaw = this.freeze();
    const go = (): void => { this.paid = false; thaw(); };
    const s = this.sim;
    const foot = isBolt(s.ship);
    const crew = foot ? 1 : crewList(s.ship.parts).length;
    const d = s.design;
    const back = g.recover(s);
    this.paid = true;
    g.forgetAuto();
    const words = foot ? `${s.ship.name} hitches a lift back to the hangar. Anything left out here waits under Ships.` : crew ? `${crew === 1 ? 'The Bolt climbs' : `All ${crew} Bolts climb`} out, a little singed and very pleased.` : 'The ground crew wheels it back to the hangar.';
    this.app.dialog({
      title: s.log.home ? 'Welcome home' : 'Back on the ground', cls: 'result', closable: back === null, onClose: go,
      body: [words, this.facts(), ...(back ? [h('p', { class: 'refund' }, `The parts that came back are worth ${money(back)} cogs. ${hangarGap(s) < NEARBY ? `Down ${away(hangarGap(s))}: a short way to cart them, so they fetch more.` : `Land within ${NEARBY / 1000} km of the hangar and they fetch more.`}`)] : [])],
      choices: [
        { label: 'To the hangar', primary: true, run: () => g.hangar(g.mode, d) },
        ...(back === null && d && !this.boarded ? [{ label: 'Launch it again', run: () => g.revertToLaunch(this.flight, d) }] : []),
        { label: 'Main menu', run: () => g.menu() },
      ],
    });
  }

  private won = false;
  private winDrill(d: Drill): void {
    this.won = true;
    const done = this.sim.time;
    const best = this.game.drillDone(this.sim);
    const r = this.game.book[d.id];
    const day = isDaily(d) ? { got: d.stars(this.sim), tell: d.tell(this.sim) } : null;
    this.app.sound('mission');
    this.app.toasts.banner(d.name, 'Well flown.');
    // Leave a moment to enjoy it.
    const show = (): void => {
      if (this.app.screen !== this) return;
      // Something else is open: come back when it is closed.
      if (topDialog() || this.photo) { setTimeout(show, 400); return; }
      const go = this.freeze();
      const row = (a: string, b: string): HTMLElement[] => [h('dt', null, a), h('dd', null, b)];
      if (day && isDaily(d)) {
        this.app.dialog({ title: 'Well flown', cls: 'result', onClose: go, body: [goalList(d, day.got), h('p', null, `This time: ${day.tell}. ${streakLine(this.game.days)}`)],
          choices: [{ label: 'Done', primary: true, run: () => { this.game.menu(); } }, { label: 'Fly it again', run: () => this.game.startDrill(d, false) }, { label: 'Stay a while', run: go }] });
        return;
      }
      this.app.dialog({
        title: 'Well flown', cls: 'result', onClose: go,
        body: [best ? 'That is your best so far.' : 'Done again.', h('dl', { class: 'facts' }, ...row('This time', span(done)), ...row('Your best', `${span(r.time)}, ${r.hand ? 'by hand' : 'with the autopilot'}`))],
        choices: [{ label: 'Pick another', primary: true, run: () => { this.game.menu(); this.game.practice(); } }, { label: 'Fly it again', run: () => this.game.startDrill(d, false) }, { label: 'Stay a while', run: go }],
      });
    };
    setTimeout(show, 2600);
  }

  flies(): boolean { return !this.paused && !this.curtain; }
  key(code: string): boolean {
    const s = this.sim;
    if (this.curtain) return true;
    if (this.photo) return this.photo.key(code);
    if (code === 'Space' && isBolt(s.ship)) return true;
    switch (code) {
      case 'KeyB': return this.deed('board', 'out');
      case 'KeyN': return this.deed('read');
      case 'KeyP': return this.deed('flag');
      case 'Space': this.stage(); return true;
      case 'KeyZ': if (!s.over) { this.takeOver(); s.ctl.throttle = 1; } return true;
      case 'KeyX': this.takeOver(); s.ctl.throttle = 0; return true;
      case 'KeyT': this.takeOver(); s.setHold(s.ctl.hold === 'off' ? 'stability' : 'off'); return true;
      case 'KeyG': s.toggleLegs(); return true;
      case 'KeyV': this.shipCard(); return true;
      case 'KeyM': this.toggleMap(); return true;
      case 'KeyH': this.help(); return true;
      case 'Escape': if (!this.mapOpen) this.pause(); else if (!this.map.dismiss()) this.toggleMap(); return true;
      case 'F2': this.shoot(); return true;
      case 'F6': this.quicksave(); return true;
      case 'F8': this.quickload(); return true;
      case 'Comma': this.warp(s.warp - 1); return true;
      case 'Period': this.warp(s.warp + 1); return true;
    }
    return false;
  }

  /** The tab is going away, perhaps for good: keep the flight, and wait for the player on a phone. */
  hidden(): void {
    if (this.closed) this.game.aftermath(this.sim);
    if (!this.busy()) return;
    if (this.game.mode !== 'practice') this.game.autosave(this.sim, this.flight, this.boarded);
    if (layout.now.touch && !this.paused && !this.curtain && !topDialog()) this.pause();
  }

  /** Phones can close a game without a word, so the flight is written down now and then, not only on the way out. */
  private saved = performance.now() - 16_000;
  private closed = false;
  private keepSafe(): void {
    if (this.game.mode === 'practice') return;
    if (!!this.sim.over !== this.closed) {
      this.closed = !this.closed;
      if (this.closed) this.game.forgetAuto();
      this.game.aftermath(this.closed ? this.sim : null);
      this.saved = performance.now();
    } else if (this.closed && performance.now() - this.saved > 4000) {
      // Pieces may still be on their way down.
      this.saved = performance.now();
      this.game.aftermath(this.sim);
    }
    if (!this.busy()) return;
    // By the clock on the wall: a slow device runs behind it.
    if (performance.now() - this.saved < 20_000) return;
    this.saved = performance.now();
    this.game.autosave(this.sim, this.flight, this.boarded);
  }

  slide(dx: number, dy: number): void { this.photo?.slide(dx, dy); }
  drag(dx: number, dy: number, e?: PointerEvent): void { if (this.photo && e && e.buttons & 6) this.photo.slide(dx, dy); else if (this.mapOpen) this.map.orbit(dx, dy); else this.view.orbit(dx, dy); }
  wheel(f: number): void { if (this.mapOpen) this.map.zoom(f); else this.view.zoom(f); }
  pointer(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean { return this.mapOpen && this.map.pointer(kind, e); }

  frame(dt: number): void {
    const s = this.sim;
    const k = this.app.input;
    if (this.curtain) {
      // Build the ground before showing it.
      if (this.curtain.update(this.app.world.pending)) {
        this.curtain = null;
        if (this.greet) this.app.toasts.say(this.greet, 'good', 7000);
      }
    } else if (!this.paused) {
      this.keepSafe();
      const c = s.ctl;
      const p = this.pad;
      const g = this.app.pad;
      p.flip = this.app.settings.flip;
      s.woods = QUALITY[this.app.settings.quality].scatter > 0;
      const foot = isBolt(s.ship);
      const drives = !foot && s.canDrive();
      if (foot || drives) {
        // The stick points across the picture, whichever way the Bolt or the rover happens to face.
        const x = clamp(k.axis('KeyD', 'KeyA') + p.sx + g.x, -1, 1);
        const y = clamp(k.axis('KeyW', 'KeyS') + p.sz + g.y, -1, 1);
        const way = this.view.heading(foot && !s.walkGround && !s.ship.rest && s.groundHeight() > 30);
        const go = add(scale(way.right, x), scale(way.ahead, y));
        c.walk = len(go) > 1 ? scale(go, 1 / len(go)) : go;
        c.lift = foot ? clamp((k.held('Space') ? 1 : 0) - (k.held('KeyC', 'ControlLeft', 'ControlRight') ? 1 : 0) + p.sy + g.push + (g.jump ? 1 : 0), -1, 1) : 0;
        if (drives && len(go) > 0.1) this.view.chase(dt);
      } else { c.walk = undefined; c.lift = 0; }
      const hands = !foot && !drives;
      if (!hands || !s.ship.parts.some((x) => PART[x.type].rcs)) g.slide = false;
      const turns = hands && !g.slide;
      const flip = p.flip ? -1 : 1;
      c.pitch = hands ? clamp(k.axis('KeyS', 'KeyW') + p.pitch - (turns ? g.y * flip : 0), -1, 1) : 0;
      c.yaw = hands ? clamp(k.axis('KeyA', 'KeyD') + p.yaw - (turns ? g.x : 0), -1, 1) : 0;
      c.roll = clamp(k.axis('KeyE', 'KeyQ') + p.roll + (g.slide ? 0 : g.roll), -1, 1);
      const slide = v3(clamp(k.axis('KeyL', 'KeyJ') + (hands ? p.sx : 0) + (g.slide ? g.x : 0), -1, 1), clamp(k.axis('KeyI', 'KeyK') + (hands ? p.sy : 0) + (g.slide ? g.roll : 0), -1, 1), clamp(k.axis('KeyU', 'KeyO') + (hands ? p.sz : 0) - (g.slide ? g.y : 0), -1, 1));
      if (s.auto && (c.pitch || c.yaw || c.roll || len(slide) || k.held('KeyR', 'KeyF', 'ShiftLeft', 'ControlLeft') || (hands && Math.abs(g.push) > 0.1))) this.takeOver();
      if (!s.auto) c.slide = slide;
      if ((s.puffing() || s.puff > 0.1) && !s.warp && performance.now() - this.hiss > 210) { this.hiss = performance.now(); this.app.audio.world('puff', 1, 0.7 * Math.min(1, len(c.slide) + s.puff + 0.2)); }
      if (!s.over) {
        const up = k.held('ShiftLeft', 'ShiftRight', 'KeyR') ? 1 : 0;
        const dn = k.held('ControlLeft', 'ControlRight', 'KeyF') ? 1 : 0;
        c.throttle = clamp(c.throttle + (up - dn + (hands ? g.push : 0)) * dt * 0.55, 0, 1);
      }
      this.view.step(dt, () => this.events());
      if ((this.check += dt) > 0.4) {
        this.game.progress(s, this.check);
        this.check = 0;
        const m = this.game.mode === 'missions' && !this.mapOpen ? nextMission(this.game.career) : null;
        const drill = this.game.mode === 'practice' ? this.game.drill : null;
        this.hud.setGoal((drill ?? m)?.name ?? '', (drill ?? m)?.brief ?? '');
        if (drill && !this.won && !s.over && drill.won(s)) this.winDrill(drill);
      }
      if (s.over && !this.told && (this.ended += dt) > 2.6) { this.told = true; this.lost(); }
    }
    const w = this.app.world;
    const W = this.app.width;
    const H = this.app.height;
    if (this.photo) {
      this.photo.aim(w.camera);
      this.view.back = 1;
      this.view.draw(dt, false, 5);
      const draw = (): void => this.app.renderer.render(w.scene, w.camera);
      draw();
      this.photo.after(draw);
      this.listen();
      return;
    }
    w.camera.aspect = W / H;
    w.camera.fov = fovFor(W, H);
    // Move the picture so the ship sits in the middle of what the controls leave free.
    const free = this.hud.covered(this.mapOpen);
    this.view.back = layout.now.touch ? standBack(W, H, free, 0.62) : 1;
    w.camera.setViewOffset(W, H, (free.right - free.left) / 2, (free.bottom - free.top) / 2, W, H);
    if ((this.deedClock -= dt) <= 0) { this.deedClock = 0.25; this.muster(); this.hud.setDeeds(this.paused || this.curtain ? [] : this.deeds().filter((d) => !d.off || !QUIET.includes(d.id))); if (!s.ship.rest && s.groundHeight() > 5) this.flown = true; }
    if (this.mapOpen) {
      this.view.interpolate(dt);
      this.map.frame(dt, this.app.width, this.app.height, this.view.time, this.view.origin, 4, this.view.wind);
    } else this.view.draw(dt, !this.paused && !this.curtain, this.curtain ? 60 : 5);
    this.pointOut(W, H, dt);
    this.hud.update(s, dt);
    this.listen();
    this.app.renderer.render(w.scene, w.camera);
    ball!.update(s, this.view.q, this.view.origin);
    const at = this.hud.ballRect();
    if (at.width > 1) ball!.render(this.app.renderer, at);
  }

  private odd: Odd | null = null;
  private oddTick = 0;
  /** the odd thing the camera has already turned to */
  private seen = '';
  /** Mark the target ship in the picture while it is too small to spot. */
  private pointOut(W: number, H: number, dt: number): void {
    const s = this.sim;
    const t = this.mapOpen ? null : s.nearTarget();
    let at = t && this.view.whereIs(t);
    let far = t ? len(sub(t.pos, s.ship.pos)) : 0;
    let name = t?.name ?? '';
    if (!t && !this.mapOpen && s.launched !== null && !s.over) {
      // Something odd: worked out now and then, drawn every frame.
      if (++this.oddTick % 20 === 1) this.odd = this.game.oddity(s);
      const o = this.odd;
      if (o && o.body === s.ship.body) {
        const top = addS(toInertial(s.body, oddFoot(o), this.view.time), norm(s.ship.pos), 12);
        at = sub(top, this.view.origin);
        far = len(at);
        if (far < LOOK + 20 && s.ship.rest && !isBolt(s.ship) && this.seen !== o.key && this.view.turnTo(at, dt)) this.seen = o.key;
        // Below the horizon there is nothing to point at.
        const up = len(s.ship.pos) - s.body.radius;
        if (far > Math.sqrt(2 * s.body.radius * Math.max(up, 2)) + 9000) at = null;
        name = this.game.notes().includes(o.key) ? o.name : 'Something odd';
      }
    }
    let on = false;
    if (at && far > 120) {
      const p = new Vector3(at.x, at.y, at.z).project(this.app.world.camera);
      on = p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
      if (on) this.blip.style.transform = `translate(${((p.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((0.5 - p.y * 0.5) * H).toFixed(1)}px)`;
      text(this.blip.lastElementChild as HTMLElement, `${name} ${dist(far)}`);
    }
    flag(this.blip, 'hidden', !on);
  }

  busy(): boolean { return this.sim.launched !== null && !this.sim.over && !this.paid; }

  leave(): void {
    this.photo?.close();
    this.game.forgetAuto();
    this.curtain?.drop();
    this.app.renderer.shadowMap.autoUpdate = true;
    this.game.aftermath(null);
    this.map.dispose();
    this.hud.root.remove();
    this.blip.remove();
    this.view.dispose();
  }
}
