/** The orbital map: the same worlds seen from far away, with paths, markers and burn handles drawn over them. */
import * as THREE from 'three';
import { BODIES, BODY_LIST, BodyId, MOONS, SITE_DIR, bodyState, toInertial } from '../core/bodies';
import { trips } from '../core/auto';
import { isBolt, isFlag } from '../core/crew';
import { away, fromHangar, landingSpot } from '../core/fall';
import { Odd, charted } from '../core/odd';
import { Orbit } from '../core/orbit';
import { Offer, offers } from '../core/planner';
import { Sim, Target } from '../core/sim';
import { ManeuverNode, Patch, closestApproach, closestPass, nodeSize, orbitAxes, predict } from '../core/trajectory';
import { V3, add, addS, clamp, dist as gap, len, scale, sub, v3 } from '../core/vec';
import { PathLine, Sampled, samplePath } from '../render/paths';
import type { WorldView } from '../render/world';
import { dist, flag, h, span, speed, text } from '../ui/dom';
import { TINT, icon } from '../ui/icons';
import { layout, phrase } from '../ui/layout';

type Axis = 'pro' | 'nrm' | 'rad';
type Focus = 'ship' | Target;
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
  focus: Focus = 'tessel';
  private slide: V3 = v3();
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

  /** index of the node being edited */
  sel = 0;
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
  private nodeTitle = h('b');
  private targetInfo = h('p', { class: 'dim' });
  private targetBtns = new Map<Target | 'none', HTMLButtonElement>();
  private focusRow = h('div', { class: 'chips' });
  private targetRow = h('div', { class: 'chips' });
  private shipsKey = '?';
  private offerRow = h('div', { class: 'chips offers' });
  private offerKey = '';
  /** path of the target ship */
  private mate = new PathLine(MATE, 1.8, false);
  private focusBtns = new Map<Focus, HTMLButtonElement>();
  private down: { x: number; y: number } | null = null;
  private mouse: { x: number; y: number } | null = null;
  private size = { w: 1, h: 1 };

  constructor(private world: WorldView, public sim: Sim, private say: (s: string) => void) {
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
      const b = h('button', { class: 'chip', onclick: () => { b.blur(); this.setTarget(id === 'none' ? null : id); } }, name);
      this.targetBtns.set(id, b);
      return b;
    };
    this.tgt = tgt;
    this.group.add(this.mate.group);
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
    this.emptyBox = h('div', null, this.offerRow, h('p', { class: 'dim' }, phrase('Click your path to plan a burn yourself, then pull the handles to shape the new orbit.')), h('div', { class: 'row' }, quick('ap', 'At apoapsis'), quick('pe', 'At periapsis')));
    this.nodeBox = h('div', { class: 'hidden' },
      line('pro', 'Prograde', 'prograde'), line('nrm', 'Normal', 'normal'), line('rad', 'Radial', 'radialOut'), steps,
      h('div', { class: 'steps' }, h('span', null, 'When'), shift(-60, '−1m'), shift(-5, '−5s'), shift(5, '+5s'), shift(60, '+1m'),
        h('button', { class: 'chip', title: 'One lap later', onclick: () => this.edit((n) => { const P = this.patchBefore()?.orbit.el.period ?? 0; if (Number.isFinite(P)) n.t += P; }) }, '+lap')),
      this.nodeInfo,
      h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => this.edit((n) => { n.pro = n.nrm = n.rad = 0; }) }, 'Zero'), h('button', { class: 'small', onclick: () => this.removeNode() }, 'Remove'), h('button', { class: 'small', onclick: () => { this.sim.nodes = []; this.sel = 0; this.stale = true; } }, 'Clear all')));
    this.panel.append(
      h('section', { class: 'panel' }, h('h4', null, 'View'), this.focusRow),
      h('section', { class: 'panel' }, h('h4', null, 'Target'), this.targetRow, this.targetInfo),
      h('section', { class: 'panel' }, h('h4', null, 'Maneuver ', this.nodeTitle), this.emptyBox, this.nodeBox));
  }

  private foc: (f: Focus, name: string) => HTMLButtonElement;
  private tgt: (id: Target | 'none', name: string) => HTMLButtonElement;
  /** Chips for every world and every parked ship. */
  private drawChips(): void {
    const s = this.sim;
    const ships = s.fleet.filter((v) => !isFlag(v));
    const key = ships.map((v) => `${v.id}${v.name}`).join();
    if (key === this.shipsKey) return;
    this.shipsKey = key;
    this.focusBtns.clear();
    this.targetBtns.clear();
    this.focusRow.replaceChildren(this.foc('ship', 'Ship'), ...BODY_LIST.map((b) => this.foc(b.id, b.name)), ...ships.map((v) => this.foc(v.id, v.name)));
    this.targetRow.replaceChildren(this.tgt('none', 'None'), ...MOONS.map((b) => this.tgt(b.id, b.name)), ...ships.map((v) => this.tgt(v.id, v.name)));
  }
  /** One-tap plans that fit the moment. */
  private drawOffers(): void {
    const s = this.sim;
    const list = offers(s);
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
      this.sel = 0;
      this.stale = true;
      this.say(r.say);
    }, 60);
  }
  /** The player moved to another ship. */
  follow(): void {
    this.sel = 0;
    this.focus = this.focus === 'ship' ? 'ship' : this.sim.ship.body;
    this.stale = true;
    this.lastFocus = null;
  }
  private bodyOf(f: Focus): BodyId | null { return typeof f === 'string' && f !== 'ship' ? f : null; }
  private placeOf(f: Focus, time: number, ship: V3): V3 {
    if (f === 'ship') return ship;
    if (typeof f === 'string') return bodyState(BODIES[f], time).r;
    const v = this.sim.fleet.find((x) => x.id === f);
    return v ? this.abs(v.body, v.pos, time) : ship;
  }

  // ---- opening and closing

  open(): void {
    this.world.scene.add(this.group);
    this.stale = true;
    this.lastFocus = null;
    if (this.sim.ship.body !== 'tessel' && this.focus === 'tessel') this.focus = this.sim.ship.body;
    const el = this.sim.orbit().el;
    const R = BODIES[this.bodyOf(this.focus) ?? this.sim.ship.body].radius;
    const big = Number.isFinite(el.ra) ? el.ra : R * 8;
    this.dist = this.distNow = clamp(big * 3.7 * this.back, R * 4.2, 9e7);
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
  close(): void {
    this.group.removeFromParent();
    flag(this.layer, 'hidden', true);
    flag(this.panel, 'hidden', true);
    this.pull = null;
    this.sliding = false;
  }
  dispose(): void {
    this.close();
    for (const l of this.legs) l.line.dispose();
    for (const l of this.moonLines) l.dispose();
    this.mate.dispose();
    this.layer.remove();
    this.panel.remove();
  }

  /** how much further back the camera has to be when controls cover part of a small screen */
  back = 1;

  // ---- commands

  setFocus(f: Focus): void {
    this.focus = f;
    const id = this.bodyOf(f);
    const b = id && BODIES[id];
    this.dist = b ? clamp(this.dist, b.radius * 3, b.parent ? b.soi * 3 : 9e7) : clamp(this.dist, 2e5, 9e7);
    if (b?.parent && this.dist > b.soi) this.dist = b.radius * 7;
  }
  setTarget(id: Target | null): void {
    this.sim.target = id;
    if (typeof id !== 'number' && this.sim.speedFrame === 'target') this.sim.speedFrame = 'auto';
    if (this.sim.auto && this.sim.auto.mode !== 'node' && !trips(this.sim.auto.mode)) this.sim.stopAuto();
    this.stale = true;
  }
  zoom(f: number): void {
    const id = this.bodyOf(this.focus);
    const min = id ? BODIES[id].radius * 1.25 : 6e4;
    this.dist = clamp(this.dist * f, min, 2.4e8);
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
    this.sel = Math.max(0, Math.min(this.sel, this.sim.nodes.length - 1));
    this.stale = true;
  }
  private addAt(at: 'ap' | 'pe'): void {
    const s = this.sim;
    if (s.ship.rest) { this.say('Launch first, then plan burns'); return; }
    const o = s.orbit();
    if (at === 'ap' && o.el.e >= 1) { this.say('This path escapes, so it has no apoapsis'); return; }
    const t = at === 'ap' ? o.nextAp(s.time) : o.nextPe(s.time);
    if (at === 'pe' && o.el.rp < s.body.radius) { this.say('The periapsis is underground'); return; }
    if (!Number.isFinite(t) || t < s.time) { this.say('That point is already behind you'); return; }
    this.addNode(t);
  }
  private addNode(t: number): void {
    if (this.sim.ship.rest) { this.say('Launch first, then plan burns'); return; }
    if (this.sim.over) return;
    if (this.sim.nodes.length >= MAX_NODES) { this.say(`Up to ${MAX_NODES} burns can be planned at once`); return; }
    const n: ManeuverNode = { t, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 };
    this.sim.nodes.push(n);
    this.sort(n);
    this.stale = true;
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
      if (hit) { this.addNode(hit.t); this.hover = null; }
    }
    return true;
  }

  /** Nearest point of the predicted path to a screen position. */
  private pick(x: number, y: number, reach: number, only?: Patch): { t: number; at: V3; el: HTMLElement; txt: HTMLElement } | null {
    if (this.sim.ship.rest || this.sim.over) return null;
    let best = reach;
    let out: { t: number; at: V3 } | null = null;
    for (const l of this.legs) {
      if (only && l.patch !== only) continue;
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
          if (d < best && at > this.sim.time + 1) { best = d; out = { t: at, at: add(l.base, l.patch.orbit.stateAt(at).r) }; }
        }
        ps = s;
      }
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

  private rebuild(): void {
    const s = this.sim;
    const flying = !s.ship.rest && !s.over && s.ship.parts.length > 0;
    this.patches = flying ? predict(s.state(), s.ship.body, s.time, s.nodes, 7) : [];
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
      const path = samplePath(p.orbit, p.t0, Math.max(p.t1, p.t0 + 0.5), p.end === 'closed' ? 256 : 180);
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
    const t = s.targetShip();
    this.mateOrbit = t && !t.rest ? new Orbit(BODIES[t.body].mu, t.pos, t.vel, s.time) : null;
    if (t && this.mateOrbit) {
      const P = this.mateOrbit.el.period;
      const stay = Number.isFinite(P) && this.mateOrbit.el.ra < BODIES[t.body].soi;
      this.mate.set(samplePath(this.mateOrbit, s.time, s.time + (stay ? P : 40_000), 220).pts);
      this.mate.resize(this.size.w, this.size.h);
    }
    // The fall through air costs more to work out than the path, so while a handle is pulled it follows a little behind.
    const now = performance.now();
    if (now - this.spotAt > 200 || !this.patches.length) { this.spotAt = now; this.spot = isBolt(s.ship) ? null : landingSpot(s.ship, this.patches); this.stale = false; }
    this.dash();
  }
  private spot: ReturnType<typeof landingSpot> = null;
  private spotAt = 0;
  /** what the logbook knows, for the marks of odd things */
  book: ReadonlySet<string> = new Set();
  odds: Odd[] = [];
  private mateOrbit: Orbit | null = null;
  /** Keep dashes the same size on screen whatever the zoom. */
  private dash(): void { for (const l of this.legs) l.line.dash(this.distNow * 0.014); }

  frame(dt: number, w: number, hgt: number, time: number, shipPos: V3, budget: number, wind: number): void {
    const s = this.sim;
    if (w !== this.size.w || hgt !== this.size.h) {
      this.size = { w, h: hgt };
      for (const l of [...this.legs.map((q) => q.line), ...this.moonLines, this.mate]) l.resize(w, hgt);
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
    if (this.stale || this.clock - this.lastPredict > every) { this.lastPredict = this.clock; this.rebuild(); }

    // ---- camera
    const ship = this.abs(s.ship.body, shipPos, time);
    const want = this.placeOf(this.focus, time, ship);
    if (this.lastFocus && this.focusKey !== this.focus) this.slide = add(this.slide, sub(this.lastFocus, want));
    this.focusKey = this.focus;
    this.lastFocus = want;
    this.slide = scale(this.slide, Math.exp(-dt * 6));
    if (len(this.slide) < this.distNow * 1e-4) this.slide = v3();
    this.origin = add(want, this.slide);
    this.distNow *= Math.exp(Math.log(this.dist / this.distNow) * Math.min(1, dt * 7));
    const cam = this.world.camera;
    const ce = Math.cos(this.el);
    cam.position.set(Math.cos(this.az) * ce * this.distNow, Math.sin(this.el) * this.distNow, -Math.sin(this.az) * ce * this.distNow);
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
    for (const l of this.moonLines) l.group.position.set(-this.origin.x, -this.origin.y, -this.origin.z);
    const T = s.targetShip();
    this.mate.group.visible = !!T && !T.rest;
    if (T && !T.rest) { const o = sub(this.abs(T.body, v3(), time), this.origin); this.mate.group.position.set(o.x, o.y, o.z); }
    for (const g of this.ghosts) if (g.visible) { const o = sub(g.userData.at as V3, this.origin); g.position.set(o.x, o.y, o.z); }

    this.drawMarks(time, ship);
    this.drawGizmo();
    this.drawPanel();
  }
  private focusKey: Focus | null = null;

  private drawMarks(time: number, ship: V3): void {
    for (const m of this.marks.values()) m.used = false;
    this.placed = [];
    const s = this.sim;
    const f = (id: Focus) => (): void => this.setFocus(id);
    for (const b of Object.values(BODIES)) {
      const c = bodyState(b, time).r;
      const cam = this.world.camera.position;
      const px = (b.radius / Math.max(1, gap(sub(c, this.origin), v3(cam.x, cam.y, cam.z)))) * this.size.h * 0.96;
      if (px < this.size.h * 0.3) this.mark(b.id, add(c, v3(0, b.radius * 1.02, 0)), b.name, `body${s.target === b.id ? ' target' : ''}`, undefined, f(b.id), true);
    }
    for (const v of s.fleet) if (!isFlag(v)) this.mark(`mate${v.id}`, this.abs(v.body, v.pos, time), v.name, `mate${s.target === v.id ? ' target' : ''}`, undefined, () => this.setTarget(s.target === v.id ? null : v.id));
    if (!s.over) this.mark('ship', ship, '', 'ship', 'ship', f('ship'), true);
    this.legs.forEach((l, i) => {
      const p = l.patch;
      const o = p.orbit;
      const b = BODIES[p.body];
      const plan = p.node >= 0 ? ' plan' : l.ghost || this.legs[i - 1]?.ghost ? ' away' : '';
      const lab = (id: string, at: number, txt: string, cls = ''): void => this.mark(`${id}${i}`, add(l.base, o.stateAt(at).r), txt, `apsis${plan}${cls}`);
      const inside = (t: number): boolean => !Number.isNaN(t) && (t <= p.t1 || p.end === 'closed');
      if (p.end === 'encounter') lab('enc', p.t1, `Meets ${BODIES[this.patches[i + 1]?.body ?? 'cinder'].name} in ${span(p.t1 - time)}`, ' event');
      const ta = o.nextAp(p.t0);
      if (inside(ta) && o.el.ra < b.soi) lab('ap', ta, `Ap ${dist(o.el.ra - b.radius)}`);
      const tp = o.nextPe(p.t0);
      if (inside(tp) && o.el.rp > b.radius) lab('pe', tp, `Pe ${dist(o.el.rp - b.radius)}`);
      if (p.end === 'escape') lab('esc', p.t1, `Leaves ${b.name} in ${span(p.t1 - time)}`, ' event');
      if (p.end === 'impact' && !(this.spot && this.spot.leg === i)) lab('hit', p.t1, i === 0 && s.body.atmo && s.altitude < s.body.atmo.top ? 'Comes down here' : `Hits ${b.name} in ${span(p.t1 - time)}`, ' event');
      if (l.ghost) this.mark(`ghost${i}`, add(l.base, v3(0, -b.radius * 1.05, 0)), `${b.name} on arrival`, 'under');
    });
    if (this.spot && !s.over && this.legs[this.spot.leg]) {
      const { at, body, water } = this.spot;
      const l = this.legs[this.spot.leg];
      const on = (d: V3): V3 => add(l.base, toInertial(body, scale(d, body.radius * 1.002), l.ghost ? l.patch.t0 : time));
      const home = body.id === 'tessel';
      const gap = fromHangar(at);
      this.mark('spot', on(at), `Lands here${water ? ', in the sea' : ''}${home ? `, ${away(gap)}` : ''}`, 'spot');
      if (home && gap > 1000) this.mark('hangar', on(SITE_DIR), 'Hangar', 'hangar');
    }
    const at = this.bodyOf(this.focus) ?? s.ship.body;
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
      if (l) this.mark(`node${i}`, add(l.base, l.patch.orbit.stateAt(n.t).r), `Burn ${i + 1}`, 'node', 'maneuver', () => { this.sel = i; });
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
        this.mark('cl-ship', add(best.leg.base, best.leg.patch.orbit.stateAt(best.t).r), `Closest: ${dist(best.distance)}`, 'close');
        this.mark('cl-moon', bodyState(T, best.t).r, `${T.name} then`, 'close');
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

  private drawGizmo(): void {
    const n = this.node;
    const p = this.patchBefore();
    const leg = p && this.legs.find((l) => l.patch === p);
    const show = !!n && !!p && !!leg && !n.rem;
    flag(this.gizmo, 'hidden', !show);
    if (!show) return;
    const st = p.orbit.stateAt(n.t);
    const at = add(leg.base, st.r);
    const c = this.project(at);
    if (!c) { flag(this.gizmo, 'hidden', true); return; }
    this.gizmo.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`;
    const ax = orbitAxes(st);
    const cam = this.world.camera.position;
    const far = gap(sub(at, this.origin), v3(cam.x, cam.y, cam.z));
    const unit = (far * Math.tan((this.world.camera.fov * DEG) / 2) * 2) / this.size.h;
    const lines: string[] = [];
    for (const hd of this.handles) {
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
  private drawPanel(): void {
    if (++this.panelTick % 4) return;
    const s = this.sim;
    this.drawChips();
    if (!s.nodes.length) this.drawOffers();
    if (typeof this.focus === 'number' && !s.fleet.some((v) => v.id === this.focus)) this.setFocus('ship');
    for (const [f, b] of this.focusBtns) flag(b, 'on', f === this.focus);
    for (const [t, b] of this.targetBtns) flag(b, 'on', (s.target ?? 'none') === t);
    this.sel = clamp(this.sel, 0, Math.max(0, s.nodes.length - 1));
    const n = this.node;
    flag(this.nodeBox, 'hidden', !n);
    flag(this.emptyBox, 'hidden', !!n);
    text(this.nodeTitle, s.nodes.length > 1 ? `${this.sel + 1} of ${s.nodes.length}` : '');
    if (n) {
      this.syncFields();
      const bt = s.nodeBurnTime(n);
      text(this.nodeInfo, `${speed(n.rem ? len(n.rem) : nodeSize(n))} · ${Number.isNaN(bt) ? 'more than the ship has' : `burn lasts ${span(bt)}`} · in ${span(n.t - s.time)}`);
    }
    if (!s.target) text(this.targetInfo, s.fleet.some((v) => !isFlag(v)) ? 'Pick a moon or a ship to see how close you will pass.' : 'Pick a moon to see how close you will pass.');
    else if (typeof s.target === 'number') {
      const t = s.targetShip();
      if (!t) this.setTarget(null);
      else if (t.rest) text(this.targetInfo, `${t.name} is on the ground at ${BODIES[t.body].name}.`);
      else if (t.body !== s.ship.body) text(this.targetInfo, `${t.name} is at ${BODIES[t.body].name}. Go there first.`);
      else if (this.closest) text(this.targetInfo, `Closest approach ${dist(this.closest.distance)} in ${span(this.closest.t - s.time)}, passing at ${speed(this.closing)}.`);
      else text(this.targetInfo, `${dist(gap(t.pos, s.ship.pos))} away.`);
    } else {
      const T = BODIES[s.target];
      const met = this.legs.find((l) => l.patch.body === s.target);
      const now = s.ship.body === s.target ? len(s.ship.pos) - T.radius : gap(this.abs(s.ship.body, s.ship.pos, s.time), bodyState(T, s.time).r) - T.radius;
      if (s.ship.body === s.target) text(this.targetInfo, `You are at ${T.name}, ${dist(now)} up.`);
      else if (met) {
        const o = met.patch.orbit.el;
        text(this.targetInfo, `Arrival in ${span(met.patch.t0 - s.time)}. ${o.rp < T.radius ? `The path hits ${T.name}.` : `Closest pass ${dist(o.rp - T.radius)} up.`}`);
      } else if (this.closest) text(this.targetInfo, `Closest approach ${dist(this.closest.distance)} in ${span(this.closest.t - s.time)}. ${T.name}’s pull reaches out to ${dist(T.soi)}.`);
      else text(this.targetInfo, `${dist(now)} away.`);
    }
  }
}
