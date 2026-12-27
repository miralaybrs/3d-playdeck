import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, Rank } from '../../engine/types';

export interface TriPeaksState {
  seed: number;
  rows: (Card | null)[][]; // lengths: 3, 6, 9, 10
  stock: Card[];
  waste: Card[];
  streak: number;
  score: number;
  moves: number;
}

export type TriPeaksMove =
  | { type: 'DRAW' }
  | { type: 'PLAY_CARD'; row: number; col: number };

function cloneState(s: TriPeaksState): TriPeaksState {
  return {
    ...s,
    rows: s.rows.map((r) => r.map((c) => (c ? { ...c } : null))),
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
  };
}

/**
 * Spec Section 4 exact 0-based overlap:
 * row0[i] <- row1[2i], row1[2i+1]
 * row1[j] <- row2[j+p], row2[j+p+1] where p = floor(j/2)
 * row2[k] <- row3[k], row3[k+1]
 */
export function isTriPeaksUncovered(rows: (Card | null)[][], row: number, col: number): boolean {
  if (row === 3) return true;
  if (row === 0) {
    return rows[1][2 * col] === null && rows[1][2 * col + 1] === null;
  }
  if (row === 1) {
    const p = Math.floor(col / 2);
    return rows[2][col + p] === null && rows[2][col + p + 1] === null;
  }
  if (row === 2) {
    return rows[3][col] === null && rows[3][col + 1] === null;
  }
  return false;
}

export function isTriPeaksAdjacent(a: Rank, b: Rank): boolean {
  const diff = Math.abs(a - b);
  return diff === 1 || diff === 12; // K-A adjacent
}

export const triPeaksGame: GameModule<TriPeaksState, TriPeaksMove> = {
  id: 'tripeaks',

  deal(seed: number): TriPeaksState {
    const deck = shuffle(createDeck(1, false), seed);
    const lengths = [3, 6, 9, 10];
    let cursor = 0;
    const rows: (Card | null)[][] = lengths.map((len, r) =>
      Array.from({ length: len }, () => ({ ...deck[cursor++], faceUp: r === 3 }))
    );
    const waste = [{ ...deck[cursor++], faceUp: true }];
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return { seed, rows, stock, waste, streak: 0, score: 0, moves: 0 };
  },

  legalMoves(state: TriPeaksState): TriPeaksMove[] {
    const moves: TriPeaksMove[] = [];
    if (state.stock.length > 0) moves.push({ type: 'DRAW' });
    const wasteTop = state.waste[state.waste.length - 1];
    if (!wasteTop) return moves;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < state.rows[r].length; c++) {
        const card = state.rows[r][c];
        if (card && card.faceUp && isTriPeaksUncovered(state.rows, r, c)) {
          if (isTriPeaksAdjacent(card.rank, wasteTop.rank)) {
            moves.push({ type: 'PLAY_CARD', row: r, col: c });
          }
        }
      }
    }
    return moves;
  },

  apply(state: TriPeaksState, move: TriPeaksMove): { state: TriPeaksState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    if (move.type === 'DRAW') {
      if (next.stock.length === 0) return invalid('Deste boş.');
      const card = next.stock.pop()!;
      card.faceUp = true;
      next.waste.push(card);
      next.streak = 0;
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [card.id], from: 'stock', to: 'waste' });
    } else {
      const { row, col } = move;
      const card = next.rows[row]?.[col];
      const wasteTop = next.waste[next.waste.length - 1];
      if (!card || !wasteTop || !card.faceUp || !isTriPeaksUncovered(next.rows, row, col)) {
        return invalid('Bu kart şu an serbest değil.');
      }
      if (!isTriPeaksAdjacent(card.rank, wasteTop.rank)) {
        return invalid('Atıktaki karttan ±1 farklı olmalı (K-A komşudur).');
      }
      next.rows[row][col] = null;
      next.waste.push(card);
      next.streak++;
      next.score += next.streak;
      if (row === 0) next.score += 15; // Tepe bonusu
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [card.id], to: 'waste' });

      // Flip newly uncovered cards
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < next.rows[r].length; c++) {
          const item = next.rows[r][c];
          if (item && !item.faceUp && isTriPeaksUncovered(next.rows, r, c)) {
            item.faceUp = true;
            events.push({ type: 'FLIP', cardIds: [item.id] });
          }
        }
      }

      const remaining = next.rows.flat().filter(Boolean).length;
      if (remaining === 0) {
        next.score += 50; // Tam temizlik bonusu
        events.push({ type: 'WIN' });
      }
    }

    return { state: next, events };
  },

  isOver(state: TriPeaksState) {
    const remaining = state.rows.flat().filter(Boolean).length;
    if (remaining === 0) return { over: true, won: true };
    if (state.stock.length === 0 && triPeaksGame.legalMoves(state).length === 0) {
      return { over: true, won: false };
    }
    return { over: false, won: false };
  },

  score(state: TriPeaksState) {
    return [state.score];
  },
};
