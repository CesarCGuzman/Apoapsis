/** A vessel in flight: one rigid body assembled from parts. */
import { BODIES, BodyId } from './bodies';
import { Design, DockNode, Joint, components, controlPart, neighbourAt, painted, severs } from './design';
import { PART, PartDef } from './parts';
import type { FlightLog } from './sim';
import type { ManeuverNode } from './trajectory';
import { Quat, Sym3, V3, add, addS, cross, qbetween, qconj, qmul, qnorm, qrot, qrotInv, quat, rotY, scale, sub, symInv, symMul, v3 } from './vec';

export type ChuteState = 'stowed' | 'armed' | 'reefed' | 'open' | 'gone';

export interface VPart {
  id: number;
  type: string;
  parent: number | null;
  joint: Joint;
  pos: V3;
  yaw: number;
  fuel: number;
  ablator: number;
  temp: number;
  lit: boolean;
  chute: ChuteState;
  /** canopy inflation 0..1 */
  open: number;
  /** leg extension 0..1 */
  leg: number;
  /** names of the Bolts sitting in it; full when missing */
  crew?: string[];
  /** paint scheme, a place in COATS */
  paint?: number;
  /** metres a leg's shock absorber is pushed in */
  squash: number;
  /** how the part is turned when it joined by docking; it then points some other way than the ship's nose */
  fq?: Quat;
  /** an engine kept quiet while docked, because it would push the wrong way */
  off?: boolean;
}

/** Turn a direction or offset from the part's own frame into the vessel frame. */
export const partRot = (p: VPart, v: V3): V3 => (p.fq ? qrot(p.fq, rotY(v, p.yaw)) : rotY(v, p.yaw));
const UP = v3(0, 1, 0);
/** Which way the part's top points, vessel frame. */
export const partUp = (p: VPart): V3 => (p.fq ? qrot(p.fq, UP) : UP);

/** What a ship remembers while the player flies another one. */
export interface ShipMeta { log: FlightLog; launched: number | null; flight: number; nodes: ManeuverNode[] }

/** Geometry-derived coefficients that only change when parts come or go. */
export interface AeroPart {
  id: number;
  def: PartDef;
  part: VPart;
  /** drag areas (Cd * A) for flow from the nose, from the tail and across the side */
  front: number;
  back: number;
  across: number;
  /** slender-body normal force slope area */
  slope: number;
  /** fin normal in the vessel frame */
  normal: V3 | null;
  /** where air loads act; swept fins carry theirs low and outboard */
  centre: V3;
  /** points that can touch the ground, vessel frame */
  points: V3[];
  /** flow exposure 0..1 for heating, refreshed periodically */
  exposed: number;
}

export interface Rest {
  /** pose in the body-fixed frame */
  pos: V3;
  q: Quat;
  water: boolean;
}

export interface Vessel {
  id: number;
  name: string;
  parts: VPart[];
  stages: number[][];
  body: BodyId;
  /** centre of mass position and velocity relative to the current body, inertial axes */
  pos: V3;
  vel: V3;
  q: Quat;
  /** angular velocity, vessel frame */
  w: V3;
  legsDown: boolean;
  rest: Rest | null;
  debris: boolean;
  age: number;
  /** the part it is flown from, once docking has made that a question */
  ctl?: number;
  meta?: ShipMeta;
  /** the world a Bolt last stood on since stepping outside */
  stood?: BodyId;
  /** ships that docked with this one and became part of it */
  was?: number[];
  /** the ship this one was undocked from */
  from?: number;
  /** when pos and vel were true, for a ship parked in space */
  at?: number;
  // ---- derived, never saved
  com: V3;
  mass: number;
  inertia: Sym3;
  invInertia: Sym3;
  aero: AeroPart[];
  /** engine/tank groups */
  fuelGroups: Map<number, VPart[]>;
  size: number;
}

export const pdef = (p: { type: string }): PartDef => PART[p.type];

export function partMass(p: VPart): number {
  const d = PART[p.type];
  return d.mass + p.fuel + p.ablator;
}

/** Recompute mass, centre of mass and inertia tensor. Keeps the hull fixed in space as the centre moves. */
export function updateMass(v: Vessel, shift = true): void {
  let m = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of v.parts) {
    const pm = partMass(p);
    // Crew cabins carry their weight low.
    const o = PART[p.type].crew ? -PART[p.type].h * 0.18 : 0;
    const a = o ? partUp(p) : UP;
    m += pm;
    cx += (p.pos.x + a.x * o) * pm;
    cy += (p.pos.y + a.y * o) * pm;
    cz += (p.pos.z + a.z * o) * pm;
  }
  const com = v3(cx / m, cy / m, cz / m);
  if (shift) {
    const d = qrot(v.q, sub(com, v.com));
    v.pos = add(v.pos, d);
    v.vel = add(v.vel, cross(qrot(v.q, v.w), d));
  }
  v.com = com;
  v.mass = m;
  const I: Sym3 = { xx: 0, yy: 0, zz: 0, xy: 0, xz: 0, yz: 0 };
  for (const p of v.parts) {
    const d = PART[p.type];
    const pm = partMass(p);
    const x = p.pos.x - com.x;
    const y = p.pos.y - com.y;
    const z = p.pos.z - com.z;
    const side = pm * ((d.r * d.r) / 4 + (d.h * d.h) / 12);
    const axial = (pm * d.r * d.r) / 2;
    const a = partUp(p);
    const k = axial - side;
    I.xx += side + k * a.x * a.x + pm * (y * y + z * z);
    I.zz += side + k * a.z * a.z + pm * (x * x + y * y);
    I.yy += side + k * a.y * a.y + pm * (x * x + z * z);
    I.xy += k * a.x * a.y - pm * x * y;
    I.xz += k * a.x * a.z - pm * x * z;
    I.yz += k * a.y * a.z - pm * y * z;
  }
  v.inertia = I;
  v.invInertia = symInv(I);
}

const RING = 8;

/** Local foot position of a landing leg at extension k, part frame. */
export function legFoot(d: PartDef, k: number): V3 {
  const L = d.leg!;
  // Swings from folded up against the hull to planted out and down.
  const hipY = 0.45;
  const len = Math.hypot(L.reach, L.drop + hipY);
  const end = Math.atan2(L.reach, L.drop + hipY);
  const th = Math.PI - 0.16 - k * (Math.PI - 0.16 - end);
  return v3(-d.r + 0.1 + Math.sin(th) * len * (0.72 + 0.28 * k), hipY - Math.cos(th) * len * (0.72 + 0.28 * k), 0);
}

export function updateShape(v: Vessel): void {
  v.aero = [];
  let size = 1;
  for (const p of v.parts) {
    const d = PART[p.type];
    const top = neighbourAt(v.parts, p, 'top');
    const bottom = neighbourAt(v.parts, p, 'bottom');
    const A = Math.PI * d.r * d.r;
    const At = Math.PI * d.rTop * d.rTop;
    const ad: AeroPart = { id: p.id, def: d, part: p, front: 0, back: 0, across: 0, slope: 0, normal: null, centre: p.pos, points: [], exposed: 0 };
    if (d.fin) {
      ad.front = ad.back = d.fin.area * 0.018;
      ad.normal = partRot(p, v3(0, 0, 1));
      const s = d.fin.span / 2;
      ad.centre = add(p.pos, partRot(p, v3(0.1, -0.35, 0)));
      for (const [x, y] of [[s, -d.h / 2], [s, 0], [-s, -d.h / 2], [-s, d.h / 2]]) ad.points.push(add(p.pos, partRot(p, v3(x, y, 0))));
    } else {
      const coverTop = top ? Math.PI * Math.min(d.rTop, PART[top.type].r) ** 2 : 0;
      const coverBot = bottom ? Math.PI * Math.min(d.r, PART[bottom.type].rTop) ** 2 : 0;
      const half = Math.atan2(d.r - d.rTop, d.h);
      const cone = 0.1 + 0.7 * Math.sin(half) ** 2;
      ad.front = Math.max(0, A - At) * cone + Math.max(0, At - coverTop) * 0.75 + Math.max(0, A - coverBot) * 0.1;
      ad.back = Math.max(0, A - coverBot) * 1.05 + Math.max(0, At - coverTop) * 0.1;
      ad.across = (d.r + d.rTop) * d.h * 1.05;
      ad.slope = 2 * Math.max(0, A - At);
      if (d.nodes.length === 0) ad.slope = 0;
      if (d.leg) {
        ad.front = ad.back = 0.03;
        ad.across = 0.2;
        ad.points.push(add(p.pos, partRot(p, v3(0, -d.h / 2, 0))), add(p.pos, partRot(p, v3(0, d.h / 2, 0))));
      } else if (d.wheel) {
        ad.front = ad.back = 0.08;
        ad.across = 0.25;
        ad.points.push(add(p.pos, partRot(p, v3(d.wheel.out, -d.wheel.drop, 0))));
      } else if (d.gauge) {
        ad.front = ad.back = 0.02;
        ad.across = 0.06;
        ad.points.push(add(p.pos, partRot(p, v3(d.r, 0, 0))));
      } else if (d.strut && d.side) {
        ad.front = ad.back = 0.01;
        ad.across = 0.12;
      } else {
        const ring = (y: number, r: number): void => {
          const n = r < 0.25 ? 3 : RING;
          for (let i = 0; i < n; i++) ad.points.push(add(p.pos, partRot(p, rotY(v3(r, y, 0), (i * 2 * Math.PI) / n))));
        };
        if (!bottom || PART[bottom.type].rTop < d.r - 0.05) ring(-d.h / 2, d.engine && !d.engine.solid ? Math.max(d.engine.exit, d.r * 0.8) : d.r);
        if (!top || PART[top.type].r < d.rTop - 0.05) ring(d.h / 2, d.rTop);
      }
    }
    v.aero.push(ad);
    size = Math.max(size, Math.hypot(p.pos.x - v.com.x, p.pos.y - v.com.y, p.pos.z - v.com.z) + Math.hypot(d.r, d.h / 2) + (d.leg ? 0.8 : 0));
  }
  v.size = size;
  // Fuel cannot cross a decoupler, so tanks and engines pair up inside each segment.
  const cuts = new Set<number>();
  for (const p of v.parts) {
    const c = severs(v.parts, p);
    if (c !== null) cuts.add(c);
  }
  v.fuelGroups = new Map();
  for (const comp of components(v.parts, cuts)) {
    const tanks = comp.filter((p) => PART[p.type].fuel > 0 && !PART[p.type].engine?.solid);
    for (const p of comp) {
      const e = PART[p.type].engine;
      if (e) v.fuelGroups.set(p.id, e.solid ? [p] : tanks);
    }
  }
}

/** Engines that point along the ship's nose may fire; any others would only fight them. */
export function trimEngines(v: Vessel): void {
  for (const p of v.parts) {
    if (!PART[p.type].engine || PART[p.type].engine!.solid) continue;
    if (partUp(p).y > 0.95) delete p.off;
    else p.off = true;
  }
}

export function makeVessel(id: number, name: string, parts: VPart[], stages: number[][], body: BodyId, debris = false): Vessel {
  const v: Vessel = {
    id, name, parts, stages, body, debris,
    pos: v3(), vel: v3(), q: quat(), w: v3(), legsDown: false, rest: null, age: 0,
    com: v3(), mass: 1, inertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 }, invInertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 },
    aero: [], fuelGroups: new Map(), size: 1,
  };
  trimEngines(v);
  updateMass(v, false);
  updateShape(v);
  return v;
}

export function vesselFromDesign(d: Design, id = 1): Vessel {
  const parts: VPart[] = d.parts.map((p) => {
    const pd = PART[p.type];
    return {
      id: p.id, type: p.type, parent: p.parent, joint: { ...p.joint } as Joint, pos: { ...p.pos }, yaw: p.yaw,
      fuel: pd.fuel, ablator: pd.ablator ?? 0, temp: 290, lit: false, chute: 'stowed', open: 0, leg: 0, squash: 0, ...painted(p.paint),
    };
  });
  return makeVessel(id, d.name, parts, d.stages.map((s) => [...s]), 'tessel');
}

/** World offset from the centre of mass to a point given in the vessel frame. */
export const armOf = (v: Vessel, p: V3): V3 => qrot(v.q, sub(p, v.com));

/** Split a vessel into its connected pieces after `cut` joints broke or parts vanished. */
export function splitVessel(v: Vessel, cut: Set<number>, nextId: () => number): { main: Vessel; pieces: Vessel[] } {
  const comps = components(v.parts, cut);
  const ctl = v.parts.find((p) => p.id === v.ctl) ?? controlPart(v.parts);
  let mainIdx = comps.findIndex((c) => ctl && c.includes(ctl));
  if (mainIdx < 0) mainIdx = 0;
  const origin = addS(v.pos, qrot(v.q, v.com), -1);
  const wWorld = qrot(v.q, v.w);
  const build = (comp: VPart[], id: number, debris: boolean): Vessel => {
    const ids = new Set(comp.map((p) => p.id));
    for (const p of comp) {
      if (p.parent !== null && (!ids.has(p.parent) || cut.has(p.id))) {
        p.parent = null;
        p.joint = { kind: 'root' };
      }
    }
    const stages = v.stages.map((s) => s.filter((i) => ids.has(i)));
    const n = makeVessel(id, v.name, comp, debris ? [] : stages, v.body, debris);
    n.q = { ...v.q };
    n.w = { ...v.w };
    const off = qrot(v.q, n.com);
    n.pos = add(origin, off);
    n.vel = add(v.vel, cross(wWorld, sub(n.pos, v.pos)));
    n.legsDown = v.legsDown;
    n.age = debris ? 0 : v.age;
    if (v.ctl !== undefined && ids.has(v.ctl)) n.ctl = v.ctl;
    if (id === v.id) { if (v.was) n.was = v.was; if (v.from !== undefined) n.from = v.from; } else n.from = v.from ?? v.id;
    return straighten(n);
  };
  const pieces: Vessel[] = [];
  let main = v;
  comps.forEach((c, i) => {
    if (i === mainIdx) main = build(c, v.id, v.debris);
    else pieces.push(build(c, nextId(), true));
  });
  return { main, pieces };
}

/** A piece that came along sideways or upside down gets a frame of its own again, with its pod's nose up. */
export function straighten(v: Vessel): Vessel {
  const c = v.parts.find((p) => p.id === v.ctl) ?? controlPart(v.parts) ?? v.parts[0];
  if (!c?.fq) return v;
  const f = c.fq;
  const inv = qconj(f);
  for (const p of v.parts) {
    p.pos = qrot(inv, p.pos);
    const q = qnorm(qmul(inv, p.fq ?? quat()));
    if (Math.hypot(q.x, q.y, q.z) < 1e-4) delete p.fq;
    else p.fq = q;
  }
  const w = qrotInv(f, v.w);
  v.com = qrot(inv, v.com);
  v.q = qnorm(qmul(v.q, f));
  v.w = w;
  trimEngines(v);
  updateMass(v, false);
  updateShape(v);
  return v;
}

// ---- docking ---------------------------------------------------------------------------------

export interface DockFace { part: VPart; node: DockNode; pos: V3; dir: V3 }

/** Free faces of the docking ports on a ship, vessel frame. */
export function dockFaces(v: Vessel): DockFace[] {
  const out: DockFace[] = [];
  for (const p of v.parts) {
    const d = PART[p.type];
    if (!d.dock) continue;
    const faces: [DockNode, V3, number][] = d.dock === 'side' ? [['side', v3(1, 0, 0), d.r]] : [['top', v3(0, 1, 0), d.h / 2], ['bottom', v3(0, -1, 0), d.h / 2]];
    for (const [node, n, off] of faces) {
      if (neighbourAt(v.parts, p, node)) continue;
      const dir = partRot(p, n);
      out.push({ part: p, node, pos: addS(p.pos, dir, off), dir });
    }
  }
  return out;
}

/** Hang the whole tree from another of its parts. */
export function reroot(parts: VPart[], id: number): void {
  let cur = parts.find((p) => p.id === id)!;
  let above = cur.parent;
  let link = cur.joint;
  cur.parent = null;
  cur.joint = { kind: 'root' };
  while (above !== null) {
    const up = parts.find((p) => p.id === above)!;
    const next = up.parent;
    const nextLink = up.joint;
    up.parent = cur.id;
    if (link.kind === 'stack') up.joint = { kind: 'stack', pn: link.cn, cn: link.pn };
    else if (link.kind === 'dock') up.joint = { kind: 'dock', pn: link.cn, cn: link.pn, a: link.b, b: link.a };
    else if (link.kind === 'side') up.joint = link.rev ? { kind: 'side' } : { kind: 'side', rev: true };
    cur = up;
    above = next;
    link = nextLink;
  }
}

/** Join ship `b` to ship `a` at two port faces. `a` keeps its frame; momentum is kept too. */
export function joinVessels(a: Vessel, fa: DockFace, b: Vessel, fb: DockFace, nextId: () => number): void {
  // Spin about the common centre of mass. Taken about the planet, the few centimetres the ports are pulled together
  // would count at orbital speed and set the pair whirling.
  const turn = add(add(qrot(a.q, symMul(a.inertia, a.w)), qrot(b.q, symMul(b.inertia, b.w))),
    scale(cross(sub(b.pos, a.pos), sub(b.vel, a.vel)), (a.mass * b.mass) / (a.mass + b.mass)));
  const mom = add(scale(a.vel, a.mass), scale(b.vel, b.mass));
  const r0 = qmul(qconj(a.q), b.q);
  const R = qnorm(qmul(qbetween(qrot(r0, fb.dir), scale(fa.dir, -1)), r0));
  const same = Math.hypot(R.x, R.y, R.z) < 1e-4;
  a.ctl ??= (controlPart(a.parts) ?? a.parts[0]).id;
  reroot(b.parts, fb.part.id);
  fb.part.parent = fa.part.id;
  fb.part.joint = { kind: 'dock', pn: fa.node, cn: fb.node, a: a.name, b: b.name };
  const at = fb.pos;
  const ids = new Map(b.parts.map((p) => [p.id, nextId()]));
  for (const p of b.parts) {
    p.pos = add(fa.pos, qrot(R, sub(p.pos, at)));
    if (!same) {
      p.fq = qnorm(qmul(R, p.fq ?? quat()));
      if (Math.hypot(p.fq.x, p.fq.y, p.fq.z) < 1e-4) delete p.fq;
    }
    p.id = ids.get(p.id)!;
    if (p !== fb.part) p.parent = ids.get(p.parent!)!;
  }
  a.stages = [...a.stages, ...b.stages.map((s) => s.map((i) => ids.get(i)!)).filter((s) => s.length)];
  a.parts.push(...b.parts);
  a.rest = null;
  trimEngines(a);
  updateMass(a, true);
  updateShape(a);
  a.vel = scale(mom, 1 / a.mass);
  a.w = symMul(a.invInertia, qrotInv(a.q, turn));
}

/** Joints that can be let go on command, newest first. */
export function dockLinks(v: Vessel): { child: number; a: string; b: string }[] {
  const out: { child: number; a: string; b: string }[] = [];
  for (const p of v.parts) {
    if (p.joint.kind === 'dock') out.push({ child: p.id, a: p.joint.a, b: p.joint.b });
    else if (p.joint.kind === 'stack' && PART[p.type].dock) {
      const up = v.parts.find((q) => q.id === p.parent);
      if (up && PART[up.type].dock) out.push({ child: p.id, a: v.name, b: v.name });
    }
  }
  return out.sort((x, y) => y.child - x.child);
}

/** The parts on either side of a docked joint: the ship it hangs from, and the one that hangs. */
export function dockSides(v: Vessel, child: number): { a: VPart[]; b: VPart[] } {
  const b = new Set([child]);
  for (let n = 0; n !== b.size;) { n = b.size; for (const p of v.parts) if (p.parent !== null && b.has(p.parent)) b.add(p.id); }
  return { a: v.parts.filter((p) => !b.has(p.id)), b: v.parts.filter((p) => b.has(p.id)) };
}
const liquid = (p: VPart): boolean => PART[p.type].fuel > 0 && !PART[p.type].engine?.solid;
export const fuelOf = (list: VPart[]): { fuel: number; cap: number } => {
  let fuel = 0;
  let cap = 0;
  for (const p of list) if (liquid(p)) { fuel += p.fuel; cap += PART[p.type].fuel; }
  return { fuel, cap };
};
/** Pump propellant between two docked ships. */
export function pump(v: Vessel, child: number, how: 'a' | 'b' | 'even'): void {
  const { a, b } = dockSides(v, child);
  const A = fuelOf(a);
  const B = fuelOf(b);
  const all = A.fuel + B.fuel;
  const toA = how === 'a' ? Math.min(A.cap, all) : how === 'b' ? all - Math.min(B.cap, all) : (all * A.cap) / Math.max(1, A.cap + B.cap);
  const fill = (list: VPart[], cap: number, n: number): void => { for (const p of list) if (liquid(p)) p.fuel = cap > 0 ? (PART[p.type].fuel * n) / cap : 0; };
  fill(a, A.cap, toA);
  fill(b, B.cap, all - toA);
  updateMass(v);
}

/** Rebuild derived fields after loading a saved vessel. */
export function reviveVessel(s: Omit<Vessel, 'com' | 'mass' | 'inertia' | 'invInertia' | 'aero' | 'fuelGroups' | 'size'>): Vessel {
  const v = makeVessel(s.id, s.name, s.parts.map((p) => ({ ...p, lit: p.lit === true })), s.stages.map((x) => [...x]), s.body, s.debris);
  v.pos = { ...s.pos };
  v.vel = { ...s.vel };
  v.q = { ...s.q };
  v.w = { ...s.w };
  v.legsDown = s.legsDown;
  if (s.stood) v.stood = s.stood;
  if (Array.isArray(s.was)) v.was = [...s.was];
  if (s.from !== undefined) v.from = s.from;
  v.rest = s.rest ? { pos: { ...s.rest.pos }, q: { ...s.rest.q }, water: s.rest.water } : null;
  v.age = s.age;
  if (s.ctl !== undefined) v.ctl = s.ctl;
  if (s.meta && typeof s.meta.log === 'object' && s.meta.log && Array.isArray(s.meta.nodes)) v.meta = s.meta;
  if (s.at !== undefined) v.at = s.at;
  return v;
}

const JOINTS = ['root', 'stack', 'side', 'dock'];
/** Can this ship from storage be used? */
export function soundVessel(s: Parameters<typeof reviveVessel>[0] | null): boolean {
  const ok = (v: unknown, ...more: string[]): boolean => !!v && typeof v === 'object' && ['x', 'y', 'z', ...more].every((k) => Number.isFinite((v as Record<string, number>)[k]));
  return !!s && Object.hasOwn(BODIES, s.body) && ok(s.pos) && ok(s.vel) && ok(s.w) && ok(s.q, 'w') && (!s.rest || (ok(s.rest.pos) && ok(s.rest.q, 'w')))
    && Array.isArray(s.stages) && s.stages.every((x) => Array.isArray(x)) && Array.isArray(s.parts) && s.parts.length > 0
    && s.parts.every((p) => p && Object.hasOwn(PART, p.type) && ok(p.pos) && Number.isFinite(p.fuel) && JOINTS.includes(p.joint?.kind));
}

export const totalFuel = (v: Vessel): number => v.parts.reduce((s, p) => s + p.fuel, 0);
