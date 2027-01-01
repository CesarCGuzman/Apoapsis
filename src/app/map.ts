/** The orbital map: the same worlds seen from far away, with paths, markers and burn handles drawn over them. */
import * as THREE from 'three';
import { BODIES, BodyId, MOONS, SITE_DIR, bodyState, spinAngle, toInertial } from '../core/bodies';
import { AutoMode, trips } from '../core/auto';
import { isBolt, isFlag } from '../core/crew';
import { Ahead, Landing, away, fromHangar, lookAhead } from '../core/fall';
import { keepOut, roundTrip, standClear } from '../core/lookout';
import { Odd, charted } from '../core/odd';
import { Orbit } from '../core/orbit';
import { rawHeight } from '../core/terrain';
import { Offer, offers } from '../core/planner';
import { Sim, Target } from '../core/sim';
import { ManeuverNode, Patch, closestApproach, closestPass, nodeSize, orbitAxes, predict } from '../core/trajectory';
import { V3, add, addS, clamp, dist as gap, len, norm, rotY, scale, sub, v3 } from '../core/vec';
import { PathLine, Sampled, samplePath } from '../render/paths';
import type { WorldView } from '../render/world';
import { dist, flag, h, span, speed, text } from '../ui/dom';
import { TINT, icon } from '../ui/icons';
import { layout, phrase } from '../ui/layout';

type Axis = 'pro' | 'nrm' | 'rad';
/** What the camera looks at. Only the world the ship is at can be chosen; `next` is where the path meets another one. */
type Focus = 'ship' | 'world' | 'ap' | 'pe' | 'next';
interface MapActions { say(s: string): void; auto(m: AutoMode | null): void; warpNext(): void }
/** a burn smaller than this, m/s, is one that was never shaped */
const BARE = 0.05;
interface Leg { patch: Patch; line: PathLine; path: Sampled; base: V3; ghost: boolean }
interface Handle { el: HTMLElement; axis: Axis; sign: 1 | -1 }

const CURRENT = 0x63cfc0;
const PLANNED = 0xffb14a;
const AWAY = 0xff8d6b;
const MATE = 0xff9db5;
const MOON_LINE: Record<string, number> = { cinder: 0xb08a78, wisp: 0x8fb3bd, crumb: 0xc9a15c, fen: 0xc98f4a, marl: 0xd0724a };
const DEG = Math.PI / 180;
const MAX_NODES = 4;

const HANDLES: { axis: Axis; sign: 1 | -1; glyph: string; tip: string }[] = [
  { axis: 'pro', sign: 1, glyph: 'prograde', tip: 'Prograde: pull outward for more speed' },
  { axis: 'pro', sign: -1, glyph: 'retrograde', tip: 'Retrograde: pull outward for less speed' },
  { axis: 'nrm', sign: 1, glyph: 'normal', tip: 'Normal: tilt the orbit north' },
  { axis: 'nrm', sign: -1, glyph: 'antinormal', tip: 'Antinormal: tilt the orbit south' },
  { axis: 'rad', sign: 1, glyph: 'radialOut', tip: 'Radial out' },
  { axis: 'rad', sign: -1, glyph: 'radialIn', tip: 'Radial in' },
];

export class MapView {
  readonly layer = h('div', { class: 'map-layer' });
  readonly panel = h('div', { class: 'map-panel' });
  az = -1.1;
  el = 0.75;
  dist = 2.4e6;
  private distNow = 2.4e6;
  focus: Focus = 'world';
  /** a glide of the view: where the camera stood, seen from the world's centre, which way and how far from there it looked, and how much is left */
  private aim = { u: v3(0, 1, 0), d: 1 };
  private stood = v3();
  private trip = 0;
  private lastFocus: V3 | null = null;
  origin: V3 = v3();

  private patches: Patch[] = [];
  private legs: Leg[] = [];
  private group = new THREE.Group();
  private moonLines: PathLine[] = [];
  private ghosts: THREE.Mesh[] = [];
  private stale = true;
  private clock = 0;
  private lastPredict = -1;
  private key = '';
  private marks = new Map<string, { el: HTMLElement; txt: HTMLElement; used: boolean }>();
  private placed: { x: number; y: number; w: number }[] = [];
  private hover: { t: number; at: V3; el: HTMLElement; txt: HTMLElement } | null = null;
  private hoverEl: HTMLElement;
  private hoverTxt = h('span');

  private place = 0;
  private picked: ManeuverNode | undefined;
  /** index of the node being edited, or -1 when its card is closed. It follows the burn when an earlier one goes. */
  get sel(): number { const i = this.picked ? this.sim.nodes.indexOf(this.picked) : -1; return i < 0 ? this.place : i; }
  set sel(i: number) { this.place = i; this.picked = this.sim.nodes[i]; }
  private gizmo = h('div', { class: 'gizmo hidden' });
  private gizmoLines: SVGSVGElement;
  private handles: Handle[] = [];
  private star: HTMLElement;
  private pull: { h: Handle; x: number; y: number; along: number } | null = null;
  private sliding = false;
  private readonly fields = {} as Record<Axis, HTMLInputElement>;
  private stepSize = 10;
  private nodeBox: HTMLElement;
  private emptyBox: HTMLElement;
  private nodeInfo = h('p', { class: 'dim' });
  private nodeSum = h('b');
  private burnRow = h('div', { class: 'chips burns' });
  private burnKey = '';
  private planBox: HTMLElement;
  private goRow: HTMLElement;
  private flyBtn: HTMLButtonElement;
  private fineBtn: HTMLButtonElement;
  private fineBox: HTMLElement;
  /** every handle and number is out, not only the two that matter most */
  private fine = false;
  private destBtn: HTMLButtonElement;
  private goingBox: HTMLElement;
  private choosing = false;
  private nodeTitle = h('span', null, 'Maneuver');
  private targetInfo = h('p', { class: 'dim' });
  private targetBtns = new Map<Target | 'none', HTMLButtonElement>();
  private focusRow = h('div', { class: 'chips' });
  private targetRow = h('div', { class: 'chips' });
  private shipsKey = '?';
  private offerRow = h('div', { class: 'chips offers' });
  private offerKey = '';
  /** path of the target ship */
  private mate = new PathLine(MATE, 1.8, false);
  /** the burn under way */
  private burnLine = new PathLine(PLANNED, 2.4, false, true);
  private focusBtns = new Map<Focus, HTMLButtonElement>();
  private down: { x: number; y: number } | null = null;
  private mouse: { x: number; y: number } | null = null;
  private size = { w: 1, h: 1 };

  private say: (s: string) => void;
  constructor(private world: WorldView, public sim: Sim, private act: MapActions) {
    this.say = act.say;
    for (const m of MOONS) {
      const line = new PathLine(MOON_LINE[m.id] ?? 0xa89a80, 1.4, false);
      const pts: V3[] = [];
      for (let i = 0; i <= 256; i++) pts.push(v3(Math.cos((i / 128) * Math.PI) * m.orbitRadius, 0, Math.sin((i / 128) * Math.PI) * m.orbitRadius));
      line.set(pts);
      this.moonLines.push(line);
      this.group.add(line.group);
    }
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshBasicMaterial({ color: 0xffc9a8, transparent: true, opacity: 0.28, depthWrite: false, toneMapped: false }));
      g.visible = false;
      this.ghosts.push(g);
      this.group.add(g);
    }
    this.hoverEl = h('div', { class: 'mark hover hidden' }, h('i'), this.hoverTxt);
    this.layer.append(this.hoverEl);

    this.gizmoLines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.gizmoLines.setAttribute('class', 'gizmo-lines');
    this.gizmo.append(this.gizmoLines);
    for (const s of HANDLES) {
      const el = h('div', { class: 'handle hit', title: `${s.tip}. Scroll for small steps.`, role: 'button', 'data-axis': `${s.axis}${s.sign > 0 ? '+' : '-'}` }, icon(s.glyph, 22, TINT[s.glyph]) as unknown as Node);
      const hd: Handle = { el, axis: s.axis, sign: s.sign };
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        this.pull = { h: hd, x: e.clientX, y: e.clientY, along: 0 };
        e.preventDefault();
      });
      el.addEventListener('pointermove', (e) => { if (this.pull?.h === hd) this.dragHandle(e.clientX, e.clientY); });
      const end = (): void => { this.pull = null; };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('wheel', (e) => { e.preventDefault(); this.nudge(s.axis, (e.deltaY < 0 ? 1 : -1) * s.sign * (e.shiftKey ? 0.1 : 1)); }, { passive: false });
      this.handles.push(hd);
      this.gizmo.append(el);
    }
    this.star = h('div', { class: 'handle star hit', title: 'Drag to move the burn along the path', role: 'button' }, icon('maneuver', 26, TINT.maneuver) as unknown as Node);
    this.star.addEventListener('pointerdown', (e) => { this.star.setPointerCapture(e.pointerId); this.sliding = true; e.preventDefault(); });
    this.star.addEventListener('pointermove', (e) => { if (this.sliding) this.slideNode(e.clientX, e.clientY); });
    for (const k of ['pointerup', 'pointercancel']) this.star.addEventListener(k, () => { this.sliding = false; });
    this.gizmo.append(this.star);
    this.layer.append(this.gizmo);

    // ---- side panel
    const foc = (f: Focus, name: string): HTMLButtonElement => {
      const b = h('button', { class: 'chip', onclick: () => { b.blur(); this.setFocus(f); } }, name);
      this.focusBtns.set(f, b);
      return b;
    };
    this.foc = foc;
    const tgt = (id: Target | 'none', name: string): HTMLButtonElement => {
      const b = h('button', { class: 'chip', onclick: () => { b.blur(); this.setTarget(id === 'none' ? null : id); this.choose(false); this.panelTick = 0; } }, name);
      this.targetBtns.set(id, b);
      return b;
    };
    this.tgt = tgt;
    this.group.add(this.mate.group, this.burnLine.group);
    const line = (axis: Axis, name: string, glyph: string): HTMLElement => {
      const f = h('input', { type: 'text', inputmode: 'decimal', class: 'num', 'aria-label': `${name} delta-v, metres per second` });
      f.addEventListener('change', () => {
        const v = Number(f.value.replace('−', '-').replace(/[^\d.+-]/g, ''));
        if (Number.isFinite(v)) this.edit((n) => { n[axis] = clamp(v, -20000, 20000); });
        this.syncFields(true);
      });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); });
      this.fields[axis] = f;
      return h('div', { class: 'axis', 'data-axis': axis }, icon(glyph, 18, TINT[glyph]) as unknown as Node, h('span', null, name),
        h('button', { class: 'step', 'aria-label': `Less ${name}`, onclick: () => this.nudge(axis, -this.stepSize) }, '−'), f,
        h('button', { class: 'step', 'aria-label': `More ${name}`, onclick: () => this.nudge(axis, this.stepSize) }, '+'));
    };
    const steps = h('div', { class: 'steps' }, h('span', null, 'Step'));
    for (const s of [0.1, 1, 10, 100]) {
      const b = h('button', { class: `chip${s === this.stepSize ? ' on' : ''}`, onclick: () => { this.stepSize = s; for (const c of steps.children) flag(c, 'on', c === b); } }, String(s));
      steps.append(b);
    }
    const shift = (s: number, name: string): HTMLElement => h('button', { class: 'chip', onclick: () => this.edit((n) => { n.t = Math.max(this.sim.time + 5, n.t + s); }) }, name);
    const quick = (at: 'ap' | 'pe', label: string): HTMLElement => h('button', { class: 'small', 'data-add': at, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.addAt(at); } }, label);
    const small = (name: string, act: string, tip: string, fn: () => void): HTMLButtonElement => {
      const b = h('button', { class: 'small', 'data-act': act, title: tip, onclick: () => { b.blur(); fn(); } }, name);
      return b;
    };
    this.emptyBox = h('div', null, this.burnRow, h('h4', null, 'Plan a burn'), h('div', { class: 'chips plans' }, this.offerRow, quick('ap', 'At apoapsis'), quick('pe', 'At periapsis')),
      h('p', { class: 'dim hint-line' }, phrase('Or click your path where you want it.')));
    this.fineBox = h('div', { class: 'fine hidden' }, line('pro', 'Prograde', 'prograde'), line('nrm', 'Normal', 'normal'), line('rad', 'Radial', 'radialOut'), steps,
      h('div', { class: 'steps' }, h('span', null, 'When'), shift(-60, '−1m'), shift(-5, '−5s'), shift(5, '+5s'), shift(60, '+1m'),
        h('button', { class: 'chip', title: 'One lap later', onclick: () => this.edit((n) => { const P = this.patchBefore()?.orbit.el.period ?? 0; if (Number.isFinite(P)) n.t += P; }) }, '+lap')));
    const shut = h('button', { class: 'shut', 'data-act': 'close-burn', title: 'Close (Esc)', 'aria-label': 'Close the maneuver', onclick: () => { shut.blur(); this.shut(); } }, icon('close', 18) as unknown as Node);
    this.nodeBox = h('div', { class: 'burn hidden' },
      h('div', { class: 'node-head' }, icon('maneuver', 16, TINT.maneuver) as unknown as Node, this.nodeTitle, this.nodeSum, shut),
      this.nodeInfo,
      this.goRow = h('div', { class: 'row' },
        this.flyBtn = small('Fly it', 'fly-burn', 'The autopilot points the ship and does the burn', () => this.act.auto(this.flown() ? null : 'node')),
        small('Warp', 'warp-burn', 'Warp until 20 seconds before the burn', () => this.act.warpNext()),
        this.fineBtn = small('Fine tune', 'fine-burn', 'Every handle, exact numbers and the time of the burn', () => this.setFine(!this.fine)),
        small('Delete', 'delete-burn', 'Throw this burn away', () => this.removeNode())),
      this.fineBox);
    this.destBtn = h('button', { class: 'dest', 'data-act': 'destination', 'aria-expanded': 'false', onclick: () => { this.destBtn.blur(); this.choose(!this.choosing); } });
    this.goingBox = h('section', { class: 'panel going' }, this.destBtn, this.targetRow, this.targetInfo);
    flag(this.targetRow, 'hidden', true);
    this.panel.append(
      h('section', { class: 'panel looks' }, h('h4', null, 'Look at'), this.focusRow),
      this.goingBox,
      this.planBox = h('section', { class: 'panel plan' }, this.emptyBox, this.nodeBox));
    this.setFine(false);
  }

  /** Someone other than the player is flying this burn. */
  private flown(): boolean { return this.sim.auto?.mode === 'node' || trips(this.sim.auto?.mode); }
  private setFine(on: boolean): void {
    this.fine = on;
    flag(this.fineBox, 'hidden', !on);
    flag(this.fineBtn, 'on', on);
    flag(this.panel, 'tuning', on);
    for (const hd of this.handles) flag(hd.el, 'hidden', !on && hd.axis !== 'pro');
  }
  /** Show or put away the list of places to go. */
  private choose(on: boolean): void {
    this.choosing = on;
    flag(this.targetRow, 'hidden', !on);
    this.destBtn.setAttribute('aria-expanded', String(on));
  }
  /** Close the maneuver card. A burn nobody has shaped goes with it, a real one stays on the path. True if it was open. */
  private shut(): boolean {
    const open = !!this.node;
    this.select(undefined);
    return open;
  }
  /** One step back: first the list of places, then the card. */
  dismiss(): boolean {
    const list = this.choosing && !this.goingBox.classList.contains('hidden');
    this.choose(false);
    return list || this.shut();
  }
  /** Open the card of one burn, or of none. Any other burn nobody has shaped was a slip, so it goes. */
  private select(n: ManeuverNode | undefined): void {
    const s = this.sim;
    const keep = s.nodes.filter((q) => q === n || q.rem || nodeSize(q) >= BARE);
    if (keep.length < s.nodes.length) s.nodes = keep;
    this.sel = n ? s.nodes.indexOf(n) : -1;
    if (!n) this.setFine(false);
    this.choose(false);
    this.stale = true;
    this.panelTick = 0;
  }
  /** Whether the card of a burn is open. */
  get editing(): boolean { return !!this.node; }

  private foc: (f: Focus, name: string) => HTMLButtonElement;
  private tgt: (id: Target | 'none', name: string) => HTMLButtonElement;
  /** Where to look, and where to go: only what makes sense from here. */
  private drawChips(): void {
    const s = this.sim;
    const ships = s.fleet.filter((v) => !isFlag(v));
    const key = `${s.ship.body}/${ships.map((v) => `${v.id}${v.name}`).join()}`;
    if (key === this.shipsKey) return;
    this.shipsKey = key;
    this.focusBtns.clear();
    this.targetBtns.clear();
    this.focusRow.replaceChildren(this.foc('ship', 'Ship'), this.foc('world', s.body.name), this.foc('ap', 'Apoapsis'), this.foc('pe', 'Periapsis'), this.foc('next', 'Arrival'));
    // The moons are only within reach from Tessel.
    this.targetRow.replaceChildren(this.tgt('none', 'None'), ...MOONS.filter((b) => b.parent === s.ship.body).map((b) => this.tgt(b.id, b.name)), ...ships.map((v) => this.tgt(v.id, v.name)));
  }
  /** Burns already planned, when no card is open. */
  private drawBurns(): void {
    const s = this.sim;
    const names = s.nodes.map((n, i) => `${s.nodes.length > 1 ? `Burn ${i + 1}` : 'Burn'} · ${speed(n.rem ? len(n.rem) : nodeSize(n))}`);
    const key = names.join('|');
    flag(this.burnRow, 'hidden', !names.length);
    if (key === this.burnKey) return;
    this.burnKey = key;
    // Keep the buttons while a number counts down, or a click would miss them.
    if (this.burnRow.childElementCount !== names.length) this.burnRow.replaceChildren(...names.map((_, i) => h('button', { class: 'chip', 'data-burn': String(i), onclick: () => this.select(this.sim.nodes[i]) })));
    names.forEach((t, i) => text(this.burnRow.children[i] as HTMLElement, t));
  }
  /** One-tap plans that fit the moment. */
  private drawOffers(): void {
    const s = this.sim;
    const list = s.nodes.length ? [] : offers(s);
    const key = list.map((o) => o.id + o.label).join();
    flag(this.offerRow, 'hidden', !list.length);
    if (key === this.offerKey) return;
    this.offerKey = key;
    this.offerRow.replaceChildren(...list.map((o) => h('button', { class: 'chip', title: o.tip, 'data-plan': o.id, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.plan(o); } }, o.label)));
  }
  private plan(o: Offer): void {
    this.say('Working out the burns');
    // Let the message appear before the sums begin.
    setTimeout(() => {
      const r = o.run(this.sim);
      if ('why' in r) { this.say(r.why); return; }
      this.sim.nodes = r.nodes;
      this.setFine(false);
      this.select(this.sim.nodes[0]);
      this.say(r.say);
    }, 60);
  }
  /** The player moved to another ship. */
  follow(): void {
    this.sel = 0;
    if (this.focus !== 'ship' && this.focus !== 'world') { this.focus = 'world'; this.dist = this.distNow = this.whole(); }
    this.stale = true;
    this.lastFocus = null;
    this.trip = 0;
  }
  /** The leg of the path that belongs to another world, if there is one. */
  private nextLeg(): Leg | undefined { return this.legs.find((l) => l.patch.body !== this.sim.ship.body); }
  /** Whether there is anything there to look at just now. */
  private exists(f: Focus): boolean {
    const s = this.sim;
    if (f === 'ship' || f === 'world') return true;
    if (s.ship.rest || s.over || !s.ship.parts.length) return false;
    if (f === 'next') return !!this.nextLeg();
    const { el } = s.orbit();
    // On a path that leaves for good, the lowest point is gone once it is behind.
    return f === 'ap' ? el.e < 1 && el.ra < s.body.soi : el.rp > s.body.radius && Number.isFinite(s.orbit().nextPe(s.time));
  }
  /** The highest or lowest point, measured from the world. It follows softly, as it can swap sides on a nearly round path. */
  private apsis: V3 | null = null;
  private placeOf(f: Focus, time: number, ship: V3, dt: number): V3 {
    const s = this.sim;
    if (f === 'ship' || !this.exists(f)) return f === 'ship' ? ship : this.lastFocus && f !== 'world' ? this.lastFocus : bodyState(s.body, time).r;
    if (f === 'world') return bodyState(s.body, time).r;
    if (f === 'next') { const l = this.nextLeg()!; return l.ghost ? l.base : bodyState(BODIES[l.patch.body], time).r; }
    const o = s.orbit();
    const at = o.stateAt(f === 'ap' ? o.nextAp(s.time) : o.nextPe(s.time)).r;
    this.apsis = this.apsis ? add(at, scale(sub(this.apsis, at), Math.exp(-dt * 5))) : at;
    return this.abs(s.ship.body, this.apsis, time);
  }

  // ---- opening and closing

  open(): void {
    this.world.scene.add(this.group);
    this.stale = true;
    this.lastFocus = null;
    this.trip = 0;
    this.at = this.sim.ship.body;
    if (!this.exists(this.focus)) this.focus = 'world';
    this.apsis = null;
    this.choose(false);
    this.panelTick = 0;
    const el = this.sim.orbit().el;
    const R = this.sim.body.radius;
    this.dist = this.distNow = this.whole();
    if (el.rp < R) {
      // A path that still meets the ground is short: look at it from the side, with the ship near the edge of the world.
      const p = this.sim.ship.pos;
      this.az = Math.atan2(-p.z, p.x) + 0.85;
      this.el = 0.3;
      if (Number.isFinite(el.ra) && el.ra < R * 2) this.dist = this.distNow = clamp(el.ra * 2.6 * this.back, R * 2.7, 9e7);
    }
    flag(this.layer, 'hidden', false);
    flag(this.panel, 'hidden', false);
  }
  /** How far back shows the whole path. */
  private whole(): number {
    const { ra } = this.sim.orbit().el;
    const R = this.sim.body.radius;
    return clamp((Number.isFinite(ra) ? ra : R * 8) * 3.7 * this.back, R * 4.2, 9e7);
  }
  /** The world the ship was at a moment ago */
  private at: BodyId = 'tessel';
  /** The ship came to another world, or the player took over a ship there. */
  private moved(): void {
    this.at = this.sim.ship.body;
    this.apsis = null;
    // The arrival has become the place itself, so keep looking at it from where the camera is.
    if (this.focus === 'next') this.setFocus('world');
    else if (this.focus === 'world') this.dist = this.whole();
    else this.dist = Math.max(this.dist, this.nearest);
  }
  close(): void {
    this.group.removeFromParent();
    flag(this.layer, 'hidden', true);
    flag(this.panel, 'hidden', true);
    this.pull = null;
    this.sliding = false;
    // A burn that was placed but never shaped is not worth a card in flight.
    const n = this.node;
    this.select(n && (n.rem || nodeSize(n) >= BARE) ? n : undefined);
  }
  dispose(): void {
    this.close();
    for (const l of this.legs) l.line.dispose();
    for (const l of this.moonLines) l.dispose();
    this.mate.dispose();
    this.burnLine.dispose();
    this.layer.remove();
    this.panel.remove();
  }

  /** how much further back the camera has to be when controls cover part of a small screen */
  back = 1;

  // ---- commands

  setFocus(f: Focus): void {
    if (!this.exists(f)) return;
    if (f !== this.focus) this.apsis = null;
    this.focus = f;
    this.panelTick = 0;
    if (f === 'world') this.dist = clamp(this.dist, this.sim.body.radius * 3, this.sim.body.parent ? this.sim.body.soi * 3 : 9e7);
    else if (f === 'next') this.dist = BODIES[this.nextLeg()!.patch.body].radius * 7;
    // Close enough to tell the point from the world behind it.
    else this.dist = clamp(this.dist, this.nearest, this.sim.body.radius * 1.8);
  }
  /** How close the camera may come to what it looks at. */
  private get nearest(): number {
    if (this.focus === 'world') return this.sim.body.radius * 1.25;
    if (this.focus === 'next') return BODIES[this.nextLeg()?.patch.body ?? this.sim.ship.body].radius * 1.25;
    return Math.min(6e4, this.sim.body.radius * 0.3);
  }
  setTarget(id: Target | null): void {
    this.sim.target = id;
    if (this.sim.targetShip()?.rest) this.sim.odd = null;
    if (typeof id !== 'number' && this.sim.speedFrame === 'target') this.sim.speedFrame = 'auto';
    if (this.sim.auto && this.sim.auto.mode !== 'node' && !trips(this.sim.auto.mode)) this.sim.stopAuto();
    this.stale = true;
  }
  zoom(f: number): void {
    this.dist = clamp(this.dist * f, this.nearest, 2.4e8);
  }
  orbit(dx: number, dy: number): void {
    this.az -= dx * 0.006;
    this.el = clamp(this.el + dy * 0.005, -1.5, 1.5);
  }
  private get node(): ManeuverNode | undefined { return this.sim.nodes[this.sel]; }
  private edit(fn: (n: ManeuverNode) => void): void {
    const n = this.node;
    if (!n) return;
    if (n.rem) { this.say('This burn has already started'); return; }
    fn(n);
    n.total = nodeSize(n);
    this.sort(n);
    this.stale = true;
  }
  private sort(n: ManeuverNode): void {
    this.sim.nodes.sort((a, b) => a.t - b.t);
    this.sel = this.sim.nodes.indexOf(n);
  }
  nudge(axis: Axis, dv: number): void { this.edit((n) => { n[axis] = Math.round((n[axis] + dv) * 100) / 100; }); }
  removeNode(): void {
    this.sim.nodes.splice(this.sel, 1);
    this.sel = Math.min(this.sel, this.sim.nodes.length - 1);
    this.stale = true;
  }
  private addAt(at: 'ap' | 'pe'): void {
    const s = this.sim;
    if (s.ship.rest) { this.say('Launch first, then plan burns'); return; }
    // A second burn belongs on the path the first one leads to.
    const end = s.nodes.reduce((k, n, i) => (n.rem || nodeSize(n) >= BARE ? i : k), -1);
    const last = end < 0 ? undefined : this.legs.map((l) => l.patch).find((p) => p.node === end);
    const o = last?.orbit ?? s.orbit();
    const from = last ? last.t0 + 1 : s.time;
    if (at === 'ap' && o.el.e >= 1) { this.say('This path escapes, so it has no apoapsis'); return; }
    const t = at === 'ap' ? o.nextAp(from) : o.nextPe(from);
    if (at === 'pe' && o.el.rp < (last ? BODIES[last.body] : s.body).radius) { this.say('The periapsis is underground'); return; }
    if (!Number.isFinite(t) || t < from) { this.say('That point is already behind you'); return; }
    if (last && last.end !== 'closed' && t > last.t1) { this.say('The planned path ends before it gets there'); return; }
    this.addNode(t);
  }
  private addNode(t: number): void {
    if (this.sim.ship.rest) { this.say('Launch first, then plan burns'); return; }
    if (this.sim.over) return;
    if (this.sim.nodes.length >= MAX_NODES) { this.say(`Up to ${MAX_NODES} burns can be planned at once`); return; }
    const n: ManeuverNode = { t, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 };
    this.sim.nodes.push(n);
    this.sort(n);
    this.select(n);
  }
  /** the patch that ends at the selected node */
  private patchBefore(): Patch | undefined {
    const n = this.node;
    return n && this.patches.find((p) => p.end === 'maneuver' && Math.abs(p.t1 - n.t) < 0.01);
  }

  // ---- pointer

  pointer(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean {
    this.mouse = kind === 'leave' ? null : { x: e.clientX, y: e.clientY };
    if (kind === 'leave') { this.hover = null; return false; }
    if (kind === 'down') { this.down = { x: e.clientX, y: e.clientY }; return false; }
    if (kind === 'move') {
      if (e.buttons) { this.hover = null; return false; }
      this.hover = e.pointerType === 'touch' ? null : this.pick(e.clientX, e.clientY, 16);
      return true;
    }
    const d = this.down;
    this.down = null;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (e.pointerType === 'touch' ? 12 : 5)) {
      const hit = this.pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 34 : 18);
      const n = this.node;
      this.hover = null;
      // Somewhere else on the path: a burn nobody has shaped moves there. Anywhere else closes the card.
      if (hit && n && !n.rem && nodeSize(n) < BARE) this.edit((m) => { m.t = Math.max(this.sim.time + 5, hit.t); });
      else if (hit) this.addNode(hit.t);
      else this.dismiss();
    }
    return true;
  }

  /** Nearest point of the predicted path to a screen position. */
  private pick(x: number, y: number, reach: number, only?: Patch): { t: number; at: V3; el: HTMLElement; txt: HTMLElement } | null {
    if (this.sim.ship.rest || this.sim.over) return null;
    let best = reach;
    let out = null as { t: number; at: V3 } | null;
    for (const l of this.legs) {
      if (only && l.patch !== only) continue;
      let near = Infinity;
      let hit = null as typeof out;
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      const { pts, t } = l.path;
      let ps: { x: number; y: number } | null = null;
      for (let i = 0; i < pts.length; i++) {
        const w = add(l.base, pts[i]);
        const s = this.hidden(w) && !only ? null : this.project(w);
        if (s && ps && i > 0) {
          const dx = s.x - ps.x;
          const dy = s.y - ps.y;
          const L = dx * dx + dy * dy;
          const k = L > 0 ? clamp(((x - ps.x) * dx + (y - ps.y) * dy) / L, 0, 1) : 0;
          const d = Math.hypot(ps.x + dx * k - x, ps.y + dy * k - y);
          const at = t[i - 1] + (t[i] - t[i - 1]) * k;
          if (d < near && at > this.sim.time + 1) { near = d; hit = { t: at, at: this.spot && this.legs[this.spot.leg] === l ? add(l.base, addS(scale(pts[i - 1], 1 - k), pts[i], k)) : add(l.base, l.patch.orbit.stateAt(at).r) }; }
        }
        if (s) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
        ps = s;
      }
      // From far away a whole path is a speck, and a tap near it means something else.
      if (near < Math.min(best, Math.max(10, Math.max(x1 - x0, y1 - y0) * 0.3))) { best = near; out = hit; }
    }
    return out && { ...out, el: this.hoverEl, txt: this.hoverTxt };
  }

  private slideNode(x: number, y: number): void {
    const p = this.patchBefore();
    const n = this.node;
    if (!p || !n || n.rem) return;
    // Slide along the whole lap, not just the part before the burn.
    const P = p.orbit.el.period;
    const leg = this.legs.find((l) => l.patch === p);
    if (!leg) return;
    const t1 = Number.isFinite(P) && p.orbit.el.ra < BODIES[p.body].soi ? Math.max(p.t0 + P, n.t) : p.t1 + 600;
    const path = samplePath(p.orbit, p.t0, t1, 240);
    let best = Infinity;
    let at = n.t;
    for (let i = 0; i < path.pts.length; i++) {
      const s = this.project(add(leg.base, path.pts[i]));
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < best) { best = d; at = path.t[i]; }
    }
    this.edit((m) => { m.t = Math.max(this.sim.time + 5, at); });
  }

  private dragHandle(x: number, y: number): void {
    const p = this.pull!;
    const d = this.handleDir(p.h);
    p.along = clamp((x - p.x) * d.x + (y - p.y) * d.y, -160, 220);
  }
  private dirs = new Map<Handle, { x: number; y: number; len: number }>();
  private handleDir(hd: Handle): { x: number; y: number; len: number } { return this.dirs.get(hd) ?? { x: 1, y: 0, len: 60 }; }

  // ---- drawing

  private abs(body: BodyId, r: V3, t: number): V3 { return body === 'tessel' ? r : add(bodyState(BODIES[body], t).r, r); }

  /** Screen position of a Tessel-frame point, or null when behind the camera. */
  private project(p: V3): { x: number; y: number } | null {
    const v = new THREE.Vector3(p.x - this.origin.x, p.y - this.origin.y, p.z - this.origin.z).applyMatrix4(this.world.camera.matrixWorldInverse);
    if (v.z > -1) return null;
    v.applyMatrix4(this.world.camera.projectionMatrix);
    return { x: (v.x * 0.5 + 0.5) * this.size.w, y: (0.5 - v.y * 0.5) * this.size.h };
  }
  /** Whether a planet stands between the camera and a point. */
  private hidden(p: V3): boolean {
    const c = this.world.camera.position;
    const from = add(this.origin, v3(c.x, c.y, c.z));
    const ray = sub(p, from);
    const L = len(ray);
    const d = scale(ray, 1 / L);
    for (const b of Object.values(BODIES)) {
      const o = sub(bodyState(b, this.sim.time).r, from);
      const along = o.x * d.x + o.y * d.y + o.z * d.z;
      if (along <= 0 || along > L) continue;
      const q = addS(o, d, -along);
      if (len(q) < b.radius * 0.995 && along + Math.sqrt(b.radius ** 2 - len(q) ** 2) * -1 < L - b.radius * 0.01) return true;
    }
    return false;
  }

  private mark(id: string, p: V3, label: string, cls: string, glyph?: string, click?: () => void, always = false): void {
    const s = this.project(p);
    if (!s || (!always && this.hidden(p)) || s.x < -80 || s.y < -40 || s.x > this.size.w + 80 || s.y > this.size.h + 40) return;
    let m = this.marks.get(id);
    if (!m) {
      const txt = h('span');
      const el = h('div', { class: `mark ${cls}${click ? ' hit' : ''}`, onclick: click }, glyph ? (icon(glyph, 20) as unknown as Node) : h('i'), txt);
      this.layer.prepend(el);
      m = { el, txt, used: true };
      this.marks.set(id, m);
    }
    m.used = true;
    m.el.className = `mark ${cls}${click ? ' hit' : ''}`;
    m.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
    text(m.txt, label);
    // First come, first served: a label that would cover another keeps only its dot.
    const rem = layout.now.rem;
    const wide = label.length * rem * 0.5 + rem * 1.4;
    const under = cls.startsWith('body') || cls === 'under';
    // Near the right edge the label goes on the other side of its dot.
    const flip = !under && !!label && s.x + wide > this.size.w && s.x > this.size.w / 2;
    flag(m.el, 'flip', flip);
    const box = { x: under ? s.x - wide / 2 : flip ? s.x - wide : s.x, y: s.y + (cls.startsWith('body') ? -rem * 1.1 : cls === 'under' ? rem * 1.2 : 0), w: wide };
    const clash = !!label && this.placed.some((q) => Math.abs(q.y - box.y) < rem * 1.35 && box.x < q.x + q.w && q.x < box.x + box.w);
    flag(m.txt, 'mute', clash);
    if (label && !clash) this.placed.push(box);
  }

  /** The way down, bent little by little so that it ends at the place on the ground as the world stands at time `at`. */
  private landed(q: Landing, at: number): V3[] {
    const { pts, t } = q.way;
    const span = Math.max(1, Math.min(q.t - t[0], 600));
    return pts.map((p, i) => {
      const w = clamp(1 - (q.t - t[i]) / span, 0, 1);
      const a = (spinAngle(q.body, at) - spinAngle(q.body, q.t)) % (Math.PI * 2);
      return rotY(p, Math.atan2(Math.sin(a), Math.cos(a)) * w * w * (3 - 2 * w));
    });
  }

  private rebuild(): void {
    const s = this.sim;
    const flying = !s.ship.rest && !s.over && s.ship.parts.length > 0;
    const from = performance.now();
    const sight: Ahead = flying ? isBolt(s.ship) ? { patches: predict(s.state(), s.ship.body, s.time, s.nodes, 7), burn: null, after: -1, spot: null } : lookAhead(s) : { patches: [], burn: null, after: -1, spot: null };
    this.rebuilt = performance.now();
    this.cost = this.rebuilt - from;
    this.stale = false;
    this.patches = sight.patches;
    this.spot = sight.spot;
    const spot = this.spot;
    while (this.legs.length) this.legs.pop()!.line.dispose();
    let left = false;
    let ghosts = 0;
    for (const g of this.ghosts) g.visible = false;
    this.patches.forEach((p, i) => {
      if (i > 0 && this.patches[i - 1].body !== p.body) left = true;
      const ghost = left && p.body !== 'tessel';
      const base = p.body === 'tessel' ? v3() : bodyState(BODIES[p.body], ghost ? p.t0 : s.time).r;
      const color = ghost || (left && p.body === 'tessel') ? AWAY : p.node >= 0 ? PLANNED : CURRENT;
      const line = new PathLine(color, p.node >= 0 ? 2.4 : 2.8, p.node < 0 && !left, p.node >= 0 || left);
      const ends = spot && spot.leg === i ? spot : null;
      // Nothing is ahead of a ship that has landed: the line stops at the ground, and so do the places for a burn.
      const path = ends && ends.way.pts.length > 1 ? { pts: this.landed(ends, ghost ? p.t0 : s.time), t: ends.way.t } : samplePath(p.orbit, p.t0, Math.max(p.t1, p.t0 + 0.5), p.end === 'closed' ? 256 : 180);
      line.set(path.pts, p.node >= 0 || left);
      line.resize(this.size.w, this.size.h);
      this.group.add(line.group);
      this.legs.push({ patch: p, line, path, base, ghost });
      if (ghost && ghosts < this.ghosts.length) {
        const g = this.ghosts[ghosts++];
        g.visible = true;
        g.scale.setScalar(BODIES[p.body].radius);
        g.userData.at = base;
      }
    });
    // The burn belongs to the world where it happens, which may be one the ship has yet to reach.
    this.burnFrom = this.legs[sight.after] ?? null;
    this.burnLine.group.visible = !!sight.burn;
    if (sight.burn) this.burnLine.set(spot?.leg === -1 ? this.landed(spot, this.burnFrom?.ghost ? this.burnFrom.patch.t0 : s.time) : sight.burn.pts, true);
    const t = s.targetShip();
    this.mateOrbit = t && !t.rest ? new Orbit(BODIES[t.body].mu, t.pos, t.vel, s.time) : null;
    if (t && this.mateOrbit) {
      const P = this.mateOrbit.el.period;
      const stay = Number.isFinite(P) && this.mateOrbit.el.ra < BODIES[t.body].soi;
      this.mate.set(samplePath(this.mateOrbit, s.time, s.time + (stay ? P : 40_000), 220).pts);
      this.mate.resize(this.size.w, this.size.h);
    }
    this.dash();
  }
  private spot: Landing | null = null;
  /** the part of the path that the drawn burn follows from; null when it starts at the ship */
  private burnFrom: Leg | null = null;
  private rebuilt = 0;
  private cost = 0;
  /** what the logbook knows, for the marks of odd things */
  book: ReadonlySet<string> = new Set();
  odds: Odd[] = [];
  private mateOrbit: Orbit | null = null;
  /** Keep dashes the same size on screen whatever the zoom. */
  private dash(): void { for (const l of [this.burnLine, ...this.legs.map((q) => q.line)]) l.dash(this.distNow * 0.014); }

  frame(dt: number, w: number, hgt: number, time: number, shipPos: V3, budget: number, wind: number): void {
    const s = this.sim;
    if (w !== this.size.w || hgt !== this.size.h) {
      this.size = { w, h: hgt };
      for (const l of [...this.legs.map((q) => q.line), ...this.moonLines, this.mate, this.burnLine]) l.resize(w, hgt);
    }
    // Pulling a handle works like a spring: the further out, the faster the burn grows.
    if (this.pull && this.node) {
      const a = this.pull.along;
      const rate = Math.sign(a) * Math.abs(a) ** 1.7 * 0.075;
      if (Math.abs(a) > 2) this.edit((n) => { n[this.pull!.h.axis] += rate * this.pull!.h.sign * dt; });
    }
    // Predict again when something changed, and a few times a second while thrust or air is acting.
    this.clock += dt;
    const key = `${s.nodes.map((n) => [n.t, n.pro, n.nrm, n.rad, n.rem ? 1 : 0].join()).join('|')}/${s.ship.body}/${s.target}/${s.over}/${!!s.ship.rest}`;
    if (key !== this.key) { this.key = key; this.stale = true; }
    const every = s.rails && !s.nodes[0]?.rem ? 0.5 : 0.12;
    // While a handle is pulled it is worked out anew for each picture, or less often where that takes long.
    if ((this.stale && performance.now() - this.rebuilt > this.cost * 3) || this.clock - this.lastPredict > every) { this.lastPredict = this.clock; this.rebuild(); }

    // ---- camera
    if (s.ship.body !== this.at) this.moved();
    const ship = this.abs(s.ship.body, shipPos, time);
    const want = this.placeOf(this.focus, time, ship, dt);
    const look = `${this.focus}/${s.ship.body}`;
    // Glide to what is looked at next.
    const mid = bodyState(s.body, time).r;
    if (this.lastFocus && this.focusKey !== look) {
      const c = this.world.camera.position;
      const v = v3(c.x, c.y, c.z);
      this.stood = add(sub(this.origin, mid), v);
      this.aim = { u: norm(v), d: len(v) };
      this.trip = 1;
    }
    this.focusKey = look;
    this.lastFocus = want;
    this.trip = Math.max(0, this.trip - dt / 0.8);
    const gone = 1 - this.trip * this.trip * (3 - 2 * this.trip);
    this.origin = want;
    this.distNow *= Math.exp(Math.log(this.dist / this.distNow) * Math.min(1, dt * 7));
    const cam = this.world.camera;
    const ce = Math.cos(this.el);
    // Never inside a world: the view tips up over the horizon instead, and dragging goes on from there.
    const worlds = Object.values(BODIES).map((b) => ({ at: bodyState(b, time).r, keep: keepOut(b) }));
    for (const g of this.ghosts) if (g.visible) worlds.push({ at: g.userData.at as V3, keep: g.scale.x * 1.06 });
    const u = v3(Math.cos(this.az) * ce, Math.sin(this.el), -Math.sin(this.az) * ce);
    const eye = standClear(want, u, this.trip ? this.dist : this.distNow, worlds);
    if (eye.u !== u) { this.el = Math.asin(clamp(eye.u.y, -1, 1)); if (Math.abs(eye.u.y) < 0.999) this.az = Math.atan2(-eye.u.z, eye.u.x); }
    let from = scale(eye.u, eye.d);
    if (this.trip) {
      // The camera itself goes round the world to where it will stand. Meanwhile it turns no more than it has to.
      let p = add(mid, roundTrip(this.stood, sub(add(want, from), mid), gone));
      for (const b of worlds) { const o = sub(p, b.at); const L = len(o); if (L < b.keep) p = add(b.at, scale(o, b.keep / Math.max(1, L))); }
      this.distNow = this.aim.d ** (1 - gone) * eye.d ** gone;
      from = scale(norm(roundTrip(this.aim.u, eye.u, gone)), this.distNow);
      this.origin = sub(p, from);
    }
    cam.position.set(from.x, from.y, from.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    this.world.update(BODIES.tessel, this.origin, time, budget, wind, true);

    // ---- lines, all relative to the floating origin
    this.dash();
    for (const l of this.legs) {
      if (!l.ghost && l.patch.body !== 'tessel') l.base = bodyState(BODIES[l.patch.body], time).r;
      const o = sub(l.base, this.origin);
      l.line.group.position.set(o.x, o.y, o.z);
    }
    { const o = sub(this.burnFrom?.base ?? this.abs(s.ship.body, v3(), time), this.origin); this.burnLine.group.position.set(o.x, o.y, o.z); }
    for (const l of this.moonLines) l.group.position.set(-this.origin.x, -this.origin.y, -this.origin.z);
    const T = s.targetShip();
    this.mate.group.visible = !!T && !T.rest;
    if (T && !T.rest) { const o = sub(this.abs(T.body, v3(), time), this.origin); this.mate.group.position.set(o.x, o.y, o.z); }
    for (const g of this.ghosts) if (g.visible) { const o = sub(g.userData.at as V3, this.origin); g.position.set(o.x, o.y, o.z); }

    this.drawMarks(time, ship);
    this.drawGizmo();
    this.drawPanel();
  }
  private focusKey = '';

  private drawMarks(time: number, ship: V3): void {
    for (const m of this.marks.values()) m.used = false;
    // Labels keep clear of the handles.
    const g = this.gizmoAt;
    const rem = layout.now.rem;
    this.placed = g ? [-3, -2, -1, 0, 1, 2, 3].map((i) => ({ x: g.x - rem * 3, y: g.y + i * rem * 1.3, w: rem * 6 })) : [];
    const s = this.sim;
    for (const b of Object.values(BODIES)) {
      const c = bodyState(b, time).r;
      const cam = this.world.camera.position;
      const px = (b.radius / Math.max(1, gap(sub(c, this.origin), v3(cam.x, cam.y, cam.z)))) * this.size.h * 0.96;
      if (px < this.size.h * 0.3) this.mark(b.id, add(c, v3(0, b.radius * 1.02, 0)), b.name, `body${s.target === b.id ? ' target' : b.id === s.ship.body ? '' : ' far'}`, undefined, undefined, true);
    }
    for (const v of s.fleet) if (!isFlag(v)) this.mark(`mate${v.id}`, this.abs(v.body, v.pos, time), v.name, `mate${s.target === v.id ? ' target' : ''}`, undefined, () => this.setTarget(s.target === v.id ? null : v.id));
    if (!s.over) this.mark('ship', ship, '', 'ship', 'ship', () => this.setFocus('ship'), true);
    this.legs.forEach((l, i) => {
      const p = l.patch;
      const o = p.orbit;
      const b = BODIES[p.body];
      const plan = p.node >= 0 ? ' plan' : l.ghost || this.legs[i - 1]?.ghost ? ' away' : '';
      const lab = (id: string, at: number, txt: string, cls = ''): void => this.mark(`${id}${i}`, add(l.base, o.stateAt(at).r), txt, `apsis${plan}${cls}`);
      const ends = this.spot?.leg === i ? this.spot : null;
      const inside = (t: number): boolean => !Number.isNaN(t) && (t <= p.t1 || p.end === 'closed');
      if (p.end === 'encounter' && !ends) lab('enc', p.t1, `Meets ${BODIES[this.patches[i + 1]?.body ?? 'cinder'].name} in ${span(p.t1 - time)}`, ' event');
      const ta = o.nextAp(p.t0);
      if (inside(ta) && (!ends || ta < ends.t) && o.el.ra < b.soi) lab('ap', ta, `Ap ${dist(o.el.ra - b.radius)}`);
      const tp = o.nextPe(p.t0);
      if (inside(tp) && o.el.rp > b.radius) lab('pe', tp, `Pe ${dist(o.el.rp - b.radius)}`);
      if (p.end === 'escape' && !ends) lab('esc', p.t1, `Leaves ${b.name} in ${span(p.t1 - time)}`, ' event');
      if (p.end === 'impact' && !(this.spot && this.spot.leg === i)) lab('hit', p.t1, i === 0 && s.body.atmo && s.altitude < s.body.atmo.top ? 'Comes down here' : `Hits ${b.name} in ${span(p.t1 - time)}`, ' event');
      if (l.ghost) this.mark(`ghost${i}`, add(l.base, v3(0, -b.radius * 1.05, 0)), `${b.name} on arrival`, 'under');
    });
    const q = this.spot;
    const down = q && (q.leg < 0 ? this.burnFrom : this.legs[q.leg]);
    if (q && !s.over && (down || q.leg < 0)) {
      const { at, body, water } = q;
      const base = down ? down.base : bodyState(body, time).r;
      const on = (d: V3): V3 => add(base, toInertial(body, scale(d, body.radius), down?.ghost ? down.patch.t0 : time));
      const home = body.id === 'tessel';
      const gap = fromHangar(at);
      const lands = body.atmo ? (q.rough ? 'Lands near here' : 'Lands here') : `Hits ${body.name} in ${span(q.t - time)}`;
      const say = lands + (q.when === 'late' ? ' before the burn is done' : q.when === 'burn' ? ' after the burn' : '');
      const high = body.radius * 1.002 + Math.max(0, rawHeight(body, at));
      this.mark('spot', on(scale(at, high / body.radius)), `${say}${water ? ', in the sea' : ''}${home ? `, ${away(gap)}` : ''}`, 'spot');
      if (home && gap > 1000) this.mark('hangar', on(scale(SITE_DIR, 1.002)), 'Hangar', 'hangar');
    }
    const at = this.focus === 'next' ? this.nextLeg()?.patch.body ?? s.ship.body : s.ship.body;
    for (const o of this.odds) {
      if (o.body !== at || !(s.odd === o.key || this.book.has(o.key) || charted(this.book, o.body))) continue;
      const b = BODIES[o.body];
      const p = add(bodyState(b, time).r, toInertial(b, scale(o.dir, b.radius * 1.003), time));
      this.mark(o.key, p, `${this.book.has(o.key) ? o.name : 'Something odd'}`, `odd${s.odd === o.key ? ' target' : ''}`, undefined, () => {
        s.odd = s.odd === o.key ? null : o.key;
        this.say(s.odd ? `${s.body.id !== o.body ? `Once you are there, ` : ''}“Land here” will aim for it if the orbit passes close by` : 'No longer aiming for it');
      });
    }
    // Other planned burns; the selected one has handles instead.
    s.nodes.forEach((n, i) => {
      if (i === this.sel) return;
      const l = this.legs.find((q) => q.patch.end === 'maneuver' && Math.abs(q.patch.t1 - n.t) < 0.01);
      if (l) this.mark(`node${i}`, add(l.base, l.patch.orbit.stateAt(n.t).r), `Burn ${i + 1}`, 'node', 'maneuver', () => this.select(n));
    });
    this.closest = null;
    const mateShip = s.targetShip();
    if (mateShip && this.mateOrbit) {
      const o = this.mateOrbit;
      const all: { t: number; distance: number; leg: Leg }[] = [];
      for (const l of this.legs) if (l.patch.body === mateShip.body && !l.ghost) { const a = closestPass(l.patch, (t) => o.stateAt(t).r); if (a) all.push({ ...a, leg: l }); }
      const low = Math.min(...all.map((a) => a.distance));
      // Once the paths are matched the ships stay close, so the first good moment is the one to show.
      const best = all.find((a) => a.distance < low * 2 + 60);
      if (best) {
        this.closest = { t: best.t, distance: best.distance };
        const a = best.leg.patch.orbit.stateAt(best.t);
        this.closing = len(sub(a.v, o.stateAt(best.t).v));
        if (best.t > time + 5) {
          this.mark('cl-ship', add(best.leg.base, a.r), `Closest: ${dist(best.distance)}`, 'close');
          if (best.distance > 20_000) this.mark('cl-moon', add(best.leg.base, o.stateAt(best.t).r), `${mateShip.name} then`, 'close');
        }
      }
    }
    if (typeof s.target === 'string') {
      const T = BODIES[s.target];
      const met = this.legs.some((l) => l.patch.body === s.target);
      let best: { t: number; distance: number; leg: Leg } | null = null;
      // Judge the plan if there is one, otherwise the current path.
      const lastNode = Math.max(-1, ...this.legs.map((l) => l.patch.node));
      for (const l of this.legs) {
        if (l.patch.body !== T.parent || l.patch.node !== lastNode) continue;
        const a = closestApproach(l.patch, T);
        if (a && (!best || a.distance < best.distance)) best = { ...a, leg: l };
      }
      if (best && !met) {
        this.closest = { t: best.t, distance: best.distance };
        if (best.t > time + 5) this.mark('cl-ship', add(best.leg.base, best.leg.patch.orbit.stateAt(best.t).r), `Closest: ${dist(best.distance)}`, 'close');
        if (best.t > time + 5) this.mark('cl-moon', bodyState(T, best.t).r, `${T.name} then`, 'close');
      }
    }
    if (this.hover && this.mouse && ++this.hoverTick % 5 === 0) this.hover = this.pick(this.mouse.x, this.mouse.y, 16);
    if (this.hover && !this.pull && !this.sliding) {
      const p = this.project(this.hover.at);
      flag(this.hoverEl, 'hidden', !p);
      if (p) this.hoverEl.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      text(this.hoverTxt, `Plan a burn here, in ${span(this.hover.t - time)}`);
    } else flag(this.hoverEl, 'hidden', true);
    for (const [id, m] of this.marks) if (!m.used) { m.el.remove(); this.marks.delete(id); }
  }
  private hoverTick = 0;
  private closest: { t: number; distance: number } | null = null;
  private closing = 0;

  private gizmoAt: { x: number; y: number } | null = null;
  private drawGizmo(): void {
    const n = this.node;
    const p = this.patchBefore();
    const leg = p && this.legs.find((l) => l.patch === p);
    const show = !!n && !!p && !!leg && !n.rem;
    flag(this.gizmo, 'hidden', !show);
    this.gizmoAt = null;
    if (!show) return;
    const st = p.orbit.stateAt(n.t);
    const at = add(leg.base, st.r);
    const c = this.project(at);
    if (!c) { flag(this.gizmo, 'hidden', true); return; }
    this.gizmoAt = c;
    this.gizmo.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`;
    const ax = orbitAxes(st);
    const cam = this.world.camera.position;
    const far = gap(sub(at, this.origin), v3(cam.x, cam.y, cam.z));
    const unit = (far * Math.tan((this.world.camera.fov * DEG) / 2) * 2) / this.size.h;
    const lines: string[] = [];
    for (const hd of this.handles) {
      if (!this.fine && hd.axis !== 'pro') continue;
      const e = this.project(addS(at, ax[hd.axis], unit * 60 * hd.sign));
      let dx = e ? e.x - c.x : 0;
      let dy = e ? e.y - c.y : 0;
      const L = Math.hypot(dx, dy);
      // Keep a handle pointing at the camera from vanishing under the star.
      if (L < 1) { dx = hd.sign * 0.7; dy = -hd.sign * 0.7; } else { dx /= L; dy /= L; }
      const base = (40 + 42 * Math.min(1, L / 60)) * (layout.now.touch ? 1.25 : 1);
      const out = base + (this.pull?.h === hd ? clamp(this.pull.along, -34, 90) : 0);
      this.dirs.set(hd, { x: dx, y: dy, len: base });
      hd.el.style.transform = `translate(${(dx * out).toFixed(1)}px, ${(dy * out).toFixed(1)}px)`;
      const g = HANDLES[this.handles.indexOf(hd)].glyph;
      lines.push(`<line x1="${(dx * 14).toFixed(1)}" y1="${(dy * 14).toFixed(1)}" x2="${(dx * (out - 13)).toFixed(1)}" y2="${(dy * (out - 13)).toFixed(1)}" stroke="${TINT[g]}"/>`);
    }
    this.gizmoLines.innerHTML = lines.join('');
  }

  private syncFields(force = false): void {
    const n = this.node;
    if (!n) return;
    for (const a of ['pro', 'nrm', 'rad'] as Axis[]) {
      const f = this.fields[a];
      const v = n[a].toFixed(1).replace('-', '−');
      if ((force || document.activeElement !== f) && f.value !== v) f.value = v;
    }
  }

  private panelTick = 0;
  private gone = 0;
  private drawPanel(): void {
    if (this.panelTick++ % 4) return;
    const s = this.sim;
    this.drawChips();
    this.drawOffers();
    this.drawBurns();
    // A path being shaped can lose its far end for a moment, so do not look away at once.
    this.gone = this.exists(this.focus) || this.pull ? 0 : this.gone + 1;
    if (this.gone > 12) { this.gone = 0; this.setFocus('world'); }
    for (const [f, b] of this.focusBtns) { flag(b, 'on', f === this.focus); flag(b, 'hidden', f !== this.focus && !this.exists(f)); }
    for (const [t, b] of this.targetBtns) flag(b, 'on', (s.target ?? 'none') === t);
    this.sel = clamp(this.sel, -1, s.nodes.length - 1);
    const n = this.node;
    flag(this.nodeBox, 'hidden', !n);
    flag(this.emptyBox, 'hidden', !!n);
    flag(this.planBox, 'hidden', !n && !!s.ship.rest);
    flag(this.goingBox, 'hidden', (!!n && layout.now.touch) || (this.targetBtns.size < 2 && !s.target));
    text(this.nodeTitle, s.nodes.length > 1 ? `Burn ${this.sel + 1} of ${s.nodes.length}` : 'Maneuver');
    if (n) {
      this.syncFields();
      const dv = n.rem ? len(n.rem) : nodeSize(n);
      const bt = s.nodeBurnTime(n);
      const flown = this.flown();
      text(this.nodeSum, speed(dv));
      text(this.nodeInfo, flown && s.auto!.say ? s.auto!.say : !n.rem && dv < BARE ? 'Pull a yellow handle to speed up or slow down there' : `${Number.isNaN(bt) ? 'More than the ship has' : `Burn lasts ${span(bt)}`} · ${s.missed(n) ? `missed, ${span(s.time - n.t)} ago` : n.t > s.time ? `in ${span(n.t - s.time)}` : 'now'}`);
      text(this.flyBtn, flown ? 'Take over' : 'Fly it');
      // The autopilot and the warp always go for the first burn.
      for (const b of this.goRow.children) flag(b, 'hidden', b === this.flyBtn || (b as HTMLElement).dataset.act === 'warp-burn' ? this.sel > 0 || (!n.rem && dv < BARE) : flown);
    }
    const name = typeof s.target === 'number' ? s.targetShip()?.name : s.target && BODIES[s.target].name;
    text(this.destBtn, name ? `Destination: ${name}` : 'Choose a destination');
    flag(this.targetInfo, 'hidden', !s.target);
    if (!s.target) return;
    if (typeof s.target === 'number') {
      const t = s.targetShip();
      if (!t) this.setTarget(null);
      else if (t.rest) text(this.targetInfo, `${t.name} is on the ground at ${BODIES[t.body].name}.`);
      else if (t.body !== s.ship.body) text(this.targetInfo, `${t.name} is at ${BODIES[t.body].name}. Go there first.`);
      else if (this.closest && this.closest.t > s.time + 5) text(this.targetInfo, `Closest approach ${dist(this.closest.distance)} in ${span(this.closest.t - s.time)}, passing at ${speed(this.closing)}.`);
      else text(this.targetInfo, `${dist(gap(t.pos, s.ship.pos))} away.`);
    } else {
      const T = BODIES[s.target];
      const met = this.legs.find((l) => l.patch.body === s.target);
      const now = s.ship.body === s.target ? len(s.ship.pos) - T.radius : gap(this.abs(s.ship.body, s.ship.pos, s.time), bodyState(T, s.time).r) - T.radius;
      if (s.ship.body === s.target) text(this.targetInfo, `You are at ${T.name}, ${dist(now)} up.`);
      else if (met) {
        const o = met.patch.orbit.el;
        text(this.targetInfo, `Arrival in ${span(met.patch.t0 - s.time)}. ${o.rp < T.radius ? `The path hits ${T.name}.` : `Closest pass ${dist(o.rp - T.radius)} up.`}`);
      } else if (this.closest && this.closest.t > s.time + 5) text(this.targetInfo, `Closest approach ${dist(this.closest.distance)} in ${span(this.closest.t - s.time)}. ${T.name}’s pull reaches out to ${dist(T.soi)}.`);
      else text(this.targetInfo, `${dist(now)} away.`);
    }
  }
}
