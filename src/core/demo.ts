/** The free taste of the game: `npm run demo`. The full game never switches this on. */
import type { Chapter, Mission } from './career';

export const DEMO: boolean = import.meta.env?.MODE === 'demo';
const OPEN: Chapter[] = ['sparks', 'round'];
export const DEMO_DRILLS = 3;
export const inDemo = (m: Pick<Mission, 'ch'>): boolean => OPEN.includes(m.ch);
/** Is this mission part of the game that is running? */
export const playable = (m: Pick<Mission, 'ch'>, demo = DEMO): boolean => !demo || inDemo(m);
