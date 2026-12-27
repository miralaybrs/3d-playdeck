import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, isOppositeColor, Rank } from '../../engine/types';

export interface CanfieldOptions {
  drawCount?: 1 | 3;
}

export interface CanfieldState {
  seed: number;
  drawCount: 1 | 3;
  baseRank: Rank;
  reserve: Card[]; // 13 cards, top faceUp
  stock: Card[];
  waste: Card[];
  tableau: Card[][]; // 4 columns
  foundation: Card[][]; // 4 piles
  score: number;
  moves: number;
}

export type CanfieldMove =
  | { type: 'DRAW' }
  | { type: 'RESERVE_TO_TABLEAU'; toCol: number }
  | { type: 'RESERVE_TO_FOUNDATION'; toFoundation: number }
  | { type: 'WASTE_TO_TABLEAU'; toCol: number }
  | { type: 'WASTE_TO_FOUNDATION'; toFoundation: number }
  | { type: 'TABLEAU_TO_TABLEAU'; fromCol: number; toCol: number } // whole column only per spec
  | { type: 'TABLEAU_TO_FOUNDATION'; fromCol: number; toFoundation: number };

function cloneState(s: CanfieldState): CanfieldState {
  return {
    ...s,
    reserve: s.reserve.map((c) => ({ ...c })),
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    foundation: s.foundation.map((f) => f.map((c) => ({ ...c }))),
  };
}

function nextRankWrap(r: Rank): Rank {
  return (r === 13 ? 1 : r + 1) as Rank;
}

function prevRankWrap(r: Rank): Rank {
  return (r === 1 ? 13 : r - 1) as Rank;
}

export function canPlaceCanfieldFoundation(card: Card, pile: readonly Card[], baseRank: Rank): boolean {
  if (pile.length === 0) return card.rank === baseRank;
  const top = pile[pile.length - 1];
  return card.suit === top.suit && card.rank === nextRankWrap(top.rank);
}

export function canPlaceCanfieldTableau(movingBottom: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return true;
  const top = targetCol[targetCol.length - 1];
  return isOppositeColor(movingBottom.suit, top.suit) && movingBottom.rank === prevRankWrap(top.rank);
}

export const canfieldGame: GameModule<CanfieldState, CanfieldMove, CanfieldOptions> = {
  id: 'canfield',

  deal(seed: number, options?: CanfieldOptions): CanfieldState {
    const drawCount: 1 | 3 = options?.drawCount === 1 ? 1 : 3;
    const deck = shuffle(createDeck(1, false), seed);
    let cursor = 0;

    const reserve: Card[] = [];
    for (let i = 0; i < 13; i++) {
      reserve.push({ ...deck[cursor++], faceUp: i === 12 });
    }
    const baseCard = { ...deck[cursor++], faceUp: true };
    const foundation: Card[][] = [[baseCard], [], [], []];
    const tableau: Card[][] = Array.from({ length: 4 }, () => [{ ...deck[cursor++], faceUp: true }]);
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));

    return {
      seed,
      drawCount,
      baseRank: baseCard.rank,
      reserve,
      stock,
      waste: [],
      tableau,
      foundation,
      score: 10,
      moves: 0,
    };
  },

  legalMoves(state: CanfieldState): CanfieldMove[] {
    const moves: CanfieldMove[] = [];
    if (state.stock.length > 0 || state.waste.length > 0) moves.push({ type: 'DRAW' });

    if (state.reserve.length > 0) {
      const top = state.reserve[state.reserve.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceCanfieldFoundation(top, state.foundation[f], state.baseRank)) {
          moves.push({ type: 'RESERVE_TO_FOUNDATION', toFoundation: f });
          break;
        }
      }
      for (let c = 0; c < 4; c++) {
        if (canPlaceCanfieldTableau(top, state.tableau[c])) {
          moves.push({ type: 'RESERVE_TO_TABLEAU', toCol: c });
        }
      }
    }

    if (state.waste.length > 0) {
      const top = state.waste[state.waste.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceCanfieldFoundation(top, state.foundation[f], state.baseRank)) {
          moves.push({ type: 'WASTE_TO_FOUNDATION', toFoundation: f });
          break;
        }
      }
      for (let c = 0; c < 4; c++) {
        if (canPlaceCanfieldTableau(top, state.tableau[c])) {
          moves.push({ type: 'WASTE_TO_TABLEAU', toCol: c });
        }
      }
    }

    for (let fromCol = 0; fromCol < 4; fromCol++) {
      const col = state.tableau[fromCol];
      if (col.length === 0) continue;
      const top = col[col.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceCanfieldFoundation(top, state.foundation[f], state.baseRank)) {
          moves.push({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
          break;
        }
      }
      // Whole column moves only onto non-empty target column
      for (let toCol = 0; toCol < 4; toCol++) {
        if (toCol === fromCol || state.tableau[toCol].length === 0) continue;
        if (canPlaceCanfieldTableau(col[0], state.tableau[toCol])) {
          moves.push({ type: 'TABLEAU_TO_TABLEAU', fromCol, toCol });
        }
      }
    }
    return moves;
  },

  apply(state: CanfieldState, move: CanfieldMove): { state: CanfieldState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    const autoFillEmptyCols = () => {
      for (let c = 0; c < 4; c++) {
        if (next.tableau[c].length === 0 && next.reserve.length > 0) {
          const card = next.reserve.pop()!;
          card.faceUp = true;
          next.tableau[c].push(card);
          if (next.reserve.length > 0) {
            next.reserve[next.reserve.length - 1].faceUp = true;
          }
        }
      }
    };

    switch (move.type) {
      case 'DRAW': {
        if (next.stock.length > 0) {
          const count = Math.min(next.drawCount, next.stock.length);
          for (let i = 0; i < count; i++) {
            const card = next.stock.pop()!;
            card.faceUp = true;
            next.waste.push(card);
          }
          next.moves++;
          events.push({ type: 'MOVE', from: 'stock', to: 'waste' });
        } else if (next.waste.length > 0) {
          while (next.waste.length > 0) {
            const card = next.waste.pop()!;
            card.faceUp = false;
            next.stock.push(card);
          }
          next.moves++;
          events.push({ type: 'RECYCLE', from: 'waste', to: 'stock' });
        } else {
          return invalid('Deste boş.');
        }
        break;
      }
      case 'RESERVE_TO_FOUNDATION': {
        const top = next.reserve[next.reserve.length - 1];
        if (!top || !canPlaceCanfieldFoundation(top, next.foundation[move.toFoundation], next.baseRank)) {
          return invalid('Temele konulamaz.');
        }
        next.reserve.pop();
        if (next.reserve.length > 0) next.reserve[next.reserve.length - 1].faceUp = true;
        next.foundation[move.toFoundation].push(top);
        next.score += 10;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'RESERVE_TO_TABLEAU': {
        const top = next.reserve[next.reserve.length - 1];
        if (!top || !canPlaceCanfieldTableau(top, next.tableau[move.toCol])) {
          return invalid('Sütuna konulamaz.');
        }
        next.reserve.pop();
        if (next.reserve.length > 0) next.reserve[next.reserve.length - 1].faceUp = true;
        next.tableau[move.toCol].push(top);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `tableau_${move.toCol}` });
        break;
      }
      case 'WASTE_TO_FOUNDATION': {
        const top = next.waste[next.waste.length - 1];
        if (!top || !canPlaceCanfieldFoundation(top, next.foundation[move.toFoundation], next.baseRank)) {
          return invalid('Temele konulamaz.');
        }
        next.waste.pop();
        next.foundation[move.toFoundation].push(top);
        next.score += 10;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'WASTE_TO_TABLEAU': {
        const top = next.waste[next.waste.length - 1];
        if (!top || !canPlaceCanfieldTableau(top, next.tableau[move.toCol])) {
          return invalid('Sütuna konulamaz.');
        }
        next.waste.pop();
        next.tableau[move.toCol].push(top);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `tableau_${move.toCol}` });
        break;
      }
      case 'TABLEAU_TO_FOUNDATION': {
        const col = next.tableau[move.fromCol];
        if (!col || col.length === 0) return invalid('Sütun boş.');
        const top = col[col.length - 1];
        if (!canPlaceCanfieldFoundation(top, next.foundation[move.toFoundation], next.baseRank)) {
          return invalid('Temele konulamaz.');
        }
        col.pop();
        next.foundation[move.toFoundation].push(top);
        next.score += 10;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
        autoFillEmptyCols();
        break;
      }
      case 'TABLEAU_TO_TABLEAU': {
        const { fromCol, toCol } = move;
        if (fromCol === toCol || !next.tableau[fromCol] || !next.tableau[toCol]) {
          return invalid('Geçersiz sütun.');
        }
        const src = next.tableau[fromCol];
        if (src.length === 0 || !canPlaceCanfieldTableau(src[0], next.tableau[toCol])) {
          return invalid('Sütun bütün olarak bu hedefe konulamaz.');
        }
        next.tableau[toCol].push(...src);
        next.tableau[fromCol] = [];
        next.moves++;
        events.push({ type: 'MOVE', cardIds: src.map((c) => c.id), to: `tableau_${toCol}` });
        autoFillEmptyCols();
        break;
      }
    }

    if (canfieldGame.isOver(next).won) events.push({ type: 'WIN' });
    return { state: next, events };
  },

  isOver(state: CanfieldState) {
    const total = state.foundation.reduce((s, f) => s + f.length, 0);
    return { over: total === 52, won: total === 52 };
  },

  score(state: CanfieldState) {
    return [state.score];
  },
};
