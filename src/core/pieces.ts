/** Parts of rockets the player has put by for other rockets. */
import { Design, Fragment, def, parseDesign } from './design';
import { MOST_PARTS } from './share';

export interface Piece extends Fragment { name: string }

export const MOST_PIECES = 40;
export const LONGEST = 24;

/** A name for a piece that says what it is mostly for. */
export function pieceName(f: Fragment): string {
  const ds = f.parts.map(def);
  const engine = ds.filter((d) => d.engine).sort((a, b) => b.engine!.thrust - a.engine!.thrust)[0];
  const pod = ds.find((d) => d.crew);
  const main = pod ?? engine ?? ds[0];
  return `${main.name.replace(/ (Engine|Pod|Booster)$/, '')} ${pod ? 'ship' : engine ? (def(f.parts[0]).side && f.copies > 1 ? 'booster' : 'stage') : 'set'}`.slice(0, LONGEST);
}

/** The same name with a number behind it when it is taken. */
export function freshName(want: string, taken: string[]): string {
  const base = want.trim().slice(0, LONGEST).trim() || 'Piece';
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base.slice(0, LONGEST - 1 - String(n).length)} ${n}`;
  return name;
}

/** As a rocket of its own, for pictures and sums. */
export const pieceDesign = (p: Piece): Design => parseDesign({ name: p.name, parts: p.parts, stages: [] })!;

/** Read what was stored, leaving out anything damaged. */
export function readPieces(raw: unknown): Piece[] {
  if (!Array.isArray(raw)) return [];
  const out: Piece[] = [];
  for (const e of raw as unknown[]) {
    const o = e as { name?: unknown; parts?: unknown; copies?: unknown } | null;
    if (!o || !Array.isArray(o.parts) || !o.parts.length || o.parts.length > MOST_PARTS || out.length >= MOST_PIECES) continue;
    const d = parseDesign({ name: o.name, parts: o.parts, stages: [] });
    if (!d) continue;
    out.push({ name: freshName(d.name, out.map((p) => p.name)), parts: d.parts, copies: typeof o.copies === 'number' && o.copies >= 1 ? Math.floor(o.copies) : 1 });
  }
  return out;
}
