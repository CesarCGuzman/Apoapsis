/** A vessel in flight: one rigid body assembled from parts. */
import type { BodyId } from './bodies';
import { Design, Joint, components, controlPart, neighbourAt, severs } from './design';
import { PART, PartDef } from './parts';
import { Quat, Sym3, V3, add, addS, cross, qrot, quat, rotY, sub, symInv, v3 } from './vec';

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
  /** metres a leg's shock absorber is pushed in */
  squash: number;
}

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
    const cyo = PART[p.type].crew ? p.pos.y - PART[p.type].h * 0.18 : p.pos.y;
    m += pm;
    cx += p.pos.x * pm;
    cy += cyo * pm;
    cz += p.pos.z * pm;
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
    I.xx += side + pm * (y * y + z * z);
    I.zz += side + pm * (x * x + y * y);
    I.yy += axial + pm * (x * x + z * z);
    I.xy -= pm * x * y;
    I.xz -= pm * x * z;
    I.yz -= pm * y * z;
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
      ad.normal = rotY(v3(0, 0, 1), p.yaw);
      const s = d.fin.span / 2;
      ad.centre = add(p.pos, rotY(v3(0.1, -0.35, 0), p.yaw));
      for (const [x, y] of [[s, -d.h / 2], [s, 0], [-s, -d.h / 2], [-s, d.h / 2]]) ad.points.push(add(p.pos, rotY(v3(x, y, 0), p.yaw)));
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
        ad.points.push(add(p.pos, rotY(v3(0, -d.h / 2, 0), p.yaw)), add(p.pos, rotY(v3(0, d.h / 2, 0), p.yaw)));
      } else if (d.strut && d.side) {
        ad.front = ad.back = 0.01;
        ad.across = 0.12;
      } else {
        const ring = (y: number, r: number): void => {
          const n = r < 0.25 ? 3 : RING;
          for (let i = 0; i < n; i++) ad.points.push(add(p.pos, rotY(v3(r, y, 0), p.yaw + (i * 2 * Math.PI) / n)));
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

export function makeVessel(id: number, name: string, parts: VPart[], stages: number[][], body: BodyId, debris = false): Vessel {
  const v: Vessel = {
    id, name, parts, stages, body, debris,
    pos: v3(), vel: v3(), q: quat(), w: v3(), legsDown: false, rest: null, age: 0,
    com: v3(), mass: 1, inertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 }, invInertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 },
    aero: [], fuelGroups: new Map(), size: 1,
  };
  updateMass(v, false);
  updateShape(v);
  return v;
}

export function vesselFromDesign(d: Design, id = 1): Vessel {
  const parts: VPart[] = d.parts.map((p) => {
    const pd = PART[p.type];
    return {
      id: p.id, type: p.type, parent: p.parent, joint: { ...p.joint } as Joint, pos: { ...p.pos }, yaw: p.yaw,
      fuel: pd.fuel, ablator: pd.ablator ?? 0, temp: 290, lit: false, chute: 'stowed', open: 0, leg: 0, squash: 0,
    };
  });
  return makeVessel(id, d.name, parts, d.stages.map((s) => [...s]), 'tessel');
}

/** World offset from the centre of mass to a point given in the vessel frame. */
export const armOf = (v: Vessel, p: V3): V3 => qrot(v.q, sub(p, v.com));

/** Split a vessel into its connected pieces after `cut` joints broke or parts vanished. */
export function splitVessel(v: Vessel, cut: Set<number>, nextId: () => number): { main: Vessel; pieces: Vessel[] } {
  const comps = components(v.parts, cut);
  const ctl = controlPart(v.parts);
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
    return n;
  };
  const pieces: Vessel[] = [];
  let main = v;
  comps.forEach((c, i) => {
    if (i === mainIdx) main = build(c, v.id, v.debris);
    else pieces.push(build(c, nextId(), true));
  });
  return { main, pieces };
}

/** Rebuild derived fields after loading a saved vessel. */
export function reviveVessel(s: Omit<Vessel, 'com' | 'mass' | 'inertia' | 'invInertia' | 'aero' | 'fuelGroups' | 'size'>): Vessel {
  const v = makeVessel(s.id, s.name, s.parts.map((p) => ({ ...p })), s.stages.map((x) => [...x]), s.body, s.debris);
  v.pos = { ...s.pos };
  v.vel = { ...s.vel };
  v.q = { ...s.q };
  v.w = { ...s.w };
  v.legsDown = s.legsDown;
  v.rest = s.rest ? { pos: { ...s.rest.pos }, q: { ...s.rest.q }, water: s.rest.water } : null;
  v.age = s.age;
  return v;
}

export const totalFuel = (v: Vessel): number => v.parts.reduce((s, p) => s + p.fuel, 0);
