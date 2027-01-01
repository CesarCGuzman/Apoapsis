/** The flight dashboard. Reads the simulation and reports button presses; it never changes the simulation itself. */
import { airPressure } from '../core/bodies';
import { PART } from '../core/parts';
import { AutoMode, autoBlock, trips } from '../core/auto';
import { Hold, Sim, WARPS } from '../core/sim';
import { StageStat, stageStats } from '../core/staging';
import { nodeSize } from '../core/trajectory';
import { addS, dot, len, norm, qrot, scale, sub, v3 } from '../core/vec';
import { localFrame } from '../core/bodies';
import { VPart, dockFaces } from '../core/vessel';
import { PUFF, boarding, isBolt, isFlag, seats } from '../core/crew';
import { clock, dist, flag, h, signed, span, speed, text } from './dom';
import { TINT, icon } from './icons';
import { Edges, layout, plus } from './layout';
import type { Pad } from './pad';
import { store } from '../app/store';

export interface HudActions {
  hold(h: Hold): void;
  warp(step: number): void;
  warpTo(index: number): void;
  stage(): void;
  legs(): void;
  map?(): void;
  save(): void;
  load(): void;
  pause(): void;
  help(): void;
  frame(): void;
  dropNode(): void;
  warpNext(): void;
  missions(): void;
  auto(mode: AutoMode | null): void;
  ship(): void;
}

export interface Deed { id: string; label: string; tip?: string; key?: string; /** why it cannot be done just now */ off?: string; main?: boolean; run(): void }

const HOLDS: { id: Hold; name: string; tip: string }[] = [
  { id: 'stability', name: 'Steady', tip: 'Steady (T): stop turning and hold this attitude' },
  { id: 'prograde', name: 'Prograde', tip: 'Point along your motion: speeds you up and raises the far side of the orbit' },
  { id: 'retrograde', name: 'Retrograde', tip: 'Point against your motion: slows you down' },
  { id: 'normal', name: 'Normal', tip: 'Point north of the orbit: tilts it' },
  { id: 'antinormal', name: 'Antinormal', tip: 'Point south of the orbit: tilts it the other way' },
  { id: 'radialOut', name: 'Radial out', tip: 'Point away from the orbit' },
  { id: 'radialIn', name: 'Radial in', tip: 'Point into the orbit' },
  { id: 'maneuver', name: 'Maneuver', tip: 'Point along the planned burn' },
  { id: 'target', name: 'Target', tip: 'Point at your target' },
  { id: 'antitarget', name: 'Away from target', tip: 'Point away from your target' },
];

const partIcon = (type: string): string | null => {
  const d = PART[type];
  if (d.engine) return d.engine.solid ? 'solid' : 'engine';
  if (d.decoupler) return 'decoupler';
  if (d.chute) return 'chute';
  return null;
};

function arc(cls: string, from: number, to: number, r: number, width: number, color: string): SVGPathElement {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const pt = (a: number): string => `${(Math.cos((a * Math.PI) / 180) * r).toFixed(2)} ${(-Math.sin((a * Math.PI) / 180) * r).toFixed(2)}`;
  p.setAttribute('d', `M${pt(from)}A${r} ${r} 0 0 ${to > from ? 0 : 1} ${pt(to)}`);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', color);
  p.setAttribute('stroke-width', String(width));
  p.setAttribute('pathLength', '100');
  p.setAttribute('class', cls);
  return p;
}

class Readout {
  readonly value = h('b');
  readonly sub = h('small');
  readonly label: HTMLElement;
  readonly root: HTMLElement;
  constructor(label: string, big = false) {
    this.label = h('span', null, label);
    this.root = h('div', { class: `readout${big ? ' big' : ''}` }, this.label, this.value, this.sub);
  }
  set(v: string, sub = ''): void { text(this.value, v); text(this.sub, sub); }
}

class Bar {
  private fill = h('i');
  readonly value = h('b');
  readonly root: HTMLElement;
  constructor(label: string, readonly cls: string) {
    this.root = h('div', { class: `bar ${cls}` }, h('span', null, label), h('div', { class: 'track' }, this.fill), this.value);
  }
  set(k: number, label: string, warn = false): void {
    const w = `${(Math.max(0, Math.min(1, k)) * 100).toFixed(1)}%`;
    if (this.fill.style.width !== w) this.fill.style.width = w;
    text(this.value, label);
    flag(this.root, 'warn', warn);
  }
}

export class Hud {
  readonly root: HTMLElement;
  readonly side = h('div', { class: 'hud-side' });
  private hole = h('div', { class: 'ball-hole' });
  private alt = new Readout('Altitude', true);
  private ground = new Readout('Above ground');
  private spd = new Readout('Speed', true);
  private climb = new Readout('Climb rate');
  private ap = new Readout('Apoapsis', true);
  private pe = new Readout('Periapsis', true);
  private dv = new Readout('Stage Δv');
  private twr = new Readout('Thrust / weight');
  private heat = new Bar('Heat', 'heat');
  private g = new Bar('G-load', 'gload');
  private throttle = arc('gauge', 232, 128, 100, 9, '#ff8a4c');
  private fuel = arc('gauge', -52, 52, 100, 9, '#63cfc0');
  private thrTxt = h('b');
  private fuelTxt = h('b');
  private head = h('div', { class: 'heading' });
  private holds = new Map<Hold, HTMLButtonElement>();
  private legsBtn: HTMLButtonElement;
  private moreHolds: HTMLButtonElement;
  private moreDash: HTMLButtonElement;
  private dash: HTMLElement;
  /** small screens: every direction button is out */
  private all = false;
  /** small screens: every readout is out */
  private full = store.get<boolean>('hud.full') === true;
  /** small screens: the map shows throttle and stage only while they are needed */
  private live = 0;
  /** how far down the readouts reach on a tall screen, rem */
  private under = 7.8;
  private low = 0;
  private time = h('div', { class: 'clock' });
  private where = h('div', { class: 'where' });
  private warpTxt = h('b');
  private pips: HTMLElement[] = [];
  private ladder = h('div', { class: 'ladder' });
  private ladderKey = '';
  private ladderStats: HTMLElement[] = [];
  private node = h('div', { class: 'node-card hidden' });
  private nodeDv = h('b');
  private nodeT = h('span');
  private nodeBar = h('i');
  private deeds = h('div', { class: 'deeds hidden' });
  private deedKey = '';
  private fuelWord: HTMLElement;
  private goal = h('button', { class: 'goal panel hidden', title: 'Mission board' });
  private stageBtn: HTMLElement;
  /** a warning is showing */
  alarming = false;
  private alarm = h('div', { class: 'alarm hidden' });
  private slow = 1;
  private stats: StageStat[] = [];
  private stageCap = 0;
  private stageKey = '';
  private mapBtn: HTMLButtonElement;
  private shipBtn: HTMLButtonElement;
  /** the tutorial has no crew list on the pad */
  lesson = false;
  private flyBtn: HTMLButtonElement;
  private dropBtn: HTMLButtonElement;
  private meet = h('div', { class: 'meet hidden' });
  private meetName = h('span');
  private meetDist = h('b');
  private meetTxt = h('span');
  private meetSay = h('span', { class: 'say' });
  private meetRow: HTMLElement;
  private skipBtn: HTMLElement;
  private meetBtns: [AutoMode | null, HTMLButtonElement][] = [];

  constructor(act: HudActions, private pad: Pad) {
    const btn = (name: string, tip: string, fn: () => void, cls = ''): HTMLButtonElement =>
      h('button', { class: `round ${cls}`, title: tip, 'aria-label': tip, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); fn(); } }, icon(name, 20) as unknown as Node);
    const holdRow = h('div', { class: 'holds' }, h('em', null, 'Hold'));
    for (const o of HOLDS) {
      const b = btn(o.id, o.tip, () => act.hold(o.id), 'hold');
      b.dataset.hold = o.id;
      b.style.setProperty('--tint', TINT[o.id]);
      this.holds.set(o.id, b);
      holdRow.append(b);
    }
    this.moreHolds = btn('down', 'More directions', () => { this.all = !this.all; this.slow = 1; }, 'hold more');
    holdRow.append(this.moreHolds);
    this.legsBtn = btn('legs', 'Landing legs (G)', act.legs, 'legs');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-112 -112 224 224');
    svg.setAttribute('class', 'bezel');
    const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ring.setAttribute('r', '100');
    ring.setAttribute('class', 'ring');
    const nose = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    nose.setAttribute('d', 'M-34 0H-14L-7 8M34 0H14L7 8M0 -1.5V1.5');
    nose.setAttribute('class', 'nose');
    svg.append(ring, arc('track', 232, 128, 100, 9, '#4a342b'), arc('track', -52, 52, 100, 9, '#4a342b'), this.throttle, this.fuel, nose);
    this.spd.label.classList.add('link');
    this.spd.label.title = 'Click to switch between surface and orbital speed';
    this.spd.label.addEventListener('click', act.frame);

    this.moreDash = h('button', { class: 'more-dash', title: 'All readouts', 'aria-label': 'All readouts', onclick: () => { this.moreDash.blur(); this.full = !this.full; store.set('hud.full', this.full); this.slow = 1; } }, icon('down', 18) as unknown as Node);
    const dash = this.dash = h('div', { class: 'dash' },
      h('section', { class: 'panel left' },
        h('div', { class: 'grid' }, this.alt.root, this.spd.root, this.ground.root, this.climb.root), holdRow),
      h('div', { class: 'ball' }, this.hole, svg as unknown as Node, this.head,
        h('div', { class: 'tag thr' }, this.thrTxt, h('small', null, 'throttle')), h('div', { class: 'tag fuel' }, this.fuelTxt, this.fuelWord = h('small', null, 'stage fuel'))),
      h('section', { class: 'panel right' },
        h('div', { class: 'grid' }, this.ap.root, this.pe.root, this.dv.root, this.twr.root),
        h('div', { class: 'bars' }, this.heat.root, this.g.root, this.legsBtn), this.moreDash));

    for (let i = 0; i < WARPS.length; i++) {
      const p = h('button', { class: 'pip', title: `${WARPS[i].toLocaleString('en-US')}×`, 'aria-label': `Time warp ${WARPS[i]}`, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.warpTo(i); } });
      this.pips.push(p);
    }
    const top = h('div', { class: 'topbar panel' },
      h('div', null, this.time, this.where),
      h('div', { class: 'warp', title: 'Time warp: comma and period' }, h('kbd', null, ','), ...this.pips, h('kbd', null, '.'),
        h('button', { class: 'nudge', 'aria-label': 'Slow time down', onclick: () => act.warp(-1) }, icon('minus', 18) as unknown as Node), this.warpTxt,
        h('button', { class: 'nudge', 'aria-label': 'Speed time up', onclick: () => act.warp(1) }, icon('plus', 18) as unknown as Node)));
    this.mapBtn = btn('map', 'Map (M)', () => act.map?.());
    this.mapBtn.dataset.act = 'map';
    flag(this.mapBtn, 'hidden', !act.map);
    const menu = h('div', { class: 'corner' }, this.mapBtn, btn('save', 'Quicksave (F6)', act.save, 'extra'), btn('load', 'Quickload (F8)', act.load, 'extra'), btn('help', 'Controls (H)', act.help, 'extra'), this.shipBtn = btn('ports', 'Crew, docked ships and other ships (V)', act.ship, 'hidden'), btn('pause', 'Pause (Esc)', act.pause));

    this.node.append(
      h('div', { class: 'node-head' }, icon('maneuver', 16, TINT.maneuver) as unknown as Node, h('span', null, 'Maneuver'), this.nodeDv),
      h('div', { class: 'track' }, this.nodeBar), this.nodeT,
      h('div', { class: 'row' },
        this.flyBtn = h('button', { class: 'small', 'data-act': 'fly-burn', title: 'The autopilot points the ship and does the burn', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.auto(this.flying ? null : 'node'); } }, 'Fly it'),
        h('button', { class: 'small', 'data-act': 'warp-burn', title: 'Warp until 20 seconds before the burn', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.warpNext(); } }, 'Warp'),
        this.dropBtn = h('button', { class: 'small', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.dropNode(); } }, 'Remove')));
    const rail = h('div', { class: 'rail' }, this.node, this.ladder,
      this.stageBtn = h('button', { class: 'stage-btn', title: 'Fire the next stage', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.stage(); } }, h('span', null, 'Stage'), h('kbd', null, 'Space')));
    this.goal.addEventListener('click', () => { this.goal.blur(); act.missions(); });
    const pilot = (mode: AutoMode | null, label: string, tip: string): HTMLButtonElement => {
      const b = h('button', { class: 'small', 'data-auto': mode ?? 'stop', title: tip, onclick: () => { b.blur(); act.auto(mode); } }, label);
      this.meetBtns.push([mode, b]);
      return b;
    };
    this.meet.append(h('div', { class: 'node-head' }, icon('target', 16, TINT.target) as unknown as Node, this.meetName, this.meetDist), this.meetTxt, this.meetSay,
      this.meetRow = h('div', { class: 'row' }, pilot('approach', 'Close in', 'Fly to about 100 m from the target and stop there'), pilot('match', 'Match', 'Stop moving relative to the target'), pilot('dock', 'Dock', 'Line up the ports and join the ships'), this.skipBtn = h('button', { class: 'small', 'data-act': 'skip', title: 'Speed time up until there is something to do', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); act.warpNext(); } }, 'Warp'), pilot(null, 'Take over', 'Switch the autopilot off')));
    // Messages keep clear of these buttons, however many rows they take.
    new ResizeObserver(() => this.deeds.closest<HTMLElement>('#ui')?.style.setProperty('--deeds', `${this.deeds.offsetHeight}px`)).observe(this.deeds);
    this.side.append(this.meet, this.goal);
    this.root = h('div', { class: 'hud' }, top, menu, this.side, rail, this.alarm, this.deeds, dash, ...pad.nodes);
  }

  /** Things that can be done here and now, as buttons over the picture. */
  setDeeds(list: Deed[]): void {
    const key = list.map((d) => d.label + (d.off ?? '')).join('|');
    if (key === this.deedKey) return;
    this.deedKey = key;
    flag(this.deeds, 'hidden', !list.length);
    this.deeds.replaceChildren(...list.map((d) => h('button', { class: `deed${d.main ? ' recover' : ''}${d.off ? ' off' : ''}`, 'data-deed': d.id, title: d.off ?? d.tip ?? '', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); d.run(); } }, d.label, d.key ? h('kbd', null, d.key) : null)));
  }

  /** The mission being worked on, or nothing. */
  setGoal(name: string, brief: string): void {
    flag(this.goal, 'hidden', !name);
    if (name && this.goal.dataset.name !== name) { this.goal.dataset.name = name; this.goal.replaceChildren(h('b', null, name), h('span', null, brief)); }
  }

  private edge = -1;
  /** Pixels at each edge that the controls cover, so the picture can sit in what is left. */
  covered(map: boolean): Edges {
    const L = layout.now;
    const r = L.rem;
    const card = L.touch && !map && document.querySelector('.coach:not(.hidden)') ? (L.tall ? 5.5 : 4.5) : 0;
    if (!L.touch) return { top: 0, bottom: L.h * (map ? 0.26 : 0.2), left: 0, right: 0 };
    if (map) {
      // The panel grows and shrinks, so the picture follows it softly.
      const want = L.tall ? Math.min(L.h * 0.6, this.side.offsetHeight + (this.live ? 6 : 1) * r) : this.live ? 11 * r : r;
      this.edge = this.edge < 0 ? want : this.edge + (want - this.edge) * 0.14;
    }
    if (!L.tall) return plus(L.safe, map ? { top: 3.6 * r, bottom: r, left: 16 * r, right: this.edge } : { top: (3 + card) * r, bottom: 8.5 * r, left: 0, right: 0 });
    const c = plus(L.safe, { top: ((map ? 4 : this.under - 0.3) + card) * r, bottom: map ? this.edge : 20.5 * r, left: 0, right: 0 });
    return L.fold === null ? c : { ...c, bottom: Math.max(c.bottom, L.h - L.fold) };
  }

  ballRect(): DOMRect { return this.hole.getBoundingClientRect(); }

  setMap(on: boolean): void { this.edge = -1; this.live = 0; this.slow = 1; flag(this.root, 'in-map', on); flag(this.mapBtn, 'on', on); }

  update(sim: Sim, dt: number): void {
    const v = sim.ship;
    const gauge = (p: SVGPathElement, k: number): void => p.setAttribute('stroke-dasharray', `${(Math.max(0, Math.min(1, k)) * 100).toFixed(1)} 200`);
    gauge(this.throttle, sim.ctl.throttle);
    this.pad.show(sim.ctl.throttle);
    text(this.thrTxt, `${Math.round(sim.ctl.throttle * 100)}%`);
    for (const [id, b] of this.holds) flag(b, 'on', sim.ctl.hold === id);
    this.slow += dt;
    if (this.slow < 0.1) return;
    const dt0 = this.slow;
    this.slow = 0;

    const afoot = isBolt(v);
    const drives = !afoot && sim.canDrive();
    flag(this.root, 'afoot', afoot);
    flag(this.root, 'roving', drives);
    text(this.fuelWord, afoot ? 'jetpack' : 'stage fuel');
    this.pad.setGait(afoot ? 'walk' : drives ? 'drive' : 'fly');
    const up = norm(v.pos);
    const alt = sim.altitude;
    const gh = Math.max(0, sim.groundHeight());
    this.alt.set(dist(alt));
    this.ground.set(gh < 100 ? `${gh.toFixed(1)} m` : dist(gh));
    const mate = sim.speedFrame === 'target' ? sim.nearTarget() : null;
    const surf = sim.usesSurfaceFrame();
    const vel = mate ? sub(v.vel, mate.vel) : surf ? sim.surfaceVelocity() : v.vel;
    text(this.spd.label, mate ? 'To target' : `${surf ? 'Surface' : 'Orbital'} speed`);
    this.spd.set(speed(len(vel)));
    const vs = dot(sim.surfaceVelocity(), up);
    this.climb.set(v.rest ? '0.0 m/s' : signed(vs));

    const R = sim.body.radius;
    if (v.rest || v.parts.length === 0) {
      this.ap.set('—', 'not flying');
      this.pe.set('—', '');
    } else {
      const o = sim.orbit();
      const e = o.el;
      if (e.e < 1 && e.ra < sim.body.soi) this.ap.set(dist(e.ra - R), `in ${span(o.nextAp(sim.time) - sim.time)}`);
      else this.ap.set('Escape', sim.body.parent ? `leaving ${sim.body.name}` : 'leaving Tessel');
      const tp = o.nextPe(sim.time) - sim.time;
      this.pe.set(dist(e.rp - R), e.rp < 0.02 * R ? '' : tp >= 0 ? `in ${span(tp)}` : 'behind you');
    }

    const press = airPressure(sim.body, alt);
    this.stats = v.parts.length ? stageStats(v.parts, v.stages, sim.body.g, press, true).stats : [];
    const now = this.stats[0];
    const total = this.stats.reduce((s, x) => s + x.dv, 0);
    this.dv.set(now ? speed(now.dv) : '—', now && this.stats.length > 1 ? `${speed(total)} in all` : '');
    this.twr.set(now && now.twr > 0 ? now.twr.toFixed(2) : '—', now && now.burn > 0 ? `${span(now.burn)} of burn` : 'no engine lit');

    const key = v.stages.length + ':' + v.parts.length;
    if (key !== this.stageKey) { this.stageKey = key; this.stageCap = 0; }
    const left = afoot ? { fuel: v.parts[0].fuel, cap: PUFF } : this.stageFuel(sim);
    this.stageCap = Math.max(this.stageCap, left.cap);
    const k = this.stageCap > 0 ? left.fuel / this.stageCap : 0;
    gauge(this.fuel, k);
    text(this.fuelTxt, `${Math.round(k * 100)}%`);

    const f = localFrame(v.pos);
    const nose = qrot(v.q, v3(0, 1, 0));
    const e = dot(nose, f.east);
    const n = dot(nose, f.north);
    const hd = (Math.atan2(e, n) * 180) / Math.PI;
    const pitch = (Math.asin(Math.max(-1, Math.min(1, dot(nose, f.up)))) * 180) / Math.PI;
    text(this.head, `${pitch > 88.5 ? '—' : `${String(Math.round((hd + 360) % 360) % 360).padStart(3, '0')}°`}  ${pitch < -0.5 ? '−' : ''}${Math.abs(Math.round(pitch))}°`);

    this.heat.set(sim.heat, `${Math.round(sim.heat * 100)}%`, sim.heat > 0.75);
    this.g.set(sim.gForce / 10, `${sim.gForce.toFixed(1)}`, sim.gForce > 8);
    const legs = v.parts.some((p) => PART[p.type].leg);
    flag(this.legsBtn, 'hidden', !legs);
    flag(this.legsBtn, 'on', v.legsDown);

    this.declutter(sim, gh, dt0);

    text(this.time, `T+ ${clock(sim.launched === null ? 0 : sim.time - sim.launched)}`);
    text(this.where, `${v.name} · ${this.situation(sim, gh)}`);
    this.pips.forEach((p, i) => flag(p, 'on', i <= sim.warp));
    text(this.warpTxt, `${WARPS[sim.warp].toLocaleString('en-US')}×`);
    this.drawLadder(sim);
    this.drawNode(sim);
    this.drawMeet(sim);
    flag(this.shipBtn, 'hidden', !!sim.over || (sim.launched === null && (this.lesson || !boarding(sim) || !sim.ship.parts.some((p) => seats(p)))) || (afoot && !sim.fleet.some((x) => !isFlag(x))));
    this.pad.canSlide(v.parts.some((p) => PART[p.type].rcs));
    const warn = sim.over ? '' : sim.airLoad > 0.7 ? 'Too much side load: point into the wind' : sim.heat > 0.8 ? 'Overheating' : '';
    text(this.alarm, warn);
    flag(this.alarm, 'hidden', !warn);
    this.alarming = !!warn;
  }

  /** Small screens show what matters now. Everything else is one press away, and a desktop has room for all of it. */
  private declutter(sim: Sim, gh: number, dt: number): void {
    const v = sim.ship;
    const rest = !!v.rest;
    // Coming down, height and fall matter more than the orbit does. Hold on a little, so the numbers do not flicker.
    const falling = !rest && gh < 5000 && dot(sim.surfaceVelocity(), v.pos) < 0;
    this.low = falling ? 3 : Math.max(0, this.low - dt);
    const low = this.low > 0 || isBolt(v);
    const slim = layout.now.slim;
    const tall = layout.now.tall;
    const hide: [Readout, boolean][] = [[this.alt, low && slim], [this.spd, false], [this.ground, !low], [this.climb, !low], [this.ap, low && tall], [this.pe, low && tall], [this.dv, true], [this.twr, true]];
    for (const [r, off] of hide) flag(r.root, 'minor', off);
    const hot = sim.heat > 0.08 || sim.gForce > 2.5;
    flag(this.dash, 'full', this.full);
    flag(this.dash, 'hot', hot);
    flag(this.moreDash, 'on', this.full);
    this.under = this.full ? 12.2 : hot ? 9.4 : 7.8;
    this.root.parentElement?.style.setProperty('--under', `${this.under}rem`);
    flag(this.legsBtn, 'idle', !v.legsDown && !rest && gh > 30_000);

    const mate = !!sim.nearTarget();
    const node = sim.nodes.length > 0;
    const near: Hold[] = ['stability', 'prograde', node ? 'maneuver' : 'retrograde', sim.ctl.hold];
    if (mate) near.push('target');
    for (const [id, b] of this.holds) flag(b, 'rare', !near.includes(id));
    flag(this.root, 'all', this.all);
    flag(this.moreHolds, 'open', this.all);
    flag(this.root, 'rolling', this.all || mate || this.pad.slide || isBolt(v) || sim.canDrive());

    const n = sim.nodes[0];
    const busy = !sim.over && !rest && (sim.ctl.throttle > 0 || (!!n && sim.nodeStart(n) - sim.time < 30));
    this.live = busy ? 6 : Math.max(0, this.live - dt);
    flag(this.root, 'live', this.live > 0);
  }

  private situation(sim: Sim, gh: number): string {
    const b = sim.body.name;
    const v = sim.ship;
    if (sim.over) return 'signal lost';
    if (sim.launched === null) return 'on the pad';
    if (isBolt(v) && sim.walkGround) return `on foot on ${b}`;
    if (sim.wheeling && len(sim.drive) > 0.1) return `driving on ${b}`;
    if (v.rest) return v.rest.water ? `afloat on ${b}` : `landed on ${b}`;
    const el = sim.orbit().el;
    const floor = sim.body.radius + (sim.body.atmo?.top ?? 0);
    if (el.e >= 1 || el.ra > sim.body.soi) return sim.body.parent ? `passing ${b}` : `leaving ${b}`;
    if (el.rp > floor) return `in orbit around ${b}`;
    if (sim.body.atmo && sim.altitude < sim.body.atmo.top) return `flying over ${b}`;
    if (el.rp > sim.body.radius) return `coasting above ${b}`;
    return gh < 60 ? `just above ${b}` : `suborbital over ${b}`;
  }

  /** Propellant within reach of the engines burning now, or of the next ones to light. */
  private stageFuel(sim: Sim): { fuel: number; cap: number } {
    const v = sim.ship;
    const lit = v.parts.filter((p) => PART[p.type].engine && p.lit);
    let use = lit;
    if (!lit.some((p) => sim.hasFuel(v, p))) {
      for (const s of v.stages) {
        const e = s.map((i) => v.parts.find((p) => p.id === i)).filter((p): p is VPart => !!p && !!PART[p.type].engine);
        if (e.length) { if (!lit.length) use = e; break; }
      }
    }
    const tanks = new Set<VPart>();
    for (const p of use) for (const t of v.fuelGroups.get(p.id) ?? []) tanks.add(t);
    let fuel = 0;
    let cap = 0;
    for (const t of tanks) { fuel += t.fuel; cap += PART[t.type].fuel; }
    return { fuel, cap };
  }

  private drawLadder(sim: Sim): void {
    const v = sim.ship;
    const key = sim.over ? 'over' : JSON.stringify(v.stages) + v.parts.length;
    if (key !== this.ladderKey) {
      this.ladderKey = key;
      flag(this.stageBtn, 'hidden', !v.stages.length);
      this.ladder.replaceChildren();
      this.ladderStats = [];
      if (!sim.over) v.stages.forEach((s, i) => {
        const count = new Map<string, number>();
        for (const id of s) {
          const p = v.parts.find((q) => q.id === id);
          const ic = p && partIcon(p.type);
          if (ic) count.set(ic, (count.get(ic) ?? 0) + 1);
        }
        const stat = h('small');
        this.ladderStats[i] = stat;
        const row = h('div', { class: `rung${i === 0 ? ' next' : ''}` },
          h('span', { class: 'num' }, String(v.stages.length - i)),
          h('span', { class: 'items' }, ...[...count].map(([ic, n]) => h('span', null, icon(ic, 18) as unknown as Node, n > 1 ? `×${n}` : ''))), stat);
        this.ladder.prepend(row);
      });
    }
    v.stages.forEach((_, i) => {
      const st = this.stats[i + 1];
      if (this.ladderStats[i]) text(this.ladderStats[i], st && st.dv > 1 ? speed(st.dv) : '');
    });
  }

  private flying = false;
  /** The card for a ship close enough to visit. */
  private drawMeet(sim: Sim): void {
    const t = sim.over ? null : sim.nearTarget();
    const trip = !sim.over && trips(sim.auto?.mode);
    flag(this.meet, 'hidden', !t && !trip);
    flag(this.root, 'has-meet', !!t);
    // A target ship matters more than the radial directions, and phones have room for eight.
    for (const id of ['target', 'antitarget'] as const) flag(this.holds.get(id)!, 'hidden', !t);
    for (const id of ['radialOut', 'radialIn'] as const) flag(this.holds.get(id)!, 'hidden', !!t);
    for (const e of [this.meetDist, this.meetTxt]) flag(e, 'hidden', trip);
    flag(this.skipBtn, 'hidden', !trip || !sim.auto!.idle || !!sim.nodes.length);
    if (trip) {
      text(this.meetName, sim.auto!.mode === 'orbit' ? 'Flying to orbit' : sim.auto!.mode === 'home' ? 'Coming home' : `Landing on ${sim.body.name}`);
      text(this.meetSay, sim.auto!.say);
      flag(this.meetRow, 'hidden', false);
      for (const [m, b] of this.meetBtns) flag(b, 'hidden', m !== null);
      return;
    }
    if (!t) return;
    const to = sub(t.pos, sim.ship.pos);
    const d = len(to);
    const rv = sub(sim.ship.vel, t.vel);
    const u = scale(to, 1 / Math.max(d, 0.01));
    const close = dot(rv, u);
    const drift = len(addS(rv, u, -close));
    text(this.meetName, t.name);
    text(this.meetDist, d < 200 ? `${d.toFixed(1)} m` : dist(d));
    text(this.meetTxt, `${close >= 0 ? 'Closing' : 'Leaving'} ${speed(Math.abs(close))}, drift ${speed(drift)}`);
    const a = sim.auto && sim.auto.mode !== 'node' ? sim.auto : null;
    text(this.meetSay, a?.say ?? '');
    flag(this.meetRow, 'hidden', isBolt(sim.ship));
    for (const [m, b] of this.meetBtns) {
      flag(b, 'hidden', m === null ? !a : !!a || (m === 'dock' && (!dockFaces(sim.ship).length || !dockFaces(t).length)));
      // A greyed button would hide the reason, so it stays pressable and explains itself.
      if (m && !a) b.style.opacity = autoBlock(sim, m) ? '0.55' : '';
    }
  }

  private drawNode(sim: Sim): void {
    const n = sim.nodes[0];
    flag(this.node, 'hidden', !n);
    if (!n) return;
    this.flying = sim.auto?.mode === 'node' || trips(sim.auto?.mode);
    text(this.flyBtn, this.flying ? 'Take over' : 'Fly it');
    // The card for a whole trip has its own way to take over.
    flag(this.flyBtn, 'hidden', trips(sim.auto?.mode));
    flag(this.dropBtn, 'hidden', this.flying);
    const left = len(sim.nodeDelta(n));
    const total = n.rem ? n.total : nodeSize(n);
    text(this.nodeDv, speed(left));
    this.nodeBar.style.width = `${Math.min(100, (left / Math.max(total, 0.01)) * 100).toFixed(1)}%`;
    const bt = sim.nodeBurnTime(n);
    const start = sim.nodeStart(n) - sim.time;
    if (this.flying && sim.auto!.say) text(this.nodeT, sim.auto!.say);
    else if (sim.missed(n)) text(this.nodeT, `Missed, ${span(sim.time - n.t)} ago`);
    else if (n.rem && left < Math.max(1, total * 0.004)) text(this.nodeT, 'Burn complete: cut the engine');
    else if (Number.isNaN(bt)) text(this.nodeT, `Not enough propellant · node in ${span(n.t - sim.time)}`);
    else if (start > 0) text(this.nodeT, `Burn ${span(bt)}, starts in ${span(start)}`);
    else text(this.nodeT, sim.thrusting() ? `Burning · ${span(bt)} left` : `Burn now · ${span(bt)}`);
    flag(this.node, 'now', start < 10 && !sim.missed(n) && !(n.rem && left < 1));
  }
}
