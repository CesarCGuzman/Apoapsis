/** Rockets as short text codes, for passing around in a message. */
import { Design, DesignPart, cloneDesign, parseDesign } from './design';
import type { StackNode } from './parts';
import { v3 } from './vec';

const HEAD = 'JAT1.';
/** More than anyone needs, and few enough that a silly code cannot freeze the game. */
export const MOST_PARTS = 300;
const NODES: StackNode[] = ['top', 'bottom'];

const pack = (s: string): string => {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unpack = (s: string): string => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/**
 * [name, custom, part names, parts, stages]. A part is [kind, parent, joint, x, y, z, yaw, twin group, paint], the paint
 * only when it is not the usual one,
 * in millimetres and ten-thousandths of a radian; the joint is 0 for the first part, 1 for the side, or 2 to 5 for the stack.
 */
export function rocketCode(design: Design): string {
  const d = cloneDesign(design);
  const at = new Map(d.parts.map((p, i) => [p.id, i]));
  const kinds = [...new Set(d.parts.map((p) => p.type))];
  const joint = (p: DesignPart): number => (p.joint.kind === 'root' ? 0 : p.joint.kind === 'side' ? 1 : 2 + NODES.indexOf(p.joint.pn as StackNode) * 2 + NODES.indexOf(p.joint.cn as StackNode));
  const mm = (x: number): number => Math.round(x * 1000);
  return HEAD + pack(JSON.stringify([
    d.name, d.custom ? 1 : 0, kinds,
    d.parts.map((p) => [kinds.indexOf(p.type), p.parent === null ? -1 : at.get(p.parent)!, joint(p), mm(p.pos.x), mm(p.pos.y), mm(p.pos.z), Math.round(p.yaw * 10_000), p.sym, ...(p.paint ? [p.paint] : [])]),
    d.stages.map((s) => s.map((id) => at.get(id)!)),
  ])) + '.';
}

/** Read a code out of whatever text it was pasted with. Null when there is none, or it makes no sense. */
export function readCode(text: string): Design | null {
  // The full stop at the end shows where it stops, however a messenger broke the lines.
  const m = /JAT1\.([\w-]+)\./.exec(text.replace(/\s+/g, '')) ?? /JAT1\.([\w-]+)/.exec(text);
  if (!m || m[1].length > 100_000) return null;
  try {
    const raw = JSON.parse(unpack(m[1])) as unknown;
    if (!Array.isArray(raw)) return null;
    const [name, custom, kinds, parts, stages] = raw as unknown[];
    if (!Array.isArray(kinds) || !Array.isArray(parts) || !Array.isArray(stages) || !parts.length || parts.length > MOST_PARTS) return null;
    return parseDesign({
      name, custom: custom === 1,
      parts: parts.map((p: unknown[], i) => {
        const n = p.map(Number);
        const j = n[2];
        return {
          id: i + 1, type: kinds[n[0]], parent: n[1] < 0 ? null : n[1] + 1,
          joint: j === 0 ? { kind: 'root' } : j === 1 ? { kind: 'side' } : { kind: 'stack', pn: NODES[(j - 2) >> 1], cn: NODES[(j - 2) & 1] },
          pos: v3(n[3] / 1000, n[4] / 1000, n[5] / 1000), yaw: n[6] / 10_000, sym: n[7], paint: n[8],
        };
      }),
      stages: stages.map((s: unknown[]) => s.map((i) => Number(i) + 1)),
    });
  } catch { return null; }
}
