import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule } from '../../engine/types';

export interface PyramidState {
  seed: number;
  rows: (Card | null)[][]; // 7 rows (lengths 1..7)
  stock: Card[];
  waste: Card[];
  passesUsed: number; // max 3 total passes (2 recycles)
  score: number;
  moves: number;
}

export type PyramidTarget =
  | { zone: 'pyramid'; row: number; col: number }
  | { zone: 'waste' }
  | { zone: 'stock' };

export type PyramidMove =
  | { type: 'DRAW' }
  | { type: 'REMOVE_KING'; target: PyramidTarget }
  | { type: 'REMOVE_PAIR'; a: PyramidTarget; b: PyramidTarget };

function cloneState(s: PyramidState): PyramidState {
  return {
    ...s,
    rows: s.rows.map((r) => r.map((c) => (c ? { ...c } : null))),
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
  };
}

export function isPyramidFree(rows: (Card | null)[][], row: number, col: number): boolean {
  if (row === 6) return true;
  return rows[row + 1][col] === null && rows[row + 1][col + 1] === null;
}

function getTargetCard(state: PyramidState, t: PyramidTarget): Card | null {
  if (t.zone === 'waste') return state.waste[state.waste.length - 1] ?? null;
  if (t.zone === 'stock') return state.stock[state.stock.length - 1] ?? null;
  const c = state.rows[t.row]?.[t.col] ?? null;
  if (!c || !isPyramidFree(state.rows, t.row, t.col)) return null;
  return c;
}

function sameTarget(a: PyramidTarget, b: PyramidTarget): boolean {
  if (a.zone !== b.zone) return false;
  if (a.zone === 'pyramid' && b.zone === 'pyramid') return a.row === b.row && a.col === b.col;
  return true;
}

function removeTarget(state: PyramidState, t: PyramidTarget): Card | null {
  if (t.zone === 'waste') return state.waste.pop() ?? null;
  if (t.zone === 'stock') return state.stock.pop() ?? null;
  const c = state.rows[t.row][t.col];
  state.rows[t.row][t.col] = null;
  return c;
}

export const pyramidGame: GameModule<PyramidState, PyramidMove> = {
  id: 'pyramid',

  deal(seed: number): PyramidState {
    const deck = shuffle(createDeck(1, false), seed);
    let cursor = 0;
    const rows: (Card | null)[][] = Array.from({ length: 7 }, (_, r) =>
      Array.from({ length: r + 1 }, () => ({ ...deck[cursor++], faceUp: true }))
    );
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return { seed, rows, stock, waste: [], passesUsed: 1, score: 0, moves: 0 };
  },

  legalMoves(state: PyramidState): PyramidMove[] {
    const moves: PyramidMove[] = [];
    if (state.stock.length > 0 || (state.waste.length > 0 && state.passesUsed < 3)) {
      moves.push({ type: 'DRAW' });
    }
    const freeTargets: PyramidTarget[] = [];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c <= r; c++) {
        if (state.rows[r][c] && isPyramidFree(state.rows, r, c)) {
          freeTargets.push({ zone: 'pyramid', row: r, col: c });
        }
      }
    }
    if (state.waste.length > 0) freeTargets.push({ zone: 'waste' });

    for (let i = 0; i < freeTargets.length; i++) {
      const ci = getTargetCard(state, freeTargets[i])!;
      if (ci.rank === 13) {
        moves.push({ type: 'REMOVE_KING', target: freeTargets[i] });
      }
      for (let j = i + 1; j < freeTargets.length; j++) {
        const cj = getTargetCard(state, freeTargets[j])!;
        if (ci.rank + cj.rank === 13) {
          moves.push({ type: 'REMOVE_PAIR', a: freeTargets[i], b: freeTargets[j] });
        }
      }
    }
    return moves;
  },

  apply(state: PyramidState, move: PyramidMove): { state: PyramidState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    if (move.type === 'DRAW') {
      if (next.stock.length > 0) {
        const card = next.stock.pop()!;
        card.faceUp = true;
        next.waste.push(card);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [card.id], from: 'stock', to: 'waste' });
      } else if (next.waste.length > 0 && next.passesUsed < 3) {
        while (next.waste.length > 0) {
          const card = next.waste.pop()!;
          card.faceUp = false;
          next.stock.push(card);
        }
        next.passesUsed++;
        next.moves++;
        events.push({ type: 'RECYCLE', from: 'waste', to: 'stock' });
      } else {
        return invalid('Deste tur hakkı doldu.');
      }
    } else if (move.type === 'REMOVE_KING') {
      const c = getTargetCard(next, move.target);
      if (!c || c.rank !== 13) return invalid('Yalnız serbest K tek başına kaldırılabilir.');
      removeTarget(next, move.target);
      next.score += 5;
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [c.id], to: 'removed' });
    } else {
      if (sameTarget(move.a, move.b)) return invalid('İki farklı kart seçmelisin.');
      const ca = getTargetCard(next, move.a);
      const cb = getTargetCard(next, move.b);
      if (!ca || !cb) return invalid('Örtülü kart eşleştirilemez.');
      if (ca.rank + cb.rank !== 13) return invalid('İki kartın toplamı 13 olmalı.');
      removeTarget(next, move.a);
      removeTarget(next, move.b);
      next.score += 10;
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [ca.id, cb.id], to: 'removed' });
    }

    const pyramidRemaining = next.rows.flat().filter(Boolean).length;
    if (pyramidRemaining === 0) {
      const remPasses = Math.max(0, 3 - next.passesUsed);
      next.score += remPasses * 20;
      events.push({ type: 'WIN' });
    }
    return { state: next, events };
  },

  isOver(state: PyramidState) {
    const pyramidRemaining = state.rows.flat().filter(Boolean).length;
    if (pyramidRemaining === 0) return { over: true, won: true };
    if (pyramidGame.legalMoves(state).length === 0) return { over: true, won: false };
    return { over: false, won: false };
  },

  score(state: PyramidState) {
    return [state.score];
  },
};
