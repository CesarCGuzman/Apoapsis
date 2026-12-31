/** The part catalogue: pure data shared by physics, editor and renderer. */
export type Category = 'command' | 'tanks' | 'engines' | 'structure' | 'utility';
export type StackNode = 'top' | 'bottom';

export interface EngineSpec {
  /** newtons in vacuum */
  thrust: number;
  ispVac: number;
  ispSea: number;
  /** degrees */
  gimbal: number;
  solid?: boolean;
  /** nozzle exit radius, metres (exhaust size) */
  exit: number;
}

export interface PartDef {
  id: string;
  name: string;
  cat: Category;
  desc: string;
  /** dry mass, kg */
  mass: number;
  cost: number;
  /** collision/drag half-width and height, metres */
  r: number;
  /** radius at the top when it tapers */
  rTop: number;
  h: number;
  /** propellant capacity, kg */
  fuel: number;
  nodes: StackNode[];
  /** may be attached by its side to a hull */
  side: boolean;
  /** side attachments allowed on this part's hull */
  hull: boolean;
  /** m/s of impact it survives */
  tol: number;
  /** kelvin before failure */
  maxTemp: number;
  engine?: EngineSpec;
  /** N m of reaction wheel torque */
  torque?: number;
  crew?: number;
  command?: boolean;
  decoupler?: 'stack' | 'radial';
  /** decoupler push, N s */
  eject?: number;
  chute?: { area: number; reefed: number };
  fin?: { area: number; steer: boolean; span: number };
  leg?: { reach: number; drop: number };
  /** kg of ablator */
  ablator?: number;
  strut?: boolean;
  /** docking port: 'stack' docks at either free end, 'side' at its outer face */
  dock?: 'stack' | 'side';
  /** newtons of sideways push from small thrusters */
  rcs?: number;
}

const S = 0.6;
const M = 1.2;

type Spec = Partial<PartDef> & Pick<PartDef, 'id' | 'name' | 'cat' | 'desc' | 'mass' | 'cost' | 'r' | 'h'>;
const part = (p: Spec): PartDef => ({
  rTop: p.r, fuel: 0, nodes: ['top', 'bottom'], side: false, hull: true, tol: 9, maxTemp: 1200, ...p,
});

export const PARTS: PartDef[] = [
  // ---- command
  part({
    id: 'pod', name: 'Burrow Pod', cat: 'command', mass: 780, cost: 900, r: S, rTop: 0.36, h: 1.1, crew: 1, command: true, torque: 2500, tol: 14, maxTemp: 1500,
    desc: 'Snug cabin for one Bolt. Has a small reaction wheel and a round window for waving.',
  }),
  part({
    id: 'cabin', name: 'Lookout Cabin', cat: 'command', mass: 2400, cost: 2600, r: M, rTop: S, h: 1.8, crew: 3, command: true, torque: 9000, tol: 14, maxTemp: 1500,
    desc: 'Roomy three-Bolt cabin with a wraparound view.',
  }),
  part({
    id: 'probe', name: 'Pip Core', cat: 'command', mass: 90, cost: 500, r: S, h: 0.36, command: true, torque: 700, side: true, tol: 9,
    desc: 'Uncrewed control core. Small, light, and hums while it works.',
  }),
  // ---- tanks
  part({ id: 'tankS1', name: 'Cup Tank', cat: 'tanks', mass: 100, cost: 180, r: S, h: 0.7, fuel: 700, side: true, desc: 'Small propellant tank, 0.7 t.' }),
  part({ id: 'tankS2', name: 'Flask Tank', cat: 'tanks', mass: 230, cost: 340, r: S, h: 1.6, fuel: 1700, side: true, desc: 'Medium propellant tank, 1.7 t.' }),
  part({ id: 'tankS3', name: 'Column Tank', cat: 'tanks', mass: 460, cost: 620, r: S, h: 3.2, fuel: 3500, side: true, desc: 'Tall propellant tank, 3.5 t.' }),
  part({ id: 'tankMS', name: 'Shoulder Tank', cat: 'tanks', mass: 480, cost: 760, r: M, rTop: S, h: 1.4, fuel: 3300, desc: 'Tapered tank that joins wide stacks to narrow ones, 3.3 t.' }),
  part({ id: 'tankM1', name: 'Drum Tank', cat: 'tanks', mass: 900, cost: 1300, r: M, h: 1.7, fuel: 7000, side: true, desc: 'Wide propellant tank, 7 t.' }),
  part({ id: 'tankM2', name: 'Vat Tank', cat: 'tanks', mass: 1800, cost: 2400, r: M, h: 3.4, fuel: 14500, side: true, desc: 'Very large propellant tank, 14.5 t.' }),
  // ---- engines
  part({
    id: 'ember', name: 'Ember Engine', cat: 'engines', mass: 750, cost: 1100, r: S, rTop: 0.45, h: 1.1, hull: false, tol: 8, maxTemp: 1700,
    engine: { thrust: 175_000, ispVac: 285, ispSea: 255, gimbal: 4, exit: 0.42 },
    desc: 'Dependable first-stage engine tuned for thick air.',
  }),
  part({
    id: 'kiln', name: 'Kiln Engine', cat: 'engines', mass: 3000, cost: 4200, r: M, rTop: 0.9, h: 1.9, hull: false, tol: 8, maxTemp: 1700,
    engine: { thrust: 680_000, ispVac: 290, ispSea: 260, gimbal: 4, exit: 0.85 },
    desc: 'Four-chamber heavy lifter for wide stacks.',
  }),
  part({
    id: 'halo', name: 'Halo Engine', cat: 'engines', mass: 380, cost: 1300, r: S, rTop: 0.3, h: 1.2, hull: false, tol: 7, maxTemp: 1600,
    engine: { thrust: 60_000, ispVac: 335, ispSea: 110, gimbal: 3, exit: 0.52 },
    desc: 'Vacuum engine with a wide bell. Efficient in space, feeble at sea level.',
  }),
  part({
    id: 'corona', name: 'Corona Engine', cat: 'engines', mass: 1500, cost: 3900, r: M, rTop: 0.6, h: 1.9, hull: false, tol: 7, maxTemp: 1600,
    engine: { thrust: 250_000, ispVac: 342, ispSea: 105, gimbal: 3, exit: 1.0 },
    desc: 'Large vacuum engine for heavy upper stages.',
  }),
  part({
    id: 'wick', name: 'Wick Lander Engine', cat: 'engines', mass: 120, cost: 800, r: 0.5, rTop: 0.3, h: 0.5, hull: false, side: false, tol: 8, maxTemp: 1600,
    engine: { thrust: 22_000, ispVac: 318, ispSea: 170, gimbal: 6, exit: 0.26 },
    desc: 'Short, light and precise. Fits between landing legs.',
  }),
  part({
    id: 'srbS', name: 'Popcorn Booster', cat: 'engines', mass: 380, cost: 420, r: 0.45, h: 2.6, fuel: 2000, side: true, tol: 8, maxTemp: 1500,
    engine: { thrust: 135_000, ispVac: 215, ispSea: 190, gimbal: 0, solid: true, exit: 0.34 },
    desc: 'Small solid booster. Once lit it burns until empty.',
  }),
  part({
    id: 'srbL', name: 'Bonfire Booster', cat: 'engines', mass: 1150, cost: 1250, r: S, h: 5.6, fuel: 7600, side: true, tol: 8, maxTemp: 1500,
    engine: { thrust: 310_000, ispVac: 222, ispSea: 198, gimbal: 0, solid: true, exit: 0.45 },
    desc: 'Big solid booster for getting heavy things moving.',
  }),
  // ---- structure
  part({ id: 'decS', name: 'Split Ring S', cat: 'structure', mass: 45, cost: 160, r: S, h: 0.2, hull: false, decoupler: 'stack', eject: 1800, desc: 'Narrow stack decoupler. Splits at its upper face when staged.' }),
  part({ id: 'decM', name: 'Split Ring M', cat: 'structure', mass: 160, cost: 380, r: M, h: 0.26, hull: false, decoupler: 'stack', eject: 6000, desc: 'Wide stack decoupler. Splits at its upper face when staged.' }),
  part({ id: 'decR', name: 'Side Latch', cat: 'structure', mass: 45, cost: 220, r: 0.12, h: 0.9, nodes: [], side: true, hull: false, decoupler: 'radial', eject: 2600, desc: 'Holds a booster to the side of a stack and flings it clear when staged.' }),
  part({ id: 'nose', name: 'Nose Cone', cat: 'structure', mass: 40, cost: 90, r: S, rTop: 0.05, h: 1.1, nodes: ['bottom'], maxTemp: 2200, desc: 'Cuts drag on any narrow stack or booster.' }),
  part({ id: 'noseM', name: 'Wide Nose Cone', cat: 'structure', mass: 170, cost: 260, r: M, rTop: 0.08, h: 2.0, nodes: ['bottom'], maxTemp: 2200, desc: 'Streamlined cap for wide stacks.' }),
  part({ id: 'fin', name: 'Paddle Fin', cat: 'structure', mass: 40, cost: 110, r: 0.45, h: 1.0, nodes: [], side: true, hull: false, fin: { area: 1.0, steer: false, span: 0.9 }, tol: 7, desc: 'Fixed fin. Mount low on the rocket to keep it pointing forward.' }),
  part({ id: 'finS', name: 'Rudder Fin', cat: 'structure', mass: 65, cost: 320, r: 0.5, h: 1.1, nodes: [], side: true, hull: false, fin: { area: 1.1, steer: true, span: 1.0 }, tol: 7, desc: 'Steerable fin that helps turn the rocket while there is air.' }),
  part({ id: 'port', name: 'Button Port', cat: 'structure', mass: 60, cost: 380, r: S, h: 0.3, hull: false, dock: 'stack', tol: 12, desc: 'Docking port. Two of these snap together in space, share propellant, and let go again when you ask.' }),
  part({ id: 'portR', name: 'Side Port', cat: 'structure', mass: 80, cost: 460, r: 0.34, h: 1.1, nodes: [], side: true, hull: false, dock: 'side', tol: 12, desc: 'Docking port for the side of a hull. The start of any good space station.' }),
  part({ id: 'strut', name: 'Brace Strut', cat: 'structure', mass: 22, cost: 60, r: 0.07, h: 1.8, nodes: [], side: true, hull: false, strut: true, tol: 14, desc: 'Stiffener. Each one raises the sideways air load the stack survives by 25%.' }),
  part({ id: 'truss', name: 'Lattice Strut', cat: 'structure', mass: 70, cost: 140, r: S, h: 1.2, strut: true, tol: 14, desc: 'Open framework segment: light spacing that also braces the stack.' }),
  // ---- utility
  part({ id: 'chute', name: 'Puffball Chute', cat: 'utility', mass: 90, cost: 420, r: 0.38, rTop: 0.16, h: 0.42, nodes: ['bottom'], tol: 12, maxTemp: 2300, chute: { area: 520, reefed: 7 }, desc: 'Nose parachute. Reefs high up, opens fully near the ground.' }),
  part({ id: 'chuteR', name: 'Pocket Chute', cat: 'utility', mass: 80, cost: 460, r: 0.2, h: 0.6, nodes: [], side: true, hull: false, tol: 12, maxTemp: 2300, chute: { area: 420, reefed: 6 }, desc: 'Side-mounted parachute for heavier landings.' }),
  part({ id: 'shieldS', name: 'Toast Shield S', cat: 'utility', mass: 60, cost: 300, r: S, h: 0.16, ablator: 120, maxTemp: 2800, tol: 10, desc: 'Ablative heat shield for narrow craft. Point it into the wind.' }),
  part({ id: 'shieldM', name: 'Toast Shield M', cat: 'utility', mass: 240, cost: 700, r: M, h: 0.2, ablator: 460, maxTemp: 2800, tol: 10, desc: 'Ablative heat shield for wide craft. Point it into the wind.' }),
  part({ id: 'wheel', name: 'Spin Drum', cat: 'utility', mass: 110, cost: 480, r: S, h: 0.4, torque: 9000, desc: 'Reaction wheel. Turns the ship without using propellant.' }),
  part({ id: 'rcs', name: 'Puff Block', cat: 'utility', mass: 40, cost: 260, r: 0.14, h: 0.4, nodes: [], side: true, hull: false, rcs: 1200, desc: 'Small thrusters for sliding sideways, forwards and back while docking. Sips from the ship’s tanks.' }),
  part({ id: 'leg', name: 'Stork Leg', cat: 'utility', mass: 45, cost: 240, r: 0.14, h: 1.3, nodes: [], side: true, hull: false, tol: 13, leg: { reach: 1.0, drop: 1.2 }, desc: 'Folding landing leg. Press G to extend or retract.' }),
];

export const PART: Record<string, PartDef> = Object.fromEntries(PARTS.map((p) => [p.id, p]));
export const CATEGORIES: { id: Category; name: string }[] = [
  { id: 'command', name: 'Command' },
  { id: 'tanks', name: 'Tanks' },
  { id: 'engines', name: 'Engines' },
  { id: 'structure', name: 'Structure' },
  { id: 'utility', name: 'Utility' },
];

/** Hull radius at local height y (0 = centre). */
export const radiusAt = (d: PartDef, y: number): number => {
  const k = Math.min(1, Math.max(0, y / d.h + 0.5));
  return d.r + (d.rTop - d.r) * k;
};
/** Distance from a side-mounted part's centre to the face that touches the hull. */
export const sideOffset = (d: PartDef): number => {
  if (d.fin) return d.fin.span / 2;
  return d.r;
};
/** Distance from a radial decoupler's centre to its outer mounting face. */
export const LATCH_OUT = 0.12;
