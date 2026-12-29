/** Small pictures of parts and rockets, rendered once with the game's own models. */
import * as THREE from 'three';
import type { Design } from '../core/design';
import { singlePart } from '../core/design';
import { PARTS } from '../core/parts';
import { partObject } from './vesselview';

const cache = new Map<string, HTMLCanvasElement>();

function stage(): { scene: THREE.Scene; cam: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff0d8, 3);
  sun.position.set(5, 7, 6);
  scene.add(sun, new THREE.HemisphereLight(0xe8f2ee, 0xa8825c, 1.6));
  return { scene, cam: new THREE.PerspectiveCamera(24, 1, 0.1, 400) };
}

function shoot(r: THREE.WebGLRenderer, st: ReturnType<typeof stage>, o: THREE.Object3D, w: number, h: number, bg: number): HTMLCanvasElement {
  const box = new THREE.Box3().setFromObject(o);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const flat = Math.hypot(size.x, size.z);
  const t = Math.tan((st.cam.fov * Math.PI) / 360);
  const d = Math.max((size.y * 0.5 + flat * 0.16) / t, (flat * 0.5) / (t * (w / h))) * 1.12 + flat * 0.4;
  st.cam.aspect = w / h;
  st.cam.position.set(c.x + d * 0.72, c.y + d * 0.3, c.z + d * 0.62);
  st.cam.lookAt(c);
  st.cam.updateProjectionMatrix();
  st.scene.background = new THREE.Color(bg);
  st.scene.add(o);
  const full = r.getSize(new THREE.Vector2());
  const pr = r.getPixelRatio();
  r.setViewport(0, full.y - h, w, h);
  r.setScissor(0, full.y - h, w, h);
  r.setScissorTest(true);
  r.render(st.scene, st.cam);
  r.setScissorTest(false);
  r.setViewport(0, 0, full.x, full.y);
  st.scene.remove(o);
  // The drawing buffer is only valid until the browser composites, so copy it straight away.
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * pr);
  cv.height = Math.round(h * pr);
  cv.getContext('2d')!.drawImage(r.domElement, 0, 0, cv.width, cv.height, 0, 0, cv.width, cv.height);
  return cv;
}

/** Icons for every part, keyed by part id. */
export function partIcons(r: THREE.WebGLRenderer): Map<string, HTMLCanvasElement> {
  if (!cache.size) {
    const st = stage();
    for (const d of PARTS) cache.set(d.id, shoot(r, st, partObject(singlePart(d.id).parts[0], []), 84, 84, 0xe8d2a9));
  }
  return cache;
}

export function designPicture(r: THREE.WebGLRenderer, d: Design, w = 90, h = 150): HTMLCanvasElement {
  const g = new THREE.Group();
  for (const p of d.parts) g.add(partObject(p, d.parts));
  return shoot(r, stage(), g, w, h, 0xe8d2a9);
}
