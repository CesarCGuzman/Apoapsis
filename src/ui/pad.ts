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
      // Right is D, up is W.
      this.yaw = -c.x;
      this.pitch = this.flip ? -c.y : c.y;
    }, () => { this.yaw = this.pitch = 0; this.knob.style.transform = ''; });
    this.lever = h('div', { class: 'lever hit', role: 'slider', tabindex: '0', 'aria-label': 'Throttle', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-orientation': 'vertical' }, this.fill, this.value, h('em', null, 'throttle'));
    this.track(this.lever, (e) => {
      const r = this.lever.getBoundingClientRect();
      throttle(leverValue(1 - (e.clientY - r.top) / r.height));
    }, () => undefined);
    const turn = (dir: number, name: string, ic: string): HTMLElement => {
      const b = h('button', { class: 'roll', 'aria-label': name }, icon(ic, 20) as unknown as Node, h('small', null, 'roll'));
      this.track(b, () => { this.roll = dir; }, () => { this.roll = 0; });
      return b;
    };
    this.nodes = [stick, this.lever, h('div', { class: 'rolls' }, turn(-1, 'Roll left', 'rollL'), turn(1, 'Roll right', 'rollR'))];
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
