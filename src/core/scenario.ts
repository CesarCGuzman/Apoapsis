/** Ships placed straight into space, for practice flights and tests. */
import { BODIES, BodyId, surfaceVel, toInertial } from './bodies';
import type { Design } from './design';
import { Sim } from './sim';
import { Builder } from './stock';
import { groundAt } from './terrain';
import { V3, add, cross, dot, norm, qbasis, scale, v3 } from './vec';
import { Vessel, vesselFromDesign } from './vessel';

/** Put a ship on a round orbit, `alt` metres up, `angle` radians along it. */
export function placeInOrbit(v: Vessel, body: BodyId, alt: number, angle = 0, tilt = 0): Vessel {
  const b = BODIES[body];
  const r = b.radius + alt;
  const w = Math.sqrt(b.mu / r);
  v.body = body;
  v.pos = v3(Math.cos(angle) * r, 0, -Math.sin(angle) * r);
  v.vel = v3(-Math.sin(angle) * w * Math.cos(tilt), w * Math.sin(tilt), -Math.cos(angle) * w * Math.cos(tilt));
  v.rest = null;
  v.at = 0;
  return v;
}

/** The first flat, dry ground on the way from `d`, as a direction fixed to the body. */
export function levelNear(body: BodyId, d: V3): V3 {
  const b = BODIES[body];
  let p = norm(d);
  for (let i = 0; i < 4000; i++) {
    const g = groundAt(b, p);
    if (!g.water && dot(g.normal, p) > 0.998) break;
    p = norm(add(p, v3(0.0021, i % 2 ? 0.0011 : -0.0011, -0.0013)));
  }
  return p;
}
/** Stand a ship on the ground at a body-fixed direction. Its lowest point ends up just touching. */
export function setDown(v: Vessel, body: BodyId, d: V3, time = 0): Vessel {
  const b = BODIES[body];
  const up = norm(toInertial(b, d, time));
  const east = norm(cross(v3(0, 1, 0), up));
  v.body = body;
  v.q = qbasis(east, up, cross(east, up));
  const s = new Sim(v);
  s.time = time;
  let low = Infinity;
  for (const t of s.touchPoints(v)) low = Math.min(low, dot(t.arm, up));
  v.pos = scale(up, b.radius + groundAt(b, d).height - low);
  v.vel = surfaceVel(b, v.pos);
  s.fix(v);
  v.at = time;
  return v;
}

/** A design already in space, its upper engine lit and waiting. */
export function shipFrom(d: Design, light: string[] = []): Vessel {
  const v = vesselFromDesign(d);
  if (light.length) {
    v.stages = [];
    for (const p of v.parts) if (light.includes(p.type)) p.lit = true;
  }
  return v;
}

export function simFor(v: Vessel): Sim {
  const s = new Sim(v);
  s.launched = 0;
  v.id = s.nextId();
  s.log.space = s.log.orbited = true;
  return s;
}

/** A small pusher ship with a port on its nose. */
export function tugDesign(name = 'Tug'): Design {
  const b = new Builder(name, 'pod');
  b.over(b.root, 'port');
  const t = b.under(b.root, 'tankS2');
  b.under(t, 'halo');
  b.around(t, 'rcs', 4, 0.3);
  return b.d;
}
