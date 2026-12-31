import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { PARTS } from '../src/core/parts';

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));

it('only names parts that exist', () => {
  const names = PARTS.map((p) => p.name);
  const lost: string[] = [];
  for (const f of files('src')) {
    for (const [said] of readFileSync(f, 'utf8').matchAll(/\b[A-Z][a-z]+ (Cabin|Pod|Chute|Shield|Port|Leg|Latch|Block|Ring|Tank|Engine|Booster|Scope|Ear|Sniffer|Wheel|Drum|Hub|Thermometer|Strut|Fin)\b/g)) {
      if (!names.some((n) => n.includes(said))) lost.push(`${said} in ${f}`);
    }
  }
  expect(lost).toEqual([]);
});
