import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule } from '../../engine/types';

export interface FortyThievesState {
  seed: number;
  stock: Card[];
  waste: Card[];
  tableau: Card[][]; // 10 columns
  foundation: Card[][]; // 8 piles
  score: number;
  moves: number;
}

export type FortyThievesMove =
  | { type: 'DRAW' }
  | { type: 'WASTE_TO_TABLEAU'; toCol: number }
  | { type: 'WASTE_TO_FOUNDATION'; toFoundation: number }
  | { type: 'TABLEAU_TO_TABLEAU'; fromCol: number; cardIndex: number; toCol: number }
  | { type: 'TABLEAU_TO_FOUNDATION'; fromCol: number; toFoundation: number };

function cloneState(s: FortyThievesState): FortyThievesState {
  return {
    ...s,
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    foundation: s.foundation.map((f) => f.map((c) => ({ ...c }))),
  };
}

function isSameSuitDesc(cards: readonly Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 1; i < cards.length; i++) {
    if (cards[i].suit !== cards[i - 1].suit || cards[i].rank !== cards[i - 1].rank - 1) return false;
  }
  return true;
}

export function maxFortyThievesMove(state: FortyThievesState, targetEmpty: boolean): number {
  let emptyCols = state.tableau.filter((c) => c.length === 0).length;
  if (targetEmpty && emptyCols > 0) emptyCols--;
  return Math.pow(2, emptyCols);
}

export function canPlaceFortyTableau(card: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return true;
  const top = targetCol[targetCol.length - 1];
  return card.suit === top.suit && card.rank === top.rank - 1;
}

export function canPlaceFortyFoundation(card: Card, pile: readonly Card[]): boolean {
  if (pile.length === 0) return card.rank === 1;
  const top = pile[pile.length - 1];
  return card.suit === top.suit && card.rank === top.rank + 1;
}

export const fortyThievesGame: GameModule<FortyThievesState, FortyThievesMove> = {
  id: 'forty-thieves',

  deal(seed: number): FortyThievesState {
    const deck = shuffle(createDeck(2, false), seed);
    const tableau: Card[][] = Array.from({ length: 10 }, () => []);
    let cursor = 0;
    for (let c = 0; c < 10; c++) {
      for (let r = 0; r < 4; r++) {
        tableau[c].push({ ...deck[cursor++], faceUp: true });
      }
    }
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return {
      seed,
      stock,
      waste: [],
      tableau,
      foundation: Array.from({ length: 8 }, () => []),
      score: 0,
      moves: 0,
    };
  },

  legalMoves(state: FortyThievesState): FortyThievesMove[] {
    const moves: FortyThievesMove[] = [];
    if (state.stock.length > 0) moves.push({ type: 'DRAW' }); // Atık desteye DÖNMEZ!

    if (state.waste.length > 0) {
      const top = state.waste[state.waste.length - 1];
      for (let f = 0; f < 8; f++) {
        if (canPlaceFortyFoundation(top, state.foundation[f])) {
          moves.push({ type: 'WASTE_TO_FOUNDATION', toFoundation: f });
          break;
        }
      }
      for (let c = 0; c < 10; c++) {
        if (canPlaceFortyTableau(top, state.tableau[c])) {
          moves.push({ type: 'WASTE_TO_TABLEAU', toCol: c });
        }
      }
    }

    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const col = state.tableau[fromCol];
      if (col.length === 0) continue;
      const top = col[col.length - 1];
      for (let f = 0; f < 8; f++) {
        if (canPlaceFortyFoundation(top, state.foundation[f])) {
          moves.push({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
          break;
        }
      }
      for (let idx = 0; idx < col.length; idx++) {
        const slice = col.slice(idx);
        if (!isSameSuitDesc(slice)) continue;
        for (let toCol = 0; toCol < 10; toCol++) {
          if (toCol === fromCol) continue;
          const targetEmpty = state.tableau[toCol].length === 0;
          if (slice.length > maxFortyThievesMove(state, targetEmpty)) continue;
          if (canPlaceFortyTableau(slice[0], state.tableau[toCol])) {
            moves.push({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }
    return moves;
  },

  apply(state: FortyThievesState, move: FortyThievesMove): { state: FortyThievesState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    switch (move.type) {
      case 'DRAW': {
        if (next.stock.length === 0) return invalid('Deste bitti (atık geri dönmez).');
        const card = next.stock.pop()!;
        card.faceUp = true;
        next.waste.push(card);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [card.id], from: 'stock', to: 'waste' });
        break;
      }
      case 'WASTE_TO_FOUNDATION': {
        const top = next.waste[next.waste.length - 1];
        if (!top || !canPlaceFortyFoundation(top, next.foundation[move.toFoundation])) {
          return invalid('Temele konulamaz.');
        }
        next.waste.pop();
        next.foundation[move.toFoundation].push(top);
        next.score += 5;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'WASTE_TO_TABLEAU': {
        const top = next.waste[next.waste.length - 1];
        if (!top || !canPlaceFortyTableau(top, next.tableau[move.toCol])) {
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
        if (!canPlaceFortyFoundation(top, next.foundation[move.toFoundation])) {
          return invalid('Temele konulamaz.');
        }
        col.pop();
        next.foundation[move.toFoundation].push(top);
        next.score += 5;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'TABLEAU_TO_TABLEAU': {
        const { fromCol, cardIndex, toCol } = move;
        if (fromCol === toCol || !next.tableau[fromCol] || !next.tableau[toCol]) {
          return invalid('Geçersiz sütun.');
        }
        const src = next.tableau[fromCol];
        if (cardIndex < 0 || cardIndex >= src.length) return invalid('Geçersiz kart.');
        const moving = src.slice(cardIndex);
        if (!isSameSuitDesc(moving)) return invalid('Yalnız aynı türden azalan dizi taşınabilir.');
        const targetEmpty = next.tableau[toCol].length === 0;
        if (moving.length > maxFortyThievesMove(state, targetEmpty)) {
          return invalid('Boş sütun kapasitesi yetersiz.');
        }
        if (!canPlaceFortyTableau(moving[0], next.tableau[toCol])) {
          return invalid('Aynı tür ve 1 küçük olmalı.');
        }
        next.tableau[fromCol] = src.slice(0, cardIndex);
        next.tableau[toCol].push(...moving);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: moving.map((c) => c.id), to: `tableau_${toCol}` });
        break;
      }
    }

    if (fortyThievesGame.isOver(next).won) events.push({ type: 'WIN' });
    return { state: next, events };
  },

  isOver(state: FortyThievesState) {
    const total = state.foundation.reduce((s, f) => s + f.length, 0);
    return { over: total === 104, won: total === 104 };
  },

  score(state: FortyThievesState) {
    return [state.score];
  },
};
