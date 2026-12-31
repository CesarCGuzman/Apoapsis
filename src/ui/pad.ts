/** On-screen flying controls: a stick for pitch and yaw, roll buttons and a throttle lever. */
import { clamp } from '../core/vec';
import { flag, h, text } from './dom';
import { icon } from './icons';

/** Small pushes give small corrections, and the very middle does nothing. */
export function stickCurve(x: number, y: number): { x: number; y: number } {
  const r = Math.min(1, Math.hypot(x, y));
  if (r < 0.12) return { x: 0, y: 0 };
  const k = ((r - 0.12) / 0.88) ** 1.5 / Math.hypot(x, y);
  return { x: x * k, y: y * k };
}
/** Ends of the lever are easy to hit exactly. */
export const leverValue = (k: number): number => (k < 0.06 ? 0 : k > 0.94 ? 1 : clamp((k - 0.06) / 0.88, 0, 1));

export class Pad {
  /** -1..1, the same signs as the keys */
  pitch = 0;
  yaw = 0;
  roll = 0;
  flip = false;
  /** small-thruster push along the ship's own axes, -1..1 */
  sx = 0;
  sy = 0;
  sz = 0;
  /** the stick slides the ship instead of turning it */
  slide = false;
  /** feet or wheels: the stick points where to go */
  private gait: 'fly' | 'walk' | 'drive' = 'fly';
  private slideBtn: HTMLElement;
  private rollNames: HTMLElement[] = [];
  private arrows: [HTMLElement, HTMLElement][] = [];
  readonly nodes: HTMLElement[];
  private knob = h('i');
  private fill = h('i');
  private value = h('b');
  private lever: HTMLElement;
  private drops: (() => void)[] = [];

  constructor(throttle: (k: number) => void) {
    const stick = h('div', { class: 'stick hit', role: 'group', 'aria-label': 'Steering stick' }, h('em', null, 'nose down'), this.knob);
    this.track(stick, (e) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.36);
      let y = (e.clientY - r.top - r.height / 2) / (r.height * 0.36);
      const L = Math.hypot(x, y);
      if (L > 1) { x /= L; y /= L; }
      this.knob.style.transform = `translate(${(x * r.width * 0.36).toFixed(1)}px, ${(y * r.height * 0.36).toFixed(1)}px)`;
      const c = stickCurve(x, y);
      if (this.slide || this.gait !== 'fly') { this.sx = c.x; this.sz = -c.y; return; }
      // Right is D, up is W.
      this.yaw = -c.x;
      this.pitch = this.flip ? -c.y : c.y;
    }, () => { this.yaw = this.pitch = this.sx = this.sz = 0; this.knob.style.transform = ''; });
    this.lever = h('div', { class: 'lever hit', role: 'slider', tabindex: '0', 'aria-label': 'Throttle', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-orientation': 'vertical' }, this.fill, this.value, h('em', null, 'throttle'));
    this.track(this.lever, (e) => {
      const r = this.lever.getBoundingClientRect();
      throttle(leverValue(1 - (e.clientY - r.top) / r.height));
    }, () => undefined);
    const turn = (dir: number, name: string, ic: string): HTMLElement => {
      const word = h('small', null, 'roll');
      this.rollNames.push(word);
      const a = icon(ic, 20) as unknown as HTMLElement;
      const u = icon(dir > 0 ? 'up' : 'down', 20) as unknown as HTMLElement;
      u.classList.add('hidden');
      this.arrows.push([a, u]);
      const b = h('button', { class: 'roll', 'aria-label': name }, a, u, word);
      this.track(b, () => { if (this.slide || this.gait === 'walk') this.sy = dir; else this.roll = dir; }, () => { this.roll = this.sy = 0; });
      return b;
    };
    this.slideBtn = h('button', { class: 'roll slide hidden', 'aria-label': 'Slide with small thrusters', onclick: () => { this.slideBtn.blur(); this.setSlide(!this.slide); } }, icon('slide', 20) as unknown as Node, h('small', null, 'slide'));
    this.nodes = [stick, this.lever, h('div', { class: 'rolls' }, turn(-1, 'Roll left, or slide back', 'rollL'), this.slideBtn, turn(1, 'Roll right, or slide forward', 'rollR'))];
    this.stickWord = stick.querySelector('em')!;
  }
  private stickWord: HTMLElement;
  setSlide(on: boolean): void {
    this.release();
    this.slide = on;
    flag(this.slideBtn, 'on', on);
    this.words();
  }
  private words(): void {
    const w = this.gait === 'walk';
    text(this.rollNames[0], w ? 'down' : this.slide ? 'back' : 'roll');
    text(this.rollNames[1], w ? 'jump' : this.slide ? 'ahead' : 'roll');
    text(this.stickWord, this.gait !== 'fly' ? 'go' : this.slide ? 'up' : 'nose down');
    this.arrows.forEach((a, i) => { flag(a[0], 'hidden', w); flag(a[1], 'hidden', !w); void i; });
  }
  setGait(g: 'fly' | 'walk' | 'drive'): void {
    if (g === this.gait) return;
    this.release();
    this.gait = g;
    this.words();
  }
  /** Offer the slide switch only to ships with small thrusters. */
  canSlide(yes: boolean): void {
    if (!yes && this.slide) this.setSlide(false);
    flag(this.slideBtn, 'hidden', !yes);
  }

  /** Follow one finger from the moment it lands until it lifts, whatever the others do. */
  private track(el: HTMLElement, move: (e: PointerEvent) => void, end: () => void): void {
    let id: number | null = null;
    const stop = (): void => { if (id === null) return; id = null; flag(el, 'held', false); end(); };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      flag(el, 'held', true);
      move(e);
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(k, (e) => { if (e.pointerId === id) stop(); });
    this.drops.push(stop);
  }
  /** Let go of everything, for when a card opens over the controls. */
  release(): void { for (const f of this.drops) f(); }

  show(throttle: number): void {
    const p = Math.round(throttle * 100);
    this.fill.style.transform = `scaleY(${throttle.toFixed(3)})`;
    text(this.value, `${p}%`);
    if (this.lever.getAttribute('aria-valuenow') !== String(p)) this.lever.setAttribute('aria-valuenow', String(p));
  }
}
