/** Owns the renderer, the frame loop and whichever screen is showing. */
import * as THREE from 'three';
import { Sound, UiSound } from '../audio/sound';
import { QUALITY, WorldView } from '../render/world';
import { Dialog, DialogSpec, closeDialogs, topDialog } from '../ui/dialog';
import { Toasts } from '../ui/toast';
import { Input } from './input';
import { Settings, loadSettings } from './settings';
import { store } from './store';

export interface Screen {
  /** called every frame with real seconds since the last one */
  frame(dt: number): void;
  key(code: string, e: KeyboardEvent): boolean;
  drag?(dx: number, dy: number, e: PointerEvent): void;
  wheel?(f: number, e: WheelEvent): void;
  pointer?(kind: 'down' | 'move' | 'up' | 'leave', e: PointerEvent): boolean;
  /** true when closing the tab would lose something */
  busy(): boolean;
  leave(): void;
}

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly ui: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly input = new Input();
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
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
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
    this.resize();
  }
  /** Play an interface sound. */
  sound(name: UiSound): void { this.audio.ui(name); }
  saveSettings(): void {
    this.applySettings();
    store.set('settings', this.settings);
  }

  resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.settings.quality].pixelRatio));
    this.renderer.setSize(this.width, this.height, false);
    const fit = Math.min(this.width / 1360, this.height / 768);
    const rem = 16 * Math.min(1.7, Math.max(0.72, fit)) * this.settings.ui;
    document.documentElement.style.fontSize = `${rem.toFixed(2)}px`;
    // Large text or a narrow window: stack things that would otherwise overlap.
    this.ui.classList.toggle('tight', this.width / rem < 81);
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
      return code === 'Escape' || code === 'F6' || code === 'F8';
    }
    return this.screen?.key(code, e) ?? false;
  }

  private pointer(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      c.setPointerCapture(e.pointerId);
      this.dragging = !(this.screen?.pointer?.('down', e) ?? false);
    });
    c.addEventListener('pointermove', (e) => {
      if (this.screen?.pointer?.('move', e)) return;
      if (this.dragging && e.buttons) this.screen?.drag?.(e.movementX, e.movementY, e);
    });
    const up = (e: PointerEvent): void => { this.dragging = false; this.screen?.pointer?.('up', e); };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', (e) => this.screen?.pointer?.('leave', e));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      this.screen?.wheel?.(Math.exp(Math.max(-240, Math.min(240, px)) * 0.0011), e);
    }, { passive: false });
  }

  private loop = (t: number): void => {
    requestAnimationFrame(this.loop);
    const real = (t - this.last) / 1000;
    this.last = t;
    if (real <= 0) return;
    this.fps += (1 / real - this.fps) * 0.05;
    this.renderer.info.reset();
    this.screen?.frame(Math.min(real, 0.2));
  };
}
