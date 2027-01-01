/**
 * The tutorial's brain. It looks at the rocket or the flight as it is right now and says what to do next,
 * so going back a step, reloading or doing things early never confuses it.
 */
import { BODIES, localFrame } from './bodies';
import { Design, byId } from './design';
import type { Sim } from './sim';
import { Builder } from './stock';
import { predict } from './trajectory';
import { clamp, dot, len, norm, qrot, v3 } from './vec';

export interface Advice {
  id: string;
  title: string;
  text: string;
  /** CSS selector of the control to point at */
  mark?: string;
  /** shows a Next button */
  next?: boolean;
  /** 0..1 through the lesson */
  at: number;
  /** nose angle above the horizon to fly, degrees */
  pitch?: number;
}

const DEG = 180 / Math.PI;

/** The Bolts have already built the top half. */
export function lessonRocket(): Design {
  const b = new Builder('First Light', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d = b.under(sh, 'decS');
  const t = b.under(d, 'tankS2');
  b.under(t, 'halo');
  return b.d;
}

export interface HangarState { design: Design; held: string | null; sym: number; tab: string; looked: boolean; read: boolean }

const BUILD: { part: string; name: string; tab: string; tabName: string; under: string; to: string }[] = [
  { part: 'decS', name: 'Split Ring S', tab: 'structure', tabName: 'Structure', under: 'halo', to: 'under the Halo Engine' },
  { part: 'tankS3', name: 'Column Tank', tab: 'tanks', tabName: 'Tanks', under: 'decS', to: 'under the split ring' },
  { part: 'tankS2', name: 'Flask Tank', tab: 'tanks', tabName: 'Tanks', under: 'tankS3', to: 'under the Column Tank' },
  { part: 'ember', name: 'Ember Engine', tab: 'engines', tabName: 'Engines', under: 'tankS2', to: 'at the very bottom' },
];
const WHY: Record<string, string> = {
  decS: 'It splits the rocket in two when the lower half runs dry.',
  tankS3: 'The first stage does the heavy lifting, so it needs the most propellant.',
  tankS2: 'A little more propellant for the climb.',
  ember: 'The Ember works well in thick air. The Halo above it is made for vacuum.',
};

export function hangarAdvice(s: HangarState): Advice {
  const n = BUILD.length + 4;
  if (!s.looked) return { id: 'look', at: 0, title: 'Welcome to the hangar', text: 'The Bolts have built the top half of a rocket. Drag to look around it and [[scroll|pinch]] to zoom.' };
  const d = s.design;
  const under = (part: string, above: string): boolean => d.parts.some((p) => p.type === part && p.joint.kind === 'stack' && p.parent !== null && byId(d, p.parent)?.type === above);
  // Everything else hangs under the Halo, so a top half without it cannot be finished. Undo also brings back what New cleared.
  if (!d.parts.some((p) => p.type === 'halo')) return { id: 'top', at: 1 / n, title: 'The top half is missing', text: 'The Halo Engine has come off. Press Undo until it is back under its tank.', mark: '[aria-label^=Undo]' };
  for (let i = 0; i < BUILD.length; i++) {
    const b = BUILD[i];
    if (under(b.part, b.under)) continue;
    const at = (i + 1) / n;
    if (s.held === b.part) return { id: `place-${b.part}`, at, title: `Attach the ${b.name}`, text: `[[Move|Drag]] it close to the glowing joint ${b.to}. When it snaps into place, [[click|let go]].` };
    if (s.held) return { id: 'wrong', at, title: 'Not that one yet', text: '[[Press Delete|Press Bin]] to put it away.' };
    return { id: `pick-${b.part}`, at, title: `Pick the ${b.name}`, text: `${s.tab === b.tab ? '' : `Open ${b.tabName}, then click`}${s.tab === b.tab ? 'Click' : ''} ${b.name}. ${WHY[b.part]}`, mark: s.tab === b.tab ? `[data-part=${b.part}]` : `[data-tab=${b.tab}]` };
  }
  const fins = d.parts.filter((p) => p.type === 'finS').length;
  if (fins < 3) {
    const at = 5 / n;
    if (s.sym !== 4) return { id: 'sym', at, title: 'Four at a time', text: 'Set symmetry to 4×. Whatever you put on the side of a part is then repeated around it.', mark: '[data-sym="4"]' };
    if (s.held === 'finS') return { id: 'place-finS', at, title: 'Fins go low', text: '[[Point at|Drag it to]] the side of the lowest tank, near its bottom edge, and [[click|let go]]. Fins at the back keep the nose in front.' };
    if (s.held) return { id: 'wrong', at, title: 'Not that one yet', text: '[[Press Delete|Press Bin]] to put it away.' };
    return { id: 'pick-finS', at, title: 'Pick the Rudder Fin', text: `${s.tab === 'structure' ? 'Click' : 'Open Structure, then click'} Rudder Fin.`, mark: s.tab === 'structure' ? '[data-part=finS]' : '[data-tab=structure]' };
  }
  if (!s.read) return { id: 'stages', at: 6 / n, title: 'Check the stages', text: 'The bottom stage fires first. Yours lights the Ember, then drops it and lights the Halo, then lets go of the pod, then opens the parachute. TWR above 1 means it can lift off.', mark: '.stages', next: true };
  return { id: 'launch', at: 7 / n, title: 'Ready to fly', text: 'Press Launch to roll out to the pad.', mark: '.launch' };
}

/** Nose angle above the horizon that suits this altitude on the way to orbit. */
export const climbPitch = (alt: number): number => 90 * (1 - Math.pow(clamp((alt - 600) / 45_000, 0, 1), 0.52));

export const pitchOf = (s: Sim): number => Math.asin(clamp(dot(qrot(s.ship.q, v3(0, 1, 0)), norm(s.ship.pos)), -1, 1)) * DEG;
const eastLean = (s: Sim): number => dot(qrot(s.ship.q, v3(0, 1, 0)), localFrame(s.ship.pos).east);

const GOAL = 80_000;
const SAFE = 62_000;

export function flightAdvice(s: Sim, inMap: boolean, cardOpen = true): Advice {
  // On a phone the map puts most flight controls away.
  const back = inMap ? '[[|Press the map button to go back to the ship. ]]' : '';
  const orMap = inMap ? ', .touch [data-act=map]' : '';
  const go: Partial<Advice> = inMap ? { mark: '.lever, .touch [data-act=map]' } : {};
  const T = BODIES.tessel;
  const a = (id: string, at: number, title: string, text: string, more: Partial<Advice> = {}): Advice => ({ id, at, title, text, ...more });
  if (s.over) return a('lost', 1, 'That happens', 'Every Bolt gets rebuilt. Choose Revert to launch and try again.');
  if (s.log.orbited && s.ctl.throttle === 0) return a('done', 1, 'You are in orbit', 'Your whole path now stays above the air. You could coast like this forever.');
  // Full of push and going nowhere: the lower stage is still missing.
  const stuck = s.thrustNow < s.ship.mass * T.g && s.altitude < 200 && len(s.surfaceVelocity()) < 0.5;
  const unfinished = (): Advice => a('heavy', 0.1, 'It cannot lift off', 'This rocket is not finished: it is too heavy for the engine it has. Press [[Esc|the pause button]], choose Revert to hangar and build the lower stage.');
  if (stuck && s.ctl.throttle > 0.95 && s.thrusting() && s.thrustNow > 0) return unfinished();
  if (s.launched === null) {
    if (s.ctl.throttle < 0.9) return a('throttle', 0, 'Open the throttle', back + '[[Press Z for full throttle. The left arc around the ball shows it.|Slide the throttle lever all the way up.]]', go);
    if (s.thrusting()) return a('climb', 0.1, 'Straight up', 'Let it climb for a few seconds before you turn.', { pitch: 90 });
    return a('light', 0.05, 'Light the engine', back + 'Press [[Space|Stage]] to fire the first stage.', { mark: `.stage-btn${orMap}` });
  }
  const km = (m: number): string => `${(m / 1000).toFixed(0).replace('-', '−')} km`;
  const el = s.orbit().el;
  const ap = el.e < 1 ? el.ra - T.radius : Infinity;
  const pe = el.rp - T.radius;
  const alt = s.altitude;
  const empty = s.ctl.throttle > 0 && !s.thrusting();
  if (stuck && s.fuelLeft() < 1) return unfinished();
  if (s.fuelLeft() < 1) return a('dry', 1, 'Out of propellant', 'This flight cannot reach orbit any more. Press [[Esc|the pause button]] and choose Revert to launch.');
  if (empty) return a('stage', 0.35, 'Drop the empty stage', 'The first stage has burned out. Press [[Space|Stage]] to let it go and light the next one.', { mark: '.stage-btn', pitch: Math.max(4, climbPitch(alt)) });
  const node = s.nodes[0];
  const vUp = dot(s.ship.vel, norm(s.ship.pos));
  // Climbing: until the far side of the path is high enough.
  if (ap < GOAL - (s.ctl.throttle > 0 ? 0 : 6000) && vUp > -60 && pe < SAFE && !node) {
    if (s.ctl.throttle < 0.2) return a('push', 0.4, 'Keep pushing', `${back}Your apoapsis, the top of your path, is ${km(ap)}. [[Press Z|Open the throttle]] and keep going until it reaches 80 km.`, go);
    if (alt < 600) return a('climb', 0.1, 'Straight up', 'Let it climb for a few seconds before you turn.', { pitch: 90 });
    const want = Math.max(4, climbPitch(alt));
    const now = pitchOf(s);
    const off = eastLean(s) >= 0 ? now - want : 180 - now - want;
    const move = off > 4 ? '[[Hold D|Push the stick right]] to tip further east.' : off < -5 ? '[[Tap A|Nudge the stick left]] to bring the nose up.' : 'That is right, hold it there.';
    return a('turn', 0.15 + 0.4 * clamp(ap / GOAL, 0, 1), 'Lean into it', `${back}Nose at ${Math.round(now)}°, best is ${Math.round(want)}°. ${move} Apoapsis ${km(ap)} of 80 km.`, { pitch: want, ...(inMap ? { mark: '.touch [data-act=map]' } : {}) });
  }
  if (!node) {
    if (s.log.orbited) return a('burning', 0.95, 'You have it', 'Your periapsis is above the air. [[Press X|Pull the throttle down]] to cut the engine.');
    if (s.ctl.throttle > 0 && alt < T.atmo!.top && vUp > 0)
      return a('cut', 0.55, 'Engine off', 'Your path now reaches 80 km. [[Press X|Pull the throttle all the way down]] to cut the engine and coast.');
    const toAp = s.orbit().nextAp(s.time) - s.time;
    // Too late to plan: just burn along the path.
    if (vUp < 0 || toAp < 12 || s.ctl.throttle > 0) {
      if (s.ctl.hold !== 'prograde') return a('direct', 0.8, 'Now or never', `You are at the top. ${back}Click the prograde hold so the nose follows your path.`, { mark: `.hold[data-hold=prograde]${orMap}` });
      return a('direct', 0.85, 'Burn for orbit', `${back}[[Press Z|Open the throttle]] and burn until your periapsis, the lowest point, is above 62 km. It is ${pe < -T.radius * 0.2 ? 'still underground' : `at ${km(pe)}`}.`, go);
    }
    if (!inMap) return a('map', 0.6, 'Look at the map', 'Press [[M|the map button]]. Your path is a long ellipse that falls back to the ground on the far side. A burn at its top will round it out.');
    return a('plan', 0.65, 'Plan the burn', 'Click your orbit right next to the Ap marker to place a maneuver there. You can also use the “At apoapsis” button.', { mark: '[data-add=ap]' });
  }
  if (s.missed(node)) return a('missed', 0.7, 'Too late for that burn', inMap ? cardOpen ? 'Its moment has passed. Click Delete on its card.' : 'Its moment has passed. Click your burn to open its card, then click Delete.' : 'Its moment has passed. Click Remove on the maneuver card.', { mark: inMap ? '[data-act=delete-burn], [data-burn]' : '.node-card' });
  const past = predict({ r: s.ship.pos, v: s.ship.vel }, s.ship.body, s.time, s.nodes, 3).at(-1);
  const newPe = past && past.body === 'tessel' ? past.orbit.el.rp - T.radius : pe;
  const left = s.nodeDelta(node);
  // A little drag before leaving the air may nibble at the plan, so ask for some margin at first.
  if (!node.rem && node.t > s.time && newPe < (s.ctl.hold === 'maneuver' ? SAFE - 1000 : SAFE + 4000)) {
    const say = `Drag the yellow hexagon with the ring away from the star, along your path, until the new periapsis is above 66 km. It is ${newPe < -T.radius * 0.2 ? 'still deep underground' : `at ${km(newPe)}`}.`;
    if (inMap && !cardOpen) return a('pull', 0.7, 'Pull prograde', 'Click your burn to open its card again. Then make it stronger with the yellow hexagon.', { mark: '[data-burn], .mark.node' });
    return inMap ? a('pull', 0.7, 'Pull prograde', say, { mark: '.handle[data-axis="pro+"]' })
      : a('pull', 0.7, 'Pull prograde', 'Press [[M|the map button]] to go back to the map and make the planned burn stronger.');
  }
  if (s.ctl.hold !== 'maneuver') return a('aim', 0.78, 'Point along the burn', `${back}Click the star in the row of holds. The ship turns to face the planned burn by itself.`, { mark: `.hold[data-hold=maneuver]${orMap}` });
  const wait = s.nodeStart(node) - s.time;
  if (wait > 25 && s.ctl.throttle === 0) return a('wait', 0.82, 'Coast to the burn', inMap && !cardOpen && alt >= T.atmo!.top ? 'Click your burn to open its card, then click Warp. It stops shortly before the burn.' : alt < T.atmo!.top ? `Time can be sped up once you leave the air at 60 km. You are at ${km(alt)}.` : 'Click Warp on the maneuver card, or [[press the period key|use + at the top]] to speed up time.', alt < T.atmo!.top ? {} : { mark: '[data-act=warp-burn], [data-burn]' });
  if (wait > 0 && s.ctl.throttle === 0) return a('ready', 0.86, 'Get ready', `Burn starts in ${Math.ceil(wait)} s. Then [[press Z|open the throttle]].`);
  if (s.ctl.throttle === 0 && Math.hypot(left.x, left.y, left.z) > 5) return a('burn', 0.9, 'Burn!', '[[Press Z|Open the throttle]] now.');
  return a('burning', 0.93, 'Watch the number fall', '[[Press X|Close the throttle]] when the burn left on the maneuver card is close to zero.', { mark: '.node-card, .burn .node-head, [data-burn]' });
}
