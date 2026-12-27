import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule } from '../../engine/types';

export interface PistiOptions {
  players?: 2 | 4;
  targetScore?: 101 | 151;
}

export interface PistiState {
  seed: number;
  playerCount: 2 | 4;
  targetScore: 101 | 151;
  stock: Card[];
  table: Card[];
  hands: Card[][];
  captured: Card[][]; // per team (0 vs 1)
  pistiBonus: [number, number];
  totalScores: [number, number];
  currentPlayer: number;
  lastCapturerTeam: number | null;
  lastActionText: string;
  handOver: boolean;
  gameOver: boolean;
  winnerTeam: number | null;
}

export type PistiMove = { type: 'PLAY_CARD'; player: number; cardId: string };

function cloneState(s: PistiState): PistiState {
  return {
    ...s,
    stock: s.stock.map((c) => ({ ...c })),
    table: s.table.map((c) => ({ ...c })),
    hands: s.hands.map((h) => h.map((c) => ({ ...c }))),
    captured: s.captured.map((cap) => cap.map((c) => ({ ...c }))),
    pistiBonus: [...s.pistiBonus] as [number, number],
    totalScores: [...s.totalScores] as [number, number],
  };
}

export function scorePistiHand(
  captured: [Card[], Card[]],
  pistiBonus: [number, number]
): [number, number] {
  const pts: [number, number] = [pistiBonus[0], pistiBonus[1]];
  for (let t = 0; t < 2; t++) {
    for (const c of captured[t]) {
      if (c.rank === 1 || c.rank === 11) pts[t] += 1;
      else if (c.suit === 'C' && c.rank === 2) pts[t] += 2;
      else if (c.suit === 'D' && c.rank === 10) pts[t] += 3;
    }
  }
  if (captured[0].length > captured[1].length) pts[0] += 3;
  else if (captured[1].length > captured[0].length) pts[1] += 3;
  return pts;
}

export function choosePistiBotMove(state: PistiState, player: number): PistiMove {
  const hand = state.hands[player];
  const top = state.table[state.table.length - 1];
  // 1. Exact rank match (especially pişti when table has 1 card!)
  if (top) {
    const exact = hand.find((c) => c.rank === top.rank);
    if (exact) return { type: 'PLAY_CARD', player, cardId: exact.id };
    // 2. Use Jack if pile has value or >= 3 cards
    const jack = hand.find((c) => c.rank === 11);
    const hasValue = state.table.some(
      (c) => c.rank === 1 || c.rank === 11 || (c.suit === 'C' && c.rank === 2) || (c.suit === 'D' && c.rank === 10)
    );
    if (jack && (state.table.length >= 3 || hasValue)) {
      return { type: 'PLAY_CARD', player, cardId: jack.id };
    }
  }
  // 3. Avoid throwing J, A, D10, C2 onto empty/unmatched table if possible
  const safe = hand.find(
    (c) => c.rank !== 11 && c.rank !== 1 && !(c.suit === 'D' && c.rank === 10) && !(c.suit === 'C' && c.rank === 2)
  );
  return { type: 'PLAY_CARD', player, cardId: (safe ?? hand[0]).id };
}

export const pistiGame: GameModule<PistiState, PistiMove, PistiOptions> = {
  id: 'pisti',

  deal(seed: number, options?: PistiOptions): PistiState {
    const playerCount: 2 | 4 = options?.players === 4 ? 4 : 2;
    const targetScore: 101 | 151 = options?.targetScore === 151 ? 151 : 101;
    const deck = shuffle(createDeck(1, false), seed);

    // 4 floor cards; top card must not be Jack (if J, put at bottom of deck & draw new)
    const table: Card[] = [];
    for (let i = 0; i < 3; i++) table.push({ ...deck.pop()!, faceUp: false });
    let topCard = deck.pop()!;
    let guard = 0;
    while (topCard.rank === 11 && guard < 52) {
      deck.unshift(topCard);
      topCard = deck.pop()!;
      guard++;
    }
    table.push({ ...topCard, faceUp: true });

    const hands: Card[][] = Array.from({ length: playerCount }, () => []);
    for (let p = 0; p < playerCount; p++) {
      for (let i = 0; i < 4; i++) {
        hands[p].push({ ...deck.pop()!, faceUp: p === 0 });
      }
    }

    return {
      seed,
      playerCount,
      targetScore,
      stock: deck.map((c) => ({ ...c, faceUp: false })),
      table,
      hands,
      captured: [[], []],
      pistiBonus: [0, 0],
      totalScores: [0, 0],
      currentPlayer: 0,
      lastCapturerTeam: null,
      lastActionText: 'Sıra sende — bir kart oyna.',
      handOver: false,
      gameOver: false,
      winnerTeam: null,
    };
  },

  legalMoves(state: PistiState): PistiMove[] {
    if (state.gameOver || state.handOver) return [];
    return state.hands[state.currentPlayer].map((c) => ({
      type: 'PLAY_CARD',
      player: state.currentPlayer,
      cardId: c.id,
    }));
  },

  apply(state: PistiState, move: PistiMove): { state: PistiState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    if (state.gameOver || state.handOver) return invalid('El bitti.');
    if (move.player !== state.currentPlayer) return invalid('Sıra bu oyuncuda değil.');

    const next = cloneState(state);
    const hand = next.hands[move.player];
    const idx = hand.findIndex((c) => c.id === move.cardId);
    if (idx === -1) return invalid('Kart elde yok.');

    const card = hand.splice(idx, 1)[0];
    card.faceUp = true;
    const team = move.player % 2;
    const prevTop = next.table[next.table.length - 1];
    const wasSingleCard = next.table.length === 1;

    // Check if this is the very last card of the entire deck/round (no pişti on last card per spec!)
    const totalCardsLeftInHands = next.hands.reduce((s, h) => s + h.length, 0);
    const isLastCardOfDeck = next.stock.length === 0 && totalCardsLeftInHands === 0;

    const events: GameEvent[] = [{ type: 'MOVE', cardIds: [card.id], to: 'table' }];

    const canCapture = next.table.length > 0 && (card.rank === prevTop.rank || card.rank === 11);
    if (canCapture) {
      const isPisti =
        wasSingleCard &&
        !isLastCardOfDeck &&
        card.rank === prevTop.rank; // Single non-J card captured by J is NOT pişti per spec!

      next.table.push(card);
      next.captured[team].push(...next.table);
      next.table = [];
      next.lastCapturerTeam = team;

      if (isPisti) {
        const bonus = card.rank === 11 ? 20 : 10;
        next.pistiBonus[team] += bonus;
        next.lastActionText =
          move.player === 0
            ? `PİŞTİ! +${bonus} puan!`
            : `Rakip PİŞTİ yaptı! (+${bonus})`;
        events.push({ type: 'SCORE', deltaScore: bonus });
      } else {
        next.lastActionText = move.player === 0 ? 'Yeri aldın!' : 'Rakip yeri aldı.';
      }
    } else {
      next.table.push(card);
      next.lastActionText = move.player === 0 ? 'Kart attın.' : 'Rakip kart attı.';
    }

    // Advance turn
    next.currentPlayer = (next.currentPlayer + 1) % next.playerCount;

    // Re-deal 4 cards each if all hands empty
    const allEmpty = next.hands.every((h) => h.length === 0);
    if (allEmpty) {
      if (next.stock.length >= next.playerCount * 4) {
        for (let p = 0; p < next.playerCount; p++) {
          for (let i = 0; i < 4; i++) {
            next.hands[p].push({ ...next.stock.pop()!, faceUp: p === 0 });
          }
        }
      } else {
        // End of hand: remaining table cards go to last capturer
        if (next.table.length > 0 && next.lastCapturerTeam !== null) {
          next.captured[next.lastCapturerTeam].push(...next.table);
          next.table = [];
        }
        const handPts = scorePistiHand(
          [next.captured[0], next.captured[1]],
          next.pistiBonus
        );
        next.totalScores[0] += handPts[0];
        next.totalScores[1] += handPts[1];
        next.handOver = true;

        const maxScore = Math.max(next.totalScores[0], next.totalScores[1]);
        if (maxScore >= next.targetScore && next.totalScores[0] !== next.totalScores[1]) {
          next.gameOver = true;
          next.winnerTeam = next.totalScores[0] > next.totalScores[1] ? 0 : 1;
          events.push({ type: 'WIN' });
        }
      }
    }

    return { state: next, events };
  },

  isOver(state: PistiState) {
    return {
      over: state.gameOver,
      won: state.winnerTeam === 0,
      winners: state.winnerTeam !== null ? [state.winnerTeam] : undefined,
    };
  },

  score(state: PistiState) {
    return [...state.totalScores];
  },
};
