/** Short flights that start in the middle of things, for practising one skill at a time. */
import { BODIES, BodyId, toFixed } from './bodies';
import { stepOut } from './crew';
import type { Design } from './design';
import { levelNear, placeInOrbit, setDown, shipFrom, simFor, tugDesign } from './scenario';
import type { Sim } from './sim';
import { Builder } from './stock';
import { V3, add, cross, len, norm, qbasis, scale, sub, v3 } from './vec';
import { Vessel, vesselFromDesign } from './vessel';

export interface Drill {
  id: string;
  name: string;
  brief: string;
  /** what to do, a line at a time */
  tips: string[];
  make(): Sim;
  won(s: Sim): boolean;
}

/** A ship to visit: a cabin, tanks and a port at either end. */
export function stationDesign(name = 'Lantern Station'): Design {
  const b = new Builder(name, 'cabin');
  b.over(b.root, 'port');
  const t = b.under(b.root, 'tankMS');
  b.under(t, 'port');
  b.around(t, 'portR', 2, 0);
  return b.d;
}
export function landerDesign(name: string): Design {
  const b = new Builder(name, 'pod');
  b.over(b.root, 'chute');
  const t = b.under(b.root, 'tankS2');
  b.under(t, 'wick');
  b.around(t, 'leg', 4, b.low(t, 'leg', -0.1), Math.PI / 4);
  return b.d;
}
export function capsuleDesign(): Design {
  const b = new Builder('Porch Light', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d = b.under(sh, 'decS');
  const t = b.under(d, 'tankS1');
  b.under(t, 'halo');
  return b.d;
}

/** Point a ship along its path, with its belly toward the ground. */
export function face(v: Vessel, dir: 1 | -1 = 1): Vessel {
  const y = scale(norm(v.vel), dir);
  const up = norm(v.pos);
  const x = norm(cross(y, up));
  v.q = qbasis(x, y, cross(x, y));
  return v;
}
export function park(s: Sim, v: Vessel): Vessel {
  v.id = s.nextId();
  s.fleet.push(v);
  return v;
}
function landing(body: BodyId, name: string, alt: number, fuel = 1): () => Sim {
  return () => {
    const v = face(placeInOrbit(lit(shipFrom(landerDesign(name)), 'wick'), body, alt, 2.6), -1);
    if (fuel < 1) for (const p of v.parts) p.fuel *= fuel;
    const s = simFor(v);
    s.setHold('retrograde');
    return s;
  };
}

export function roverDesign(name = 'Skitter'): Design {
  const b = new Builder(name, 'pod');
  const t = b.under(b.root, 'tankT');
  b.around(t, 'roller', 4, 0, Math.PI / 4);
  return b.d;
}
/** A spot on a moon where it is day at the start, `a` radians round and `y` toward the north. */
export const sunny = (a: number, y: number, m: BodyId = 'cinder'): V3 => toFixed(BODIES[m], norm(v3(Math.cos(a), y, -Math.sin(a))), 0);
export function beacon(name: string): Vessel { return vesselFromDesign(new Builder(name, 'probe').d); }

export const DRILLS: Drill[] = [
  {
    id: 'dock', name: 'First handshake', brief: 'Dock with the station 250 metres away.',
    tips: ['Lantern Station floats right in front of you, and it is already your target.', 'Point at it, drift over at about 2 m/s, and slow below 0.5 m/s for the last few metres. The ports pull together by themselves.', '[[I and K push forward and back, J and L left and right, U and O up and down.|Tap Slide to make the stick push sideways and the roll buttons push ahead and back.]]'],
    make: () => {
      const v = face(placeInOrbit(shipFrom(tugDesign('Tug'), ['halo']), 'tessel', 110_000, 2.3));
      const s = simFor(v);
      const st = face(placeInOrbit(shipFrom(stationDesign()), 'tessel', 110_000, 2.3), -1);
      st.pos = add(st.pos, scale(norm(st.vel), 250));
      st.vel = { ...v.vel };
      park(s, st);
      s.target = st.id;
      s.speedFrame = 'target';
      return s;
    },
    won: (s) => (s.log.did.dock ?? 0) > 0,
  },
  {
    id: 'meet', name: 'Catch the station', brief: 'Meet the station in its higher orbit and dock.',
    tips: ['The station circles 90 km above you and a little ahead.', 'Open the map and let “Meet” lay out the burns, or plan them yourself.', 'Once you are close, match its speed, then close in and dock.'],
    make: () => {
      const v = face(placeInOrbit(shipFrom(tugDesign('Tug'), ['halo']), 'tessel', 90_000, 2.0));
      const s = simFor(v);
      const st = face(placeInOrbit(shipFrom(stationDesign()), 'tessel', 180_000, 2.5, 0.02));
      park(s, st);
      s.target = st.id;
      return s;
    },
    won: (s) => (s.log.did.dock ?? 0) > 0,
  },
  {
    id: 'cinder', name: 'Feather on ash', brief: 'Land softly on Cinder from a low orbit.',
    tips: ['You circle Cinder 18 km up. Burn retrograde to stop your sideways speed.', 'There is no air here. Keep retrograde held and let the engine do all the braking.', 'Put the legs out and touch down below 5 m/s.'],
    make: landing('cinder', 'Ash Hopper', 18_000), won: (s) => s.ship.body === 'cinder' && !!s.ship.rest,
  },
  {
    id: 'wisp', name: 'Snowfall', brief: 'Land softly on Wisp.',
    tips: ['Wisp pulls so weakly that everything happens slowly.', 'Small burns are enough. Too much throttle sends you back up.'],
    make: landing('wisp', 'Snow Hopper', 12_000, 0.5), won: (s) => s.ship.body === 'wisp' && !!s.ship.rest,
  },
  {
    id: 'crumb', name: 'Featherweight', brief: 'Land on Crumb, where next to nothing weighs anything.',
    tips: ['You circle Crumb 6 km up, at the speed of a town bus.', 'Stop your sideways speed with one short burn, then let the ship sink. It takes a while, so warp a little.', 'Touch down below 2 m/s. Any faster and the legs will bounce you back up.'],
    make: landing('crumb', 'Toast Hopper', 6000, 0.35), won: (s) => s.ship.body === 'crumb' && !!s.ship.rest,
  },
  {
    id: 'solo', name: 'Look, no ship', brief: 'Jump off Crumb and go into orbit with nothing but the jetpack.',
    tips: ['Hop, and hold [[Space|the up button]] until you climb at about 30 m/s. Then let go and rise.', 'Near 3 km, face along the ground and push [[with W|the stick forward]] until you do about 45 m/s sideways. The map shows the path growing round Crumb.', 'It counts once the whole path clears the hills. The pack holds about 150 m/s, so there is plenty left for the way down.'],
    make: () => {
      const v = setDown(vesselFromDesign(landerDesign('Toast Hopper')), 'crumb', levelNear('crumb', sunny(3.7, 0.1, 'crumb')));
      v.legsDown = true;
      const s = simFor(v);
      s.log.landed.crumb = true;
      stepOut(s);
      return s;
    },
    won: (s) => (s.log.did['solo.crumb'] ?? 0) > 0,
  },
  {
    id: 'home', name: 'Through the fire', brief: 'Come down from orbit and land on Tessel in one piece.',
    tips: ['Burn retrograde until the lowest point of your path is near 25 km.', 'Drop the engine before the air bites, then keep the heat shield first by holding surface retrograde.', 'Open the parachute below about 5 km, once you are slower than 250 m/s.'],
    make: () => simFor(face(placeInOrbit(lit(shipFrom(capsuleDesign()), 'halo'), 'tessel', 95_000, 0.1))), won: (s) => s.ship.body === 'tessel' && !!s.ship.rest,
  },
  {
    id: 'fen', name: 'Amber rain', brief: 'Land on Fen under its thick orange sky.',
    tips: ['Fen has air, so let it do the braking. Bring the lowest point of your path down to about 15 km.', 'Hold surface retrograde so the engine end leads. Fen’s air is gentle enough that you need no heat shield.', 'Open the parachute below 6 km. It does most of the work, and a touch of throttle softens the landing.'],
    make: landing('fen', 'Bog Hopper', 60_000), won: (s) => s.ship.body === 'fen' && !!s.ship.rest,
  },
  {
    id: 'marl', name: 'Thin help', brief: 'Land on Marl, where the air does only half the job.',
    tips: ['Bring the lowest point of your path down to about 5 km and let the air slow you. It takes a while to bite.', 'Hold surface retrograde. Open the parachute once you are slower than 320 m/s, or burn a little if the ground comes first.', 'Under the parachute you still sink at more than 20 m/s. Burn just before the ground.'],
    make: landing('marl', 'Dust Hopper', 70_000), won: (s) => s.ship.body === 'marl' && !!s.ship.rest,
  },
  {
    id: 'moon', name: 'Bound for Cinder', brief: 'Leave Tessel and get into orbit around Cinder.',
    tips: ['Open the map and choose Cinder as your destination.', 'Burn prograde by about 750 m/s at the right spot, then slow down once you arrive.', 'Any closed orbit around Cinder counts.'],
    make: () => {
      const b = new Builder('Wanderer', 'pod');
      b.over(b.root, 'chute');
      const t = b.under(b.under(b.root, 'shieldS'), 'tankS3');
      b.under(t, 'halo');
      const s = simFor(face(placeInOrbit(shipFrom(b.d, ['halo']), 'tessel', 100_000, 0.2)));
      s.target = 'cinder';
      return s;
    },
    won: (s) => {
      if (s.ship.body !== 'cinder' || s.thrusting()) return false;
      const c = BODIES.cinder;
      const el = s.orbit().el;
      return el.e < 1 && el.ra < c.soi && el.rp > c.radius + c.maxTerrain;
    },
  },
  {
    id: 'step', name: 'Nothing but stars', brief: 'Cross 40 metres of space on foot and climb into the other ship.',
    tips: ['Your tanks are dry, but Lantern Station waits right beside you. Press “Step outside”.', 'Outside, [[WASD pushes|the stick pushes]] you around the way the picture faces, and [[Space and C|the up and down buttons]] lift and lower you.', 'Push once and drift. Push the other way before you arrive, then press the button to climb in. If you drift off, there is enough in the jetpack to come back.'],
    make: () => {
      const d = tugDesign('Dry Goods');
      const v = face(placeInOrbit(shipFrom(d), 'tessel', 120_000, 2.3));
      for (const p of v.parts) p.fuel = 0;
      const s = simFor(v);
      const st = face(placeInOrbit(shipFrom(stationDesign()), 'tessel', 120_000, 2.3), -1);
      for (const p of st.parts) if (p.type === 'cabin') p.crew = ['Mabel'];
      st.pos = add(st.pos, scale(norm(st.vel), 40));
      st.vel = { ...v.vel };
      park(s, st);
      s.target = st.id;
      return s;
    },
    won: (s) => (s.log.did.board ?? 0) > 0 && s.ship.parts.some((p) => p.type === 'cabin'),
  },
  {
    id: 'drive', name: 'Sunday drive', brief: 'Drive the rover to the beacon about 500 metres away.',
    tips: ['[[WASD drives|The stick drives]], always the way the picture faces. Drag to look round.', 'Let go to roll to a stop. The pink marker shows where the beacon stands.', 'Everything here weighs a sixth of what it does at home, so expect some air over the bumps.'],
    make: () => {
      const at = levelNear('cinder', sunny(3.7, 0.12));
      const s = simFor(setDown(vesselFromDesign(roverDesign()), 'cinder', at));
      s.log.landed.cinder = true;
      let b = beacon('Lost beacon');
      for (let k = 0; k < 24; k++) {
        const d = levelNear('cinder', norm(add(at, scale(v3(Math.sin(k), Math.cos(k), 0.2), 0.0035))));
        b = setDown(b, 'cinder', d);
        const far = len(sub(b.pos, s.ship.pos));
        if (far > 500 && far < 750) break;
      }
      park(s, b);
      s.target = b.id;
      return s;
    },
    won: (s) => s.fleet.some((t) => t.id === s.target && len(sub(t.pos, s.ship.pos)) < 30),
  },
  {
    id: 'near', name: 'Good neighbours', brief: 'Land within a kilometre of the base on Cinder.',
    tips: ['Ash Base is your target, a little way ahead along your path.', 'The map shows where your path meets the ground. Burn retrograde until that spot lies just past the base.', 'Fall toward it, then use small burns near the ground to shift the landing spot.'],
    make: () => {
      const s = landing('cinder', 'Ash Hopper', 18_000)();
      const b = setDown(beacon('Ash Base'), 'cinder', levelNear('cinder', sunny(3.7, 0)));
      park(s, b);
      s.target = b.id;
      return s;
    },
    won: (s) => !!s.ship.rest && s.fleet.some((t) => t.id === s.target && len(sub(t.pos, s.ship.pos)) < 1000),
  },
];

/** Upper stage still attached: its engine burns, the split ring and the parachute are left to fire. */
export function lit(v: Vessel, engine: string): Vessel {
  for (const p of v.parts) if (p.type === engine) p.lit = true;
  v.stages = v.stages.map((s) => s.filter((id) => v.parts.find((p) => p.id === id)?.type !== engine)).filter((s) => s.length);
  return v;
}

export interface DrillRecord { time: number; hand: boolean }
export type DrillBook = Record<string, DrillRecord>;
export function parseBook(raw: unknown): DrillBook {
  const out: DrillBook = {};
  if (raw && typeof raw === 'object') for (const d of DRILLS) {
    const r = (raw as DrillBook)[d.id];
    if (r && typeof r.time === 'number' && r.time > 0) out[d.id] = { time: r.time, hand: !!r.hand };
  }
  return out;
}
/** Flying by hand beats any time set by the autopilot. */
export const better = (a: DrillRecord, b: DrillRecord | undefined): boolean => !b || (a.hand !== b.hand ? a.hand : a.time < b.time);
