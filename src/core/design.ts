/** Rocket designs: a tree of parts plus an ordered stage list, with the editing operations the hangar uses. */
import { LATCH_OUT, PART, PARTS, PartDef, StackNode, radiusAt, sideOffset } from './parts';
import { coatOf } from './coats';
import { V3, add, clone, rotY, sub, v3 } from './vec';

export type Joint =
  | { kind: 'root' }
  /** pn: node used on the parent, cn: node used on this part */
  | { kind: 'stack'; pn: StackNode; cn: StackNode }
  /** rev: the mounted part is the parent, after a docked ship was turned inside out */
  | { kind: 'side'; rev?: boolean }
  /** made in flight between two docking ports; names of the ships on the parent's and on this part's side */
  | { kind: 'dock'; pn: DockNode; cn: DockNode; a: string; b: string };
export type DockNode = StackNode | 'side';

export interface DesignPart {
  id: number;
  type: string;
  parent: number | null;
  joint: Joint;
  /** position in the design frame, metres; +Y is towards the nose */
  pos: V3;
  /** rotation about +Y, radians */
  yaw: number;
  /** parts sharing a non-zero group are symmetric copies */
  sym: number;
  /** paint scheme, a place in COATS; the first when missing */
  paint?: number;
}

export interface Design {
  name: string;
  parts: DesignPart[];
  /** stages[0] fires first */
  stages: number[][];
  nextId: number;
  /** the player has rearranged the stages, so new parts must not reset them */
  custom?: boolean;
  /** who sat where at launch, by part id, so that the same flight can be flown again with them */
  crew?: Record<number, string[]>;
}

/** A detached subtree being carried by the cursor; positions are relative to its first part. */
export interface Fragment { parts: DesignPart[]; copies: number }

export type Mount =
  /** yaw: turn about the stack axis relative to the parent */
  | { kind: 'stack'; parent: number; pn: StackNode; cn: StackNode; yaw?: number }
  /** y: height on the parent hull; angle: direction in the parent's own frame; count: radial symmetry */
  | { kind: 'side'; parent: number; y: number; angle: number; count: number };

export const def = (p: { type: string }): PartDef => PART[p.type];
export const emptyDesign = (name = 'Untitled Rocket'): Design => ({ name, parts: [], stages: [], nextId: 1 });
export const cloneDesign = (d: Design): Design => JSON.parse(JSON.stringify(d)) as Design;
export const nodeY = (d: PartDef, n: StackNode): number => (n === 'top' ? d.h / 2 : -d.h / 2);
export const byId = (d: Design, id: number): DesignPart | undefined => d.parts.find((p) => p.id === id);
export const isStaged = (d: PartDef): boolean => !!(d.engine || d.decoupler || d.chute);

export function subtree(d: { parts: DesignPart[] }, rootId: number): DesignPart[] {
  const out: DesignPart[] = [];
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!;
    const p = d.parts.find((q) => q.id === id);
    if (!p) continue;
    out.push(p);
    for (const c of d.parts) if (c.parent === id) queue.push(c.id);
  }
  return out;
}

/** Stack nodes on a part that nothing occupies yet. */
export function freeNodes(d: Design, p: DesignPart): StackNode[] {
  return def(p).nodes.filter((n) => {
    if (p.joint.kind === 'stack' && p.joint.cn === n) return false;
    return !d.parts.some((c) => c.parent === p.id && c.joint.kind === 'stack' && c.joint.pn === n);
  });
}

const linked = (j: Joint): j is Extract<Joint, { pn: unknown }> => j.kind === 'stack' || j.kind === 'dock';
/** The part joined to `p` at stack node `n`, if any. */
export function neighbourAt<T extends { id: number; parent: number | null; joint: Joint }>(parts: T[], p: T, n: DockNode): T | undefined {
  if (linked(p.joint) && p.joint.cn === n) return parts.find((q) => q.id === p.parent);
  return parts.find((c) => c.parent === p.id && linked(c.joint) && c.joint.pn === n);
}

/** The paint as a field to spread into a part. Left out for the usual colours, so old saves and codes look the same. */
export const painted = (n: unknown): { paint?: number } => (coatOf(n) ? { paint: coatOf(n) } : {});

export const singlePart = (type: string, paint = 0): Fragment => ({
  copies: 1,
  parts: [{ id: 1, type, parent: null, joint: { kind: 'root' }, pos: v3(), yaw: 0, sym: 0, ...painted(paint) }],
});

/** Symmetric siblings of a part, itself first. */
export const siblings = (d: Design, p: DesignPart): DesignPart[] =>
  p.sym ? [p, ...d.parts.filter((q) => q !== p && q.sym === p.sym)] : [p];

export const canStack = (root: PartDef, cn: StackNode): boolean => root.nodes.includes(cn);
export const canSide = (root: PartDef, parent: PartDef): boolean =>
  root.side && (parent.hull || parent.decoupler === 'radial') && !(root.decoupler === 'radial' && parent.decoupler === 'radial');

/** Where the fragment's root lands for each symmetric copy. */
export function placements(d: Design, f: Fragment, m: Mount): { parent: DesignPart; pos: V3; yaw: number; joint: Joint }[] {
  const target = byId(d, m.parent);
  if (!target) return [];
  const rd = def(f.parts[0]);
  const out: { parent: DesignPart; pos: V3; yaw: number; joint: Joint }[] = [];
  for (const parent of siblings(d, target)) {
    const pd = def(parent);
    if (m.kind === 'stack') {
      const y = nodeY(pd, m.pn) - nodeY(rd, m.cn);
      out.push({ parent, pos: add(parent.pos, v3(0, y, 0)), yaw: parent.yaw + (m.yaw ?? 0), joint: { kind: 'stack', pn: m.pn, cn: m.cn } });
    } else if (pd.decoupler === 'radial') {
      const off = rotY(v3(LATCH_OUT + rd.r, m.y, 0), parent.yaw);
      out.push({ parent, pos: add(parent.pos, off), yaw: parent.yaw, joint: { kind: 'side' } });
    } else {
      for (let i = 0; i < m.count; i++) {
        const yaw = parent.yaw + m.angle + (i * Math.PI * 2) / m.count;
        const off = rotY(v3(radiusAt(pd, m.y) + sideOffset(rd), m.y, 0), yaw);
        out.push({ parent, pos: add(parent.pos, off), yaw, joint: { kind: 'side' } });
      }
    }
  }
  return out;
}

/** Attach a fragment, replicating it over the parent's symmetry group and the requested radial count. Returns new root ids. */
export function attach(d: Design, f: Fragment, m: Mount): number[] {
  const spots = placements(d, f, m);
  const roots: number[] = [];
  const groups = new Map<number, number>();
  const wantGroup = spots.length > 1;
  for (const s of spots) {
    const idMap = new Map<number, number>();
    for (const p of f.parts) idMap.set(p.id, d.nextId++);
    f.parts.forEach((p, i) => {
      const id = idMap.get(p.id)!;
      let sym = 0;
      if (wantGroup || p.sym) {
        // Copies of the same source part across spots join one group, as do copies inside the fragment.
        const key = p.sym ? -p.sym : p.id;
        if (!groups.has(key)) groups.set(key, d.nextId++);
        sym = groups.get(key)!;
      }
      d.parts.push({
        id,
        type: p.type,
        parent: i === 0 ? s.parent.id : idMap.get(p.parent!)!,
        joint: i === 0 ? s.joint : p.joint,
        pos: add(s.pos, rotY(p.pos, s.yaw)),
        yaw: p.yaw + s.yaw,
        sym,
        ...painted(p.paint),
      });
      if (i === 0) roots.push(id);
    });
  }
  restage(d);
  return roots;
}

/** Start a design from a fragment. */
export function placeRoot(d: Design, f: Fragment): void {
  const idMap = new Map<number, number>();
  for (const p of f.parts) idMap.set(p.id, d.nextId++);
  const groups = new Map<number, number>();
  for (const p of f.parts) {
    let sym = 0;
    if (p.sym) {
      if (!groups.has(p.sym)) groups.set(p.sym, d.nextId++);
      sym = groups.get(p.sym)!;
    }
    d.parts.push({ ...p, id: idMap.get(p.id)!, parent: p.parent === null ? null : idMap.get(p.parent)!, joint: { ...p.joint }, pos: clone(p.pos), sym });
  }
  restage(d);
}

/** Remove a part, everything attached to it, and all symmetric copies. Returns one copy as a fragment. */
export function detach(d: Design, id: number): Fragment | null {
  const p = byId(d, id);
  if (!p) return null;
  const parts = subtree(d, id);
  // Side parts go onto every twin of what they sit on, so only the ones around a single twin count as copies.
  const on = p.joint.kind === 'side' && p.parent !== null ? byId(d, p.parent) : undefined;
  const twins = on && def(on).decoupler !== 'radial' ? siblings(d, on).length : 1;
  const frag: Fragment = {
    copies: Math.max(1, Math.round(siblings(d, p).length / twins)),
    parts: parts.map((q, i) => ({
      ...q,
      parent: i === 0 ? null : q.parent,
      joint: i === 0 ? { kind: 'root' } : { ...q.joint },
      pos: rotY(sub(q.pos, p.pos), -p.yaw),
      yaw: q.yaw - p.yaw,
      // Groups that also had members on the other copies shrink to what this copy holds.
      sym: i === 0 ? 0 : q.sym,
    })),
  };
  const count = new Map<number, number>();
  for (const q of frag.parts) if (q.sym) count.set(q.sym, (count.get(q.sym) ?? 0) + 1);
  for (const q of frag.parts) if (q.sym && count.get(q.sym) === 1) q.sym = 0;
  const gone = new Set<number>();
  for (const s of siblings(d, p)) for (const q of subtree(d, s.id)) gone.add(q.id);
  d.parts = d.parts.filter((q) => !gone.has(q.id));
  d.stages = d.stages.map((s) => s.filter((i) => !gone.has(i))).filter((s) => s.length > 0);
  restage(d);
  return frag;
}

// ---- connectivity ----------------------------------------------------------------------------

export interface Linked { id: number; type: string; parent: number | null; joint: Joint }

/** Does the joint between part `child` and its parent break when decoupler `dec` fires? */
export function severs(parts: Linked[], dec: Linked): number | null {
  const dd = PART[dec.type];
  if (dd.decoupler === 'radial') {
    // The latch leaves with the booster.
    const hull = parts.find((q) => q.parent === dec.id && q.joint.kind === 'side' && q.joint.rev);
    return hull ? hull.id : dec.id;
  }
  if (dd.decoupler === 'stack') {
    const above = neighbourAt(parts, dec, 'top');
    if (!above) return null;
    return above.id === dec.parent ? dec.id : above.id;
  }
  return null;
}

/** Connected groups of parts, ignoring joints whose child id is in `cut`. */
export function components<T extends Linked>(parts: T[], cut: Set<number>): T[][] {
  const adj = new Map<number, number[]>();
  const ids = new Set(parts.map((p) => p.id));
  for (const p of parts) adj.set(p.id, adj.get(p.id) ?? []);
  for (const p of parts) {
    if (p.parent === null || !ids.has(p.parent) || cut.has(p.id)) continue;
    adj.get(p.id)!.push(p.parent);
    adj.get(p.parent)!.push(p.id);
  }
  const map = new Map(parts.map((p) => [p.id, p]));
  const seen = new Set<number>();
  const out: T[][] = [];
  for (const p of parts) {
    if (seen.has(p.id)) continue;
    const comp: T[] = [];
    const stack = [p.id];
    seen.add(p.id);
    while (stack.length) {
      const id = stack.pop()!;
      comp.push(map.get(id)!);
      for (const n of adj.get(id)!) if (!seen.has(n)) { seen.add(n); stack.push(n); }
    }
    out.push(comp);
  }
  return out;
}

/** The part that steers the ship: crewed pods first, then probe cores, then whatever is first. */
export function controlPart<T extends Linked>(parts: T[]): T | undefined {
  return parts.find((p) => PART[p.type].crew && PART[p.type].command) ?? parts.find((p) => PART[p.type].command);
}

/**
 * Default staging. Works outwards from the control part: a stack stage must burn and drop before the
 * engines above it light, side boosters light together with the core and drop when empty, chutes go last.
 */
export function autoStage(d: Design): void {
  const cuts = new Map<number, number>(); // severed child id -> decoupler id
  for (const p of d.parts) {
    const c = severs(d.parts, p);
    if (c !== null) cuts.set(c, p.id);
  }
  const comps = components(d.parts, new Set(cuts.keys()));
  const compOf = new Map<number, number>();
  comps.forEach((c, i) => c.forEach((p) => compOf.set(p.id, i)));
  const root = controlPart(d.parts) ?? d.parts[0];
  if (!root) { d.stages = []; return; }
  const links: { a: number; b: number; dec: number; radial: boolean }[] = [];
  for (const [child, dec] of cuts) {
    const c = byId(d, child)!;
    if (c.parent === null) continue;
    links.push({ a: compOf.get(child)!, b: compOf.get(c.parent)!, dec, radial: def(byId(d, dec)!).decoupler === 'radial' });
  }
  const visited = new Set<number>();
  const engines = (c: number): number[] => comps[c].filter((p) => def(p).engine).map((p) => p.id);
  // Returns the firing order for a segment and everything hanging off it.
  const plan = (c: number): number[][] => {
    visited.add(c);
    const below: { comp: number; dec: number }[] = [];
    const radial: { comp: number; dec: number }[] = [];
    for (const l of links) {
      const o = l.a === c ? l.b : l.b === c ? l.a : -1;
      if (o < 0 || visited.has(o)) continue;
      (l.radial ? radial : below).push({ comp: o, dec: l.dec });
    }
    const stages: number[][] = [];
    const drop: number[] = [];
    for (const b of below) {
      stages.push(...plan(b.comp));
      drop.push(b.dec);
    }
    const ignite = [...drop, ...engines(c)];
    const sideDrop: number[] = [];
    const extra: number[][] = [];
    for (const r of radial) {
      const sub = plan(r.comp);
      if (sub.length) ignite.push(...sub[0]);
      sub.slice(1).forEach((s, i) => (extra[i] = [...(extra[i] ?? []), ...s]));
      sideDrop.push(r.dec);
    }
    if (ignite.length) stages.push(ignite);
    stages.push(...extra);
    if (sideDrop.length) stages.push(sideDrop);
    return stages;
  };
  const stages = plan(compOf.get(root.id)!);
  const chutes = d.parts.filter((p) => def(p).chute).map((p) => p.id);
  if (chutes.length) stages.push(chutes);
  // Anything the walk could not reach still needs a home so the player can move it.
  const have = new Set(stages.flat());
  const rest = d.parts.filter((p) => isStaged(def(p)) && !have.has(p.id)).map((p) => p.id);
  if (rest.length) stages.push(rest);
  d.stages = stages.filter((s) => s.length);
}

/** Keep a hand-edited order, slotting new parts in next to the ones automatic staging would pair them with, or where it would fire them. */
export function restage(d: Design): void {
  if (!d.custom) return autoStage(d);
  const mine = d.stages;
  autoStage(d);
  const auto = d.stages;
  const known = new Set(mine.flat());
  let at = 0;
  for (const row of auto) {
    const fresh = row.filter((id) => !known.has(id));
    const i = mine.findIndex((s) => s.some((id) => row.includes(id)));
    if (i >= 0) { mine[i].push(...fresh); at = i + 1; }
    else if (fresh.length) mine.splice(at++, 0, fresh);
  }
  d.stages = mine;
}

/** Move staged parts into stage `to`, or into a stage of their own inserted there. Marks the order as the player's. */
export function moveToStage(d: Design, ids: number[], to: number, fresh = false): void {
  const set = new Set(ids);
  const rows = d.stages.map((s) => s.filter((i) => !set.has(i)));
  if (fresh) rows.splice(Math.max(0, Math.min(rows.length, to)), 0, [...ids]);
  else {
    if (!rows[to]) return;
    rows[to].push(...ids);
  }
  d.stages = rows.filter((s) => s.length > 0);
  d.custom = true;
}

/** Swap a whole stage with its neighbour. */
export function shiftStage(d: Design, i: number, by: 1 | -1): void {
  const j = i + by;
  if (!d.stages[i] || !d.stages[j]) return;
  [d.stages[i], d.stages[j]] = [d.stages[j], d.stages[i]];
  d.custom = true;
}

export const designCost = (d: Design): number => d.parts.reduce((s, p) => s + def(p).cost, 0);

export interface Issue { level: 'error' | 'warn'; text: string }

export function checkDesign(d: Design): Issue[] {
  const out: Issue[] = [];
  if (!d.parts.length) return [{ level: 'error', text: 'Place a command pod or probe core to begin.' }];
  if (!d.parts.some((p) => def(p).command)) out.push({ level: 'error', text: 'Needs a command pod or probe core.' });
  if (!d.parts.some((p) => def(p).engine)) out.push({ level: 'warn', text: 'No engine: this rocket will stay put.' });
  else if (d.stages.length && !d.stages[0].some((id) => { const p = byId(d, id); return p && def(p).engine; }))
    out.push({ level: 'warn', text: 'The first stage has no engine in it.' });
  if (d.parts.some((p) => def(p).crew) && !d.parts.some((p) => def(p).chute))
    out.push({ level: 'warn', text: 'No parachute: the Bolts will land hard on Tessel.' });
  if (d.parts.some((p) => def(p).decoupler === 'radial' && !d.parts.some((q) => q.parent === p.id)))
    out.push({ level: 'warn', text: 'A side latch is holding nothing. Boosters must sit on the latch to drop away.' });
  return out;
}

/** Validate untrusted JSON (from storage) into a design, or return null. */
export function parseDesign(raw: unknown): Design | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.parts) || !Array.isArray(o.stages)) return null;
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  const ids = new Set<number>();
  const parts: DesignPart[] = [];
  for (const e of o.parts as unknown[]) {
    if (!e || typeof e !== 'object') return null;
    const q = e as Record<string, unknown>;
    const pos = q.pos as Record<string, unknown> | undefined;
    if (!num(q.id) || ids.has(q.id) || typeof q.type !== 'string' || !PARTS.some((k) => k.id === q.type) || !num(q.yaw)) return null;
    if (!pos || !num(pos.x) || !num(pos.y) || !num(pos.z)) return null;
    const j = q.joint as Record<string, unknown> | undefined;
    const isNode = (n: unknown): n is StackNode => n === 'top' || n === 'bottom';
    let joint: Joint;
    if (j?.kind === 'stack' && isNode(j.pn) && isNode(j.cn)) joint = { kind: 'stack', pn: j.pn, cn: j.cn };
    else if (j?.kind === 'side') joint = { kind: 'side' };
    else if (j?.kind === 'root') joint = { kind: 'root' };
    else return null;
    const parent = q.parent === null ? null : num(q.parent) ? q.parent : undefined;
    if (parent === undefined) return null;
    if (parent !== null && !ids.has(parent)) return null; // parents are always listed first, so no cycles
    if ((parent === null) !== (parts.length === 0)) return null;
    ids.add(q.id);
    parts.push({ id: q.id, type: q.type, parent, joint, pos: v3(pos.x, pos.y, pos.z), yaw: q.yaw, sym: num(q.sym) ? q.sym : 0, ...painted(q.paint) });
  }
  const stages: number[][] = [];
  const used = new Set<number>();
  for (const s of o.stages as unknown[]) {
    if (!Array.isArray(s)) return null;
    const row = (s as unknown[]).filter((x): x is number => num(x) && ids.has(x) && !used.has(x));
    row.forEach((x) => used.add(x));
    if (row.length) stages.push(row);
  }
  const missing = parts.filter((p) => isStaged(def(p)) && !used.has(p.id)).map((p) => p.id);
  if (missing.length) stages.push(missing);
  let nextId = 1;
  for (const p of parts) nextId = Math.max(nextId, p.id + 1, p.sym + 1);
  return { name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 40) : 'Untitled Rocket', parts, stages, nextId, custom: o.custom === true };
}
