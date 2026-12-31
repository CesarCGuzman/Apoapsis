import { describe, expect, it } from 'vitest';
import { attach, checkDesign, cloneDesign, def, detach, placeRoot, emptyDesign } from '../src/core/design';
import { LONGEST, MOST_PIECES, freshName, pieceDesign, pieceName, readPieces } from '../src/core/pieces';
import { STOCK } from '../src/core/stock';

describe('pieces kept for other rockets', () => {
  it('any piece of any ready-made ship survives being stored and becomes a rocket again', () => {
    for (const s of STOCK) {
      const d = s.make();
      for (const p of d.parts) {
        const f = detach(cloneDesign(d), p.id)!;
        const [back] = readPieces(JSON.parse(JSON.stringify([{ name: pieceName(f), ...f }])));
        expect(back.parts).toEqual(JSON.parse(JSON.stringify(f.parts)));
        expect(back.copies).toBe(f.copies);
        expect(back.name.length).toBeLessThanOrEqual(LONGEST);
        const fresh = emptyDesign();
        placeRoot(fresh, back);
        expect(fresh.parts.length).toBe(f.parts.length);
        expect(pieceDesign(back).parts.length).toBe(f.parts.length);
      }
    }
  });
  it('goes onto another rocket, stages and all', () => {
    const from = STOCK[0].make();
    const cut = from.parts.find((p) => def(p).decoupler === 'stack')!;
    const [piece] = readPieces([{ name: 'x', ...detach(cloneDesign(from), cut.id)! }]);
    const to = emptyDesign();
    placeRoot(to, { parts: [from.parts[0]], copies: 1 });
    attach(to, piece, { kind: 'stack', parent: to.parts[0].id, pn: 'bottom', cn: 'top' });
    expect(to.parts.length).toBe(piece.parts.length + 1);
    expect(checkDesign(to).filter((i) => i.level === 'error')).toEqual([]);
    expect(piece.parts[0].parent).toBeNull();
  });
  it('leaves out damaged ones and keeps names apart', () => {
    const f = detach(STOCK[0].make(), STOCK[0].make().parts[1].id)!;
    const got = readPieces([null, 7, { name: 'a' }, { name: 'a', parts: [] }, { name: 'a', parts: [{ id: 1, type: 'nope' }] }, { name: 'a', ...f }, { name: 'a', ...f, copies: 'x' }]);
    expect(got.map((p) => [p.name, p.copies])).toEqual([['a', f.copies], ['a 2', 1]]);
    expect(readPieces('x')).toEqual([]);
    expect(readPieces(Array(60).fill({ name: 'b', ...f })).length).toBe(MOST_PIECES);
    expect(freshName('x'.repeat(40), ['x'.repeat(LONGEST)]).length).toBe(LONGEST);
    expect(freshName('  ', [])).toBe('Piece');
  });
});
