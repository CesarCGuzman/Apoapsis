/** Ships placed straight into space, for practice flights and tests. */
import { BODIES, BodyId } from './bodies';
import type { Design } from './design';
import { Sim } from './sim';
import { Builder } from './stock';
import { v3 } from './vec';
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
