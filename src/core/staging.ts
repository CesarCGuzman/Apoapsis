/** Per-stage delta-v, thrust-to-weight and burn time, by running the stage list forward. */
import { G0 } from './bodies';
import { components, controlPart, severs } from './design';
import { PART } from './parts';
import type { VPart } from './vessel';
import { partMass } from './vessel';

export interface StageStat {
  /** m/s in vacuum */
  dv: number;
  /** m/s at the requested pressure */
  dvAt: number;
  /** thrust to weight at ignition */
  twr: number;
  twrMax: number;
  burn: number;
  mass: number;
  massEnd: number;
  thrust: number;
  /** kg of propellant burnt during this stage */
  fuel: number;
}

export interface BurnPhase { m0: number; m1: number; mdot: number; veVac: number; time: number; /** how many rows of the stage list have fired */ row: number }

type Lite = Pick<VPart, 'id' | 'type' | 'parent' | 'joint' | 'fuel' | 'ablator' | 'lit' | 'off'>;

const flow = (type: string): number => {
  const e = PART[type].engine!;
  return e.thrust / (e.ispVac * G0);
};
export const ispAt = (type: string, pressure: number): number => {
  const e = PART[type].engine!;
  return Math.max(1, e.ispVac + (e.ispSea - e.ispVac) * Math.min(1.2, pressure));
};

/** Which parts are thrown away when a row of the stage list fires. */
export function falls(parts: Lite[], row: number[]): Set<number> {
  const cut = new Set<number>();
  for (const id of row) {
    const p = parts.find((q) => q.id === id);
    const c = p ? severs(parts, p) : null;
    if (c !== null) cut.add(c);
  }
  const out = new Set<number>();
  if (!cut.size) return out;
  const ctl = controlPart(parts) ?? parts[0];
  for (const c of components(parts, cut)) if (!c.includes(ctl)) c.forEach((p) => out.add(p.id));
  return out;
}

/**
 * @param includeCurrent in flight, first report what the already-burning engines have left
 * @param pressure relative air pressure 0..1 used for `dvAt` and `twr`
 */
export function stageStats(partsIn: Lite[], stagesIn: number[][], g: number, pressure: number, includeCurrent = false): { stats: StageStat[]; phases: BurnPhase[] } {
  let parts = partsIn.map((p) => ({ ...p }));
  const stages = stagesIn.map((s) => [...s]);
  const stats: StageStat[] = [];
  const phases: BurnPhase[] = [];
  const mass = (): number => parts.reduce((s, p) => s + partMass(p as VPart), 0);

  const groupsOf = (): Map<number, Lite[]> => {
    const cuts = new Set<number>();
    for (const p of parts) {
      const c = severs(parts, p);
      if (c !== null) cuts.add(c);
    }
    const map = new Map<number, Lite[]>();
    for (const comp of components(parts, cuts)) {
      const tanks = comp.filter((p) => PART[p.type].fuel > 0 && !PART[p.type].engine?.solid);
      for (const p of comp) if (PART[p.type].engine) map.set(p.id, PART[p.type].engine!.solid ? [p] : tanks);
    }
    return map;
  };

  /** parts lost when stage `s` fires */
  const dropped = (s: number[] | undefined): Set<number> => falls(parts, s ?? []);

  const burnStage = (next: number[] | undefined, row: number): StageStat => {
    const groups = groupsOf();
    const m0 = mass();
    const st: StageStat = { dv: 0, dvAt: 0, twr: 0, twrMax: 0, burn: 0, mass: m0, massEnd: m0, thrust: 0, fuel: 0 };
    const goes = dropped(next);
    const left = (p: Lite): number => (groups.get(p.id) ?? []).reduce((s, t) => s + t.fuel, 0);
    for (let guard = 0; guard < 60; guard++) {
      const active = parts.filter((p) => p.lit && !p.off && PART[p.type].engine && left(p) > 1e-6);
      if (!active.length) break;
      // The next stage is due once the engines it throws away have run dry.
      if (guard > 0 && goes.size && parts.some((p) => p.lit && goes.has(p.id)) && !active.some((p) => goes.has(p.id))) break;
      let mdot = 0;
      let fv = 0;
      let fa = 0;
      const use = new Map<Lite[], number>();
      for (const p of active) {
        const f = flow(p.type);
        mdot += f;
        fv += f * PART[p.type].engine!.ispVac * G0;
        fa += f * ispAt(p.type, pressure) * G0;
        const grp = groups.get(p.id)!;
        // Engines in one segment share the same tank array instance.
        use.set(grp, (use.get(grp) ?? 0) + f);
      }
      let dt = Infinity;
      for (const [grp, f] of use) dt = Math.min(dt, grp.reduce((s, t) => s + t.fuel, 0) / f);
      const a = mass();
      if (guard === 0) {
        st.thrust = fa;
        st.twr = g > 0 ? fa / (a * g) : 0;
      }
      for (const [grp, f] of use) {
        const total = grp.reduce((s, t) => s + t.fuel, 0);
        const k = Math.max(0, 1 - (f * dt) / total);
        for (const t of grp) t.fuel = k < 1e-9 ? 0 : t.fuel * k;
      }
      const b = mass();
      const lr = Math.log(a / b);
      st.dv += (fv / mdot) * lr;
      st.dvAt += (fa / mdot) * lr;
      st.burn += dt;
      st.fuel += a - b;
      st.twrMax = Math.max(st.twrMax, g > 0 ? fa / (b * g) : 0);
      phases.push({ m0: a, m1: b, mdot, veVac: fv / mdot, time: dt, row });
    }
    st.massEnd = mass();
    return st;
  };

  if (includeCurrent) stats.push(burnStage(stages[0], 0));
  for (let i = 0; i < stages.length; i++) {
    const gone = dropped(stages[i]);
    for (const id of stages[i]) {
      const p = parts.find((q) => q.id === id);
      if (p && PART[p.type].engine) p.lit = true;
    }
    if (gone.size) parts = parts.filter((p) => !gone.has(p.id)).map((p) => (p.parent !== null && gone.has(p.parent) ? { ...p, parent: null, joint: { kind: 'root' as const } } : p));
    // The decoupler's own joint is gone even when the decoupler itself stays.
    for (const id of stages[i]) {
      const p = parts.find((q) => q.id === id);
      if (!p || !PART[p.type].decoupler) continue;
      const c = severs(parts, p);
      const q = c === null ? undefined : parts.find((x) => x.id === c);
      if (q) { q.parent = null; q.joint = { kind: 'root' }; }
    }
    stats.push(burnStage(stages[i + 1], i + 1));
  }
  return { stats, phases };
}

/**
 * Which parts each stage is made of: whatever gets thrown away when the next stage fires. The last stage
 * keeps everything that is left, so the lists always add up to the whole rocket.
 */
export function stageParts(partsIn: Lite[], stages: number[][]): number[][] {
  let parts = partsIn.map((p) => ({ ...p }));
  const out: number[][] = stages.map(() => []);
  if (!stages.length) return [parts.map((p) => p.id)];
  stages.forEach((row, i) => {
    const cut = new Set<number>();
    for (const id of row) {
      const p = parts.find((q) => q.id === id);
      const c = p ? severs(parts, p) : null;
      if (c !== null) cut.add(c);
    }
    if (!cut.size) return;
    const ctl = controlPart(parts) ?? parts[0];
    const gone = new Set<number>();
    for (const c of components(parts, cut)) if (!c.includes(ctl)) c.forEach((p) => gone.add(p.id));
    // They belong to the stage that burned them, not to one in between that only opens parachutes.
    let j = i - 1;
    while (j > 0 && stages[j].every((id) => { const p = partsIn.find((q) => q.id === id); return !p || !!PART[p.type].chute; })) j--;
    out[Math.max(0, j)].push(...gone);
    parts = parts.filter((p) => !gone.has(p.id)).map((p) => (p.parent !== null && (gone.has(p.parent) || cut.has(p.id)) ? { ...p, parent: null, joint: { kind: 'root' as const } } : p));
  });
  out[stages.length - 1].push(...parts.map((p) => p.id));
  return out;
}

/** Seconds of full-throttle burning needed for `dv`, spending the given phases in order. NaN if there is not enough. */
export function burnTime(phases: BurnPhase[], dv: number): number {
  let left = dv;
  let t = 0;
  for (const p of phases) {
    const have = p.veVac * Math.log(p.m0 / p.m1);
    if (have >= left) return t + (p.m0 * (1 - Math.exp(-left / p.veVac))) / p.mdot;
    left -= have;
    t += p.time;
  }
  return left < 0.5 ? t : NaN;
}

/** Fresh parts for a design, ready for `stageStats`. */
export const liteParts = (parts: { id: number; type: string; parent: number | null; joint: VPart['joint'] }[]): Lite[] =>
  parts.map((p) => ({ id: p.id, type: p.type, parent: p.parent, joint: p.joint, fuel: PART[p.type].fuel, ablator: PART[p.type].ablator ?? 0, lit: false }));

/** Stage figures as they are at launch: the first burning stage in sea-level air, the rest in vacuum. */
export function launchStats(parts: Lite[], stages: number[][], g: number): StageStat[] {
  const stats = stageStats(parts, stages, g, 0).stats.map((x) => ({ ...x }));
  const first = stats.findIndex((x) => x.burn > 0);
  if (first >= 0) {
    const sea = stageStats(parts, stages, g, 1).stats[first];
    Object.assign(stats[first], sea, { dv: sea.dvAt });
  }
  return stats;
}
