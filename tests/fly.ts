import { placeInOrbit, shipFrom, simFor, tugDesign } from '../src/core/scenario';
import type { Sim } from '../src/core/sim';
/** A tug on a round orbit around Tessel. */
export const starship = (alt: number): Sim => simFor(placeInOrbit(shipFrom(tugDesign(), ['halo']), 'tessel', alt));
