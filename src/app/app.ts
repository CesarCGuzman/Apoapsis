/** Owns the renderer, the frame loop and whichever screen is showing. */
import * as THREE from 'three';
import { Sound, UiSound } from '../audio/sound';
import { QUALITY, WorldView } from '../render/world';
import { Dialog, DialogSpec, closeDialogs, topDialog } from '../ui/dialog';
import { Toasts } from '../ui/toast';
import { setBuzz } from './device';
import { Controller } from './gamepad';
import { Input } from './input';
import { foldLine, layout, layoutFor, safeArea } from '../ui/layout';
import { Settings, fingersFirst, loadSettings } from './settings';
import { store } from './store';

export interface Screen {
  /** called every frame with real seconds since the last one */
  frame(dt: number): void;
  key(code: string, e: KeyboardEvent): boolean;
  drag?(dx: number, dy: number, e: PointerEvent): void;
  wheel?(f: number): void;
  /** two fingers moving together */
  slide?(dx: number, dy: number): void;
  /** the tab was hidden */
  hidden?(): void;
  /** the window changed shape */
  reshape?(): void;
  pointer?(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean;
  /** true when closing the tab would lose something */
  busy(): boolean;
  leave(): void;
  /** a ship is under the player's hands right now */
  flies?(): boolean;
}

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly ui: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly input = new Input();
  readonly pad: Controller;
  readonly world: WorldView;
  settings: Settings = loadSettings();
  screen: Screen | null = null;
  readonly toasts = new Toasts();
  readonly audio = new Sound();
  width = 1;
  height = 1;
  /** smoothed frames per second */
  fps = 60;
  private last = 0;
  private dragging = false;
  /** what the player last used, for the automatic choice of controls */
  private fingers = fingersFirst();
  /** fraction of full resolution, lowered by itself on slow phones */
  private sharp = 1;
  private slow = { t: 0, n: 0, bad: 0, before: 0, done: false };

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.canvas = canvas;
    this.ui = ui;
    ui.append(this.toasts.root);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.world = new WorldView();
    this.pad = new Controller(this);
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    // Folding and unfolding does not always fire a resize.
    for (const q of ['(horizontal-viewport-segments: 2)', '(vertical-viewport-segments: 2)', '(pointer: coarse)']) window.matchMedia(q).addEventListener('change', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.watchTouch();
    this.pointer();
    this.input.onPress = (code, e) => this.press(code, e);
    // Every button gives a small click.
    ui.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('button')) this.audio.ui('click'); });
    window.addEventListener('beforeunload', (e) => {
      if (this.settings.confirmLeave && this.screen?.busy()) e.preventDefault();
    });
    requestAnimationFrame((t) => { this.last = t; this.loop(t); });
  }

  applySettings(): void {
    this.world.setQuality(QUALITY[this.settings.quality]);
    this.audio.setVolumes(this.settings.volume, this.settings.music);
    setBuzz(this.settings.buzz);
    this.sharp = 1;
    this.slow = { t: 0, n: 0, bad: 0, before: 0, done: false };
    this.resize();
  }
  /** Play an interface sound. */
  sound(name: UiSound): void { this.audio.ui(name); }
  saveSettings(): void {
    this.applySettings();
    store.set('settings', this.settings);
  }

  resize(): void {
    // A keyboard sliding up is not a new window shape.
    const typing = document.activeElement?.tagName === 'TEXTAREA' || (document.activeElement?.tagName === 'INPUT' && (document.activeElement as HTMLInputElement).type === 'text');
    if (typing && window.innerWidth === this.width && window.innerHeight < this.height) return;
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    const t = this.settings.touch;
    const L = layoutFor({ w: this.width, h: this.height, touch: t === 'on' || (t === 'auto' && this.fingers), ui: this.settings.ui, fold: foldLine(), safe: safeArea() });
    layout.now = L;
    this.setSize();
    document.documentElement.style.fontSize = `${L.rem.toFixed(2)}px`;
    // Large text or a narrow window: stack things that would otherwise overlap.
    for (const k of ['tight', 'touch', 'tall', 'slim', 'roomy', 'tabletop'] as const) this.ui.classList.toggle(k, L[k]);
    this.ui.classList.toggle('wide', L.touch && !L.tall);
    this.ui.classList.toggle('lefty', L.touch && this.settings.lefty);
    this.screen?.reshape?.();
  }
  setSize(): void {
    const most = QUALITY[this.settings.quality].pixelRatio * (layout.now.touch ? 1.4 : 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, most) * this.sharp);
    this.renderer.setSize(this.width, this.height, false);
  }
  /** On touch devices, trade sharpness for smoothness when the frame rate stays low. Stop as soon as it does not help. */
  private pace(real: number): void {
    const s = this.slow;
    if (!layout.now.touch || s.done || real > 0.5) return;
    s.t += real;
    s.n++;
    if (s.t < 2) return;
    const fps = s.n / s.t;
    s.t = s.n = 0;
    s.bad = fps < (this.settings.calm ? 25 : 40) ? s.bad + 1 : 0;
    if (s.bad < 2) return;
    s.bad = 0;
    if (s.before && fps < s.before * 1.08) { this.sharp = Math.min(1, this.sharp / 0.8); s.done = true; } else {
      s.before = fps;
      this.sharp *= 0.8;
      if (this.sharp < 0.5) s.done = true;
    }
    this.setSize();
  }

  /** Follow the player between a touch screen and a mouse, and keep the browser's own gestures out of the way. */
  private watchTouch(): void {
    window.addEventListener('pointerdown', (e) => {
      const f = e.pointerType !== 'mouse';
      if (f === this.fingers) return;
      this.fingers = f;
      // Let this press finish on the layout it began on.
      if (this.settings.touch === 'auto') window.addEventListener('pointerup', () => setTimeout(() => this.resize()), { once: true });
    }, { capture: true });
    for (const k of ['gesturestart', 'gesturechange']) document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
    document.addEventListener('contextmenu', (e) => { if (layout.now.touch && (e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.screen?.hidden?.(); store.flush(); } });
    window.addEventListener('pagehide', () => { this.screen?.hidden?.(); store.flush(); });
    // Phones may take the graphics away from a page in the background. Three.js rebuilds everything once they are back.
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.screen?.hidden?.(); });
  }

  go(next: Screen): void {
    closeDialogs();
    this.screen?.leave();
    this.audio.quiet();
    this.input.release();
    this.screen = next;
  }

  dialog(spec: DialogSpec): Dialog {
    this.input.release();
    return new Dialog(spec, this.ui);
  }

  private press(code: string, e: KeyboardEvent): boolean {
    const d = topDialog();
    if (d) {
      if (code === 'Escape' && d.closable) d.close();
      if (code === 'Tab') { d.next(e.shiftKey ? -1 : 1); return true; }
      const way = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[code];
      // Left and right on a slider are the browser's own job.
      if (way && !(way[0] && (e.target as HTMLInputElement).type === 'range')) { this.pad.step(way[0], way[1]); return true; }
      return code === 'Escape' || code === 'F6' || code === 'F8';
    }
    return this.screen?.key(code, e) ?? false;
  }

  private pointer(): void {
    const c = this.canvas;
    const down = new Map<number, { x: number; y: number }>();
    let two: { x: number; y: number; d: number } | null = null;
    const pair = (): { x: number; y: number; d: number } => {
      const [a, b] = [...down.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      c.setPointerCapture(e.pointerId);
      if (e.pointerType !== 'mouse') {
        if (down.size > 1) return;
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (down.size === 2) {
          // The first finger was the start of a pinch, not a tap.
          two = pair();
          this.dragging = false;
          this.screen?.pointer?.('leave', e);
          return;
        }
      }
      this.dragging = !(this.screen?.pointer?.('down', e) ?? false);
    });
    c.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId);
      let dx = e.movementX;
      let dy = e.movementY;
      if (p) {
        dx = e.clientX - p.x;
        dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (two) {
          if (down.size < 2) return;
          const n = pair();
          this.screen?.wheel?.(two.d / n.d);
          this.screen?.slide?.(n.x - two.x, n.y - two.y);
          two = n;
          return;
        }
      } else if (e.pointerType !== 'mouse') return;
      if (this.screen?.pointer?.('move', e)) return;
      if (this.dragging && e.buttons) this.screen?.drag?.(dx, dy, e);
    });
    const up = (e: PointerEvent): void => {
      const mine = down.delete(e.pointerId);
      if (two) { if (!down.size) two = null; return; }
      if (!mine && e.pointerType !== 'mouse') return;
      this.dragging = false;
      this.screen?.pointer?.(e.type === 'pointercancel' ? 'leave' : 'up', e);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.screen?.pointer?.('leave', e); });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      this.screen?.wheel?.(Math.exp(Math.max(-240, Math.min(240, px)) * 0.0011));
    }, { passive: false });
  }

  private loop = (t: number): void => {
    requestAnimationFrame(this.loop);
    // A little early is fine: screens do not tick in exact milliseconds.
    if (this.settings.calm && t - this.last < 1000 / 30 - 3) return;
    const real = (t - this.last) / 1000;
    this.last = t;
    if (real <= 0) return;
    this.fps += (1 / real - this.fps) * 0.05;
    this.pace(real);
    this.pad.update(Math.min(real, 0.1));
    this.renderer.info.reset();
    this.screen?.frame(Math.min(real, 0.2));
  };
}
