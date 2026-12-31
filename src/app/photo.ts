/** Photo mode: the flight stands still while the player walks the camera around it and takes pictures. */
import * as THREE from 'three';
import { BODIES } from '../core/bodies';
import { isBolt } from '../core/crew';
import { countryAt, placeName, whereIs } from '../core/science';
import type { Sim } from '../core/sim';
import { clamp } from '../core/vec';
import { dist, flag, h } from '../ui/dom';
import { icon } from '../ui/icons';
import { fovFor } from '../ui/layout';
import type { App } from './app';
import { canSharePicture, savePicture, sharePicture } from './device';

/** Longest side of a picture in pixels. */
const LONG = 2048;
const LENSES = [{ name: 'Wide', k: 1.5 }, { name: 'Normal', k: 1 }, { name: 'Long', k: 0.5 }];

/** A line for the bottom of a postcard: where this is. */
export function placeLine(s: Sim): string {
  const b = BODIES[s.ship.body];
  const at = whereIs(s);
  if (at !== 'ground') return `${dist(isBolt(s.ship) ? Math.max(0, s.groundHeight()) : s.altitude)} above ${b.name}`;
  const land = countryAt(s);
  if (!land) return `Afloat on ${b.name}`;
  const p = placeName({ gauge: 'scoop', body: b.id, place: land });
  return `${p[0].toUpperCase()}${p.slice(1)} of ${b.name}`;
}

export class Photo {
  readonly root: HTMLElement;
  private lens = 1;
  private shift = { x: 0, y: 0 };
  private card = true;
  private want = false;
  private chips: HTMLButtonElement[];
  private cardBtn: HTMLButtonElement;

  constructor(private app: App, private sim: Sim, private done: () => void) {
    const chip = (name: string, tip: string, run: () => void): HTMLButtonElement => h('button', { class: 'chip', title: tip, onclick: run }, name);
    this.chips = LENSES.map((l, i) => chip(l.name, `${l.name} lens`, () => { this.lens = i; this.show(); }));
    this.cardBtn = chip('Postcard', 'Put a border and a caption on it', () => { this.card = !this.card; this.show(); });
    this.root = h('div', { class: 'photo-bar panel hit' },
      h('div', { class: 'lenses' }, ...this.chips, this.cardBtn),
      h('div', { class: 'shutter-row' },
        h('button', { class: 'chip', onclick: () => { this.shift = { x: 0, y: 0 }; this.lens = 1; this.show(); } }, 'Centre'),
        h('button', { class: 'shutter', title: 'Take the picture', 'aria-label': 'Take the picture', onclick: () => { this.want = true; } }, icon('camera', 26) as unknown as Node),
        h('button', { class: 'chip', onclick: () => this.done() }, 'Leave')));
    app.ui.append(this.root);
    app.ui.classList.add('shooting');
    this.show();
  }
  private show(): void {
    this.chips.forEach((b, i) => { flag(b, 'on', i === this.lens); b.setAttribute('aria-pressed', String(i === this.lens)); });
    flag(this.cardBtn, 'on', this.card);
    this.cardBtn.setAttribute('aria-pressed', String(this.card));
  }
  key(code: string): boolean {
    if (code === 'Escape') this.done();
    else if (code === 'Space' || code === 'Enter') { this.want = true; return true; }
    return code === 'Escape';
  }
  /** Move the picture without turning the camera. */
  slide(dx: number, dy: number): void {
    this.shift.x = clamp(this.shift.x + dx, -this.app.width / 2, this.app.width / 2);
    this.shift.y = clamp(this.shift.y + dy, -this.app.height / 2, this.app.height / 2);
  }
  /** Set the camera up for this frame. */
  aim(cam: THREE.PerspectiveCamera): void {
    const { width: W, height: H } = this.app;
    cam.aspect = W / H;
    cam.fov = (Math.atan(Math.tan((fovFor(W, H) * Math.PI) / 360) * LENSES[this.lens].k) * 360) / Math.PI;
    cam.setViewOffset(W, H, -this.shift.x, -this.shift.y, W, H);
  }
  /** Called after each frame is drawn. */
  after(draw: () => void): void {
    if (!this.want) return;
    this.want = false;
    const r = this.app.renderer;
    const { width: W, height: H } = this.app;
    r.setPixelRatio(Math.max(1, Math.min(LONG / Math.max(W, H), 4)));
    r.setSize(W, H, false);
    draw();
    // The drawing has to be copied before the browser takes it away at the end of this frame.
    const pic = this.develop(r.domElement);
    this.app.setSize();
    draw();
    this.app.sound('shutter');
    if (this.sim.ship.body !== 'tessel') this.sim.count(`photo.${this.sim.ship.body}`);
    this.present(pic);
  }

  private develop(from: HTMLCanvasElement): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const w = from.width;
    const H = from.height;
    const edge = this.card ? Math.round(Math.min(w, H) * 0.035) : 0;
    const foot = this.card ? Math.round(Math.min(w, H) * 0.13) : 0;
    c.width = w + edge * 2;
    c.height = H + edge + (foot || edge);
    const g = c.getContext('2d')!;
    g.fillStyle = '#f8ead0';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(from, edge, edge);
    if (!this.card) return c;
    const font = getComputedStyle(document.body).fontFamily;
    const mid = edge + H + foot / 2;
    const fit = (s: string, x: number, y: number, size: number, weight: number, most: number, right = false): void => {
      g.textAlign = right ? 'right' : 'left';
      g.font = `${weight} ${size}px ${font}`;
      const over = g.measureText(s).width / most;
      if (over > 1) g.font = `${weight} ${size / over}px ${font}`;
      g.fillText(s, x, y);
    };
    g.textBaseline = 'middle';
    g.fillStyle = '#241712';
    fit(this.sim.ship.name, edge * 1.4, mid - foot * 0.17, foot * 0.36, 700, w * 0.62);
    g.fillStyle = '#7b5b45';
    fit(placeLine(this.sim), edge * 1.4, mid + foot * 0.2, foot * 0.25, 500, w * 0.62);
    g.fillStyle = '#e8642c';
    fit('Just Add Thrust', c.width - edge * 1.4, mid, foot * 0.28, 700, w * 0.3, true);
    return c;
  }

  private present(pic: HTMLCanvasElement): void {
    const name = `${this.sim.ship.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'picture'}-${Date.now().toString(36)}.jpg`;
    pic.toBlob((blob) => {
      if (!blob) { this.app.toasts.say('That picture did not come out. Try once more.', 'bad'); return; }
      if (!this.root.isConnected) return;
      const url = URL.createObjectURL(blob);
      const choices = [{ label: 'Save it', primary: true, stay: true, run: () => void savePicture(name, blob) }];
      if (canSharePicture(blob)) choices.push({ label: 'Send it', primary: false, stay: true, run: () => void sharePicture(name, blob) });
      const free = (): void => { setTimeout(() => URL.revokeObjectURL(url), 30_000); };
      this.app.dialog({
        title: 'Got it', cls: 'print', onClose: free, body: [h('img', { src: url, alt: `${this.sim.ship.name}. ${placeLine(this.sim)}` })],
        choices: [...choices, { label: 'Take another', run: free }],
      });
    }, 'image/jpeg', 0.92);
  }
  close(): void {
    this.root.remove();
    this.app.ui.classList.remove('shooting');
  }
}
