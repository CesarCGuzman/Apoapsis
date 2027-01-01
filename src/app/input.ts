import { topDialog } from '../ui/dialog';

/** Keyboard state. Game keys never trigger browser shortcuts while a flight or the hangar has focus. */
const GAME = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyZ', 'KeyX', 'KeyT', 'KeyG', 'KeyM', 'KeyH', 'KeyV', 'KeyC', 'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyO',
  'Space', 'Comma', 'Period', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'F6', 'F8', 'Escape',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Backspace', 'Tab',
]);

export class Input {
  private down = new Set<string>();
  /** Receives each fresh key press. Return true if it was used. */
  onPress: (code: string, e: KeyboardEvent) => boolean = () => false;
  /** Whether game keys should be kept from the browser right now. */
  capture = true;

  constructor() {
    window.addEventListener('keydown', (e) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'range', 'button'].includes((el as HTMLInputElement).type)));
      if (typing && e.code !== 'Escape' && !/^F\d+$/.test(e.code)) return;
      if (!e.repeat) {
        this.down.add(e.code);
        if (this.onPress(e.code, e)) { e.preventDefault(); return; }
      }
      // On a card these keys press its buttons and move its sliders. A key still held from the flight does not.
      if (topDialog() && !(e.repeat && e.code === 'Space') && /^(Tab|Space|Arrow)/.test(e.code)) return;
      if (this.capture && GAME.has(e.code) && !e.metaKey) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (this.capture && !(topDialog() && e.code === 'Space') && (e.code === 'Space' || e.code.startsWith('Alt'))) e.preventDefault();
    });
    window.addEventListener('blur', () => this.down.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.down.clear(); });
  }

  held(...codes: string[]): boolean { return codes.some((c) => this.down.has(c)); }
  axis(pos: string, neg: string): number { return (this.down.has(pos) ? 1 : 0) - (this.down.has(neg) ? 1 : 0); }
  release(): void { this.down.clear(); }
}
