import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule } from '../../engine/types';

export interface SaatFaliState {
  seed: number;
  piles: Card[][]; // 0..11 = clock 1..12 (A..Q), 12 = center (K)
  activeCard: Card | null;
  kingsOpened: number;
  openedCount: number;
  over: boolean;
  won: boolean;
  resultText: string;
}

export type SaatFaliMove = { type: 'STEP' };

function cloneState(s: SaatFaliState): SaatFaliState {
  return {
    ...s,
    piles: s.piles.map((p) => p.map((c) => ({ ...c }))),
    activeCard: s.activeCard ? { ...s.activeCard } : null,
  };
}

export const saatFaliGame: GameModule<SaatFaliState, SaatFaliMove> = {
  id: 'saat-fali',

  deal(seed: number): SaatFaliState {
    const deck = shuffle(createDeck(1, false), seed);
    const piles: Card[][] = Array.from({ length: 13 }, (_, p) =>
      deck.slice(p * 4, (p + 1) * 4).map((c) => ({ ...c, faceUp: false }))
    );
    return {
      seed,
      piles,
      activeCard: null,
      kingsOpened: 0,
      openedCount: 0,
      over: false,
      won: false,
      resultText: 'Niyetini tut ve ortaya dokunarak Saat Falını başlat.',
    };
  },

  legalMoves(state: SaatFaliState): SaatFaliMove[] {
    return state.over ? [] : [{ type: 'STEP' }];
  },

  apply(state: SaatFaliState, _move: SaatFaliMove): { state: SaatFaliState; events: GameEvent[] } {
    if (state.over) {
      return { state, events: [{ type: 'INVALID_MOVE', reason: 'Fal tamamlandı.' }] };
    }
    const next = cloneState(state);
    const events: GameEvent[] = [];

    // First step: flip top face-down card of center pile (index 12)
    if (!next.activeCard) {
      const center = next.piles[12];
      const topIdx = center.length - 1;
      const card = center.splice(topIdx, 1)[0];
      card.faceUp = true;
      next.activeCard = card;
      next.openedCount++;
      if (card.rank === 13) next.kingsOpened++;
      events.push({ type: 'FLIP', cardIds: [card.id] });
    } else {
      // Place activeCard faceUp at the bottom of its rank pile (rank 1..12 -> pile 0..11, K=13 -> pile 12)
      const targetPileIdx = next.activeCard.rank - 1;
      next.piles[targetPileIdx].unshift(next.activeCard);
      events.push({ type: 'MOVE', cardIds: [next.activeCard.id], to: `clock_${targetPileIdx}` });

      // Flip the top face-down card of that target pile
      const targetPile = next.piles[targetPileIdx];
      const topCard = targetPile[targetPile.length - 1];
      if (!topCard || topCard.faceUp) {
        next.activeCard = null;
        next.over = true;
        next.won = next.openedCount === 52;
        next.resultText = next.won
          ? '52 kartın tamamı açıldı — Niyetin olacak! ✨'
          : '4. Papaz açıldı — Bu sefer olmadı, tekrar niyet edebilirsin.';
        if (next.won) events.push({ type: 'WIN' });
        return { state: next, events };
      }

      targetPile.pop();
      topCard.faceUp = true;
      next.activeCard = topCard;
      next.openedCount++;
      if (topCard.rank === 13) next.kingsOpened++;
      events.push({ type: 'FLIP', cardIds: [topCard.id] });
    }

    // Stop immediately when 4th King is opened (Spec Section 14)
    if (next.kingsOpened === 4 && next.activeCard?.rank === 13) {
      next.piles[12].unshift(next.activeCard);
      next.activeCard = null;
      next.over = true;
      next.won = next.openedCount === 52;
      next.resultText = next.won
        ? '52 kartın tamamı açıldı — Niyetin olacak! ✨'
        : `4. Papaz açıldı (${next.openedCount}/52 kart) — Bu sefer olmadı.`;
      if (next.won) events.push({ type: 'WIN' });
    } else {
      next.resultText = `Açılan kart: ${next.openedCount}/52 · Açılan Papaz: ${next.kingsOpened}/4`;
    }

    return { state: next, events };
  },

  isOver(state: SaatFaliState) {
    return { over: state.over, won: state.won };
  },

  score(state: SaatFaliState) {
    return [state.openedCount];
  },
};
