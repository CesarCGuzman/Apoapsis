/** Paint schemes for rockets. Every part remembers its own, so docked ships keep their colours. */
export interface Coat {
  name: string;
  /** the palette names it repaints */
  swap: Partial<Record<Hue, number>>;
}
type Hue = 'cream' | 'ivory' | 'orange' | 'rust' | 'teal' | 'deepteal' | 'mustard' | 'red';

/** The number a part stores is its place in this list, so only ever add to the end. */
export const COATS: Coat[] = [
  { name: 'Sunrise', swap: {} },
  { name: 'Harbour', swap: { orange: 0x2f6296, rust: 0x1f4569, red: 0x2f6296, teal: 0xe3a72f, deepteal: 0xb27a1c, mustard: 0xf3e4c8 } },
  { name: 'Mint', swap: { cream: 0xe2f1dd, ivory: 0xc3dcc0, orange: 0x3f9a72, rust: 0x2b6e51, red: 0x3f9a72, teal: 0xe0787f, deepteal: 0xaf4d58, mustard: 0xf0c25a } },
  { name: 'Cherry Soda', swap: { cream: 0xfff3ee, ivory: 0xf1cfcb, orange: 0xc4283f, rust: 0x8c1b30, red: 0xc4283f, teal: 0x6d2a3c, deepteal: 0x4c1c2b, mustard: 0xf0a8a6 } },
  { name: 'Taxi', swap: { cream: 0xf4b935, ivory: 0xdb9b22, orange: 0x33302f, rust: 0x211f1f, red: 0x33302f, teal: 0xf3e4c8, deepteal: 0xb9a78e, mustard: 0xfff0c8 } },
  { name: 'Plum', swap: { cream: 0xe9dcef, ivory: 0xcdb8d8, orange: 0x7d4a9c, rust: 0x573070, red: 0x7d4a9c, teal: 0xe58a3c, deepteal: 0xb3602a, mustard: 0xf2c14e } },
  { name: 'Bare Metal', swap: { cream: 0xb9bdc1, ivory: 0x999ea3, orange: 0x6b737b, rust: 0x4d545b, red: 0xc2402b, teal: 0x7f8f98, deepteal: 0x4f5c64, mustard: 0xc2402b } },
  { name: 'Night Shift', swap: { cream: 0x3c4056, ivory: 0x2d3044, orange: 0x47c2b4, rust: 0x2c8d85, red: 0xe0642f, teal: 0xe0642f, deepteal: 0xa8431f, mustard: 0xf3e4c8 } },
];

/** A usable scheme number out of whatever a save or a code holds. */
export const coatOf = (n: unknown): number => (typeof n === 'number' && Number.isInteger(n) && n > 0 && n < COATS.length ? n : 0);
