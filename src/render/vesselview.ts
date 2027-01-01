/** Draws a rocket: hull parts plus everything that moves, burns or glows. */
import * as THREE from 'three';
import { coatOf } from '../core/coats';
import type { DesignPart } from '../core/design';
import { neighbourAt } from '../core/design';
import { crewOf } from '../core/crew';
import { PART } from '../core/parts';
import { V3, v3 } from '../core/vec';
import { VPart, Vessel, legFoot, partRot } from '../core/vessel';
import { C, Model, paint, vec } from './build';
import { boltGeometry, canopyGeometry, footGeometry, legGeometry, partGeometry, shroudGeometry, tyreGeometry } from './partmesh';
import { Plume } from './effects';

export const HULL = paint();
const LINE = new THREE.LineBasicMaterial({ color: 0x4a3b30 });

const Y = new THREE.Vector3(0, 1, 0);

type AnyPart = DesignPart | VPart;

/** Interstage cover for a decoupler that has an engine directly above it. */
export function shroudFor(parts: AnyPart[], p: AnyPart): THREE.Mesh | null {
  const d = PART[p.type];
  if (d.decoupler !== 'stack') return null;
  const up = neighbourAt(parts, p, 'top');
  if (!up) return null;
  const e = PART[up.type];
  if (!e.engine || e.engine.solid) return null;
  const over = neighbourAt(parts, up, 'top');
  const rTop = over ? PART[over.type].r : e.rTop;
  const m = new THREE.Mesh(shroudGeometry(d.r, rTop, e.h, coatOf(p.paint)), HULL);
  m.position.y = d.h / 2;
  return m;
}

export function partObject(p: AnyPart, parts: AnyPart[]): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(partGeometry(p.type, coatOf(p.paint)), HULL);
  body.castShadow = body.receiveShadow = true;
  body.name = 'hull';
  g.add(body);
  const s = shroudFor(parts, p);
  if (s) {
    s.name = 'shroud';
    s.castShadow = s.receiveShadow = true;
    g.add(s);
  }
  if (PART[p.type].leg) {
    const strut = new THREE.Mesh(legGeometry(coatOf(p.paint)), HULL);
    const foot = new THREE.Mesh(footGeometry(coatOf(p.paint)), HULL);
    strut.name = 'strut';
    foot.name = 'foot';
    strut.castShadow = foot.castShadow = true;
    g.add(strut, foot);
    poseLeg(g, p.type, 0, 0);
  }
  const wh = PART[p.type].wheel;
  if (wh) {
    const tyre = new THREE.Mesh(tyreGeometry(wh.r, coatOf(p.paint)), HULL);
    tyre.name = 'tyre';
    tyre.rotation.order = 'YXZ';
    tyre.position.set(wh.out, wh.r - wh.drop, 0);
    tyre.castShadow = tyre.receiveShadow = true;
    const k = wh.r > 0.5 ? 1.7 : 1;
    const hip = -0.24 * (k > 1 ? 1.1 : 1);
    const fork = new THREE.Mesh(new Model().bar(vec(0, hip, 0.13 * k), vec(0, wh.r - wh.drop, 0.13 * k), 0.03 * k, C.steel).bar(vec(0, hip, -0.13 * k), vec(0, wh.r - wh.drop, -0.13 * k), 0.03 * k, C.steel).box(0.09 * k, 0.05 * k, 0.32 * k, C.dark, 0, hip - 0.02, 0).build(), HULL);
    fork.name = 'fork';
    fork.position.x = wh.out;
    fork.castShadow = true;
    g.add(tyre, fork);
  }
  if (p.type === 'seat') {
    const rider = new THREE.Mesh(boltGeometry('Nib'), HULL);
    rider.name = 'rider';
    rider.position.set(-0.02, 0.0, 0);
    rider.castShadow = true;
    g.add(rider);
  }
  g.position.set(p.pos.x, p.pos.y, p.pos.z);
  g.quaternion.copy(turnOf(p));
  g.userData.part = p.id;
  return g;
}

/** How a part is turned inside its ship. */
function turnOf(p: AnyPart): THREE.Quaternion {
  const y = new THREE.Quaternion().setFromAxisAngle(Y, p.yaw);
  const f = (p as VPart).fq;
  return f ? new THREE.Quaternion(f.x, f.y, f.z, f.w).multiply(y) : y;
}

export function poseLeg(g: THREE.Object3D, type: string, k: number, squash: number): void {
  const d = PART[type];
  const f = legFoot(d, k);
  const strut = g.getObjectByName('strut')!;
  const foot = g.getObjectByName('foot')!;
  const hip = new THREE.Vector3(0, 0.45, 0);
  const end = new THREE.Vector3(f.x, f.y + squash, f.z);
  const dir = end.clone().sub(hip);
  strut.position.copy(hip);
  strut.scale.set(1, dir.length(), 1);
  strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  foot.position.copy(end);
  foot.rotation.z = (1 - k) * -2.6;
}

export interface FlightLook {
  throttle: number;
  /** 0..1 of sea-level pressure */
  pressure: number;
  steer: V3;
  time: number;
  /** air velocity direction in the vessel frame, for parachutes */
  wind: V3 | null;
  /** how briskly a Bolt is walking, 0..1 */
  walk?: number;
}

export class VesselView {
  /** Origin at the centre of mass; children sit in the vessel frame. */
  readonly group = new THREE.Group();
  private hull = new THREE.Group();
  private parts = new Map<number, THREE.Group>();
  private plumes = new Map<number, Plume>();
  private chutes = new Map<number, { canopy: THREE.Mesh; lines: THREE.LineSegments }>();
  private hot = new Map<number, THREE.MeshStandardMaterial>();
  private key = '';

  constructor() {
    this.group.add(this.hull);
  }

  sync(v: Vessel): void {
    const key = v.parts.map((p) => `${p.id}:${p.parent}`).join();
    if (key !== this.key) {
      this.key = key;
      this.clear();
      for (const p of v.parts) {
        const g = partObject(p, v.parts);
        if (p.type === 'bolt') (g.children[0] as THREE.Mesh).geometry = boltGeometry(v.name);
        this.hull.add(g);
        this.parts.set(p.id, g);
        const e = PART[p.type].engine;
        if (e) {
          const plume = new Plume(p.type === 'kiln' ? 0.44 : e.exit, !!e.solid, e.ispSea < 200 && !e.solid);
          plume.group.position.y = -PART[p.type].h / 2;
          if (p.type === 'kiln' || p.type === 'griddle') plume.spread4(0.6);
          g.add(plume.group);
          this.plumes.set(p.id, plume);
        }
      }
    }
    this.hull.position.set(-v.com.x, -v.com.y, -v.com.z);
  }

  private clock = 0;
  private stride = 0;
  update(v: Vessel, look: FlightLook, hasFuel: (p: VPart) => boolean): void {
    const dt = Math.min(0.1, Math.max(0, look.time - this.clock));
    this.clock = look.time;
    if (v.parts.length === 1 && v.parts[0].type === 'bolt') {
      const k = look.walk ?? 0;
      this.stride += dt * (5 + 6 * k);
      const s = Math.sin(this.stride);
      this.hull.rotation.set(s * 0.17 * k, Math.cos(this.stride) * 0.12 * k, -0.1 * k, 'YXZ');
      this.hull.position.y += Math.abs(s) * 0.05 * k;
    }
    for (const p of v.parts) {
      const g = this.parts.get(p.id);
      if (!g) continue;
      const d = PART[p.type];
      const hullMesh = g.children[0] as THREE.Mesh;
      if (p.type === 'seat') {
        const rider = g.getObjectByName('rider') as THREE.Mesh;
        const who = crewOf(p)[0];
        rider.visible = !!who;
        if (who) rider.geometry = boltGeometry(who);
      }
      if (d.leg) poseLeg(g, p.type, p.leg, p.squash);
      if (d.wheel) {
        const tyre = g.getObjectByName('tyre')!;
        const fork = g.getObjectByName('fork')!;
        tyre.position.y = d.wheel.r - d.wheel.drop + p.squash;
        const go = look.wind ? new THREE.Vector3(look.wind.x, 0, look.wind.z).applyQuaternion(turnOf(p).invert()) : null;
        const sp = go ? go.length() : 0;
        if (go && sp > 0.15 && sp < 60) {
          // Swing round to the way it rolls, by the shorter side.
          let off = Math.atan2(-go.z, go.x) - tyre.rotation.y;
          off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
          tyre.rotation.y += off * Math.min(1, dt * 9);
          tyre.rotation.z -= (sp * dt) / d.wheel.r;
        }
        fork.rotation.y = tyre.rotation.y;
      }
      if (d.fin?.steer) {
        const s = look.steer;
        const n = partRot(p, v3(0, 0, 1));
        const nx = n.x;
        const nz = n.z;
        hullMesh.rotation.x = 0.22 * Math.max(-1, Math.min(1, (s.x * nz + s.z * -nx) * 1 + s.y));
      }
      if (d.engine) {
        const pl = this.plumes.get(p.id)!;
        const k = p.lit && !p.off && hasFuel(p) ? (d.engine.solid ? 1 : look.throttle) : 0;
        pl.update(k, look.pressure, look.time);
        const tilt = (d.engine.gimbal * Math.PI) / 180;
        const a = -p.yaw;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        // Pivot the exhaust with the commanded gimbal.
        const gx = -look.steer.x * tilt * (k > 0 ? 1 : 0);
        const gz = -look.steer.z * tilt * (k > 0 ? 1 : 0);
        pl.group.rotation.set(gx * c - gz * sn, 0, gx * sn + gz * c);
      }
      this.glow(p, hullMesh);
      if (d.chute) this.chute(p, g, look.wind);
    }
  }

  private glow(p: VPart, mesh: THREE.Mesh): void {
    const k = Math.min(1, Math.max(0, (p.temp - 620) / 1500));
    if (k <= 0.01) {
      if (this.hot.has(p.id)) {
        mesh.material = HULL;
        this.hot.get(p.id)!.dispose();
        this.hot.delete(p.id);
      }
      return;
    }
    let m = this.hot.get(p.id);
    if (!m) {
      m = HULL.clone();
      this.hot.set(p.id, m);
      mesh.material = m;
    }
    m.emissive.setRGB(1.1 * k, 0.28 * k * k, 0.05 * k ** 4);
    m.emissiveIntensity = 1.6;
  }

  private chute(p: VPart, g: THREE.Group, wind: V3 | null): void {
    const out = p.chute === 'reefed' || p.chute === 'open';
    let c = this.chutes.get(p.id);
    if (!out || !wind) {
      if (c) {
        g.remove(c.canopy, c.lines);
        this.pack(c);
        this.chutes.delete(p.id);
      }
      return;
    }
    if (!c) {
      // The cloth and its lining lie in the same place, so each may only show its own side. Drawn from both, they flicker.
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, side: THREE.FrontSide, shadowSide: THREE.DoubleSide });
      const canopy = new THREE.Mesh(canopyGeometry(coatOf(p.paint)), mat);
      canopy.castShadow = true;
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 6), 3));
      const lines = new THREE.LineSegments(lg, LINE);
      lines.frustumCulled = false;
      canopy.frustumCulled = false;
      g.add(canopy, lines);
      c = { canopy, lines };
      this.chutes.set(p.id, c);
    }
    const area = PART[p.type].chute!.area;
    const big = area > 1000 ? 11.5 : area > 450 ? 7.2 : 6.4;
    const r = p.chute === 'reefed' ? 0.35 + 0.75 * p.open : 1.1 + (big - 1.1) * p.open ** 1.2;
    const L = 3 + r * 1.7;
    // Trail downwind of the mount, in the part's own frame.
    const dir = new THREE.Vector3(-wind.x, -wind.y, -wind.z);
    if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
    dir.normalize().applyQuaternion(turnOf(p).invert());
    const top = new THREE.Vector3(0, PART[p.type].h / 2, 0);
    c.canopy.position.copy(top).addScaledVector(dir, L);
    c.canopy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    c.canopy.scale.setScalar(r);
    const pos = c.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const rim = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rim.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(c.canopy.quaternion).add(c.canopy.position);
      pos.setXYZ(i * 2, top.x, top.y, top.z);
      pos.setXYZ(i * 2 + 1, rim.x, rim.y, rim.z);
    }
    pos.needsUpdate = true;
  }

  private pack(c: { canopy: THREE.Mesh; lines: THREE.LineSegments }): void { (c.canopy.material as THREE.Material).dispose(); c.lines.geometry.dispose(); }

  private clear(): void {
    this.hull.clear();
    this.parts.clear();
    for (const p of this.plumes.values()) p.dispose();
    this.plumes.clear();
    for (const c of this.chutes.values()) this.pack(c);
    this.chutes.clear();
    for (const m of this.hot.values()) m.dispose();
    this.hot.clear();
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
  }
}
