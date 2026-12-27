import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule } from '../../engine/types';

export interface ScorpionState {
  seed: number;
  tableau: Card[][]; // 7 columns
  reserve: Card[]; // 3 cards dealt once to first 3 columns
  completedSets: number; // 0..4
  score: number;
  moves: number;
}

export type ScorpionMove =
  | { type: 'DEAL_RESERVE' }
  | { type: 'MOVE_STACK'; fromCol: number; cardIndex: number; toCol: number };

function cloneState(s: ScorpionState): ScorpionState {
  return {
    ...s,
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    reserve: s.reserve.map((c) => ({ ...c })),
  };
}

export function canPlaceScorpion(movingBottom: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return movingBottom.rank === 13;
  const top = targetCol[targetCol.length - 1];
  return top.faceUp && movingBottom.suit === top.suit && movingBottom.rank === top.rank - 1;
}

function isCompleteSuitRun(cards: readonly Card[]): boolean {
  if (cards.length !== 13 || cards[0].rank !== 13) return false;
  for (let i = 0; i < 13; i++) {
    if (!cards[i].faceUp) return false;
    if (i > 0 && (cards[i].suit !== cards[0].suit || cards[i].rank !== cards[i - 1].rank - 1)) {
      return false;
    }
  }
  return true;
}

export const scorpionGame: GameModule<ScorpionState, ScorpionMove> = {
  id: 'scorpion',

  deal(seed: number): ScorpionState {
    const deck = shuffle(createDeck(1, false), seed);
    const tableau: Card[][] = Array.from({ length: 7 }, () => []);
    let cursor = 0;
    for (let c = 0; c < 7; c++) {
      for (let r = 0; r < 7; r++) {
        const faceUp = !(c < 4 && r < 3);
        tableau[c].push({ ...deck[cursor++], faceUp });
      }
    }
    const reserve = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return { seed, tableau, reserve, completedSets: 0, score: 0, moves: 0 };
  },

  legalMoves(state: ScorpionState): ScorpionMove[] {
    const moves: ScorpionMove[] = [];
    if (state.reserve.length > 0) moves.push({ type: 'DEAL_RESERVE' });
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const col = state.tableau[fromCol];
      for (let idx = 0; idx < col.length; idx++) {
        if (!col[idx].faceUp) continue;
        for (let toCol = 0; toCol < 7; toCol++) {
          if (toCol === fromCol) continue;
          if (canPlaceScorpion(col[idx], state.tableau[toCol])) {
            moves.push({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }
    return moves;
  },

  apply(state: ScorpionState, move: ScorpionMove): { state: ScorpionState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    const checkRun = (c: number) => {
      const col = next.tableau[c];
      if (col.length >= 13 && isCompleteSuitRun(col.slice(col.length - 13))) {
        next.tableau[c] = col.slice(0, col.length - 13);
        next.completedSets++;
        next.score += 100;
        events.push({ type: 'SCORE', deltaScore: 100 });
        if (next.tableau[c].length > 0 && !next.tableau[c][next.tableau[c].length - 1].faceUp) {
          next.tableau[c][next.tableau[c].length - 1].faceUp = true;
          next.score += 5;
          events.push({ type: 'FLIP' });
        }
      }
    };

    if (move.type === 'DEAL_RESERVE') {
      if (next.reserve.length === 0) return invalid('Yedek boş.');
      const dealt: string[] = [];
      for (let c = 0; c < 3 && next.reserve.length > 0; c++) {
        const card = next.reserve.pop()!;
        card.faceUp = true;
        next.tableau[c].push(card);
        dealt.push(card.id);
        checkRun(c);
      }
      next.moves++;
      events.push({ type: 'MOVE', cardIds: dealt, from: 'reserve', to: 'tableau' });
    } else {
      const { fromCol, cardIndex, toCol } = move;
      if (fromCol === toCol || !next.tableau[fromCol] || !next.tableau[toCol]) {
        return invalid('Geçersiz sütun.');
      }
      const src = next.tableau[fromCol];
      if (cardIndex < 0 || cardIndex >= src.length || !src[cardIndex].faceUp) {
        return invalid('Kapalı kart taşınamaz.');
      }
      if (!canPlaceScorpion(src[cardIndex], next.tableau[toCol])) {
        return invalid('Aynı tür ve 1 küçük (boş sütuna yalnız K) olmalı.');
      }
      const moving = src.slice(cardIndex);
      next.tableau[fromCol] = src.slice(0, cardIndex);
      next.tableau[toCol].push(...moving);
      next.moves++;
      events.push({ type: 'MOVE', cardIds: moving.map((c) => c.id), to: `tableau_${toCol}` });

      const rem = next.tableau[fromCol];
      if (rem.length > 0 && !rem[rem.length - 1].faceUp) {
        rem[rem.length - 1].faceUp = true;
        next.score += 5;
        events.push({ type: 'FLIP', cardIds: [rem[rem.length - 1].id] });
      }
      checkRun(toCol);
    }

    if (next.completedSets === 4) events.push({ type: 'WIN' });
    return { state: next, events };
  },

  isOver(state: ScorpionState) {
    return { over: state.completedSets === 4, won: state.completedSets === 4 };
  },

  score(state: ScorpionState) {
    return [state.score];
  },
};
