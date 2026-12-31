/** Every glyph in the game, drawn on a 24x24 grid. Direction markers are bits of hardware, because the crew are Bolts. */

interface Glyph { stroke?: string; fill?: string; width?: number }

export const GLYPH: Record<string, Glyph> = {
  // hex nut: forward / hex nut struck out: backward
  prograde: { stroke: 'M12 2.8 20 7.4V16.6L12 21.2 4 16.6V7.4Z', fill: 'M12 9.3a2.7 2.7 0 1 0 .01 0Z' },
  retrograde: { stroke: 'M12 2.8 20 7.4V16.6L12 21.2 4 16.6V7.4ZM8.6 8.6 15.4 15.4M15.4 8.6 8.6 15.4' },
  // cross-head and slot-head screws: normal / antinormal
  normal: { stroke: 'M12 3a9 9 0 1 0 .01 0ZM12 7.4V16.6M7.4 12H16.6' },
  antinormal: { stroke: 'M12 3a9 9 0 1 0 .01 0ZM7.4 12H16.6' },
  // springs pushing out / pulling in
  radialOut: { stroke: 'M9 6 12 2.8 15 6M9 18 12 21.2 15 18M6 9 2.8 12 6 15M18 9 21.2 12 18 15', fill: 'M12 9a3 3 0 1 0 .01 0Z' },
  radialIn: { stroke: 'M9 2.8 12 6 15 2.8M9 21.2 12 18 15 21.2M2.8 9 6 12 2.8 15M21.2 9 18 12 21.2 15', fill: 'M12 9.6a2.4 2.4 0 1 0 .01 0Z' },
  maneuver: { fill: 'M12 1.8 14.6 9.4 22.2 12 14.6 14.6 12 22.2 9.4 14.6 1.8 12 9.4 9.4Z' },
  stability: { stroke: 'M3 8.5H21V15.5H3ZM9.4 8.5V15.5M14.6 8.5V15.5', fill: 'M12 10.2a1.8 1.8 0 1 0 .01 0Z' },
  off: { stroke: 'M12 3V11M7 6.2a8 8 0 1 0 10 0' },
  // interface
  map: { stroke: 'M12 7.5a4.5 4.5 0 1 0 .01 0ZM3 16.8C1.6 14.6 6 9.6 12 6.6S21.6 4.4 21.4 7 18 14.4 12 17.4 4.4 19 3 16.8Z' },
  save: { stroke: 'M12 3V14M7.5 9.8 12 14.3 16.5 9.8M4 15V20H20V15' },
  load: { stroke: 'M12 14.5V3.4M7.5 7.8 12 3.3 16.5 7.8M4 15V20H20V15' },
  pause: { stroke: 'M8 5V19M16 5V19', width: 3 },
  legs: { stroke: 'M8 4H16V9H8ZM8.5 9 4 19M15.5 9 20 19M2 19.5H6.5M17.5 19.5H22' },
  help: { stroke: 'M8.4 8.6a3.7 3.7 0 1 1 5.6 3.2C12.6 12.7 12 13.4 12 15M12 18.6V18.7', width: 2.4 },
  // stage contents
  engine: { stroke: 'M9 3H15V8L19 19H5L9 8Z' },
  solid: { stroke: 'M8.5 7 12 2.6 15.5 7V18H8.5ZM9.5 18 8 21.5H16L14.5 18M8.5 11H15.5' },
  decoupler: { stroke: 'M5 9.5V5H19V9.5M5 14.5V19H19V14.5M2.5 12H21.5' },
  chute: { stroke: 'M3 11C3 6 7 3.4 12 3.4S21 6 21 11ZM3 11 12 20.6 21 11M9 11 12 20.6 15 11' },
  // editor
  undo: { stroke: 'M8 4.5 3.5 9 8 13.5M4 9H14.5a5.5 5.5 0 0 1 0 11H9' },
  redo: { stroke: 'M16 4.5 20.5 9 16 13.5M20 9H9.5a5.5 5.5 0 0 0 0 11H15' },
  rollL: { stroke: 'M4.5 6V12H10.5M5 12A8 8 0 1 1 8 18.5', width: 2.4 },
  rollR: { stroke: 'M19.5 6V12H13.5M19 12A8 8 0 1 0 16 18.5', width: 2.4 },
  brush: { stroke: 'M20.5 3.5 11 13M9.4 12.2a3.6 3.6 0 0 1 2.6 3.9C11.6 19.6 7.6 21 3 20.2 5 19 4.6 17.4 5.2 15.2A3.6 3.6 0 0 1 9.4 12.2Z' },
  camera: { stroke: 'M3.5 7.5H7.5L9.3 4.8H14.7L16.5 7.5H20.5V19H3.5ZM12 9.6a3.5 3.5 0 1 0 .01 0Z' },
  trash: { stroke: 'M4 6.5H20M9 6.5V4H15V6.5M6.2 6.5 7.2 20H16.8L17.8 6.5M10 10.5V16.5M14 10.5V16.5' },
  up: { stroke: 'M5 15 12 8 19 15', width: 2.4 },
  down: { stroke: 'M5 9 12 16 19 9', width: 2.4 },
  close: { stroke: 'M6 6 18 18M18 6 6 18', width: 2.4 },
  plus: { stroke: 'M12 5V19M5 12H19', width: 2.4 },
  minus: { stroke: 'M5 12H19', width: 2.4 },
  lock: { stroke: 'M6 11H18V20H6ZM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11' },
  check: { stroke: 'M4.5 12.5 9.8 18 19.5 6.5', width: 2.6 },
  cog: { stroke: 'M12 8.4a3.6 3.6 0 1 0 .01 0ZM12 2.6V5.6M12 18.4V21.4M2.6 12H5.6M18.4 12H21.4M5.35 5.35 7.5 7.5M16.5 16.5 18.65 18.65M5.35 18.65 7.5 16.5M16.5 7.5 18.65 5.35', width: 2.2 },
  target: { stroke: 'M12 5a7 7 0 1 0 .01 0ZM12 1.8V7M12 17V22.2M1.8 12H7M17 12H22.2' },
  focus: { stroke: 'M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16', fill: 'M12 9.4a2.6 2.6 0 1 0 .01 0Z' },
  warp: { stroke: 'M4 5 11 12 4 19M12.5 5 19.5 12 12.5 19', width: 2.4 },
  toward: { stroke: 'M12 5a7 7 0 1 0 .01 0ZM12 1.8V7M12 17V22.2M1.8 12H7M17 12H22.2' },
  antitarget: { stroke: 'M12 5a7 7 0 1 0 .01 0ZM8.6 8.6 15.4 15.4M15.4 8.6 8.6 15.4' },
  ports: { stroke: 'M3 5H9V19H3M21 5H15V19H21M9 9H15M9 15H15' },
  slide: { stroke: 'M12 2.5V21.5M2.5 12H21.5M9 5.5 12 2.5 15 5.5M9 18.5 12 21.5 15 18.5M5.5 9 2.5 12 5.5 15M18.5 9 21.5 12 18.5 15' },
  ship: { fill: 'M12 2 17 12 14.5 11.4V20H9.5V11.4L7 12Z' },
};

export const TINT: Record<string, string> = {
  prograde: '#ffc65a', retrograde: '#ffc65a', normal: '#79e0d0', antinormal: '#79e0d0',
  radialOut: '#ff9a78', radialIn: '#ff9a78', maneuver: '#c9d4ff', stability: '#f6e7c8', off: '#f6e7c8', target: '#ffb3c4', antitarget: '#ffb3c4',
};

export function icon(name: string, size = 20, color = 'currentColor'): SVGSVGElement {
  const g = GLYPH[name];
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('icon');
  const add = (d: string, attrs: Record<string, string>): void => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
    s.append(p);
  };
  if (g.stroke) add(g.stroke, { fill: 'none', stroke: color, 'stroke-width': String(g.width ?? 1.9), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  if (g.fill) add(g.fill, { fill: color });
  return s;
}

/** Paint a glyph with a dark halo so it reads on any background. */
export function drawGlyph(c: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, color: string): void {
  const g = GLYPH[name];
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size / 24, size / 24);
  c.lineCap = c.lineJoin = 'round';
  const w = g.width ?? 1.9;
  for (const pass of [0, 1]) {
    c.strokeStyle = c.fillStyle = pass ? color : 'rgba(30,18,14,0.75)';
    if (g.stroke) { c.lineWidth = pass ? w * 1.15 : w * 1.15 + 2.4; c.stroke(new Path2D(g.stroke)); }
    if (g.fill) {
      const p = new Path2D(g.fill);
      if (!pass) { c.lineWidth = 2.4; c.stroke(p); }
      c.fill(p);
    }
  }
  c.restore();
}
