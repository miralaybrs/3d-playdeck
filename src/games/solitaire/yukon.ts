import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, isOppositeColor } from '../../engine/types';

export interface YukonState {
  seed: number;
  tableau: Card[][]; // 7 columns
  foundation: Card[][]; // 4 piles
  score: number;
  moves: number;
}

export type YukonMove =
  | { type: 'TABLEAU_TO_TABLEAU'; fromCol: number; cardIndex: number; toCol: number }
  | { type: 'TABLEAU_TO_FOUNDATION'; fromCol: number; toFoundation: number };

function cloneState(s: YukonState): YukonState {
  return {
    ...s,
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    foundation: s.foundation.map((f) => f.map((c) => ({ ...c }))),
  };
}

export function canPlaceYukonTableau(movingBottom: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return movingBottom.rank === 13;
  const top = targetCol[targetCol.length - 1];
  return top.faceUp && isOppositeColor(movingBottom.suit, top.suit) && movingBottom.rank === top.rank - 1;
}

export function canPlaceYukonFoundation(card: Card, pile: readonly Card[]): boolean {
  if (pile.length === 0) return card.rank === 1;
  const top = pile[pile.length - 1];
  return card.suit === top.suit && card.rank === top.rank + 1;
}

export const yukonGame: GameModule<YukonState, YukonMove> = {
  id: 'yukon',

  deal(seed: number): YukonState {
    const deck = shuffle(createDeck(1, false), seed);
    const tableau: Card[][] = Array.from({ length: 7 }, () => []);
    let cursor = 0;
    tableau[0].push({ ...deck[cursor++], faceUp: true });
    for (let col = 1; col < 7; col++) {
      for (let d = 0; d < col; d++) tableau[col].push({ ...deck[cursor++], faceUp: false });
      for (let u = 0; u < 5; u++) tableau[col].push({ ...deck[cursor++], faceUp: true });
    }
    return { seed, tableau, foundation: [[], [], [], []], score: 0, moves: 0 };
  },

  legalMoves(state: YukonState): YukonMove[] {
    const moves: YukonMove[] = [];
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const col = state.tableau[fromCol];
      if (col.length === 0) continue;
      const top = col[col.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceYukonFoundation(top, state.foundation[f])) {
          moves.push({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
          break;
        }
      }
      // Any open card moves with ALL cards above it (unordered allowed!)
      for (let idx = 0; idx < col.length; idx++) {
        if (!col[idx].faceUp) continue;
        for (let toCol = 0; toCol < 7; toCol++) {
          if (toCol === fromCol) continue;
          if (canPlaceYukonTableau(col[idx], state.tableau[toCol])) {
            moves.push({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }
    return moves;
  },

  apply(state: YukonState, move: YukonMove): { state: YukonState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    const flipTop = (c: number) => {
      const col = next.tableau[c];
      if (col.length > 0 && !col[col.length - 1].faceUp) {
        col[col.length - 1].faceUp = true;
        next.score += 5;
        events.push({ type: 'FLIP', cardIds: [col[col.length - 1].id] });
      }
    };

    if (move.type === 'TABLEAU_TO_FOUNDATION') {
      const col = next.tableau[move.fromCol];
      if (!col || col.length === 0) return invalid('Sütun boş.');
      const top = col[col.length - 1];
      if (!canPlaceYukonFoundation(top, next.foundation[move.toFoundation])) {
        return invalid('Temele konulamaz.');
      }
      col.pop();
      next.foundation[move.toFoundation].push(top);
      next.score += 10;
      next.moves++;
      events.push({ type: 'MOVE', cardIds: [top.id], to: `foundation_${move.toFoundation}` });
      flipTop(move.fromCol);
    } else {
      const { fromCol, cardIndex, toCol } = move;
      if (fromCol === toCol || !next.tableau[fromCol] || !next.tableau[toCol]) {
        return invalid('Geçersiz sütun.');
      }
      const src = next.tableau[fromCol];
      if (cardIndex < 0 || cardIndex >= src.length || !src[cardIndex].faceUp) {
        return invalid('Kapalı kart taşınamaz.');
      }
      if (!canPlaceYukonTableau(src[cardIndex], next.tableau[toCol])) {
        return invalid('Hedef sütun kuralına uymuyor.');
      }
      const moving = src.slice(cardIndex);
      next.tableau[fromCol] = src.slice(0, cardIndex);
      next.tableau[toCol].push(...moving);
      next.moves++;
      events.push({ type: 'MOVE', cardIds: moving.map((c) => c.id), to: `tableau_${toCol}` });
      flipTop(fromCol);
    }

    if (yukonGame.isOver(next).won) events.push({ type: 'WIN' });
    return { state: next, events };
  },

  isOver(state: YukonState) {
    const total = state.foundation.reduce((s, p) => s + p.length, 0);
    return { over: total === 52, won: total === 52 };
  },

  score(state: YukonState) {
    return [state.score];
  },
};
