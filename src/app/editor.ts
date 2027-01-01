/** The hangar: pick parts, snap them together, order the stages and send the result to the pad. */
import * as THREE from 'three';
import { airPressure, BODIES, BodyId } from '../core/bodies';
import {
  Design, DesignPart, Fragment, Mount, attach, autoStage, byId, canSide, checkDesign, cloneDesign, def, designCost, detach, emptyDesign,
  freeNodes, moveToStage, nodeY, painted, parseDesign, placeRoot, placements, shiftStage, siblings, singlePart, subtree,
} from '../core/design';
import { COATS, coatOf } from '../core/coats';
import { LONGEST, MOST_PIECES, Piece, freshName, pieceDesign, pieceName, readPieces } from '../core/pieces';
import { MOST_PARTS } from '../core/share';
import { CATEGORIES, Category, PART, PARTS, PartDef } from '../core/parts';
import { liteParts, stageParts, launchStats, stageStats } from '../core/staging';
import { clamp } from '../core/vec';
import { Hangar } from '../render/hangar';
import { C } from '../render/build';
import { designPicture, partIcons } from '../render/icons3d';
import { HULL, partObject } from '../render/vesselview';
import { showDesigns } from '../ui/designlist';
import { showReach } from '../ui/reachcard';
import { goodFor } from '../core/reach';
import { flag, h, mass, money, span, speed, text } from '../ui/dom';
import { icon } from '../ui/icons';
import { Edges, fovFor, layout, plus, standBack } from '../ui/layout';
import { Advice, HangarState, hangarAdvice } from '../core/lesson';
import type { App, Screen } from './app';
import { store } from './store';

const SYMS = [1, 2, 3, 4, 6];
const STEP = Math.PI / 12;
type Env = 'launch' | 'vac' | 'cinder' | 'wisp' | 'crumb' | 'fen' | 'marl';
const ENVS: { id: Env; name: string; body: BodyId; tip: string }[] = [
  { id: 'launch', name: 'Launch', body: 'tessel', tip: 'First stage at sea level, the rest in vacuum' }, { id: 'vac', name: 'Vacuum', body: 'tessel', tip: 'Every stage in vacuum, against Tessel’s gravity' },
  { id: 'cinder', name: 'Cinder', body: 'cinder', tip: 'Every stage in vacuum, against Cinder’s gravity' }, { id: 'wisp', name: 'Wisp', body: 'wisp', tip: 'Every stage in vacuum, against Wisp’s gravity' },
  { id: 'crumb', name: 'Crumb', body: 'crumb', tip: 'Every stage in vacuum, against Crumb’s gravity' }, { id: 'fen', name: 'Fen', body: 'fen', tip: 'Every stage at the bottom of Fen’s thick air, against its gravity' },
  { id: 'marl', name: 'Marl', body: 'marl', tip: 'Every stage at the bottom of Marl’s thin air, against its gravity' },
];

let hangar: Hangar | null = null;

/** What the player may use. Sandbox allows everything. */
export interface Rules {
  unlocked(id: string): boolean;
  /** why a part is locked */
  lockNote(id: string): string;
  /** null when money does not matter */
  funds(): number | null;
}

export interface EditorHooks {
  /** storage key for the rocket on the bench */
  bench: string;
  rules: Rules;
  launch(d: Design): void;
  menu(): void;
  help(): void;
  /** extra buttons for the top bar, such as the mission board */
  extras?: HTMLElement[];
}

export class Editor implements Screen {
  readonly root: HTMLElement;
  design: Design;
  held: Fragment | null = null;
  /** has the player moved the camera yet? */
  looked = false;
  private yaw = 0;
  private sym = 1;
  private snap = true;
  private env: Env = 'launch';
  private cat: Category | 'pieces' = 'command';
  private history: string[] = [];
  private at = -1;
  private room: Hangar;
  private meshes = new Map<number, THREE.Group>();
  private ghosts: THREE.Group[] = [];
  private dots: THREE.Mesh[] = [];
  private mount: Mount | null = null;
  private mouse = { x: 0, y: 0, over: false };
  private press: { x: number; y: number; moved: boolean; button: number } | null = null;
  private hover = 0;
  private lit = new Set<number>();
  private az = -0.95;
  private el = 0.12;
  private dist = 26;
  private distNow = 26;
  private lens = 1;
  private lensNow = 1;
  private look = 5;
  private lookNow = 5;
  private pan = 0;
  private lift = 0;
  private liftNow = 0;
  private clock = 0;
  private ray = new THREE.Raycaster();
  private hot: THREE.MeshStandardMaterial;
  private good: THREE.MeshStandardMaterial;
  private free: THREE.MeshStandardMaterial;

  private name = h('input', { type: 'text', class: 'rocket-name', maxlength: '40', 'aria-label': 'Rocket name', spellcheck: 'false' });
  private list = h('div', { class: 'part-list' });
  private tabs = new Map<Category | 'pieces', HTMLButtonElement>();
  private info = h('div', { class: 'part-info hidden' });
  private stagesEl = h('div', { class: 'stages' });
  private totals = h('div', { class: 'totals' });
  private trips = h('button', { class: 'reach-line hidden', title: 'Where can it go?', onclick: () => { this.trips.blur(); showReach(this.app, this.dv); } });
  private dv = 0;
  private issues = h('div', { class: 'issues' });
  private symBtns = new Map<number, HTMLButtonElement>();
  private envBtns = new Map<Env, HTMLButtonElement>();
  private snapBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private autoBtn: HTMLButtonElement;
  private launchBtn: HTMLButtonElement;
  private tip = h('div', { class: 'cursor-tip hidden' });
  private hint = h('div', { class: 'hint' });
  private carry: { ids: number[]; el: HTMLElement; x: number; y: number; moved: boolean } | null = null;
  private icons: Map<string, HTMLCanvasElement>;
  /** the last press came from a finger, which hides whatever is under it */
  private finger = false;
  /** a part being pulled out of the list: not yet known to be a drag rather than a scroll */
  private pull: { take: () => void; pid: number; x: number; y: number; out: boolean } | null = null;
  /** put another of the same down each time */
  private again = false;
  private side: HTMLElement;
  private sum = h('button', { class: 'sum', title: 'Show or hide the stages', onclick: () => this.openStages(!this.side.classList.contains('open')) });
  private hand: HTMLElement;
  private placeBtn: HTMLButtonElement;
  private againBtn: HTMLButtonElement;
  private keepBtn: HTMLButtonElement;
  private advice = '';
  private potName = h('b');
  /** the paint on the brush, or null while building */
  private coat: number | null = null;
  private pots: HTMLButtonElement[] = [];
  private paintBox: HTMLElement;
  private paintBtn: HTMLButtonElement;

  constructor(private app: App, private hooks: EditorHooks, start?: Design | null) {
    this.room = hangar ??= new Hangar();
    this.icons = partIcons(app.renderer);
    this.hot = HULL.clone();
    this.hot.emissive.set(0x5a2a10);
    this.good = HULL.clone();
    this.good.emissive.set(0x0f4a44);
    this.good.transparent = true;
    this.good.opacity = 0.86;
    this.free = HULL.clone();
    this.free.transparent = true;
    this.free.opacity = 0.62;
    this.design = start ? cloneDesign(start) : parseDesign(store.get(hooks.bench)) ?? emptyDesign();

    const tool = (name: string, tip: string, fn: () => void): HTMLButtonElement =>
      h('button', { class: 'tool', title: tip, 'aria-label': tip, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); fn(); } }, icon(name, 20) as unknown as Node);
    const word = (name: string, tip: string, fn: () => void): HTMLButtonElement =>
      h('button', { class: 'tool word', title: tip, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); fn(); } }, name);
    this.undoBtn = tool('undo', 'Undo (Ctrl+Z)', () => this.undo());
    this.redoBtn = tool('redo', 'Redo (Ctrl+Y)', () => this.redo());
    this.name.addEventListener('change', () => { const name = this.name.value.trim().slice(0, 40) || 'Untitled Rocket'; this.putBack(); this.design.name = this.name.value = name; this.commit(); });
    this.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.name.blur(); });
    const bar = h('div', { class: 'hangar-bar paper' }, tool('pause', 'Menu (Esc)', hooks.menu), this.name,
      word('New', 'Start with an empty hangar', () => this.blank()), word('Open', 'Open a saved rocket or a ready-made one', () => this.openList()),
      word('Save', 'Save this rocket', () => this.save()), this.paintBtn = word('Paint', 'Paint the rocket (P)', () => this.brush(this.coat === null)), this.undoBtn, this.redoBtn, ...(hooks.extras ?? []), tool('help', 'Controls (H)', hooks.help));

    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    for (const c of [...CATEGORIES, { id: 'pieces' as const, name: 'Pieces' }]) {
      const b = h('button', { role: 'tab', 'data-tab': c.id, onclick: () => { this.cat = c.id; this.drawParts(); b.blur(); } }, c.name);
      this.tabs.set(c.id, b);
      tabs.append(b);
    }
    const left = h('aside', { class: 'paper parts' }, tabs, this.list);
    left.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && this.held && this.press === null && this.fromList && performance.now() - this.fromList > 350) this.drop(); });

    const envs = h('div', { class: 'chips' });
    for (const e of ENVS) {
      const b = h('button', { class: 'pchip', title: e.tip, onclick: () => { this.env = e.id; b.blur(); this.drawStages(); } }, e.name);
      this.envBtns.set(e.id, b);
      envs.append(b);
    }
    this.autoBtn = h('button', { class: 'pchip', title: 'Let the hangar work out the order', onclick: () => { this.putBack(); this.design.custom = false; autoStage(this.design); this.commit(); } }, 'Auto order');
    this.launchBtn = h('button', { class: 'launch', onclick: () => this.launch() }, 'Launch');
    const right = this.side = h('aside', { class: `paper staging${layout.now.roomy ? ' open' : ''}` },
      h('div', { class: 'staging-head' }, h('h3', null, 'Stages'), this.autoBtn), envs,
      this.stagesEl, this.totals, this.trips, this.issues, this.sum, this.launchBtn);
    // What the keyboard and the right button do elsewhere.
    const act = (label: string, name: string, ic: string, fn: () => void): HTMLButtonElement => h('button', { class: 'act', 'aria-label': name, onclick: fn }, icon(ic, 20) as unknown as Node, h('span', null, label));
    this.hand = h('div', { class: 'paper hand hidden' },
      this.placeBtn = act('Place', 'Put the part down here', 'check', () => this.put()),
      act('Turn', 'Turn the part', 'redo', () => { this.yaw -= STEP; }),
      this.againBtn = act('Repeat', 'Keep another in hand after placing', 'plus', () => { this.again = !this.again; flag(this.againBtn, 'on', this.again); }),
      this.keepBtn = act('Keep', 'Keep a copy under Pieces, for other rockets', 'save', () => this.keep()),
      act('Bin', 'Throw the part away', 'trash', () => this.drop()), act('Cancel', 'Put it back where it was', 'close', () => this.restore(this.at)));

    const syms = h('div', { class: 'paper symbar' }, h('span', null, 'Symmetry'));
    for (const n of SYMS) {
      const b = h('button', { class: 'pchip', 'data-sym': String(n), title: `Side parts come in ${n === 1 ? 'ones' : `sets of ${n}`} (C)`, onclick: () => { this.setSym(n); b.blur(); } }, `${n}×`);
      this.symBtns.set(n, b);
      syms.append(b);
    }
    this.snapBtn = h('button', { class: 'pchip', title: 'Snap side parts to 15° steps', onclick: () => { this.snap = !this.snap; flag(this.snapBtn, 'on', this.snap); this.snapBtn.blur(); } }, 'Angle snap');
    syms.append(this.snapBtn);
    const css = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
    this.pots = COATS.map((c, i) => h('button', { class: 'pot', title: c.name, 'aria-label': `${c.name} paint`, onclick: () => { this.coat = i; this.showPots(); } },
      ...([['cream', C.cream], ['orange', C.orange], ['teal', C.teal]] as const).map(([k, n]) => h('i', { style: `background:${css(c.swap[k] ?? n)}` }))));
    this.paintBox = h('div', { class: 'paper paintbox hidden' }, h('div', { class: 'pots' }, ...this.pots),
      h('div', { class: 'pot-row' }, this.potName, h('button', { class: 'pchip', onclick: () => this.paintAll() }, 'Whole rocket'), h('button', { class: 'pchip on', onclick: () => this.brush(false) }, 'Done')));
    this.root = h('div', { class: 'hangar-ui' }, bar, left, right, syms, this.paintBox, this.hand, this.info, this.hint, this.tip);
    app.ui.append(this.root);
    app.audio.setMood('hangar');
    window.addEventListener('pointermove', this.chipMove);
    window.addEventListener('pointerup', this.chipUp);
    window.addEventListener('pointercancel', this.chipUp);
    window.addEventListener('pointerup', this.pullUp);
    window.addEventListener('pointercancel', this.pullUp);
    window.addEventListener('pointermove', this.follow);

    this.setSym(1);
    flag(this.snapBtn, 'on', true);
    this.drawParts();
    this.commit();
    this.frameRocket();
    this.liftNow = this.lift;
    this.lookNow = this.look;
    this.distNow = this.dist;
  }

  // ---- history and storage

  private commit(): void {
    this.history = this.history.slice(0, this.at + 1);
    const s = JSON.stringify(this.design);
    if (this.history[this.at] !== s) { this.history.push(s); if (this.history.length > 200) this.history.shift(); this.at = this.history.length - 1; }
    store.set(this.hooks.bench, this.design);
    this.refresh();
  }
  private restore(i: number): void {
    this.at = clamp(i, 0, this.history.length - 1);
    this.design = JSON.parse(this.history[this.at]) as Design;
    this.held = null;
    store.set(this.hooks.bench, this.design);
    this.refresh();
    // Undoing New or Open can bring back a rocket of quite another size.
    if (Math.abs(this.span()[1] - this.span()[0] - this.framed) > 0.01) this.frameRocket(true);
  }
  openStages(on: boolean): void { flag(this.side, 'open', on); if (on) this.stagesEl.scrollTop = this.stagesEl.scrollHeight; }
  /** The tutorial's next step, with the panel it talks about open. */
  guide(s: HangarState): Advice {
    const a = hangarAdvice(s);
    if (a.id !== this.advice) {
      this.advice = a.id;
      if (layout.now.touch && !layout.now.roomy) this.openStages(a.id === 'stages');
    }
    return a;
  }
  /** the window when `mouse` was last worked out */
  private shape = { w: layout.now.w, h: layout.now.h };
  reshape(): void {
    const L = layout.now;
    // A part left floating keeps its place on the new screen, clear of the panels.
    if (this.held && this.finger) {
      const f = this.covered();
      this.mouse.x = clamp((this.mouse.x * L.w) / this.shape.w, f.left + 24, L.w - f.right - 24);
      this.mouse.y = clamp((this.mouse.y * L.h) / this.shape.h, f.top + 24, L.h - f.bottom - 24);
    }
    this.shape = { w: L.w, h: L.h };
    if (L.touch && !L.roomy) this.openStages(false);
    this.drawHint();
    this.frameRocket();
  }
  undo(): void { if (this.held) this.restore(this.at); else if (this.at > 0) this.restore(this.at - 1); }
  redo(): void { if (!this.held && this.at < this.history.length - 1) this.restore(this.at + 1); }

  /** Changes to the rest of the rocket would be written down without a part that is in hand, so that goes back first. New parts are not on it yet and can stay in hand. */
  private putBack(): void {
    if (this.held && (JSON.parse(this.history[this.at]) as Design).parts.length !== this.design.parts.length) this.restore(this.at);
  }
  /** Where stage `i` of the list on screen ended up after `putBack`. */
  private stageNow(first: number | undefined, i: number): number {
    const at = first === undefined ? -1 : this.design.stages.findIndex((s) => s.includes(first));
    return at < 0 ? Math.min(i, this.design.stages.length) : at;
  }

  private blank(): void {
    this.design = emptyDesign();
    this.loadedAs = '';
    this.held = null;
    this.commit();
    this.frameRocket();
  }

  private saved(): Record<string, unknown> { const r = store.get<Record<string, unknown>>('designs'); return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; }
  private loadedAs = '';
  private save(): void {
    if (!this.design.parts.length && !(this.held && (JSON.parse(this.history[this.at]) as Design).parts.length)) { this.app.toasts.say('Nothing to save yet'); return; }
    const all = this.saved();
    // A part in hand belongs to the rocket until it is put somewhere else.
    const d = this.held ? JSON.parse(this.history[this.at]) as Design : this.design;
    const name = d.name;
    const put = (): void => {
      all[name] = d;
      const r = store.set('designs', all);
      this.loadedAs = name;
      this.app.toasts.say(r.ok ? `Saved ${name}` : `${name} was not saved for good. ${r.why}`, r.ok ? 'good' : 'bad');
    };
    if (Object.hasOwn(all, name) && this.loadedAs !== name && JSON.stringify(all[name]) !== JSON.stringify(d))
      this.app.dialog({ title: `Replace ${name}?`, body: ['A different rocket is already saved under this name.'], choices: [{ label: 'Replace it', primary: true, run: put }, { label: 'Keep both', hint: 'Cancel, then rename this one' }] });
    else put();
  }

  private openList(): void {
    showDesigns(this.app, {
      saved: this.saved(), rules: this.hooks.rules,
      open: (d, name) => { this.held = null; this.design = cloneDesign(d); this.loadedAs = name; this.commit(); this.frameRocket(); },
      remove: (name) => { const all = this.saved(); delete all[name]; store.set('designs', all); },
    });
  }

  private launch(): void {
    if (this.held) this.restore(this.at);
    const d = this.design;
    const bad = checkDesign(d).filter((i) => i.level === 'error').map((i) => i.text);
    const locked = [...new Set(d.parts.filter((p) => !this.hooks.rules.unlocked(p.type)).map((p) => PART[p.type].name))];
    if (locked.length) bad.push(`Not unlocked yet: ${locked.join(', ')}.`);
    const funds = this.hooks.rules.funds();
    if (funds !== null && designCost(d) > funds) bad.push(`Costs ${money(designCost(d))} cogs and you have ${money(funds)}.`);
    if (bad.length) { this.app.sound('deny'); this.app.dialog({ title: 'Not ready to launch', body: bad, choices: [{ label: 'Back to work', primary: true }] }); return; }
    store.set(this.hooks.bench, d);
    this.hooks.launch(cloneDesign(d));
  }

  // ---- holding and placing

  private fromList = 0;
  pick(type: string): void {
    if (!this.hooks.rules.unlocked(type)) { this.app.toasts.say(this.hooks.rules.lockNote(type)); this.app.sound('deny'); return; }
    if (this.held) this.restore(this.at);
    if (this.coat !== null) this.brush(false);
    this.fromList = performance.now();
    // New parts come in the colours of the rocket they are for.
    this.hold(singlePart(type, this.design.parts[0]?.paint));
  }

  // ---- pieces

  private pieces(): Piece[] { return readPieces(store.get('pieces')); }
  private lockedIn(p: Piece): string[] { return [...new Set(p.parts.filter((q) => !this.hooks.rules.unlocked(q.type)).map((q) => PART[q.type].name))]; }
  private pickPiece(p: Piece): void {
    const locked = this.lockedIn(p);
    if (locked.length) { this.app.toasts.say(`Not unlocked yet: ${locked.join(', ')}.`); this.app.sound('deny'); return; }
    if (this.held) this.restore(this.at);
    if (this.coat !== null) this.brush(false);
    this.fromList = performance.now();
    if (SYMS.includes(p.copies) && p.copies > 1) this.setSym(p.copies);
    this.hold({ parts: p.parts, copies: p.copies });
  }
  /** Put a copy of what is in hand, or under the cursor, by for other rockets. */
  private keep(): void {
    const f = this.held ?? (this.hover ? detach(cloneDesign(this.design), this.hover) : null);
    if (!f) { this.app.toasts.say('Pick up the piece you want to keep, or point at it'); return; }
    if (f.parts.length < 2) { this.app.toasts.say('That is a single part. Pieces are two or more parts together.'); return; }
    if (f.parts.length > MOST_PARTS) { this.app.toasts.say(`That is too big to keep: ${MOST_PARTS} parts at most.`, 'bad'); return; }
    const all = this.pieces();
    if (all.length >= MOST_PIECES) { this.app.toasts.say(`There is room for ${MOST_PIECES} pieces. Throw one away first.`, 'bad'); return; }
    const name = freshName(pieceName(f), all.map((p) => p.name));
    this.storePieces([{ name, parts: f.parts, copies: f.copies }, ...all], `Kept ${name} under Pieces`);
  }
  private storePieces(all: Piece[], done: string): void {
    const r = store.set('pieces', all);
    if (r.ok) this.app.sound('place');
    this.app.toasts.say(r.ok ? done : `Not kept for good. ${r.why}`, r.ok ? 'good' : 'bad');
    if (this.cat === 'pieces') this.drawParts();
  }
  private editPiece(p: Piece): void {
    const rest = (): Piece[] => this.pieces().filter((q) => q.name !== p.name);
    const box = h('input', { type: 'text', class: 'piece-name', maxlength: String(LONGEST), value: p.name, 'aria-label': 'Name of the piece', spellcheck: 'false' });
    const rename = (): void => {
      const name = freshName(box.value, rest().map((q) => q.name));
      if (name !== p.name) this.storePieces(this.pieces().map((q) => (q.name === p.name ? { ...q, name } : q)), `Now called ${name}`);
    };
    const dlg = this.app.dialog({ title: 'This piece', body: [box], choices: [{ label: 'Save the name', primary: true, run: rename }, { label: 'Throw it away', run: () => this.storePieces(rest(), `Threw away ${p.name}`) }, { label: 'Close' }] });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { dlg.close(); rename(); } });
  }
  private drawPieces(): void {
    const all = this.pieces();
    this.list.replaceChildren(...(all.length ? all.map((p) => {
      const locked = this.lockedIn(p);
      const card = h('button', { class: `part${locked.length ? ' locked' : ''}`, 'data-piece': p.name }, designPicture(this.app.renderer, pieceDesign(p), 84, 84),
        h('span', { class: 'pname' }, p.name), h('span', { class: 'psub' }, locked.length ? h('i', null, icon('lock', 13) as unknown as Node, 'Locked') : `${p.parts.length} parts`));
      this.wire(card, () => this.pickPiece(p));
      return h('div', { class: 'piece' }, card, h('button', { class: 'more', title: 'Rename or throw away', 'aria-label': `Rename or throw away ${p.name}`, onclick: () => this.editPiece(p) }, '…'));
    }) : [h('p', { class: 'note none' }, layout.now.touch ? 'Nothing here yet. Tap a part on your rocket to pick it up with everything attached to it, then tap Keep. It will wait here for your other rockets.'
      : 'Nothing here yet. Point at a part of your rocket and press K to keep it with everything attached to it. It will wait here for your other rockets.')]));
  }
  /** Works both as click-to-carry and as press-and-drag. */
  private wire(card: HTMLElement, take: () => void): void {
    card.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { this.pull = { take, pid: e.pointerId, x: e.clientX, y: e.clientY, out: false }; return; } if (e.button === 0) { e.preventDefault(); take(); } });
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); take(); } });
  }
  private hold(f: Fragment | null): void {
    if (f) this.app.sound('pick');
    this.held = f;
    this.yaw = 0;
    this.mount = null;
    this.hover = 0;
    this.refresh();
  }
  /** Throw away whatever is in hand. */
  private drop(): void {
    if (!this.held) return;
    this.held = null;
    this.app.sound('remove');
    this.commit();
  }
  get symmetry(): number { return this.sym; }
  get tab(): string { return this.cat; }
  private setSym(n: number): void {
    this.sym = n;
    for (const [k, b] of this.symBtns) flag(b, 'on', k === n);
    this.aim();
  }

  private click(e: PointerEvent): void {
    if (this.coat !== null) {
      const p = byId(this.design, this.under());
      if (p && e.button === 0) this.paintOn(siblings(this.design, p));
      return;
    }
    if (e.button === 2) {
      if (this.held) this.drop();
      else if (this.hover) this.remove(this.hover);
      return;
    }
    if (e.button !== 0) return;
    if (this.held) { this.put(e.shiftKey); return; }
    const id = this.under();
    if (!id) return;
    if (e.altKey) {
      const f = detach(cloneDesign(this.design), id);
      if (f) this.hold(f);
      return;
    }
    const side = byId(this.design, id)?.joint.kind === 'side';
    const f = detach(this.design, id);
    if (!f) return;
    // Put back in the same place, it comes in the same number as before.
    if (SYMS.includes(f.copies) && (side || f.copies > 1)) this.setSym(f.copies);
    this.hold(f);
  }
  /** Put the held part down where it is. */
  private put(keep = false): void {
    if (!this.held) return;
    {
      this.aim();
      if (!this.design.parts.length) placeRoot(this.design, this.held);
      else if (this.mount) attach(this.design, this.held, this.mount);
      else { this.app.toasts.say('Move it close to a glowing joint, or onto the side of a part'); return; }
      const again = keep || (this.again && layout.now.touch) ? this.held : null;
      this.held = null;
      this.app.sound('place');
      this.commit();
      if (again) this.hold(again);
      this.frameRocket(true);
    }
  }
  private remove(id: number): void {
    detach(this.design, id);
    this.app.sound('remove');
    this.hover = 0;
    this.commit();
  }

  private point(): THREE.Vector2 { return new THREE.Vector2((this.mouse.x / this.app.width) * 2 - 1, 1 - (this.mouse.y / this.app.height) * 2); }
  private hit(): { id: number; at: THREE.Vector3 } | null {
    this.ray.setFromCamera(this.point(), this.room.camera);
    // Sides count where they were too, like the joints in aim(), or a rocket that rises and sinks would swap one for the other for ever.
    if (this.raised) this.ray.ray.origin.y += this.liftNow - this.base;
    const list: THREE.Object3D[] = [];
    for (const g of this.meshes.values()) for (const c of g.children) if (c.name === 'hull') list.push(c);
    const r = this.ray.intersectObjects(list, false)[0];
    return r ? { id: r.object.parent!.userData.part as number, at: r.point } : null;
  }
  private under(): number { return this.mouse.over ? this.hit()?.id ?? 0 : 0; }

  /** Side latches with nothing on them, when the held piece is something they are meant to carry. */
  private emptyLatches(root: PartDef): DesignPart[] {
    if (!root.side || !root.hull) return [];
    return this.design.parts.filter((p) => def(p).decoupler === 'radial' && !this.design.parts.some((q) => q.parent === p.id));
  }

  /** Find the best joint for the held piece under the cursor. */
  private aim(): void {
    this.mount = null;
    const f = this.held;
    if (!f || !this.design.parts.length) return;
    const rd = def(f.parts[0]);
    const cam = this.room.camera;
    const px = (x: number, y: number, z: number): { x: number; y: number } => {
      // Joints count where they were when the part was picked up, or a rocket rising to make room would slip away from the cursor.
      const v = new THREE.Vector3(x, y + (this.raised ? this.base : this.liftNow), z).project(cam);
      return { x: (v.x * 0.5 + 0.5) * this.app.width, y: (0.5 - v.y * 0.5) * this.app.height };
    };
    const open = freeNodes({ ...this.design, parts: f.parts }, f.parts[0]);
    let best = Infinity;
    let stack: Mount | null = null;
    for (const p of this.design.parts) {
      for (const pn of freeNodes(this.design, p)) {
        const cn = pn === 'top' ? 'bottom' : 'top';
        if (!open.includes(cn)) continue;
        const m: Mount = { kind: 'stack', parent: p.id, pn, cn, yaw: this.yaw };
        const spot = placements(this.design, f, m).find((s) => s.parent === p);
        if (!spot) continue;
        const a = px(spot.pos.x, spot.pos.y, spot.pos.z);
        const j = px(p.pos.x, p.pos.y + nodeY(def(p), pn), p.pos.z);
        const d = Math.min(Math.hypot(a.x - this.mouse.x, a.y - this.mouse.y), Math.hypot(j.x - this.mouse.x, j.y - this.mouse.y));
        if (d < best) { best = d; stack = m; }
      }
    }
    let side: Mount | null = null;
    const hit = rd.side ? this.hit() : null;
    const on = hit && byId(this.design, hit.id);
    if (hit && on && canSide(rd, def(on))) {
      const pd = def(on);
      const room = Math.abs(pd.h - rd.h) / 2;
      const max = rd.h < pd.h ? room + 0.1 : pd.h / 2;
      let y = clamp(hit.at.y - this.liftNow - on.pos.y, -max, max);
      const nice = [room, -room, 0].find((q) => Math.abs(q - y) < 0.13);
      y = nice ?? Math.round(y * 20) / 20;
      let angle = Math.atan2(-(hit.at.z - on.pos.z), hit.at.x - on.pos.x) - on.yaw;
      if (this.snap) angle = Math.round(angle / STEP) * STEP;
      side = { kind: 'side', parent: on.id, y, angle: angle + this.yaw, count: this.sym };
    }
    const k = layout.now.touch ? Math.max(0.75, layout.now.rem / 16) : this.app.height / 768;
    // An empty latch is a thin target, so it pulls boosters and tanks in from a little way off.
    if (!hit || !on || def(on).decoupler !== 'radial') {
      let near = 44 * k;
      for (const p of this.emptyLatches(rd)) {
        const m: Mount = { kind: 'side', parent: p.id, y: 0, angle: 0, count: this.sym };
        const spot = placements(this.design, f, m).find((q) => q.parent === p);
        if (!spot) continue;
        const a = px(p.pos.x, p.pos.y, p.pos.z);
        const b = px(spot.pos.x, spot.pos.y, spot.pos.z);
        const d = Math.min(Math.hypot(a.x - this.mouse.x, a.y - this.mouse.y), Math.hypot(b.x - this.mouse.x, b.y - this.mouse.y));
        if (d < near) { near = d; side = m; }
      }
    }
    this.mount = side ? (best < 26 * k ? stack : side) : best < 110 * k ? stack : null;
  }

  // ---- paint

  /** Take up the brush, or put it down. */
  private brush(on: boolean): void {
    if (on && !this.design.parts.length) { this.app.toasts.say('Nothing to paint yet'); return; }
    if (on && this.held) this.restore(this.at);
    if (on && layout.now.touch && !layout.now.roomy) this.openStages(false);
    this.coat = on ? coatOf(this.design.parts[0]?.paint) : null;
    flag(this.paintBox, 'hidden', !on);
    flag(this.root, 'painting', on);
    flag(this.paintBtn, 'on', on);
    this.showPots();
    this.drawHint();
    // Beside the controls of a phone held sideways the paint box takes room from the rocket.
    if (on && layout.now.touch && !layout.now.tall) this.frameRocket(true);
  }
  private showPots(): void {
    this.pots.forEach((b, i) => { flag(b, 'on', i === this.coat); b.setAttribute('aria-pressed', String(i === this.coat)); });
    text(this.potName, COATS[this.coat ?? 0].name);
  }
  private paintOn(parts: DesignPart[]): void {
    for (const p of parts) { delete p.paint; Object.assign(p, painted(this.coat)); }
    this.app.sound('place');
    this.commit();
  }
  private paintAll(): void { this.paintOn(this.design.parts); }

  // ---- pointer and keys

  /** Track the cursor even while it is over the panels. */
  private follow = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') { this.finger = false; this.mouse = { x: e.clientX, y: e.clientY, over: e.target === this.app.canvas }; return; }
    const p = this.pull;
    if (!p || p.pid !== e.pointerId) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    // Along the list is a scroll, across it takes the part out.
    if (!p.out && (layout.now.tall ? -dy : dx) > 9) { p.out = true; p.take(); flag(this.info, 'hidden', true); }
    if (p.out && this.held) this.aimAt(e, !this.overList(e));
  };
  /** Aim a little above the finger, so the joint stays visible. */
  private aimAt(e: PointerEvent, over: boolean): void {
    this.finger = true;
    this.mouse = { x: e.clientX, y: e.clientY - (this.held ? this.reach() : 0), over };
  }
  /** Back over the parts list means the player changed their mind. The other panels do not count, as low joints sit close to them. */
  private overList(e: PointerEvent): boolean { return !!document.elementFromPoint(e.clientX, e.clientY)?.closest('.parts'); }
  private reach(): number { return 3.6 * layout.now.rem; }
  private pullUp = (e: PointerEvent): void => {
    const p = this.pull;
    if (!p || p.pid !== e.pointerId) return;
    this.pull = null;
    if (e.type === 'pointercancel') { if (p.out && this.held) this.restore(this.at); return; }
    if (!p.out) {
      // A tap: the part waits in the middle of the hangar until it is dragged somewhere.
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) return;
      p.take();
      if (!this.held) return;
      this.finger = true;
      const f = this.covered();
      this.mouse = { x: f.left + (layout.now.w - f.left - f.right) * 0.72, y: f.top + (layout.now.h - f.top - f.bottom) * 0.5, over: true };
      return;
    }
    if (!this.held) return;
    if (this.overList(e)) { this.restore(this.at); return; }
    this.settle();
  };
  /** A finger let go of the held part: put it down if it fits here, otherwise leave it floating. */
  private settle(): void {
    this.aim();
    if (this.mount || !this.design.parts.length) this.put();
  }
  /** Pixels at each edge that the panels cover on a touch screen. */
  private covered(): Edges {
    const L = layout.now;
    const r = L.rem;
    const card = document.querySelector('.coach:not(.hidden)') ? 8 : 0;
    if (!L.touch) return { top: 0, bottom: 0, left: 0, right: 0 };
    return plus(L.safe, L.tall ? { top: (6.6 + card) * r, bottom: 23.3 * r, left: 0, right: 0 } : { top: (3.6 + card * 0.6) * r, bottom: Math.max(card ? 7.2 : 3.6, this.coat === null ? 0 : 8) * r, left: 14.6 * r, right: (L.slim ? 11 : 13.6) * r });
  }
  pointer(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean {
    if (kind === 'leave') { this.press = null; return false; }
    if (e.pointerType !== 'mouse' && this.held) {
      // A floating part moves along with the finger from wherever the finger lands, so it is never hidden.
      this.finger = true;
      if (kind === 'up' && this.press?.moved) this.settle();
      if (kind === 'down') this.press = { x: e.clientX, y: e.clientY, moved: false, button: 0 };
      else if (kind === 'up') this.press = null;
      else if (this.press) {
        const L = layout.now;
        this.mouse = { x: clamp(this.mouse.x + e.clientX - this.press.x, 0, L.w), y: clamp(this.mouse.y + e.clientY - this.press.y, 0, L.h), over: true };
        this.press = { x: e.clientX, y: e.clientY, moved: true, button: 0 };
      }
      return true;
    }
    this.finger = e.pointerType !== 'mouse';
    this.mouse = { x: e.clientX, y: e.clientY, over: true };
    if (kind === 'down') this.press = { x: e.clientX, y: e.clientY, moved: false, button: e.button };
    if (kind === 'move' && this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > (this.finger ? 10 : 5)) this.press.moved = true;
    if (kind === 'up') {
      const p = this.press;
      this.press = null;
      if (p && !p.moved) this.click(e);
      else if (!p && this.held && performance.now() - this.fromList > 350) this.click(e); // dragged straight out of the list
    }
    return false;
  }
  drag(dx: number, dy: number, e: PointerEvent): void {
    if (!this.press?.moved) return;
    this.looked = true;
    if (e.buttons & 6) this.pan = clamp(this.pan + dy * this.distNow * 0.0014, -this.sway, this.sway);
    else {
      this.az += dx * 0.006;
      this.el = clamp(this.el + dy * 0.005, -0.12, 1.3);
    }
  }
  slide(dx: number, dy: number): void {
    this.looked = true;
    this.pan = clamp(this.pan + dy * this.distNow * 0.0016, -this.sway, this.sway);
    this.az += dx * 0.006;
  }
  wheel(f: number): void { this.looked = true; this.dist = clamp(this.dist * f, 5, 31); }

  key(code: string, e: KeyboardEvent): boolean {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) {
      if (code === 'KeyZ') { if (e.shiftKey) this.redo(); else this.undo(); return true; }
      if (code === 'KeyY') { this.redo(); return true; }
      if (code === 'KeyS') { this.save(); return true; }
      return false;
    }
    switch (code) {
      case 'Escape': if (this.coat !== null) this.brush(false); else if (this.held) this.restore(this.at); else this.hooks.menu(); return true;
      case 'KeyQ': this.yaw += STEP; return true;
      case 'KeyE': this.yaw -= STEP; return true;
      case 'KeyC': this.setSym(SYMS[(SYMS.indexOf(this.sym) + 1) % SYMS.length]); return true;
      case 'KeyH': this.hooks.help(); return true;
      case 'KeyK': this.keep(); return true;
      case 'KeyP': this.brush(this.coat === null); return true;
      case 'Delete': case 'Backspace':
        if (this.held) this.drop();
        else if (this.hover && this.coat === null) this.remove(this.hover);
        return true;
    }
    return false;
  }

  // ---- 3D

  private refresh(): void {
    const g = this.room.stand;
    g.clear();
    this.meshes.clear();
    for (const p of this.design.parts) {
      const o = partObject(p, this.design.parts);
      this.meshes.set(p.id, o);
      g.add(o);
    }
    for (const q of this.ghosts) q.removeFromParent();
    this.ghosts = [];
    this.dots = [];
    if (this.held) {
      this.addGhost();
      const root = this.held.parts[0];
      const open = freeNodes({ ...this.design, parts: this.held.parts }, root);
      const dot = (x: number, y: number, z: number): void => {
        const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.17), new THREE.MeshBasicMaterial({ color: 0x7df0dd, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false }));
        d.position.set(x, y, z);
        d.renderOrder = 5;
        g.add(d);
        this.dots.push(d);
      };
      for (const p of this.design.parts) for (const pn of freeNodes(this.design, p)) if (open.includes(pn === 'top' ? 'bottom' : 'top')) dot(p.pos.x, p.pos.y + nodeY(def(p), pn), p.pos.z);
      for (const p of this.emptyLatches(def(root))) dot(p.pos.x, p.pos.y, p.pos.z);
    }
    let low = 0;
    if (this.design.parts.length) low = Math.min(...this.design.parts.map((p) => p.pos.y - def(p).h / 2));
    // The rest of the rocket stays where it is while a piece is in hand, unless that needs room below.
    if (!this.held || !this.design.parts.length) { this.lift = this.base = 0.2 - low; this.raised = false; }
    if (this.coat !== null && !this.design.parts.length) this.brush(false);
    this.name.value = this.design.name;
    this.undoBtn.disabled = this.at <= 0;
    this.redoBtn.disabled = this.at >= this.history.length - 1;
    this.lit.clear();
    this.drawStages();
    this.drawHint();
  }
  /** height of the rocket over the floor before the part in hand was tried under it */
  private base = 0;
  private raised = false;
  /** A part that snaps on underneath lifts the rocket, so that it is seen before it is let go. */
  private makeRoom(): void {
    if (!this.held || !this.design.parts.length) return;
    let low = 0;
    if (this.mount?.kind === 'stack') low = Math.min(...placements(this.design, this.held, this.mount).flatMap((s) => this.held!.parts.map((p) => s.pos.y + p.pos.y - def(p).h / 2)));
    this.lift = Math.max(this.base, 0.2 - low);
    if (this.lift > this.base) this.raised = true;
    else if (this.liftNow - this.base < 0.02) this.raised = false;
  }
  private addGhost(): void {
    const g = new THREE.Group();
    for (const p of this.held!.parts) g.add(partObject(p, this.held!.parts));
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = false; });
    this.room.stand.add(g);
    this.ghosts.push(g);
  }
  private tint(g: THREE.Object3D, m: THREE.Material): void { g.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== m) o.material = m; }); }

  /** how high the view may look, and how far it may be moved up and down */
  private top = 34;
  private sway = 25;
  /** height of the rocket the view was last set up for */
  private framed = 0;
  /** lowest and highest point of the rocket */
  private span(): [number, number] {
    const ps = this.design.parts;
    return ps.length ? [Math.min(...ps.map((p) => p.pos.y - def(p).h / 2)), Math.max(...ps.map((p) => p.pos.y + def(p).h / 2))] : [0, 2];
  }
  private frameRocket(soft = false): void {
    const [lo, hi] = this.span();
    const tall = this.framed = hi - lo;
    // Leave room at the top for the tutorial card.
    const card = this.app.ui.querySelector('.coach') && !layout.now.touch ? 1 : 0;
    this.top = Math.max(34, tall);
    this.sway = Math.max(25, tall / 2);
    this.room.raise(tall + 6);
    this.look = tall / 2 + 0.4 + card * (0.4 + tall * 0.1);
    if (!soft) this.pan = 0;
    const L = layout.now;
    const c = this.covered();
    const need = clamp((tall * (1.65 + 0.35 * card) + 5 + card) * (L.touch ? standBack(L.w, L.h, c, 0.86, 42) : 1), 9, 80);
    // The room is only so big. Past its walls, a wider lens does the rest.
    this.lens = Math.max(1, need / 31);
    if (!soft || need > this.dist) this.dist = Math.min(31, need);
  }

  frame(dt: number): void {
    this.clock += dt;
    const k = this.app.input;
    this.pan = clamp(this.pan + (k.axis('ArrowUp', 'ArrowDown') + k.axis('KeyW', 'KeyS')) * dt * 8, -this.sway, this.sway);
    this.az += k.axis('ArrowLeft', 'ArrowRight') * dt * 1.6 + k.axis('KeyA', 'KeyD') * dt * 1.6;
    const e = Math.min(1, dt * 8);
    this.liftNow += (this.lift - this.liftNow) * e;
    this.lookNow += (clamp(this.look + this.pan, 0.5, this.top) - this.lookNow) * e;
    this.distNow += (this.dist - this.distNow) * e;
    this.room.stand.position.y = this.liftNow;
    this.room.stand.updateMatrixWorld();
    const cam = this.room.camera;
    const ce = Math.cos(this.el);
    const W = this.app.width;
    const H = this.app.height;
    cam.aspect = W / H;
    this.lensNow += (this.lens - this.lensNow) * e;
    cam.fov = Math.min(92, (Math.atan(Math.tan((fovFor(W, H, 42) * Math.PI) / 360) * this.lensNow) * 360) / Math.PI);
    const c = this.covered();
    if (layout.now.touch) cam.setViewOffset(W, H, (c.right - c.left) / 2, (c.bottom - c.top) / 2, W, H);
    else cam.clearViewOffset();
    cam.position.set(Math.cos(this.az) * ce * this.distNow, Math.max(0.5, this.lookNow + Math.sin(this.el) * this.distNow), -Math.sin(this.az) * ce * this.distNow);
    cam.lookAt(0, this.lookNow, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.room.update(this.clock);

    this.aim();
    this.makeRoom();
    this.placeGhosts();
    const over = !this.held && !this.finger && !this.press?.moved && !this.carry ? this.under() : 0;
    this.hover = over;
    const brush = over && this.coat !== null ? byId(this.design, over) : undefined;
    const want = brush ? siblings(this.design, brush) : over ? subtree(this.design, over).flatMap((p) => siblings(this.design, p)) : [...this.lit].map((i) => byId(this.design, i)).filter((p): p is DesignPart => !!p);
    const ids = new Set(want.map((p) => p.id));
    for (const [id, g] of this.meshes) this.tint(g, ids.has(id) ? this.hot : HULL);
    this.drawTip(over);
    flag(this.hand, 'hidden', !this.held);
    flag(this.keepBtn, 'hidden', (this.held?.parts.length ?? 0) < 2);
    this.placeBtn.disabled = !!this.design.parts.length && !this.mount;
    const s = 1 + Math.sin(this.clock * 6) * 0.18;
    for (const d of this.dots) { d.scale.setScalar(s); d.rotation.y = this.clock * 2; }
    this.app.renderer.render(this.room.scene, cam);
  }

  private placeGhosts(): void {
    const f = this.held;
    if (!f) return;
    const spots = this.mount ? placements(this.design, f, this.mount) : [];
    const n = Math.max(1, spots.length);
    while (this.ghosts.length < n) this.addGhost();
    this.ghosts.forEach((g, i) => {
      g.visible = i < n && (this.mouse.over || spots.length > 0);
      if (!g.visible) return;
      if (spots[i]) {
        g.position.set(spots[i].pos.x, spots[i].pos.y, spots[i].pos.z);
        g.rotation.y = spots[i].yaw;
        this.tint(g, this.good);
      } else {
        // Loose: float in the plane through the rocket that faces the camera.
        this.ray.setFromCamera(this.point(), this.room.camera);
        const n2 = this.room.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
        const at = new THREE.Vector3();
        if (this.ray.ray.intersectPlane(new THREE.Plane(n2, 0), at)) g.position.set(at.x, Math.max(at.y - this.liftNow, 0.1 - this.liftNow), at.z);
        g.rotation.y = this.yaw;
        this.tint(g, this.design.parts.length ? this.free : this.good);
      }
    });
  }

  // ---- panels

  private drawParts(): void {
    for (const [c, b] of this.tabs) { flag(b, 'on', c === this.cat); b.setAttribute('aria-selected', String(c === this.cat)); }
    if (this.cat === 'pieces') { this.drawPieces(); return; }
    this.list.replaceChildren(...PARTS.filter((p) => p.cat === this.cat).map((p) => {
      const ok = this.hooks.rules.unlocked(p.id);
      const pic = h('canvas', { width: 84, height: 84 });
      const src = this.icons.get(p.id)!;
      pic.width = src.width;
      pic.height = src.height;
      pic.getContext('2d')!.drawImage(src, 0, 0);
      const card = h('button', { class: `part${ok ? '' : ' locked'}`, 'data-part': p.id }, pic,
        h('span', { class: 'pname' }, p.name), h('span', { class: 'psub' }, ok ? this.brief(p) : h('i', null, icon('lock', 13) as unknown as Node, 'Locked')));
      this.wire(card, () => this.pick(p.id));
      card.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.showInfo(p, card); });
      card.addEventListener('focus', () => { if (!layout.now.touch) this.showInfo(p, card); });
      card.addEventListener('pointerleave', () => flag(this.info, 'hidden', true));
      card.addEventListener('blur', () => flag(this.info, 'hidden', true));
      return card;
    }));
  }
  private brief(p: PartDef): string {
    if (p.engine) return `${Math.round(p.engine.thrust / 1000)} kN`;
    if (p.fuel) return `${(p.fuel / 1000).toFixed(1)} t fuel`;
    return mass(p.mass + (p.ablator ?? 0));
  }
  private facts(p: PartDef): [string, string][] {
    const f: [string, string][] = [['Mass', p.fuel ? `${mass(p.mass + p.fuel)} full, ${mass(p.mass)} dry` : mass(p.mass + (p.ablator ?? 0))]];
    if (p.engine) {
      const e = p.engine;
      f.push(['Thrust', `${Math.round((e.thrust * e.ispSea) / e.ispVac / 1000)} kN sea level, ${Math.round(e.thrust / 1000)} kN vacuum`], ['Efficiency', `${e.ispSea} s sea level, ${e.ispVac} s vacuum`]);
      f.push(['Steering', e.gimbal ? `${e.gimbal}° nozzle swing` : 'Fixed nozzle']);
    }
    if (p.crew) f.push(['Crew', `${p.crew} Bolt${p.crew > 1 ? 's' : ''}`]);
    if (p.torque) f.push(['Turning force', `${(p.torque / 1000).toFixed(1)} kN·m`]);
    if (p.ablator) f.push(['Ablator', `${p.ablator} kg`]);
    f.push(['Survives', `${p.tol} m/s impact, ${p.maxTemp} K`], ['Attaches', p.nodes.length && p.side ? 'End to end or on a side' : p.nodes.length ? 'End to end' : 'On a side'], ['Cost', `${money(p.cost)} cogs`]);
    return f;
  }
  private showInfo(p: PartDef, card: HTMLElement): void {
    const ok = this.hooks.rules.unlocked(p.id);
    this.info.replaceChildren(h('h3', null, p.name), h('p', null, p.desc), h('dl', null, ...this.facts(p).flatMap(([a, b]) => [h('dt', null, a), h('dd', null, b)])), ok ? '' : h('p', { class: 'lock' }, this.hooks.rules.lockNote(p.id)));
    flag(this.info, 'hidden', false);
    const r = card.getBoundingClientRect();
    // The list runs along the bottom of a narrow window, so the words go above it there.
    const { offsetWidth: w, offsetHeight: high } = this.info;
    const over = layout.now.tall;
    this.info.style.left = over ? `${clamp(r.left, 8, Math.max(8, this.app.width - w - 8))}px` : '';
    this.info.style.top = `${clamp(over ? r.top - high - 8 : r.top, 8, Math.max(8, this.app.height - high - 8))}px`;
  }

  private drawTip(id: number): void {
    const p = id ? byId(this.design, id) : undefined;
    flag(this.tip, 'hidden', !p);
    if (!p) return;
    const n = this.coat !== null ? 1 : subtree(this.design, id).length;
    text(this.tip, `${def(p).name}${n > 1 ? ` + ${n - 1} attached` : ''}`);
    this.tip.style.transform = `translate(${this.mouse.x + 16}px, ${this.mouse.y + 14}px)`;
  }
  private drawHint(): void {
    const f = this.held;
    if (this.coat !== null) { text(this.hint, `${layout.now.touch ? 'Tap' : 'Click'} a part to paint it. Its twins on the other sides follow.`); return; }
    if (layout.now.touch) {
      text(this.hint, !f ? (this.design.parts.length ? 'Tap a part to move it. Drag to look around.' : 'Drag a command pod out of the list to begin.')
        : !this.design.parts.length ? 'Drag it where you like and let go' : 'Drag it to a glowing joint and let go');
      return;
    }
    const s = !f ? (this.design.parts.length ? 'Click a part to pick it up. Right-click deletes it. Alt-click copies it. K keeps it for other rockets.' : 'Pick a command pod on the left, then click in the hangar to put it down.')
      : !this.design.parts.length ? 'Click anywhere to put down the first part'
        : `Placing ${def(f.parts[0]).name}. Glowing joints accept it${def(f.parts[0]).side ? ', and so do the sides of tanks and pods' : ''}. Right-click or Del discards it, ${f.parts.length > 1 ? 'K keeps a copy under Pieces, ' : ''}Esc cancels.`;
    text(this.hint, s);
  }

  private drawStages(): void {
    const d = this.design;
    const env = ENVS.find((e) => e.id === this.env)!;
    for (const [k, b] of this.envBtns) flag(b, 'on', k === this.env);
    const lite = liteParts(d.parts);
    const vac = this.env === 'vac' || !BODIES[env.body].atmo;
    const stats = this.env === 'launch' ? launchStats(lite, d.stages, BODIES.tessel.g) : stageStats(lite, d.stages, BODIES[env.body].g, vac ? 0 : airPressure(BODIES[env.body], 0)).stats.map((x) => (vac ? x : { ...x, dv: x.dvAt }));
    const first = stats.findIndex((x) => x.burn > 0);
    const groups = stageParts(lite, d.stages);
    const rows: HTMLElement[] = [h('div', { class: 'gap', 'data-gap': String(d.stages.length) }, 'Drop here for a new last stage')];
    for (let i = d.stages.length - 1; i >= 0; i--) {
      const st = stats[i];
      const parts = groups[i].map((id) => byId(d, id)!);
      const m = parts.reduce((s, p) => s + def(p).mass + def(p).fuel + (def(p).ablator ?? 0), 0);
      const c = parts.reduce((s, p) => s + def(p).cost, 0);
      const chips = new Map<string, number[]>();
      for (const id of d.stages[i]) {
        const p = byId(d, id)!;
        const key = p.sym ? `s${p.sym}` : `p${id}`;
        chips.set(key, [...(chips.get(key) ?? []), id]);
      }
      const move = (by: 1 | -1, name: string, ic: string): HTMLElement => h('button', { class: 'mini', disabled: !d.stages[i + by], title: name, 'aria-label': name, onclick: () => { const first = d.stages[i][0]; this.putBack(); shiftStage(this.design, this.stageNow(first, i), by); this.commit(); } }, icon(ic, 14) as unknown as Node);
      rows.push(h('div', { class: `stage${i === 0 ? ' first' : ''}`, 'data-stage': String(i) },
        h('div', { class: 'stage-head' }, h('span', { class: 'num' }, String(d.stages.length - i)), h('b', null, st.dv > 1 ? speed(st.dv) : 'No burn'),
          st.twr > 0 ? h('span', { class: st.twr < 1 && ((this.env === 'launch' && i === first) || env.body !== 'tessel') ? 'low' : '', title: `Thrust-to-weight: ${st.twr.toFixed(2)} at ignition, ${st.twrMax.toFixed(2)} at burnout` }, `TWR ${st.twr.toFixed(2)}`) : null,
          h('span', { class: 'movers' }, move(1, 'Fire this stage later', 'up'), move(-1, 'Fire this stage sooner', 'down'))),
        h('div', { class: 'stage-chips' }, ...[...chips.values()].map((ids) => this.chip(ids))),
        h('div', { class: 'stage-foot' }, ...(m > 0 ? [h('span', null, mass(m)), h('span', null, `${money(c)} cogs`)] : st.burn > 0 ? [] : [h('span', null, 'Separation only')]), st.burn > 0 ? h('span', null, `${span(st.burn)} burn`) : null)));
      rows.push(h('div', { class: 'gap', 'data-gap': String(i) }, i === 0 ? 'Drop here to fire first' : 'Drop here for a new stage'));
    }
    // Keep the first stage, at the bottom, in view as the list grows.
    const low = this.stagesEl.scrollHeight - this.stagesEl.scrollTop - this.stagesEl.clientHeight < 12;
    this.stagesEl.replaceChildren(...(d.stages.length ? rows : [h('p', { class: 'empty' }, 'Engines, decouplers and parachutes you add will line up here. The bottom stage fires first.')]));
    if (low) this.stagesEl.scrollTop = this.stagesEl.scrollHeight;
    flag(this.autoBtn, 'on', !d.custom);

    const wet = d.parts.reduce((s, p) => s + def(p).mass + def(p).fuel + (def(p).ablator ?? 0), 0);
    const dv = stats.reduce((s, x) => s + x.dv, 0);
    const cost = designCost(d);
    const funds = this.hooks.rules.funds();
    const fact = (a: string, b: string, cls = ''): HTMLElement => h('div', { class: cls }, h('span', null, a), h('b', null, b));
    this.totals.replaceChildren(fact('Total Δv', speed(dv)), fact('Mass', mass(wet)), fact('Cost', money(cost), funds !== null && cost > funds ? 'over' : ''), fact(funds === null ? 'Parts' : 'You have', funds === null ? String(d.parts.length) : money(funds)));
    this.dv = this.env === 'launch' ? dv : launchStats(lite, d.stages, BODIES.tessel.g).reduce((s, x) => s + x.dv, 0);
    flag(this.trips, 'hidden', this.dv < 1);
    this.trips.replaceChildren(h('span', null, goodFor(this.dv)), h('b', null, 'More'));
    this.issues.replaceChildren(...checkDesign(d).map((i) => h('p', { class: i.level }, i.text)));
    this.sum.replaceChildren(h('b', null, speed(dv)), h('span', null, `${mass(wet)}, ${money(cost)} cogs`), icon('up', 16) as unknown as Node);
    this.launchBtn.disabled = !d.parts.length || !!this.held;
  }

  private chip(ids: number[]): HTMLElement {
    const p = byId(this.design, ids[0])!;
    const d = def(p);
    const ic = d.engine ? (d.engine.solid ? 'solid' : 'engine') : d.decoupler ? 'decoupler' : 'chute';
    const el = h('button', { class: `schip ${ic}`, title: 'Drag to another stage, or use the arrow keys' }, icon(ic, 16) as unknown as Node, h('span', null, d.name.replace(/ (Engine|Booster)$/, '')), ids.length > 1 ? h('em', null, `×${ids.length}`) : null);
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add('flying');
      this.carry = { ids, el: ghost, x: e.clientX, y: e.clientY, moved: false };
    });
    el.addEventListener('keydown', (e) => {
      const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      this.putBack();
      const from = this.design.stages.findIndex((s) => s.includes(ids[0]));
      moveToStage(this.design, ids, from + by, !this.design.stages[from + by]);
      this.commit();
    });
    el.addEventListener('pointerenter', () => { this.lit = new Set(ids); });
    el.addEventListener('pointerleave', () => { this.lit.clear(); });
    return el;
  }
  private chipMove = (e: PointerEvent): void => {
    const g = this.carry;
    if (!g) return;
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
    if (!g.moved) { g.moved = true; this.root.append(g.el); flag(this.stagesEl, 'dragging', true); }
    g.el.style.transform = `translate(${e.clientX - 20}px, ${e.clientY - 14}px)`;
    const t = this.dropTarget(e);
    for (const c of this.stagesEl.children) flag(c, 'aim', c === t);
  };
  private dropTarget(e: PointerEvent): HTMLElement | null {
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const t = (el as HTMLElement).closest<HTMLElement>('[data-stage],[data-gap]');
      if (t) return t;
    }
    return null;
  }
  private chipUp = (e: PointerEvent): void => {
    const g = this.carry;
    if (!g) return;
    this.carry = null;
    g.el.remove();
    // Look before the gaps close again, which moves the whole list under the cursor.
    const t = this.dropTarget(e);
    flag(this.stagesEl, 'dragging', false);
    if (!g.moved || e.type === 'pointercancel') return;
    const fresh = t?.dataset.gap !== undefined;
    const to = Number(t?.dataset.stage ?? t?.dataset.gap ?? NaN);
    if (Number.isNaN(to)) return;
    const first = this.design.stages[to]?.[0];
    this.putBack();
    moveToStage(this.design, g.ids, this.stageNow(first, to), fresh);
    this.commit();
  };

  busy(): boolean { return false; }
  leave(): void {
    window.removeEventListener('pointermove', this.chipMove);
    window.removeEventListener('pointerup', this.chipUp);
    window.removeEventListener('pointercancel', this.chipUp);
    window.removeEventListener('pointerup', this.pullUp);
    window.removeEventListener('pointercancel', this.pullUp);
    window.removeEventListener('pointermove', this.follow);
    this.room.stand.clear();
    this.root.remove();
    for (const m of [this.hot, this.good, this.free]) m.dispose();
  }
}
