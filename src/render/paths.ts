/** Smooth screen-width lines for orbits. */
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Orbit } from '../core/orbit';
import type { V3 } from '../core/vec';

export interface Sampled { pts: V3[]; t: number[] }

/** Points along an orbit between two times, spaced evenly around the curve. */
export function samplePath(o: Orbit, t0: number, t1: number, n: number): Sampled {
  const pts: V3[] = [];
  const t: number[] = [];
  const { e, period } = o.el;
  if (e < 0.98 && Number.isFinite(period)) {
    const k = Math.sqrt((1 - e) / (1 + e));
    const mean = (E: number): number => ((E - e * Math.sin(E)) * period) / (2 * Math.PI);
    const ecc = (at: number): number => 2 * Math.atan2(k * Math.sin(o.anomalyAt(at) / 2), Math.cos(o.anomalyAt(at) / 2));
    const E0 = ecc(t0);
    let E1 = t1 - t0 >= period * 0.99999 ? E0 + 2 * Math.PI : ecc(t1);
    while (E1 <= E0) E1 += 2 * Math.PI;
    const m0 = mean(E0);
    for (let i = 0; i <= n; i++) {
      const E = E0 + ((E1 - E0) * i) / n;
      pts.push(o.posAtAnomaly(2 * Math.atan2(Math.sin(E / 2), k * Math.cos(E / 2))));
      t.push(t0 + mean(E) - m0);
    }
    return { pts, t };
  }
  // Nearly straight or open paths: bunch the samples around periapsis, where the curve is tightest.
  const s0 = o.sincePe(t0);
  const s1 = s0 + (t1 - t0);
  const w = Math.sqrt(Math.max(o.el.rp, 1) ** 3 / o.mu) * 2 + (s1 - s0) * 0.004;
  const a = Math.asinh(s0 / w);
  const b = Math.asinh(s1 / w);
  for (let i = 0; i <= n; i++) {
    const s = w * Math.sinh(a + ((b - a) * i) / n);
    const at = t0 + (s - s0);
    pts.push(o.stateAt(at).r);
    t.push(at);
  }
  return { pts, t };
}

export class PathLine {
  readonly group = new THREE.Group();
  private line: Line2;
  private ghost: Line2;
  private geo = new LineGeometry();
  private count = 0;

  constructor(color: number, width: number, private fade: boolean, dashed = false) {
    const mat = (opacity: number, depthTest: boolean): LineMaterial => {
      const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest, depthWrite: false, vertexColors: fade, dashed, dashSize: 1, gapSize: 1, toneMapped: false });
      return m;
    };
    this.line = new Line2(this.geo, mat(1, true));
    // Faint copy that shows through planets, so the far side is never lost.
    this.ghost = new Line2(this.geo, mat(0.16, false));
    this.line.renderOrder = 12;
    this.ghost.renderOrder = 11;
    this.line.frustumCulled = this.ghost.frustumCulled = false;
    this.group.add(this.ghost, this.line);
  }

  set(all: V3[], dashed = false): void {
    // One bad point would make the whole line vanish.
    const pts = all.every((p) => Number.isFinite(p.x + p.y + p.z)) ? all : all.filter((p) => Number.isFinite(p.x + p.y + p.z));
    this.group.visible = pts.length > 1;
    if (pts.length < 2) return;
    const flat = new Float32Array(pts.length * 3);
    for (let i = 0; i < pts.length; i++) { flat[i * 3] = pts[i].x; flat[i * 3 + 1] = pts[i].y; flat[i * 3 + 2] = pts[i].z; }
    if (pts.length !== this.count) {
      this.geo.dispose();
      this.geo = new LineGeometry();
      this.line.geometry = this.ghost.geometry = this.geo;
      this.count = pts.length;
    }
    this.geo.setPositions(flat);
    if (this.fade) {
      const col = new Float32Array(pts.length * 3);
      for (let i = 0; i < pts.length; i++) col.fill(1 - 0.72 * (i / (pts.length - 1)), i * 3, i * 3 + 3);
      this.geo.setColors(col);
    }
    if (dashed) this.line.computeLineDistances();
  }
  dash(size: number): void {
    for (const l of [this.line, this.ghost]) if (l.material.dashed) { l.material.dashSize = size; l.material.gapSize = size * 0.7; }
  }

  resize(w: number, h: number): void {
    this.line.material.resolution.set(w, h);
    this.ghost.material.resolution.set(w, h);
  }
  dispose(): void {
    this.geo.dispose();
    this.line.material.dispose();
    this.ghost.material.dispose();
    this.group.removeFromParent();
  }
}
