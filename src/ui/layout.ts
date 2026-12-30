/**
 * Which layout to use, worked out from the window as it is right now. Phones, tablets and foldables all go through
 * the same rules, so turning, folding or splitting the screen is only ever another resize.
 */
export interface Space {
  w: number;
  h: number;
  /** fingers are the main way to play */
  touch: boolean;
  /** the player's text size setting */
  ui: number;
  /** y of a crease that splits the window into an upper and a lower half, if the screen is half folded that way */
  fold?: number | null;
  /** pixels lost to a notch, rounded corners or a home bar */
  safe?: Edges;
}
export interface Edges { top: number; right: number; bottom: number; left: number }
export interface Layout {
  touch: boolean;
  /** controls below the view rather than on both sides of it */
  tall: boolean;
  /** a wide layout with little width to spare */
  slim: boolean;
  /** a wide layout with room for every hangar panel */
  roomy: boolean;
  /** half folded like a small laptop */
  tabletop: boolean;
  tight: boolean;
  /** root font size, CSS pixels */
  rem: number;
  w: number;
  h: number;
  fold: number | null;
  safe: Edges;
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

const NONE: Edges = { top: 0, right: 0, bottom: 0, left: 0 };

export function layoutFor(s: Space): Layout {
  const { w, h, safe = NONE } = s;
  // A very small window needs the phone layout even with a mouse.
  const touch = s.touch || w < 700 || h < 400;
  const fold = s.fold && s.fold > h * 0.25 && s.fold < h * 0.75 ? s.fold : null;
  if (!touch) {
    const rem = 16 * clamp(Math.min(w / 1360, h / 768), 0.72, 1.7) * s.ui;
    return { touch, tall: false, slim: false, roomy: false, tabletop: false, tight: w / rem < 81, rem, w, h, fold: null, safe };
  }
  const iw = w - safe.left - safe.right;
  const ih = h - safe.top - safe.bottom;
  // Take the shape whose controls come out larger. When both fit easily, go by which way the window is longer.
  const big = 16 * 1.15;
  const a = Math.min(big, iw / 25.5, ih / 47);
  const b = Math.min(big, iw / 43, ih / 24);
  const tall = fold !== null || (Math.abs(a - b) < 0.01 ? ih > iw : a > b);
  let rem = 16 * clamp(tall ? iw / 430 : ih / 415, 0.6, 1.15) * s.ui;
  // Whatever the text size, the controls still have to fit.
  rem = Math.min(rem, tall ? Math.min(iw / 25.5, ih / 47) : Math.min(iw / 43, ih / 24));
  return { touch, tall, slim: !tall && iw / rem < 56, roomy: !tall && iw / rem > 53 && ih / rem > 34, tabletop: fold !== null, tight: false, rem, w, h, fold, safe };
}

/** The layout in use. Everything that needs to know reads it from here. */
export const layout: { now: Layout } = { now: layoutFor({ w: 1360, h: 768, touch: false, ui: 1 }) };

/** A camera angle that keeps a similar width in view on a tall screen, degrees. */
export const fovFor = (w: number, h: number, base = 55): number =>
  w >= h ? base : (Math.atan(Math.tan((base * Math.PI) / 360) * Math.min(1.55, (h / w) ** 0.6)) * 360) / Math.PI;

/**
 * How much further away the camera has to stand so that things fill the part of the screen left free as much as they
 * would on a desktop, where `usual` of the height is free.
 */
export function standBack(w: number, h: number, c: Edges, usual: number, base = 55): number {
  const free = Math.min(Math.max(60, h - c.top - c.bottom), Math.max(60, w - c.left - c.right));
  const wider = Math.tan((fovFor(w, h, base) * Math.PI) / 360) / Math.tan((base * Math.PI) / 360);
  return clamp((usual * h) / free / wider, 1, 2.6);
}

/** Pick the wording for the way the game is being played: "[[Press Z|Push the throttle up]]". */
export function phrase(s: string, touch = layout.now.touch): string {
  const t = s.replace(/\[\[([^|\]]*)\|([^\]]*)\]\]/g, (_, keys: string, fingers: string) => (touch ? fingers : keys));
  return touch ? t.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap') : t;
}

/** What env(safe-area-inset-*) comes to right now. */
export function safeArea(): Edges {
  const p = document.createElement('div');
  p.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(p);
  const c = getComputedStyle(p);
  const n = (v: string): number => parseFloat(v) || 0;
  const e = { top: n(c.paddingTop), right: n(c.paddingRight), bottom: n(c.paddingBottom), left: n(c.paddingLeft) };
  p.remove();
  return e;
}

/** Add the unsafe edges to what the controls cover. */
export const plus = (a: Edges, b: Edges): Edges => ({ top: a.top + b.top, right: a.right + b.right, bottom: a.bottom + b.bottom, left: a.left + b.left });

/** Crease of a half-folded screen, from whichever version of the API the browser has. */
export function foldLine(): number | null {
  const w = window as unknown as { viewport?: { segments?: DOMRect[] | null }; visualViewport?: { segments?: DOMRect[] | null } };
  const s = w.viewport?.segments ?? w.visualViewport?.segments;
  return s && s.length === 2 && Math.abs(s[0].left - s[1].left) < 1 && s[1].top > s[0].top ? Math.round((s[0].bottom + s[1].top) / 2) : null;
}
