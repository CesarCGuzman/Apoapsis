/** Everything natural: planets, sky, sun, stars, clouds and the lights they imply. */
import * as THREE from 'three';
import { BODIES, BODY_LIST, Body, BodyId, SUN_DIR, bodyState, spinAngle, toFixed } from '../core/bodies';
import { roughHeight } from '../core/terrain';
import { V3, add, dot, len, norm, sub } from '../core/vec';
import { Sky } from './atmosphere';
import { PlanetMesh } from './planet';
import { LaunchSite, Scatter } from './site';
import { detailTexture } from './textures';
import { Rings } from './rings';
import { Oddities } from './odd';
import { Clouds, Sun, makeStars } from './sky';

export interface Quality { detail: number; scatter: number; shadow: number; pixelRatio: number; /** anisotropic samples on ground detail */ blur: number }
export const QUALITY: Record<'low' | 'medium' | 'high', Quality> = {
  low: { detail: 1.5, scatter: 0, shadow: 1024, pixelRatio: 1, blur: 1 },
  medium: { detail: 2.1, scatter: 0.6, shadow: 2048, pixelRatio: 1.25, blur: 2 },
  high: { detail: 2.8, scatter: 1, shadow: 2048, pixelRatio: 2, blur: 4 },
};

export class WorldView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.25, 8e8);
  readonly planets: Record<BodyId, PlanetMesh>;
  readonly sun = new THREE.DirectionalLight(0xfff0d8, 3);
  readonly fill = new THREE.HemisphereLight(0xcfe4e4, 0x8a6a4a, 1);
  readonly site = new LaunchSite();
  readonly scatter = new Scatter();
  readonly odd = new Oddities();
  private skies = new Map(BODY_LIST.filter((b) => b.atmo).map((b) => [b.id, new Sky(b)]));
  private clouds = new Clouds();
  private rings = new Rings(BODIES.marl);
  private sunDisc = new Sun();
  private stars = makeStars();
  private scatterDensity = 0.6;
  /** 0..1 sunlight reaching the ship */
  sunlit = 1;

  constructor() {
    this.planets = Object.fromEntries(BODY_LIST.map((b) => [b.id, new PlanetMesh(b)])) as Record<BodyId, PlanetMesh>;
    for (const p of Object.values(this.planets)) this.scene.add(p.group);
    this.sun.castShadow = true;
    const c = this.sun.shadow.camera;
    c.near = 1;
    c.far = 260;
    this.setShadow(2048, 22);
    this.sun.shadow.normalBias = 0.06;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.stars, this.sunDisc.group, ...[...this.skies.values()].map((s) => s.mesh), this.clouds.mesh, this.rings.mesh, this.sun, this.sun.target, this.fill);
    this.planets.tessel.group.add(this.site.group);
    this.scene.add(this.scatter.group, this.odd.group);
  }

  setQuality(q: Quality): void {
    for (const p of Object.values(this.planets)) p.detail = q.detail;
    this.scatterDensity = q.scatter;
    const t = detailTexture();
    if (t.anisotropy !== q.blur) { t.anisotropy = q.blur; t.needsUpdate = true; }
    this.setShadow(q.shadow, 22);
  }

  private setShadow(size: number, half: number): void {
    const s = this.sun.shadow;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    const c = s.camera;
    c.left = c.bottom = -half;
    c.right = c.top = half;
    c.updateProjectionMatrix();
  }

  private lampPower = 0;
  private lampReach = 30;
  /** @param height metres between the ship and the ground */
  setLamp(height: number): void {
    this.lampPower = Math.min(1, Math.max(0, (1500 - height) / 900));
    this.lampReach = Math.max(26, height * 1.5 + 14);
  }

  /** Size the shadow box to the craft. */
  fitShadow(radius: number): void {
    const half = Math.min(60, Math.max(14, radius * 1.7 + 4));
    if (Math.abs(this.sun.shadow.camera.right - half) > 1) this.setShadow(this.sun.shadow.mapSize.x, half);
  }

  /**
   * @param ref body the origin is measured from
   * @param origin floating origin (the ship), inertial axes relative to `ref`
   * The camera must already be placed relative to the origin.
   */
  update(ref: Body, origin: V3, time: number, budgetMs: number, wind = time, map = false): void {
    const cam = this.camera.position;
    const camW: V3 = { x: cam.x, y: cam.y, z: cam.z };
    const refPos = bodyState(ref, time).r;
    for (const b of BODY_LIST) {
      const p = this.planets[b.id];
      const center = sub(sub(bodyState(b, time).r, refPos), origin);
      const o = { x: -center.x, y: -center.y, z: -center.z };
      const of = toFixed(b, o, time);
      const cf = toFixed(b, add(o, camW), time);
      p.group.rotation.y = spinAngle(b, time);
      p.group.updateMatrix();
      p.update(cf, of, b === ref ? budgetMs : budgetMs * 0.4);
      p.air.uCenter.value.set(center.x, center.y, center.z);
      p.material.uniforms.uTime.value = wind % 5000;
      p.material.uniforms.uLift.value = map ? 0.16 : 0;
      // Lamps switch on by themselves close to dark ground.
      const lamp = b === ref && !map ? this.lampPower * (1 - this.sunlit) : 0;
      p.material.uniforms.uLamp.value.set(-camW.x, -camW.y, -camW.z, lamp);
      p.material.uniforms.uLampR.value = this.lampReach;
      const sky = this.skies.get(b.id);
      sky?.mesh.position.set(center.x, center.y, center.z);
      sky?.uniforms.uCenter.value.set(center.x, center.y, center.z);
      if (b.id === 'marl') {
        this.rings.mesh.position.set(center.x, center.y, center.z);
        // Seen from under another world's sky, the rings lie behind it.
        this.rings.mesh.renderOrder = ref !== b && ref.atmo && !map ? 4.5 : 5.5;
        this.rings.uniforms.uCenter.value.set(center.x, center.y, center.z);
      }
      if (b.id === 'tessel') {
        this.clouds.mesh.position.set(center.x, center.y, center.z);
        this.clouds.mesh.rotation.y = spinAngle(b, time);
        this.clouds.uniforms.uCenter.value.set(center.x, center.y, center.z);
        this.clouds.update(len(cf) - b.radius, time);
        this.site.place(of, wind);
      }
      if (b === ref && !map) {
        this.odd.group.rotation.y = spinAngle(b, time);
        this.odd.group.visible = true;
        this.odd.update(b, of);
        this.scatter.group.rotation.y = spinAngle(b, time);
        this.scatter.update(b, cf, of, this.scatterDensity);
        // Scatter sits in the body frame, so rotate its offset too.
        const g = this.scatter.group;
        g.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), spinAngle(b, time));
      }
    }
    this.sunDisc.place(cam);
    if (map) {
      this.odd.group.visible = this.scatter.group.visible = this.site.group.visible = false;
      this.sun.intensity = 3;
    }
    else this.lights(ref, origin);
  }

  private lights(ref: Body, origin: V3): void {
    const up = norm(origin);
    const r = len(origin);
    const cosS = dot(up, SUN_DIR);
    // How far the sun is above the local horizon, softened by the planet's limb.
    const dip = -Math.sqrt(Math.max(0, 1 - (ref.radius / Math.max(r, ref.radius)) ** 2));
    const lit = Math.min(1, Math.max(0, (cosS - dip + 0.02) / 0.05));
    this.sunlit = lit;
    const alt = r - ref.radius;
    const air = ref.atmo ? Math.exp(-Math.max(0, alt) / ref.atmo.H) : 0;
    const path = air / Math.max(0.06, cosS + 0.05);
    const haze = ref.id === 'fen';
    if (haze) this.sun.color.setRGB(Math.exp(-0.2 * path), Math.exp(-0.15 * path) * 0.95, Math.exp(-0.09 * path) * 0.87);
    else this.sun.color.setRGB(Math.exp(-0.06 * path), Math.exp(-0.13 * path) * 0.95, Math.exp(-0.2 * path) * 0.87);
    this.fill.color.setHex(haze && air > 0.1 ? 0xf0c890 : ref.id === 'marl' && air > 0.1 ? 0xeccbab : 0xcfe4e4);
    this.sun.intensity = 3.1 * lit;
    this.sun.position.set(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).multiplyScalar(120);
    this.fill.position.set(up.x, up.y, up.z);
    const day = Math.min(1, Math.max(0, (cosS + 0.12) / 0.3));
    this.fill.intensity = 0.62 + (air * 0.8 + (1 - air) * 0.05) * day;
  }

  /** Ground height under a camera position, for keeping the view above the terrain. */
  static floor(b: Body, camInertial: V3, time: number): number {
    return b.radius + roughHeight(b, toFixed(b, camInertial, time));
  }

  /** Chunks still waiting to be built. */
  get pending(): number { return Object.values(this.planets).reduce((s, p) => s + p.pending, 0); }
}
