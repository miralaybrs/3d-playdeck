import { shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, RANKS, Suit } from '../../engine/types';

export interface SpiderOptions {
  suits?: 1 | 2 | 4;
}

export interface SpiderState {
  seed: number;
  suitCount: 1 | 2 | 4;
  stock: Card[];
  tableau: Card[][]; // 10 columns
  completedSets: number; // 0..8
  removedCards: Card[][];
  score: number;
  moves: number;
}

export type SpiderMove =
  | { type: 'DEAL_ROW' }
  | { type: 'MOVE_STACK'; fromCol: number; cardIndex: number; toCol: number };

function buildSpiderDeck(suitCount: 1 | 2 | 4): Card[] {
  const suitPattern: Suit[] =
    suitCount === 1
      ? ['S', 'S', 'S', 'S', 'S', 'S', 'S', 'S']
      : suitCount === 2
      ? ['S', 'H', 'S', 'H', 'S', 'H', 'S', 'H']
      : ['S', 'H', 'D', 'C', 'S', 'H', 'D', 'C'];
  const cards: Card[] = [];
  suitPattern.forEach((suit, setIdx) => {
    for (const rank of RANKS) {
      cards.push({ id: `sp${setIdx}_${suit}_${rank}`, suit, rank, faceUp: false });
    }
  });
  return cards;
}

function cloneState(s: SpiderState): SpiderState {
  return {
    ...s,
    stock: s.stock.map((c) => ({ ...c })),
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    removedCards: s.removedCards.map((r) => r.map((c) => ({ ...c }))),
  };
}

export function isSameSuitDescending(cards: readonly Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 0; i < cards.length; i++) {
    if (!cards[i].faceUp) return false;
    if (i > 0) {
      if (cards[i].suit !== cards[i - 1].suit || cards[i].rank !== cards[i - 1].rank - 1) {
        return false;
      }
    }
  }
  return true;
}

export function canPlaceSpider(movingBottom: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) return true;
  const top = targetCol[targetCol.length - 1];
  return top.faceUp && movingBottom.rank === top.rank - 1;
}

export const spiderGame: GameModule<SpiderState, SpiderMove, SpiderOptions> = {
  id: 'spider',

  deal(seed: number, options?: SpiderOptions): SpiderState {
    const suitCount: 1 | 2 | 4 = options?.suits === 2 ? 2 : options?.suits === 4 ? 4 : 1;
    const deck = shuffle(buildSpiderDeck(suitCount), seed);
    const tableau: Card[][] = Array.from({ length: 10 }, () => []);
    let cursor = 0;
    for (let c = 0; c < 10; c++) {
      const count = c < 4 ? 6 : 5;
      for (let r = 0; r < count; r++) {
        tableau[c].push({ ...deck[cursor++], faceUp: r === count - 1 });
      }
    }
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return {
      seed,
      suitCount,
      stock,
      tableau,
      completedSets: 0,
      removedCards: [],
      score: 500,
      moves: 0,
    };
  },

  legalMoves(state: SpiderState): SpiderMove[] {
    const moves: SpiderMove[] = [];
    const hasEmptyCol = state.tableau.some((col) => col.length === 0);
    if (state.stock.length >= 10 && !hasEmptyCol) {
      moves.push({ type: 'DEAL_ROW' });
    }
    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const col = state.tableau[fromCol];
      for (let idx = 0; idx < col.length; idx++) {
        if (!col[idx].faceUp) continue;
        const slice = col.slice(idx);
        if (!isSameSuitDescending(slice)) continue;
        for (let toCol = 0; toCol < 10; toCol++) {
          if (toCol === fromCol) continue;
          if (canPlaceSpider(slice[0], state.tableau[toCol])) {
            moves.push({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }
    return moves;
  },

  apply(state: SpiderState, move: SpiderMove): { state: SpiderState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });

    const next = cloneState(state);
    const events: GameEvent[] = [];

    const checkCompletedRun = (colIdx: number) => {
      const col = next.tableau[colIdx];
      if (col.length < 13) return;
      const tail = col.slice(col.length - 13);
      if (tail[0].rank === 13 && tail[12].rank === 1 && isSameSuitDescending(tail)) {
        next.tableau[colIdx] = col.slice(0, col.length - 13);
        next.removedCards.push(tail);
        next.completedSets++;
        next.score += 100;
        events.push({ type: 'SCORE', deltaScore: 100, cardIds: tail.map((c) => c.id) });
        const rem = next.tableau[colIdx];
        if (rem.length > 0 && !rem[rem.length - 1].faceUp) {
          rem[rem.length - 1].faceUp = true;
          events.push({ type: 'FLIP', cardIds: [rem[rem.length - 1].id] });
        }
      }
    };

    if (move.type === 'DEAL_ROW') {
      if (next.stock.length < 10) return invalid('Destede yeterli kart yok.');
      if (next.tableau.some((col) => col.length === 0)) {
        return invalid('Boş sütun varken desteden dağıtılamaz.');
      }
      const dealt: string[] = [];
      for (let c = 0; c < 10; c++) {
        const card = next.stock.pop()!;
        card.faceUp = true;
        next.tableau[c].push(card);
        dealt.push(card.id);
        checkCompletedRun(c);
      }
      next.moves++;
      next.score = Math.max(0, next.score - 1);
      events.push({ type: 'MOVE', cardIds: dealt, from: 'stock', to: 'tableau' });
    } else {
      const { fromCol, cardIndex, toCol } = move;
      if (fromCol < 0 || fromCol > 9 || toCol < 0 || toCol > 9 || fromCol === toCol) {
        return invalid('Geçersiz sütun.');
      }
      const src = next.tableau[fromCol];
      if (cardIndex < 0 || cardIndex >= src.length) return invalid('Geçersiz kart.');
      const moving = src.slice(cardIndex);
      if (!isSameSuitDescending(moving)) return invalid('Yalnız aynı türden azalan dizi taşınabilir.');
      if (!canPlaceSpider(moving[0], next.tableau[toCol])) return invalid('Hedef sütun uyumsuz.');

      next.tableau[fromCol] = src.slice(0, cardIndex);
      next.tableau[toCol].push(...moving);
      next.moves++;
      next.score = Math.max(0, next.score - 1);
      events.push({
        type: 'MOVE',
        cardIds: moving.map((c) => c.id),
        from: `tableau_${fromCol}`,
        to: `tableau_${toCol}`,
      });

      const rem = next.tableau[fromCol];
      if (rem.length > 0 && !rem[rem.length - 1].faceUp) {
        rem[rem.length - 1].faceUp = true;
        events.push({ type: 'FLIP', cardIds: [rem[rem.length - 1].id] });
      }
      checkCompletedRun(toCol);
    }

    if (next.completedSets === 8) {
      events.push({ type: 'WIN' });
    }
    return { state: next, events };
  },

  isOver(state: SpiderState) {
    const won = state.completedSets === 8;
    return { over: won, won };
  },

  score(state: SpiderState) {
    return [state.score];
  },
};
