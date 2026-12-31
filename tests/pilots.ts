import { PART } from '../src/core/parts';
/** Scripted pilots. They fly with the same controls the player has: throttle, staging, attitude and nodes. */
import { BODIES, BodyId, localFrame, surfaceVel, toFixed } from '../src/core/bodies';
import { DT, Sim, WARPS } from '../src/core/sim';
import { groundAt, rawHeight } from '../src/core/terrain';
import { ManeuverNode, predict } from '../src/core/trajectory';
import { V3, add, addS, angleBetween, clamp, cross, dot, len, neg, norm, scale, sub, v3 } from '../src/core/vec';

export const lowOn = (s: Sim): boolean => !s.thrusting() && s.ctl.throttle > 0;

export function run(s: Sim, until: () => boolean, maxSeconds: number, each?: () => void): boolean {
  const end = s.time + maxSeconds;
  while (s.time < end) {
    if (until()) return true;
    if (s.over) return false;
    each?.();
    s.tick(DT);
    s.events.length = 0;
  }
  return until();
}

/** Coast at high warp until a time, letting the simulation slow itself down for events. */
export function coastTo(s: Sim, t: number, stopIf?: () => boolean): void {
  let guard = 0;
  while (s.time < t && !s.over && guard++ < 3_000_000) {
    if (stopIf?.()) break;
    const left = t - s.time;
    let i = 0;
    while (i < WARPS.length - 1 && WARPS[i + 1] * DT * 4 < left) i++;
    s.setWarp(i);
    s.tick(DT);
    s.events.length = 0;
  }
  s.warp = 0;
}

/** Let go of side boosters as soon as they are empty, as any player would. */
export function dropSpent(s: Sim): void {
  const tick = s.tick.bind(s);
  s.tick = (dt?: number): void => {
    tick(dt);
    const b = s.ship.parts.filter((p) => p.type === 'srbL');
    if (b.length && b.every((p) => p.fuel <= 0)) s.stage();
  };
}

/** Gravity-turn ascent through air to a circular orbit. `lit` when the engine that does it is burning already. */
export function ascend(s: Sim, targetAp: number, turnEnd = 45_000, lit = false): boolean {
  const R = s.body.radius;
  s.setHold('custom');
  s.holdDir = norm(s.ship.pos);
  s.ctl.throttle = 1;
  if (!lit) s.stage();
  const steer = (): void => {
    const { east, up } = localFrame(s.ship.pos);
    const alt = s.altitude;
    const tilt = alt < 600 ? 0 : (Math.PI / 2) * Math.pow(clamp((alt - 600) / turnEnd, 0, 1), 0.52);
    let dir = add(scale(up, Math.cos(tilt)), scale(east, Math.sin(tilt)));
    const vs = s.surfaceVelocity();
    if (alt < 32_000 && len(vs) > 80) {
      const a = angleBetween(dir, vs);
      const lim = 0.09;
      if (a > lim) dir = norm(add(scale(norm(vs), Math.sin(a - lim)), scale(dir, Math.sin(lim))));
    }
    s.holdDir = dir;
  };
  const ok = run(s, () => s.orbit().el.ra > R + targetAp, 900, () => {
    steer();
    if (lowOn(s) && (s.ship.stages.length > 1 || s.ship.stages[0]?.some((id) => PART[s.ship.parts.find((p) => p.id === id)?.type ?? 'nose'].engine))) s.stage();
  });
  if (!ok) return false;
  s.ctl.throttle = 0;
  // Leave the air before warping, topping the apoapsis back up if drag ate into it.
  run(s, () => s.altitude > s.body.atmo!.top + 100, 600, () => {
    s.ctl.throttle = s.orbit().el.ra < R + targetAp - 400 ? 0.3 : 0;
    s.holdDir = lit ? s.surfaceVelocity() : localFrame(s.ship.pos).east;
  });
  s.ctl.throttle = 0;
  return circularize(s);
}

/** Circularise at the next apoapsis with a manoeuvre node. */
export function circularize(s: Sim): boolean {
  const o = s.orbit();
  const t = o.nextAp(s.time);
  const at = o.stateAt(t);
  const dv = Math.sqrt(o.mu / len(at.r)) - len(at.v);
  s.nodes = [{ t, pro: dv, nrm: 0, rad: 0, rem: null, total: 0 }];
  return burnNode(s);
}

/** Point at the node, warp to it, burn it, clear it. */
export function burnNode(s: Sim, settle = 0.4): boolean {
  const n = s.nodes[0];
  s.setHold('maneuver');
  run(s, () => false, 25);
  coastTo(s, s.nodeStart(n) - 6);
  run(s, () => s.time >= s.nodeStart(n), 60);
  let prev = Infinity;
  const ok = run(s, () => {
    const left = n.rem ? len(n.rem) : Infinity;
    const done = left < settle || (left < 8 && left > prev + 0.02);
    prev = left;
    return done;
  }, 600, () => {
    const left = n.rem ? len(n.rem) : 1e9;
    const dir = n.rem ? norm(n.rem) : s.holdVector();
    const nose = noseOf(s);
    const aligned = dir ? angleBetween(nose, dir) < (left < 5 ? 0.6 : 0.15) : false;
    s.ctl.throttle = aligned ? clamp((left * s.ship.mass) / 60_000, 0.03, 1) : 0;
    if (lowOn(s) && s.ship.stages.length > 1) s.stage();
  });
  s.ctl.throttle = 0;
  s.nodes = [];
  s.setHold('stability');
  return ok;
}

export const noseOf = (s: Sim): V3 => {
  const q = s.ship.q;
  return v3(2 * (q.x * q.y - q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z), 2 * (q.y * q.z + q.w * q.x));
};

/** Search for a transfer to a moon that passes at the requested altitude. */
export function planTransfer(s: Sim, to: BodyId, pass: number): ManeuverNode | null {
  const o = s.orbit();
  const m = BODIES[to];
  const mu = o.mu;
  const r = len(s.ship.pos);
  const aT = (r + m.orbitRadius) / 2;
  const base = Math.sqrt(mu * (2 / r - 1 / aT)) - Math.sqrt(mu / r);
  const score = (n: ManeuverNode): number => {
    const path = predict(s.state(), s.ship.body, s.time, [n], 4);
    const enc = path.find((p) => p.body === to);
    return enc ? Math.abs(enc.orbit.el.rp - m.radius - pass) : Infinity;
  };
  let best: ManeuverNode | null = null;
  let bs = Infinity;
  const P = o.el.period;
  for (let i = 0; i < 180; i++) {
    const n: ManeuverNode = { t: s.time + 120 + (P * i) / 180, pro: base, nrm: 0, rad: 0, rem: null, total: 0 };
    const c = score(n);
    if (c < bs) { bs = c; best = n; }
  }
  if (!best) return null;
  let dt = P / 180;
  let dp = 3;
  for (let k = 0; k < 70; k++) {
    let improved = false;
    for (const [a, b] of [[dt, 0], [-dt, 0], [0, dp], [0, -dp]]) {
      const n: ManeuverNode = { ...best!, t: best!.t + a, pro: best!.pro + b };
      const c = score(n);
      if (c < bs) { bs = c; best = n; improved = true; }
    }
    if (!improved) { dt /= 2; dp /= 2; }
    if (bs < 200) break;
  }
  return best;
}

/** Small correction so the pass over the target happens at the requested altitude. */
export function correctPass(s: Sim, to: BodyId, pass: number): boolean {
  const m = BODIES[to];
  const want = m.radius + pass;
  const score = (n: ManeuverNode): number => {
    const path = predict(s.state(), s.ship.body, s.time, [n], 4);
    const enc = path.find((p) => p.body === to);
    // Prefer passes going the same way round as everything else.
    return enc ? Math.abs(enc.orbit.el.rp - want) + (len(cross(enc.orbit.el.n, v3(0, 1, 0))) > 0.5 ? 1e5 : 0) : Infinity;
  };
  let best: ManeuverNode = { t: s.time + 120, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 };
  let bs = score(best);
  let step = 8;
  for (let k = 0; k < 120 && bs > 300; k++) {
    let improved = false;
    for (const key of ['pro', 'rad', 'nrm'] as const) {
      for (const d of [step, -step]) {
        const n = { ...best, [key]: best[key] + d };
        const c = score(n) + Math.hypot(n.pro, n.rad, n.nrm) * 5;
        if (c < bs) { bs = c; best = n; improved = true; }
      }
    }
    if (!improved) step /= 2;
    if (step < 0.01) break;
  }
  if (Math.hypot(best.pro, best.rad, best.nrm) < 0.15) return true;
  s.nodes = [best];
  return burnNode(s, 0.12);
}

/** Drop to a low orbit at the next periapsis. */
export function capture(s: Sim): boolean {
  const o = s.orbit();
  const t = o.nextPe(s.time);
  const at = o.stateAt(t);
  s.nodes = [{ t, pro: Math.sqrt(o.mu / len(at.r)) - len(at.v), nrm: 0, rad: 0, rem: null, total: 0 }];
  return burnNode(s);
}

export const thrustAcc = (s: Sim): number => {
  const lit = s.ship.parts.filter((p) => p.lit);
  const T = lit.reduce((a, p) => a + (PART[p.type].engine?.thrust ?? 0), 0);
  return T / s.ship.mass;
};

/** Point the nose up, leaning against any sideways drift. */
function lean(s: Sim, hold: number): void {
  const up = norm(s.ship.pos);
  const vs = s.surfaceVelocity();
  const vh = addS(vs, up, -dot(vs, up));
  const h = len(vh);
  // Lean against the sideways drift, less and less as it dies away.
  const lean = Math.min(1.35, h * hold);
  s.holdDir = h > 0.02 ? norm(add(scale(up, Math.cos(lean)), scale(neg(norm(vh)), Math.sin(lean)))) : up;
}

/** The last stretch down on the engine, ending in a gentle walk. */
export function touchDown(s: Sim): boolean {
  const b = s.body;
  return run(s, () => !!s.ship.rest, 900, () => {
    lean(s, 0.09);
    const g = b.mu / len(s.ship.pos) ** 2;
    const amax = thrustAcc(s);
    const h = s.groundHeight();
    const vs = dot(s.surfaceVelocity(), norm(s.ship.pos));
    // Descend as fast as a 60% burn could still stop, easing to a gentle walk near the ground.
    const want = -Math.min(Math.sqrt(Math.max(0, 2 * (amax * 0.6 - g) * Math.max(0, h - 12))) + 1.2, 180);
    const cmd = g + (want - vs) * 1.5;
    const tilt = angleBetween(noseOf(s), norm(s.ship.pos));
    s.ctl.throttle = h < 0.15 && vs > -1.5 ? 0 : clamp(cmd / (amax * Math.max(0.3, Math.cos(tilt))), 0, 1);
  });
}

/** Powered descent on an airless moon from low orbit. */
export function descend(s: Sim): boolean {
  const b = s.body;
  // Wait for level ground ahead before giving up orbital speed.
  const flat = (): boolean => {
    const vs = s.surfaceVelocity();
    const h = s.altitude;
    const a = thrustAcc(s) * 0.8;
    const lead = dot(vs, vs) / (2 * a);
    const p = toFixed(b, addS(s.ship.pos, norm(vs), lead), s.time);
    const u = norm(p);
    const { east, north } = localFrame(u);
    let worst = 0;
    const h0 = rawHeight(b, u);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const d of [25, 250, 900]) {
        const h1 = rawHeight(b, norm(addS(addS(u, east, (x * d) / b.radius), north, (y * d) / b.radius)));
        worst = Math.max(worst, Math.abs(h1 - h0) / d);
      }
    }
    return worst < 0.08 && h > 3000;
  };
  s.setHold('retrograde');
  s.speedFrame = 'surface';
  run(s, () => false, 30);
  let found = false;
  for (let i = 0; i < 4000 && !found; i++) {
    run(s, () => false, 1);
    found = flat();
  }
  if (!found) return false;
  // Kill horizontal speed.
  const aim = (hold: number): void => lean(s, hold);
  const horiz = (): number => {
    const vs = s.surfaceVelocity();
    const up = norm(s.ship.pos);
    return len(addS(vs, up, -dot(vs, up)));
  };
  s.setHold('custom');
  aim(1);
  run(s, () => false, 12, () => aim(1));
  run(s, () => horiz() < 3, 400, () => {
    aim(0.12);
    s.ctl.throttle = angleBetween(noseOf(s), s.holdDir) < 0.2 ? clamp(horiz() / (thrustAcc(s) * 1.5), 0.15, 1) : 0;
    if (lowOn(s) && s.ship.stages.length > 2) s.stage();
  });
  s.ctl.throttle = 0;
  // Use the small lander engine for the touchdown.
  if (!s.ship.parts.some((p) => p.type === 'wick' && p.lit)) {
    while (!s.ship.parts.some((p) => p.type === 'wick' && p.lit)) if (!s.stage()) return false;
  }
  if (!s.ship.legsDown) s.toggleLegs();
  return touchDown(s);
}

export const slopeHere = (s: Sim): number => {
  const p = toFixed(s.body, s.ship.pos, s.time);
  return angleBetween(groundAt(s.body, p).normal, p);
};
export const drift = (s: Sim): number => len(sub(s.ship.vel, surfaceVel(s.body, s.ship.pos)));

/** Lift off an airless moon into a low orbit. */
export function liftFromMoon(s: Sim, targetAp: number): boolean {
  const R = s.body.radius;
  s.setHold('custom');
  s.holdDir = norm(s.ship.pos);
  s.ctl.throttle = 1;
  const ok = run(s, () => s.orbit().el.ra > R + targetAp, 600, () => {
    const { east, up } = localFrame(s.ship.pos);
    const tilt = (Math.PI / 2) * 0.92 * clamp((s.groundHeight() - 60) / 2500, 0, 1);
    s.holdDir = add(scale(up, Math.cos(tilt)), scale(east, Math.sin(tilt)));
  });
  s.ctl.throttle = 0;
  if (ok && s.ship.legsDown) s.toggleLegs();
  return ok && circularize(s);
}

/** Leave a moon so the path home dips into Tessel's air at the requested height. */
export function planReturn(s: Sim, dip: number): ManeuverNode | null {
  const T = BODIES.tessel;
  const o = s.orbit();
  const score = (n: ManeuverNode): number => {
    const path = predict(s.state(), s.ship.body, s.time, [n], 4);
    const home = path.find((p) => p.body === 'tessel');
    return home ? Math.abs(home.orbit.el.rp - T.radius - dip) : Infinity;
  };
  let best: ManeuverNode | null = null;
  let bs = Infinity;
  for (let i = 0; i < 90; i++) {
    for (let dv = 200; dv <= 420; dv += 20) {
      const n: ManeuverNode = { t: s.time + 90 + (o.el.period * i) / 90, pro: dv, nrm: 0, rad: 0, rem: null, total: 0 };
      const c = score(n) + dv * 2000;
      if (c < bs) { bs = c; best = n; }
    }
  }
  if (!best) return null;
  bs = score(best);
  let dt = o.el.period / 90;
  let dp = 10;
  for (let k = 0; k < 90 && bs > 300; k++) {
    let improved = false;
    for (const [a, b] of [[dt, 0], [-dt, 0], [0, dp], [0, -dp]]) {
      const n: ManeuverNode = { ...best!, t: best!.t + a, pro: best!.pro + b };
      const c = score(n);
      if (c < bs) { bs = c; best = n; improved = true; }
    }
    if (!improved) { dt /= 2; dp /= 2; }
  }
  return best;
}

/** Trim the perigee of a path already heading for Tessel. */
export function correctDip(s: Sim, dip: number): boolean {
  const want = BODIES.tessel.radius + dip;
  const score = (n: ManeuverNode): number => Math.abs(predict(s.state(), s.ship.body, s.time, [n], 2).at(-1)!.orbit.el.rp - want);
  let best: ManeuverNode = { t: s.time + 90, pro: 0, nrm: 0, rad: 0, rem: null, total: 0 };
  let bs = score(best);
  let step = 8;
  for (let k = 0; k < 80 && bs > 200; k++) {
    let improved = false;
    for (const key of ['pro', 'rad'] as const) {
      for (const d of [step, -step]) {
        const n = { ...best, [key]: best[key] + d };
        const c = score(n);
        if (c < bs) { bs = c; best = n; improved = true; }
      }
    }
    if (!improved) step /= 2;
  }
  if (Math.hypot(best.pro, best.rad) < 0.1) return true;
  s.nodes = [best];
  return burnNode(s, 0.1);
}

/** Shed everything but the capsule, ride the heat shield down and open the chute. */
export function comeHome(s: Sim, each?: () => void): boolean {
  s.setHold('retrograde');
  run(s, () => false, 20);
  const o = s.orbit();
  coastTo(s, o.timeAtRadius(BODIES.tessel.radius + 61_000, s.time, -1) - 5);
  s.speedFrame = 'auto';
  while (!s.over && s.ship.stages.length > 1) s.stage();
  s.stage(); // arm the chute; it waits for safe conditions by itself
  return run(s, () => !!s.ship.rest, 4000, each);
}

/** Lower the perigee from a circular orbit. */
export function deorbit(s: Sim, dip: number): boolean {
  const o = s.orbit();
  const t = s.time + 60;
  const at = o.stateAt(t);
  const r = len(at.r);
  const rp = BODIES.tessel.radius + dip;
  s.nodes = [{ t, pro: Math.sqrt(o.mu * (2 / r - 2 / (r + rp))) - len(at.v), nrm: 0, rad: 0, rem: null, total: 0 }];
  return burnNode(s);
}
