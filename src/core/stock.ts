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

/** Porch Light with a port on its nose and small thrusters: carries a Bolt up to meet other ships and home again. */
export function handyman(): Design {
  const b = new Builder('Handyman', 'pod');
  b.over(b.root, 'port');
  b.around(b.root, 'chuteR', 2, 0.1, Math.PI / 2);
  const sh = b.under(b.root, 'shieldS');
  const d1 = b.under(sh, 'decS');
  const t1 = b.under(d1, 'tankS2');
  b.around(t1, 'rcs', 4, 0.5, Math.PI / 4);
  const e1 = b.under(b.under(t1, 'tankS1'), 'halo');
  const d2 = b.under(e1, 'decS');
  const t3 = b.under(b.under(d2, 'tankMS'), 'tankM1');
  b.under(t3, 'kiln');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  return b.d;
}

/** The middle of a station: a cabin and a hub with ports all round, on a rocket that puts it in orbit. */
export function crossroads(): Design {
  const b = new Builder('Crossroads', 'cabin');
  b.over(b.root, 'port');
  const hub = b.under(b.root, 'hub');
  b.around(hub, 'portR', 4, 0);
  const t1 = b.under(hub, 'tankM1');
  const e1 = b.under(t1, 'corona');
  const d2 = b.under(e1, 'decM');
  const t2 = b.under(d2, 'tankM2');
  const t3 = b.under(t2, 'tankM1');
  b.under(t3, 'kiln');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  return b.d;
}

/** Long Walk with wheels where the legs were: it lands on them and drives away. */
export function skitterbug(): Design {
  const b = new Builder('Skitterbug', 'pod');
  b.over(b.root, 'chute');
  const t1 = b.under(b.root, 'tankS2');
  b.around(t1, 'roller', 4, b.low(t1, 'roller', -0.35), Math.PI / 4);
  b.around(t1, 'thermo', 1, 0.5);
  b.around(t1, 'ear', 1, 0.4, Math.PI);
  const w = b.under(t1, 'wick');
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

/** Takes a Bolt to Marl and back. Pocket parachutes on the lander for Marl, and one on the pod kept for Tessel. */
export function farewell(): Design {
  const b = new Builder('Long Goodbye', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d0 = b.under(sh, 'decS');
  const t1 = b.under(b.under(d0, 'tankS1'), 'tankS2');
  const w = b.under(t1, 'spark');
  b.around(t1, 'leg', 4, b.low(t1, 'leg', -0.4), Math.PI / 4);
  const c = b.around(t1, 'chuteR', 2, 0.45);
  const d1 = b.under(w, 'decS');
  const t2 = b.under(b.under(d1, 'tankMS'), 'tankM1');
  const e2 = b.under(t2, 'corona');
  const d2 = b.under(e2, 'decM');
  const t3 = b.under(d2, 'tankL');
  b.under(t3, 'kiln');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  // The pocket parachutes open on Marl, before the lander is dropped, so they get a stage of their own.
  const d = b.d;
  const pair = d.parts.filter((p) => p.type === byId(d, c)!.type).map((p) => p.id);
  d.stages = d.stages.map((r) => r.filter((id) => !pair.includes(id)));
  d.stages.splice(3, 0, pair);
  d.custom = true;
  return d;
}

/** Three Bolts to any moon and back: the Cauldron does the long hauls, the Griddle keeps the lander low. */
export function supper(): Design {
  const b = new Builder('Sunday Roast', 'cabin');
  b.over(b.root, 'chuteL');
  const sh = b.under(b.root, 'shieldM');
  const d0 = b.under(sh, 'decM');
  const t1 = b.under(d0, 'tankM1');
  const g = b.under(t1, 'griddle');
  b.around(t1, 'legL', 4, b.low(t1, 'legL', -0.35), Math.PI / 4);
  const c = b.around(t1, 'chuteR', 4, 0.5);
  const d1 = b.under(g, 'decM');
  const t2 = b.under(d1, 'tankM2');
  const e2 = b.under(t2, 'cauldron');
  const d2 = b.under(e2, 'decM');
  const t3 = b.under(b.under(d2, 'tankL'), 'tankM2');
  b.under(t3, 'kiln');
  const latch = b.around(t3, 'decR', 6, 0.2, Math.PI / 6);
  b.around(latch, 'srbL', 1, 0);
  b.around(t3, 'finS', 3, b.low(t3, 'finS'));
  const d = b.d;
  const pair = d.parts.filter((p) => p.type === byId(d, c)!.type).map((p) => p.id);
  d.stages = d.stages.map((r) => r.filter((id) => !pair.includes(id)));
  d.stages.splice(3, 0, pair);
  d.custom = true;
  return d;
}

/** A lander with two Stone Soup Pots: it fills up again wherever it stands, so it never has to turn back. */
export function helping(): Design {
  const b = new Builder('Second Helping', 'pod');
  b.over(b.root, 'chute');
  const sh = b.under(b.root, 'shieldS');
  const d0 = b.under(sh, 'decS');
  const t1 = b.under(b.under(d0, 'tankS1'), 'tankS2');
  b.around(t1, 'soup', 2, 0.35);
  b.around(t1, 'leg', 4, b.low(t1, 'leg', -0.4), Math.PI / 4);
  const d1 = b.under(b.under(t1, 'spark'), 'decS');
  const e2 = b.under(b.under(b.under(d1, 'tankMS'), 'tankM1'), 'corona');
  const d2 = b.under(e2, 'decM');
  const t3 = b.under(d2, 'tankL');
  b.under(t3, 'kiln');
  b.around(t3, 'finS', 4, b.low(t3, 'finS'), Math.PI / 4);
  return b.d;
}

/** The ready-made ships come in different paint, so a new player sees that they can. */
const inPaint = (make: () => Design, paint: number) => (): Design => { const d = make(); for (const p of d.parts) p.paint = paint; return d; };

export const STOCK: { id: string; make: () => Design; blurb: string }[] = [
  { id: 'suborbital', make: suborbital, blurb: 'Suborbital hopper. Up past 60 km and down on a parachute.' },
  { id: 'orbital', make: orbital, blurb: 'Two-stage orbital rocket with a heat shield for the trip home.' },
  { id: 'lander', make: inPaint(cinderLander, 1), blurb: 'Three-stage Cinder lander that carries enough propellant to return.' },
  { id: 'handyman', make: inPaint(handyman, 4), blurb: 'Orbital rocket with a docking port and small thrusters, for visiting other ships.' },
  { id: 'crossroads', make: inPaint(crossroads, 5), blurb: 'The heart of a space station, with five ports for more pieces.' },
  { id: 'skitterbug', make: inPaint(skitterbug, 2), blurb: 'Lands on Cinder on its own four wheels and drives off.' },
  { id: 'helping', make: inPaint(helping, 7), blurb: 'A lander that cooks its own propellant. Land, fill up and hop to the next moon.' },
  { id: 'farewell', make: inPaint(farewell, 6), blurb: 'Goes all the way to Marl and back, with parachutes for both ends of the trip.' },
  { id: 'supper', make: inPaint(supper, 3), blurb: 'Takes three Bolts to any world and back. Big, dear and worth it.' },
];
