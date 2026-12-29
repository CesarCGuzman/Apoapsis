/** The rockets that ship with the game, assembled with the same operations the hangar uses. */
import { Design, Mount, attach, byId, emptyDesign, placeRoot, singlePart } from './design';
import { PART, StackNode } from './parts';

export class Builder {
  readonly d: Design;
  constructor(name: string, rootType: string) {
    this.d = emptyDesign(name);
    placeRoot(this.d, singlePart(rootType));
  }
  get root(): number { return this.d.parts[0].id; }

  private put(type: string, m: Mount): number {
    return attach(this.d, singlePart(type), m)[0];
  }
  under(parent: number, type: string): number {
    return this.put(type, { kind: 'stack', parent, pn: 'bottom', cn: 'top' });
  }
  over(parent: number, type: string, cn: StackNode = 'bottom'): number {
    return this.put(type, { kind: 'stack', parent, pn: 'top', cn });
  }
  /** Attach by the side at height y (metres from the parent's centre), `count` times around. */
  around(parent: number, type: string, count: number, y: number, angle = 0): number {
    return this.put(type, { kind: 'side', parent, y, angle, count });
  }
  /** y that lines the bottom of `type` up with the bottom of `parent`, plus `up`. */
  low(parent: number, type: string, up = 0): number {
    const p = PART[byId(this.d, parent)!.type];
    return -p.h / 2 + PART[type].h / 2 + up;
  }
}

/** Straight up past the edge of space and back under a parachute. */
export function suborbital(): Design {
  const b = new Builder('Skipping Stone', 'pod');
  b.over(b.root, 'chute');
  const dec = b.under(b.root, 'decS');
  const t = b.under(dec, 'tankS3');
  b.under(t, 'ember');
  b.around(t, 'fin', 4, b.low(t, 'fin'), Math.PI / 4);
  return b.d;
}

/** Two stages to a stable Tessel orbit, with enough left to come home. */
export function orbital(): Design {
  const b = new Builder('Porch Light', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d1 = b.under(sh, 'decS');
  const t1 = b.under(d1, 'tankS2');
  const e1 = b.under(t1, 'halo');
  const d2 = b.under(e1, 'decS');
  const t2 = b.under(d2, 'tankS3');
  const t3 = b.under(t2, 'tankS2');
  b.under(t3, 'ember');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  return b.d;
}

/** Heavy three-stage ship that lands a Bolt on Cinder and can bring them back. */
export function cinderLander(): Design {
  const b = new Builder('Long Walk', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d0 = b.under(sh, 'decS');
  const t1 = b.under(d0, 'tankS2');
  b.under(t1, 'wick');
  b.around(t1, 'leg', 4, b.low(t1, 'leg', -0.1), Math.PI / 4);
  const w = b.d.parts.find((p) => p.type === 'wick')!.id;
  const d1 = b.under(w, 'decS');
  const t2 = b.under(d1, 'tankMS');
  const t2b = b.under(t2, 'tankM1');
  const e2 = b.under(t2b, 'corona');
  const d2 = b.under(e2, 'decM');
  const t3 = b.under(d2, 'tankM2');
  b.under(t3, 'kiln');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  return b.d;
}

export const STOCK: { id: string; make: () => Design; blurb: string }[] = [
  { id: 'suborbital', make: suborbital, blurb: 'Suborbital hopper. Up past 60 km and down on a parachute.' },
  { id: 'orbital', make: orbital, blurb: 'Two-stage orbital rocket with a heat shield for the trip home.' },
  { id: 'lander', make: cinderLander, blurb: 'Three-stage Cinder lander that carries enough propellant to return.' },
];
