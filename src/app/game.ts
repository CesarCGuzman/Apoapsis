/** Ties the screens together: modes, career, tutorial, saving and starting over. */
import { Career, MISSIONS, Mission, beginFlight, isUnlocked, lockNote, newCareer, parseCareer, recover, settle, topUp, undoFlight } from '../core/career';
import { Design, cloneDesign, designCost } from '../core/design';
import { flightAdvice, lessonRocket } from '../core/lesson';
import { PART } from '../core/parts';
import { Sim } from '../core/sim';
import { Coach } from '../ui/coach';
import { h, money } from '../ui/dom';
import { helpBody } from '../ui/help';
import { showMissions } from '../ui/missions';
import { showSettings } from '../ui/settingscard';
import type { App } from './app';
import { Editor } from './editor';
import { FlightScreen } from './flight';
import { MenuScreen } from './menu';
import { SaveResult, store } from './store';

export type Mode = 'sandbox' | 'missions' | 'tutorial';
export interface QuickSave { mode: Mode; flight: number; at: number; name: string; sim: unknown }

export class Game {
  career: Career = parseCareer(store.get('career'));
  mode: Mode = 'sandbox';
  coach: Coach | null = null;
  private lessonRead = false;

  constructor(readonly app: App) {}

  private saveCareer(): void { store.set('career', this.career); }

  // ---- screens

  menu(): void {
    // The menu looks for flights to continue, so this one has to be forgotten first.
    if (this.app.screen instanceof FlightScreen) this.forgetAuto();
    this.dropCoach();
    this.app.go(new MenuScreen(this));
  }

  hangar(mode: Mode, design: Design | null = null): void {
    this.mode = mode;
    const gift = mode === 'missions' ? topUp(this.career) : 0;
    if (gift) this.saveCareer();
    const sandbox = mode !== 'missions';
    const board = h('button', { class: 'tool word funds', title: 'Mission board', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); showMissions(this.app, this.career); } }, 'Missions', h('b', null, `${this.career.done.length}/${MISSIONS.length}`));
    const ed = new Editor(this.app, {
      bench: `bench.${mode}`,
      rules: {
        unlocked: (id) => sandbox || isUnlocked(this.career, id),
        lockNote,
        funds: () => (sandbox ? null : this.career.funds),
      },
      launch: (d) => this.launch(d),
      menu: () => this.hangarMenu(),
      help: () => this.help(),
      extras: mode === 'missions' ? [board] : [],
    }, design ?? (mode === 'tutorial' ? lessonRocket() : null));
    this.app.go(ed);
    if (gift) this.app.toasts.say(`The Bolts’ hangar fund chipped in ${money(gift)} cogs`, 'good', 6000);
    if (mode === 'tutorial') {
      this.startCoach(() => (this.app.screen === ed ? ed.guide({ design: ed.design, held: ed.held?.parts[0].type ?? null, sym: ed.symmetry, tab: ed.tab, looked: ed.looked, read: this.lessonRead }) : null));
    } else this.dropCoach();
  }

  launch(d: Design): void {
    const cost = designCost(d);
    const flight = this.mode === 'missions' ? beginFlight(this.career, cost) : 0;
    if (flight) this.saveCareer();
    this.fly(Sim.launch(d), flight);
  }

  private fly(sim: Sim, flight: number): void {
    const f = new FlightScreen(this, sim, flight);
    this.app.go(f);
    if (this.mode === 'tutorial') {
      let slow = 0;
      let last = flightAdvice(sim, false);
      this.startCoach(() => {
        if (this.app.screen !== f || f.loading) return null;
        if (slow++ % 6 === 0) last = flightAdvice(sim, f.mapOpen);
        return last;
      }, true);
    } else this.dropCoach();
  }

  // ---- the end of a flight

  /** Back to the pad as if this launch never happened. */
  revertToLaunch(flight: number, d: Design): void {
    if (this.mode === 'missions') { undoFlight(this.career, flight); this.saveCareer(); }
    this.launch(cloneDesign(d));
  }
  revertToHangar(flight: number, d: Design | null): void {
    if (this.mode === 'missions') { undoFlight(this.career, flight); this.saveCareer(); }
    this.hangar(this.mode, d);
  }
  /** can this flight still be undone with its cost returned? */
  undoable(flight: number): boolean { return this.mode !== 'missions' || (this.career.before?.flight === flight && !this.career.recovered.includes(flight)); }
  /** Would undoing this flight also undo missions? */
  missionsThisFlight(flight: number): Mission[] {
    const b = this.career.before;
    if (this.mode !== 'missions' || b?.flight !== flight) return [];
    return MISSIONS.filter((m) => this.career.done.includes(m.id) && !b.done.includes(m.id));
  }
  /** Check missions against the flight log. */
  progress(sim: Sim): void {
    if (this.mode !== 'missions') return;
    const fresh = settle(this.career, sim.log);
    if (!fresh.length) return;
    this.saveCareer();
    for (const m of fresh) {
      const got = m.unlocks.map((u) => PART[u].name);
      this.app.toasts.banner(m.name, `Mission complete. ${money(m.reward)} cogs earned.${got.length ? ` New parts: ${got.join(', ')}.` : ''}`);
      this.app.sound('mission');
    }
  }
  /** Pay out for the parts that came home. Null outside mission mode. */
  recover(sim: Sim, flight: number): number | null {
    if (this.mode !== 'missions') return null;
    const n = recover(this.career, flight, sim.ship.parts.map((p) => p.type));
    this.saveCareer();
    return n;
  }

  // ---- quicksave

  private key(mode = this.mode): string { return `quick.${mode}`; }
  quicksave(sim: Sim, flight: number): SaveResult {
    const q: QuickSave = { mode: this.mode, flight, at: Date.now(), name: sim.design?.name ?? 'Rocket', sim: sim.snapshot() };
    return store.set(this.key(), q);
  }
  /** The flight as it was when the tab was last hidden. It never touches the player's own quicksave. */
  autosave(sim: Sim, flight: number): void {
    store.set(`auto.${this.mode}`, { mode: this.mode, flight, at: Date.now(), name: sim.design?.name ?? 'Rocket', sim: sim.snapshot() } satisfies QuickSave);
  }
  /** That flight has ended or been left on purpose. */
  forgetAuto(): void { store.remove(`auto.${this.mode}`); }
  /** The newest flight that can be picked up again from the main menu. */
  latest(): { q: QuickSave; auto: boolean } | null {
    const all: { q: QuickSave; auto: boolean }[] = [];
    for (const m of ['missions', 'sandbox'] as const) for (const auto of [false, true]) {
      const q = this.savedFlight(m, auto ? `auto.${m}` : undefined);
      if (q) all.push({ q, auto });
    }
    return all.sort((a, b) => b.q.at - a.q.at)[0] ?? null;
  }
  savedFlight(mode = this.mode, key = this.key(mode)): QuickSave | null {
    const q = store.get<QuickSave>(key);
    return q && typeof q === 'object' && q.sim && q.mode === mode ? q : null;
  }
  quickload(mode = this.mode): void {
    const q = this.savedFlight(mode);
    if (!q) { this.app.toasts.say('No quicksave yet. [[Press F6 in flight|Use Pause in flight]] to make one.'); return; }
    this.resume(q);
  }
  resume(q: QuickSave): void {
    try {
      const sim = Sim.restore(q.sim);
      this.mode = q.mode;
      this.fly(sim, Number.isInteger(q.flight) ? q.flight : 0);
    } catch (e) { this.app.toasts.say((e as Error).message, 'bad'); }
  }

  // ---- cards

  help(done?: () => void): void {
    this.app.dialog({ title: 'Controls', wide: true, body: helpBody(), onClose: done, choices: [{ label: 'Close', primary: true, run: done }] });
  }
  settings(done?: () => void): void { showSettings(this.app, done); }
  resetCareer(): void { this.career = newCareer(); this.saveCareer(); store.remove(this.key('missions')); store.remove('auto.missions'); store.remove('bench.missions'); }

  private hangarMenu(): void {
    this.app.dialog({
      title: 'Hangar',
      choices: [
        { label: 'Back to work', hint: 'Esc', primary: true },
        ...(this.mode === 'missions' ? [{ label: 'Mission board', run: () => showMissions(this.app, this.career) }] : []),
        ...(this.savedFlight() ? [{ label: 'Quickload', hint: `Back to ${this.savedFlight()!.name} in flight`, run: () => this.quickload() }] : []),
        { label: 'Controls', hint: 'H', run: () => this.help() },
        { label: 'Settings', run: () => this.settings() },
        { label: 'Main menu', hint: 'Your rocket stays on the bench', run: () => this.menu() },
      ],
    });
  }

  // ---- tutorial

  tutorial(): void {
    this.lessonRead = false;
    this.hangar('tutorial');
  }
  private startCoach(ask: () => ReturnType<typeof flightAdvice> | null, side = false): void {
    this.dropCoach();
    this.coach = new Coach(this.app.ui, ask, {
      next: () => { this.lessonRead = true; },
      leave: () => this.app.dialog({ title: 'Leave the tutorial?', body: ['You can start it again from the main menu at any time.'], choices: [{ label: 'Keep learning', primary: true }, { label: 'Leave', run: () => this.menu() }] }),
      finish: () => this.menu(),
    }, side);
  }
  private dropCoach(): void {
    this.coach?.drop();
    this.coach = null;
  }
}
