/** Ties the screens together: modes, career, tutorial, saving and starting over. */
import { Career, MISSIONS, Mission, NEARBY, REFUND, addNotes, beginFlight, cashedIn, fillJobs, finishJob, floorFunds, homeKey, isUnlocked, lockNote, newCareer, parseCareer, recover, settle, topUp, undoFlight } from '../core/career';
import { canSteer, crewList, emptySeats, freeSeats, isBolt, seating, untwin } from '../core/crew';
import { Contract, dropJob, jobHome, jobMet, jobTitle, openJob } from '../core/contracts';
import { isFlag } from '../core/crew';
import { hangarGap } from '../core/fall';
import { CHALLENGES, goldCount, judge, medal, parseChallenges } from '../core/challenge';
import { DEMO, playable } from '../core/demo';
import { Design, cloneDesign, designCost } from '../core/design';
import { Badge, look, parseTally } from '../core/feats';
import { flightAdvice, lessonRocket } from '../core/lesson';
import { Odd, oddIn, oddNear, pages } from '../core/odd';
import { PART } from '../core/parts';
import { Roster, bumped, cameHome, flown, parseRoster, steppedOut, stoodOn, topRank, wentUp } from '../core/roster';
import { showBolts } from '../ui/bolts';
import { DailyBook, dayOf, isDaily, noteDaily, parseDaily } from '../core/daily';
import { goalList, showDaily } from '../ui/dailycard';
import { Drill, DrillBook, better, parseBook } from '../core/practice';
import { Sim, World, newWorld } from '../core/sim';
import { Note, cleanBook, logNotes, noteBonus, openNotes } from '../core/science';
import { reviveVessel } from '../core/vessel';
import { parseWorld } from '../core/world';
import { MEDALS, showChallenges, showScore } from '../ui/challengecard';
import { Coach } from '../ui/coach';
import { topDialog } from '../ui/dialog';
import { h, money } from '../ui/dom';
import { showFeats } from '../ui/featscard';
import { helpBody } from '../ui/help';
import { showLogbook } from '../ui/logbook';
import { showMissions } from '../ui/missions';
import { showPractice, tipList } from '../ui/practicecard';
import { showShips } from '../ui/ships';
import { showSettings } from '../ui/settingscard';
import type { App } from './app';
import { Editor } from './editor';
import { FlightScreen } from './flight';
import { MenuScreen } from './menu';
import { SaveResult, store } from './store';

export type Mode = 'sandbox' | 'missions' | 'tutorial' | 'practice';
export interface QuickSave { mode: Mode; flight: number; at: number; name: string; sim: unknown; boarded?: number }

export class Game {
  career: Career = parseCareer(store.get('career'));
  mode: Mode = 'sandbox';
  coach: Coach | null = null;
  private lessonRead = false;
  /** the practice flight in progress */
  drill: Drill | null = null;
  book: DrillBook = parseBook(store.get('practice'));
  /** the flights of the day */
  readonly days: DailyBook = parseDaily(store.get('daily'));
  readonly tally = parseTally(store.get('tally'));

  constructor(readonly app: App) {
    // The game was closed with a rocket still on the pad: roll it back in.
    const b = this.career.before;
    if (b && b.flown === false) this.undo(b.flight);
    // It was closed on the card after a lost flight: what that flight left out there is still there.
    for (const m of ['missions', 'sandbox'] as const) {
      const w = store.get(`after.${m}`);
      if (w) { store.set(`world.${m}`, w); store.remove(`after.${m}`); }
    }
  }

  private full = false;
  private saveCareer(): void {
    const r = store.set('career', this.career);
    if (!r.ok && !this.full) this.app.toasts.say(`Your progress is kept for now. ${r.why}`, 'bad', 8000);
    this.full = !r.ok;
  }

  // ---- badges and records

  private counted: Sim | null = null;
  /** Look for new badges. Practice flights start halfway, so they only count as practice. */
  private feats(sim: Sim | null): void {
    const fresh = look(this.tally, this.mode === 'practice' ? null : sim, this.career, this.book, Math.max(pages(this.career.notes).length, pages(this.sandNotes).length));
    if (!fresh.length) return;
    this.saveTally();
    fresh.forEach((b: Badge) => this.app.toasts.say(`New badge: ${b.name}`, 'good', 6000));
    this.app.sound('save');
  }
  /** what every Bolt has done, in missions and sandbox together */
  readonly roster: Roster = parseRoster(store.get('roster'));
  private noted(change: boolean): void {
    if (!change) return;
    store.set('roster', this.roster);
    this.tally.hands = flown(this.roster);
    this.tally.rank = topRank(this.roster);
  }
  private get counts(): boolean { return this.mode === 'missions' || this.mode === 'sandbox'; }
  outside(name: string): void { if (this.counts) this.noted(steppedOut(this.roster, name)); }
  /** the ship came apart with these aboard */
  crashed(names: string[]): void { if (this.counts) this.noted(bumped(this.roster, names)); }
  bolts(done?: () => void): void { showBolts(this.app, this.roster, done); }
  saveTally(): void { store.set('tally', this.tally); store.set('challenges', this.bests); }
  /** Something happened that is worth counting. */
  tick(what: 'launches' | 'home' | 'lost' | 'docked'): void {
    if (what === 'launches' && this.career.before && this.mode === 'missions') { this.career.before.flown = true; this.saveCareer(); }
    this.tally[what]++; this.saveTally(); this.feats(null); }
  /** Building challenges. Practice and the tutorial do not count. */
  readonly bests = parseChallenges(store.get('challenges'));
  private told: { sim: Sim | null; ids: Set<string> } = { sim: null, ids: new Set() };
  private challenge(sim: Sim): string {
    if (this.mode !== 'missions' && this.mode !== 'sandbox') return '';
    const was = new Map(CHALLENGES.map((c) => [c.id, medal(c, this.bests[c.id]?.score)]));
    const fresh = judge(this.bests, sim);
    if (!fresh.length) return '';
    if (this.told.sim !== sim) this.told = { sim, ids: new Set() };
    const news: string[] = [];
    let won = false;
    for (const c of fresh) {
      const now = medal(c, this.bests[c.id].score);
      const up = now > was.get(c.id)!;
      // A result can creep up for a while, so mention it once a flight, and again when it wins a medal.
      if (!up && this.told.ids.has(c.id)) continue;
      this.told.ids.add(c.id);
      won ||= up;
      news.push(up ? `${c.name} (${MEDALS[now]})` : c.name);
    }
    this.tally.golds = goldCount(this.bests);
    this.tally.odds = Math.max(this.tally.odds, oddIn(this.career.notes), oddIn(this.sandNotes));
    if (!news.length) return '';
    store.set('challenges', this.bests);
    if (won) this.app.sound('save');
    // The first trip to orbit sets several at once, so they share one message.
    const one = fresh.length === 1 ? `, ${showScore(fresh[0], this.bests[fresh[0].id].score)}` : '';
    return `New best in ${news.length > 1 ? `${news.length} challenges` : 'a challenge'}: ${news.join(', ')}${one}.`;
  }
  challenges(): void { showChallenges(this.app, this.bests); }
  records(): void { this.feats(null); showFeats(this.app, this.tally, () => this.bolts()); }

  // ---- screens

  menu(): void {
    // The menu looks for flights to continue, so this one has to be forgotten first.
    if (this.app.screen instanceof FlightScreen) this.forgetAuto();
    this.dropCoach();
    this.app.go(new MenuScreen(this));
  }

  /** The phone's Back button. False when there is nothing left to go back to. */
  back(): boolean {
    const top = topDialog();
    if (top) { if (top.closable) top.close(); return true; }
    if (this.app.screen instanceof MenuScreen) return false;
    this.app.screen?.key('Escape', new KeyboardEvent('keydown', { code: 'Escape' }));
    return true;
  }

  hangar(mode: Mode, design: Design | null = null): void {
    this.mode = mode;
    // Each new launch gets its own crew.
    if (design) design = { ...design, crew: undefined };
    const gift = mode === 'missions' ? topUp(this.career, this.parked()) : 0;
    const jobs = mode === 'missions' && !DEMO && fillJobs(this.career);
    if (gift || jobs) this.saveCareer();
    const sandbox = mode !== 'missions';
    if (!sandbox && !gift && this.career.funds < floorFunds(this.career)) this.app.toasts.say('Short of cogs? Fly the ship standing on Tessel, from Ships, and bring it in for its parts.', '', 9000);
    const board = h('button', { class: 'tool word funds', title: 'Mission board', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.missions(); } }, 'Missions', h('b', null, `${this.career.done.length}/${MISSIONS.filter((m) => playable(m)).length}`));
    const ships = mode === 'tutorial' ? 0 : this.world().ships.filter((v) => !isFlag(v)).length;
    const fleet = h('button', { class: 'tool word funds', title: 'Ships in space', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.ships(); } }, 'Ships', h('b', null, String(ships)));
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
      extras: [...(mode === 'missions' ? [board] : []), ...(ships ? [fleet] : [])],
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
    // Leave room for whoever is waiting to be fetched.
    const waiting = this.waiting();
    const sim = Sim.launch(d, this.mode === 'tutorial' ? newWorld() : this.world(), waiting.map((j) => j.who));
    sim.flight = flight;
    freeSeats(sim.ship.parts, waiting.length);
    const left = Math.min(waiting.length, emptySeats(sim.ship.parts));
    const f = this.fly(sim, flight);
    if (left) f.greet = `${left === 1 ? 'A seat is' : `${left} seats are`} free for ${waiting.slice(0, left).map((j) => j.who).join(' and ')}. [[Press V|Tap the link button]] to change who flies.`;
  }

  private waiting(): Contract[] { return this.mode === 'missions' ? this.career.jobs.filter((j) => j.taken && j.kind === 'rescue') : []; }

  // ---- ships left in space

  world(): World { return parseWorld(store.get(`world.${this.mode}`)); }
  /** Write down where every ship is now that a flight has been left. */
  /** What the ships standing on Tessel would fetch if they were brought in. */
  private parked(): number {
    return Math.round(this.world().ships.filter((v) => v.rest && v.body === 'tessel' && v.meta?.flight && v.parts.some(canSteer) && !this.career.recovered.includes(homeKey(v.meta.flight, v.id)))
      .reduce((n, v) => n + v.parts.reduce((s, p) => s + PART[p.type].cost, 0) * REFUND, 0));
  }
  commit(sim: Sim, keepShip = true): void {
    if (this.mode === 'tutorial' || this.mode === 'practice' || sim.launched === null) return;
    const r = store.set(`world.${this.mode}`, sim.world(keepShip));
    if (!r.ok) this.app.toasts.say(`Your ships are kept for now. ${r.why}`, 'bad');
  }
  canBoard(id: number): boolean { return this.world().ships.some((v) => v.id === id); }
  board(id: number): void {
    const sim = Sim.board(this.world(), id);
    if (!sim) { this.app.toasts.say('That ship cannot be flown', 'bad'); return; }
    this.fly(sim, sim.flight, id);
  }
  /** The jobs that cannot be finished any more once this ship is gone. A rescue goes on for as long as the Bolt is out there, with or without the pod. */
  private endedBy(id: number): Contract[] {
    const ships = this.world().ships;
    const gone = ships.find((v) => v.id === id);
    if (this.mode !== 'missions' || !gone) return [];
    const has = (v: World['ships'][number], who: string): boolean => (isBolt(v) ? v.name === who : crewList(v.parts).includes(who));
    return this.career.jobs.filter((j) => j.taken && (j.kind === 'rescue' ? has(gone, j.who) && !ships.some((v) => v !== gone && has(v, j.who)) : j.ship === id));
  }
  ships(): void {
    showShips(this.app, this.world(), {
      fly: (id) => this.board(id),
      ends: (id) => this.endedBy(id).map(jobTitle),
      scrap: (id) => {
        const w = this.world();
        const lost = this.endedBy(id);
        store.set(`world.${this.mode}`, { ...w, ships: w.ships.filter((v) => v.id !== id) });
        if (lost.length) {
          this.career.jobs = this.career.jobs.filter((j) => !lost.includes(j));
          if (this.career.before) this.career.before.jobs = structuredClone(this.career.jobs);
          fillJobs(this.career);
          this.saveCareer();
        }
        this.hangar(this.mode);
        for (const j of lost) this.app.toasts.say(`${jobTitle(j)} is off the board: it cannot be finished any more.`, 'bad', 7000);
      },
    });
  }

  private fly(sim: Sim, flight: number, boarded = 0): FlightScreen {
    const f = new FlightScreen(this, sim, flight, boarded);
    this.app.go(f);
    if (this.mode === 'tutorial') {
      let slow = 0;
      let last = flightAdvice(sim, false);
      this.startCoach(() => {
        if (this.app.screen !== f || f.loading) return null;
        if (slow++ % 6 === 0) last = flightAdvice(sim, f.mapOpen, f.map.editing);
        return last;
      }, true);
    } else this.dropCoach();
    return f;
  }

  // ---- practice flights

  daily(): void { showDaily(this.app, this.days, (d) => this.startDrill(d)); }
  practice(): void { showPractice(this.app, this.book, (d) => this.startDrill(d)); }
  /** The date on which the practice flight was begun: it may land after midnight. */
  private begun = 0;
  /** Start a practice flight, with its briefing the first time round. */
  startDrill(d: Drill, brief = true): void {
    this.mode = 'practice';
    this.drill = d;
    this.begun = dayOf(new Date());
    this.fly(d.make(), 0);
    if (brief) (this.app.screen as FlightScreen).brief(d.name, [d.brief, ...(isDaily(d) ? [goalList(d)] : []), tipList(d)]);
  }
  /** Write the result down. True when it is the best so far. */
  drillDone(sim: Sim): boolean {
    const d = this.drill!;
    if (isDaily(d)) {
      const best = noteDaily(this.days, d.day, d.stars(sim).filter(Boolean).length, this.begun);
      store.set('daily', this.days);
      this.tally.run = Math.max(this.tally.run, this.days.best);
      this.saveTally();
      this.feats(null);
      return best;
    }
    // Practice flights start at zero. The ship's own clock starts again when a Bolt climbs into another one.
    const r = { time: sim.time, hand: !sim.log.did.auto };
    const best = better(r, this.book[d.id]);
    if (best) { this.book[this.drill!.id] = r; store.set('practice', this.book); this.feats(null); }
    return best;
  }

  // ---- field notes and odd jobs

  private sandNotes = cleanBook(store.get('notes.sandbox'));
  notes(mode = this.mode): string[] { return mode === 'missions' ? this.career.notes : this.sandNotes; }
  /** What odd thing there is to see from this ship, if any. */
  oddity(sim: Sim): Odd | null { return this.mode === 'missions' || this.mode === 'sandbox' ? oddNear(sim, new Set(this.notes())) : null; }
  /** New things that could be written down here and now. */
  open(sim: Sim): Note[] { return this.mode === 'missions' || this.mode === 'sandbox' ? openNotes(sim, new Set(this.notes())) : []; }
  /** Write them down. Returns the cogs earned. */
  take(sim: Sim, list: Note[]): number {
    logNotes(sim, list);
    if (this.mode === 'missions') {
      const pay = addNotes(this.career, list, noteBonus(sim));
      this.saveCareer();
      return pay;
    }
    this.sandNotes.push(...list.map((n) => n.key));
    store.set('notes.sandbox', this.sandNotes);
    return 0;
  }
  logbook(done?: () => void): void { showLogbook(this.app, { missions: this.career.notes, sandbox: this.sandNotes }, this.mode === 'sandbox' ? 'sandbox' : 'missions', done); }
  /** The mission board. Jobs can only be taken or dropped in the hangar, when no flight holds a copy of the world. */
  missions(done?: () => void): void {
    const home = !(this.app.screen instanceof FlightScreen);
    if (home && !DEMO && fillJobs(this.career)) this.saveCareer();
    showMissions(this.app, this.career, {
      done,
      pin: (id) => { this.career.pin = this.career.pin === id ? null : id; this.saveCareer(); },
      job: home ? (j) => this.job(j) : undefined,
    });
  }
  private job(j: Contract): void {
    const w = parseWorld(store.get('world.missions'));
    if (j.taken) {
      store.set('world.missions', dropJob(w, j));
      this.career.jobs = this.career.jobs.filter((x) => x !== j);
    } else {
      j.taken = true;
      store.set('world.missions', openJob(w, j));
    }
    // A launch from before this cannot bring the old board back.
    if (this.career.before) this.career.before.jobs = structuredClone(this.career.jobs);
    fillJobs(this.career);
    this.saveCareer();
  }
  private paid(j: Contract): void {
    finishJob(this.career, j.id);
    this.saveCareer();
    this.app.toasts.banner(jobTitle(j), `Job done. ${money(j.pay)} cogs earned.`);
    this.app.sound('mission');
  }

  // ---- the end of a flight

  /** Give the money back and take away everything the flight left behind. */
  undo(flight: number): void {
    if (!undoFlight(this.career, flight)) return;
    this.saveCareer();
    for (const k of ['quick.missions', 'auto.missions']) if (this.savedFlight('missions', k)?.flight === flight) store.remove(k);
    const w = parseWorld(store.get('world.missions'));
    const ships = w.ships.filter((v) => v.meta?.flight !== flight);
    if (ships.length !== w.ships.length) store.set('world.missions', { ...w, ships });
  }
  /** Back to the pad as if this launch never happened. */
  revertToLaunch(flight: number, d: Design): void {
    if (this.mode === 'missions') this.undo(flight);
    this.launch(cloneDesign(d));
  }
  revertToHangar(flight: number, d: Design | null): void {
    if (this.mode === 'missions') this.undo(flight);
    this.hangar(this.mode, d);
  }
  /** can this flight still be undone with its cost returned? */
  undoable(flight: number): boolean { return this.mode !== 'missions' || (this.career.before?.flight === flight && !cashedIn(this.career, flight)); }
  /** Would undoing this flight also undo missions? */
  missionsThisFlight(flight: number): Mission[] {
    const b = this.career.before;
    if (this.mode !== 'missions' || b?.flight !== flight) return [];
    return MISSIONS.filter((m) => this.career.done.includes(m.id) && !b.done.includes(m.id));
  }
  /** Check missions against the flight log. */
  progress(sim: Sim, dt: number): void {
    this.tally.flown += dt;
    if (sim.launched !== null && sim !== this.counted) {
      this.counted = sim;
      // A flight picked up again later was counted when it began.
      // The log remembers it, for a quicksave made in the first two seconds.
      if (sim.time - sim.launched < 2 && !sim.log.did.up && this.mode !== 'practice') {
        sim.log.did.up = 1;
        if (sim.design) sim.design.crew = seating(sim.ship.parts);
        if (this.counts) this.noted(wentUp(this.roster, sim));
        this.tick('launches');
      }
    }
    if (this.counts) this.noted(stoodOn(this.roster, sim));
    const news = this.challenge(sim);
    this.feats(sim);
    if (news) this.app.toasts.say(news, 'good', 8000);
    if (this.mode !== 'missions') return;
    for (const j of this.career.jobs.filter((x) => jobMet(x, sim))) this.paid(j);
    const fresh = settle(this.career, sim.log);
    if (!fresh.length) return;
    this.saveCareer();
    for (const m of fresh) {
      const got = m.unlocks.map((u) => PART[u].name);
      this.app.toasts.banner(m.name, `Mission complete. ${money(m.reward)} cogs earned.${got.length ? ` New parts: ${got.join(', ')}.` : ''}${m.gift ? ` ${m.gift}` : ''}`);
      this.app.sound('mission');
    }
  }
  /** Each ship comes home once, however often it is handed in from the same quicksave. */
  private firstHome(sim: Sim): boolean {
    if (!this.counts) return true;
    const k = `${this.mode}:${sim.ship.id}`;
    const all = store.get<string[]>('homes');
    const list = Array.isArray(all) ? all : [];
    if (sim.launched === null || list.includes(k)) return false;
    store.set('homes', [...list, k].slice(-300));
    return true;
  }
  /** Pay out for the parts that came home. Null outside mission mode. */
  recover(sim: Sim): number | null {
    const news = this.challenge(sim);
    this.feats(sim);
    if (news) this.app.toasts.say(news, 'good', 8000);
    if (this.mode !== 'practice' && this.firstHome(sim)) {
      if (this.counts) this.noted(cameHome(this.roster, sim));
      this.tick('home');
    }
    this.commit(sim, false);
    if (this.mode !== 'missions') return null;
    for (const j of this.career.jobs.filter((x) => jobHome(x, sim))) this.paid(j);
    const n = recover(this.career, homeKey(sim.flight, sim.ship.id), sim.ship.parts.map((p) => p.type), hangarGap(sim) < NEARBY);
    this.saveCareer();
    return n;
  }

  // ---- quicksave

  private key(mode = this.mode): string { return `quick.${mode}`; }
  quicksave(sim: Sim, flight: number, boarded = 0): SaveResult {
    const q: QuickSave = { mode: this.mode, flight, at: Date.now(), name: sim.ship.name, sim: sim.snapshot(), boarded };
    return store.set(this.key(), q);
  }
  /** The flight as it was when the tab was last hidden. It never touches the player's own quicksave. */
  autosave(sim: Sim, flight: number, boarded = 0): void {
    this.saveTally();
    store.set(`auto.${this.mode}`, { mode: this.mode, flight, at: Date.now(), name: sim.ship.name, sim: sim.snapshot(), boarded } satisfies QuickSave);
  }
  /** The flight was lost, and the player has not chosen yet between taking it back and going on. */
  aftermath(sim: Sim | null): void {
    if (sim && sim.launched !== null && (this.mode === 'missions' || this.mode === 'sandbox')) store.set(`after.${this.mode}`, sim.world());
    else for (const m of ['missions', 'sandbox']) store.remove(`after.${m}`);
  }
  /** That flight has ended or been left on purpose. */
  forgetAuto(): void { store.remove(`auto.${this.mode}`); }
  /** The newest flight that can be picked up again from the main menu. */
  latest(): { q: QuickSave; auto: boolean } | null {
    const all: { q: QuickSave; auto: boolean }[] = [];
    for (const m of ['missions', 'sandbox', 'tutorial'] as const) for (const auto of [false, true]) {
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
  /** Ships launched since the save was made are still out there. Returns why the old flight cannot go on, or null. */
  private catchUp(sim: Sim): string | null {
    const w = this.world();
    const old = new Set([sim.ship.id, ...sim.fleet.map((v) => v.id)]);
    const top = sim.newest;
    const fresh = w.ships.filter((v) => v.id > top && !(v.from !== undefined && old.has(v.from)));
    const joined = fresh.find((v) => v.was?.includes(sim.ship.id));
    if (joined) return `${sim.ship.name} has docked since then. You will find it under Ships, as part of ${joined.name}.`;
    const eaten = new Set(fresh.flatMap((v) => v.was ?? []));
    const came = fresh.map(reviveVessel);
    const kept = sim.fleet.filter((v) => !eaten.has(v.id));
    untwin(came, [sim.ship, ...kept]);
    sim.fleet = [...kept, ...came];
    sim.newest = Math.max(top, w.ids);
    return null;
  }
  resume(q: QuickSave): void {
    try {
      const sim = Sim.restore(q.sim);
      this.mode = q.mode;
      const why = this.catchUp(sim);
      if (why) { this.app.toasts.say(why, 'bad', 8000); return; }
      // A rocket still on the pad makes way: roll it back in. A save of that same rocket just carries on.
      const b = this.career.before;
      if (this.mode === 'missions' && b?.flown === false && b.flight !== q.flight) this.undo(b.flight);
      sim.absent = this.waiting().map((j) => j.who);
      this.fly(sim, Number.isInteger(q.flight) ? q.flight : 0, Number.isInteger(q.boarded) ? q.boarded : 0);
    } catch (e) { this.app.toasts.say((e as Error).message, 'bad'); }
  }

  // ---- cards

  help(done?: () => void): void {
    this.app.dialog({ title: 'Controls', wide: true, body: helpBody(), onClose: done, choices: [{ label: 'Close', primary: true, run: done }] });
  }
  settings(done?: () => void): void { showSettings(this.app, done, this.app.screen instanceof MenuScreen); }
  resetCareer(): void { this.career = newCareer(); this.saveCareer(); store.remove(this.key('missions')); store.remove('auto.missions'); store.remove('bench.missions'); store.remove('world.missions'); const homes = store.get<unknown>('homes'); store.set('homes', Array.isArray(homes) ? homes.filter((k) => typeof k === 'string' && !k.startsWith('missions')) : []); }

  private hangarMenu(): void {
    this.app.dialog({
      title: 'Hangar',
      choices: [
        { label: 'Back to work', hint: 'Esc', primary: true },
        ...(this.mode === 'missions' ? [{ label: 'Mission board', run: () => this.missions() }] : []),
        ...(this.savedFlight() ? [{ label: 'Quickload', hint: `Back to ${this.savedFlight()!.name} in flight`, run: () => this.quickload() }] : []),
        ...(this.world().ships.some((v) => !isFlag(v)) ? [{ label: 'Ships', hint: 'Fly one you left in space', run: () => this.ships() }] : []),
        { label: 'Logbook', hint: `${pages(this.notes()).length} field notes`, run: () => this.logbook() },
        { label: 'The Bolts', hint: 'Who flies, and what they have done', run: () => this.bolts() },
        { label: 'Controls', hint: 'H', run: () => this.help() },
        { label: 'Settings', run: () => this.settings() },
        { label: 'Main menu', hint: this.mode === 'tutorial' ? 'The lesson starts from the beginning next time' : 'Your rocket stays on the bench', run: () => this.menu() },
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
      finish: () => { store.remove('quick.tutorial'); this.menu(); },
    }, side);
  }
  private dropCoach(): void {
    this.coach?.drop();
    this.coach = null;
  }
}
