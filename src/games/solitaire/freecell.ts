import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, isOppositeColor } from '../../engine/types';

export interface FreeCellState {
  seed: number;
  tableau: Card[][]; // 8 columns
  cells: (Card | null)[]; // 4 free cells
  foundation: Card[][]; // 4 piles
  score: number;
  moves: number;
}

export type FreeCellMove =
  | { type: 'TABLEAU_TO_TABLEAU'; fromCol: number; cardIndex: number; toCol: number }
  | { type: 'TABLEAU_TO_CELL'; fromCol: number; toCell: number }
  | { type: 'TABLEAU_TO_FOUNDATION'; fromCol: number; toFoundation: number }
  | { type: 'CELL_TO_TABLEAU'; fromCell: number; toCol: number }
  | { type: 'CELL_TO_FOUNDATION'; fromCell: number; toFoundation: number };

function cloneState(s: FreeCellState): FreeCellState {
  return {
    ...s,
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    cells: s.cells.map((c) => (c ? { ...c } : null)),
    foundation: s.foundation.map((f) => f.map((c) => ({ ...c }))),
  };
}

export function isAlternatingDescending(cards: readonly Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 1; i < cards.length; i++) {
    if (!isOppositeColor(cards[i - 1].suit, cards[i].suit) || cards[i].rank !== cards[i - 1].rank - 1) {
      return false;
    }
  }
  return true;
}

export function maxFreeCellSupermove(state: FreeCellState, targetColIsEmpty: boolean): number {
  const emptyCells = state.cells.filter((c) => c === null).length;
  let emptyCols = state.tableau.filter((col) => col.length === 0).length;
  if (targetColIsEmpty && emptyCols > 0) emptyCols--;
  return (emptyCells + 1) * Math.pow(2, emptyCols);
}

export function canPlaceFreeCellTableau(card: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return true;
  const top = targetCol[targetCol.length - 1];
  return isOppositeColor(card.suit, top.suit) && card.rank === top.rank - 1;
}

export function canPlaceFreeCellFoundation(card: Card, pile: readonly Card[]): boolean {
  if (pile.length === 0) return card.rank === 1;
  const top = pile[pile.length - 1];
  return card.suit === top.suit && card.rank === top.rank + 1;
}

export const freeCellGame: GameModule<FreeCellState, FreeCellMove> = {
  id: 'freecell',

  deal(seed: number): FreeCellState {
    const deck = shuffle(createDeck(1, false), seed).map((c) => ({ ...c, faceUp: true }));
    const tableau: Card[][] = Array.from({ length: 8 }, () => []);
    let cursor = 0;
    for (let c = 0; c < 8; c++) {
      const count = c < 4 ? 7 : 6;
      for (let r = 0; r < count; r++) {
        tableau[c].push(deck[cursor++]);
      }
    }
    return {
      seed,
      tableau,
      cells: [null, null, null, null],
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };
  },

  legalMoves(state: FreeCellState): FreeCellMove[] {
    const moves: FreeCellMove[] = [];
    const firstEmptyCell = state.cells.findIndex((c) => c === null);

    // From cells
    for (let i = 0; i < 4; i++) {
      const card = state.cells[i];
      if (!card) continue;
      for (let f = 0; f < 4; f++) {
        if (canPlaceFreeCellFoundation(card, state.foundation[f])) {
          moves.push({ type: 'CELL_TO_FOUNDATION', fromCell: i, toFoundation: f });
          break;
        }
      }
      for (let c = 0; c < 8; c++) {
        if (canPlaceFreeCellTableau(card, state.tableau[c])) {
          moves.push({ type: 'CELL_TO_TABLEAU', fromCell: i, toCol: c });
        }
      }
    }

    // From tableau
    for (let fromCol = 0; fromCol < 8; fromCol++) {
      const col = state.tableau[fromCol];
      if (col.length === 0) continue;
      const top = col[col.length - 1];
      if (firstEmptyCell !== -1) {
        moves.push({ type: 'TABLEAU_TO_CELL', fromCol, toCell: firstEmptyCell });
      }
      for (let f = 0; f < 4; f++) {
        if (canPlaceFreeCellFoundation(top, state.foundation[f])) {
          moves.push({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
          break;
        }
      }
      for (let idx = 0; idx < col.length; idx++) {
        const slice = col.slice(idx);
        if (!isAlternatingDescending(slice)) continue;
        for (let toCol = 0; toCol < 8; toCol++) {
          if (toCol === fromCol) continue;
          const targetEmpty = state.tableau[toCol].length === 0;
          if (slice.length > maxFreeCellSupermove(state, targetEmpty)) continue;
          if (canPlaceFreeCellTableau(slice[0], state.tableau[toCol])) {
            moves.push({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }
    return moves;
  },

  apply(state: FreeCellState, move: FreeCellMove): { state: FreeCellState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    switch (move.type) {
      case 'TABLEAU_TO_CELL': {
        const col = next.tableau[move.fromCol];
        if (!col || col.length === 0 || next.cells[move.toCell] !== null) {
          return invalid('Hücre dolu veya sütun boş.');
        }
        const card = col.pop()!;
        next.cells[move.toCell] = card;
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [card.id], from: `tableau_${move.fromCol}`, to: `cell_${move.toCell}` });
        break;
      }
      case 'TABLEAU_TO_FOUNDATION': {
        const col = next.tableau[move.fromCol];
        if (!col || col.length === 0) return invalid('Sütun boş.');
        const card = col[col.length - 1];
        if (!canPlaceFreeCellFoundation(card, next.foundation[move.toFoundation])) {
          return invalid('Temele konulamaz.');
        }
        col.pop();
        next.foundation[move.toFoundation].push(card);
        next.moves++;
        next.score += 10;
        events.push({ type: 'MOVE', cardIds: [card.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'CELL_TO_FOUNDATION': {
        const card = next.cells[move.fromCell];
        if (!card || !canPlaceFreeCellFoundation(card, next.foundation[move.toFoundation])) {
          return invalid('Temele konulamaz.');
        }
        next.cells[move.fromCell] = null;
        next.foundation[move.toFoundation].push(card);
        next.moves++;
        next.score += 10;
        events.push({ type: 'MOVE', cardIds: [card.id], to: `foundation_${move.toFoundation}` });
        break;
      }
      case 'CELL_TO_TABLEAU': {
        const card = next.cells[move.fromCell];
        if (!card || !canPlaceFreeCellTableau(card, next.tableau[move.toCol])) {
          return invalid('Hedef sütuna konulamaz.');
        }
        next.cells[move.fromCell] = null;
        next.tableau[move.toCol].push(card);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [card.id], to: `tableau_${move.toCol}` });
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
        if (!isAlternatingDescending(moving)) return invalid('Dizi karşıt renkli ve azalan olmalı.');
        const targetEmpty = next.tableau[toCol].length === 0;
        if (moving.length > maxFreeCellSupermove(state, targetEmpty)) {
          return invalid('Boş hücre/sütun kapasitesi bu yığın için yetersiz.');
        }
        if (!canPlaceFreeCellTableau(moving[0], next.tableau[toCol])) {
          return invalid('Hedef sütun kuralına uymuyor.');
        }
        next.tableau[fromCol] = src.slice(0, cardIndex);
        next.tableau[toCol].push(...moving);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: moving.map((c) => c.id), to: `tableau_${toCol}` });
        break;
      }
    }

    if (freeCellGame.isOver(next).won) {
      events.push({ type: 'WIN' });
    }
    return { state: next, events };
  },

  isOver(state: FreeCellState) {
    const total = state.foundation.reduce((s, p) => s + p.length, 0);
    return { over: total === 52, won: total === 52 };
  },

  score(state: FreeCellState) {
    return [state.score];
  },
};
