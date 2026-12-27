import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, Rank } from '../../engine/types';

export interface GolfOptions {
  wrap?: boolean; // "dönüşlü" modu (K-A komşu ve K üstüne konabilir)
}

export interface GolfState {
  seed: number;
  wrap: boolean;
  tableau: Card[][]; // 7 columns x 5 open cards
  stock: Card[];
  waste: Card[];
  moves: number;
}

export type GolfMove =
  | { type: 'DRAW' }
  | { type: 'PLAY_COL'; col: number };

function cloneState(s: GolfState): GolfState {
  return {
    ...s,
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
  };
}

export function canPlayGolfCard(cardRank: Rank, wasteRank: Rank, wrap: boolean): boolean {
  if (!wrap && wasteRank === 13) return false; // Klasik modda K üstüne kart gelmez
  const diff = Math.abs(cardRank - wasteRank);
  if (diff === 1) return true;
  if (wrap && diff === 12) return true; // K-A komşuluğu
  return false;
}

export const golfGame: GameModule<GolfState, GolfMove, GolfOptions> = {
  id: 'golf',

  deal(seed: number, options?: GolfOptions): GolfState {
    const wrap = options?.wrap ?? true;
    const deck = shuffle(createDeck(1, false), seed);
    const tableau: Card[][] = Array.from({ length: 7 }, () => []);
    let cursor = 0;
    for (let c = 0; c < 7; c++) {
      for (let r = 0; r < 5; r++) {
        tableau[c].push({ ...deck[cursor++], faceUp: true });
      }
    }
    const waste = [{ ...deck[cursor++], faceUp: true }];
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return { seed, wrap, tableau, stock, waste, moves: 0 };
  },

  legalMoves(state: GolfState): GolfMove[] {
    const moves: GolfMove[] = [];
    if (state.stock.length > 0) moves.push({ type: 'DRAW' });
    const wasteTop = state.waste[state.waste.length - 1];
    if (!wasteTop) return moves;
    for (let c = 0; c < 7; c++) {
      const col = state.tableau[c];
      if (col.length === 0) continue;
      if (canPlayGolfCard(col[col.length - 1].rank, wasteTop.rank, state.wrap)) {
        moves.push({ type: 'PLAY_COL', col: c });
      }
    }
    return moves;
  },

  apply(state: GolfState, move: GolfMove): { state: GolfState; events: GameEvent[] } {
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
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [card.id], from: 'stock', to: 'waste' });
    } else {
      const col = next.tableau[move.col];
      const wasteTop = next.waste[next.waste.length - 1];
      if (!col || col.length === 0 || !wasteTop) return invalid('Geçersiz sütun.');
      const top = col[col.length - 1];
      if (!canPlayGolfCard(top.rank, wasteTop.rank, next.wrap)) {
        return invalid('Bu kart atık üstüne oynanamaz.');
      }
      col.pop();
      next.waste.push(top);
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [top.id], to: 'waste' });
    }

    const status = golfGame.isOver(next);
    if (status.won) events.push({ type: 'WIN' });
    return { state: next, events };
  },

  isOver(state: GolfState) {
    const remaining = state.tableau.reduce((s, col) => s + col.length, 0);
    if (remaining === 0) return { over: true, won: true };
    if (state.stock.length === 0 && golfGame.legalMoves(state).length === 0) {
      return { over: true, won: false };
    }
    return { over: false, won: false };
  },

  score(state: GolfState) {
    const remaining = state.tableau.reduce((s, col) => s + col.length, 0);
    return [remaining === 0 ? -state.stock.length : remaining];
  },
};
