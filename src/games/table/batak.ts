import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, Rank, Suit } from '../../engine/types';

export type BatakPhase = 'BIDDING' | 'CHOOSE_TRUMP' | 'PLAYING' | 'HAND_OVER';

export interface BatakState {
  seed: number;
  phase: BatakPhase;
  dealer: number;
  currentPlayer: number;
  hands: Card[][]; // 4 players x 13 cards
  highestBid: number;
  highestBidder: number | null;
  passed: boolean[];
  trump: Suit | null;
  trumpBroken: boolean;
  trick: { player: number; card: Card }[];
  tricksWon: [number, number, number, number];
  scores: [number, number, number, number];
  handNumber: number;
  totalHands: number;
  lastInfo: string;
}

export type BatakMove =
  | { type: 'BID'; player: number; amount: number } // 0 = pass, 5..13 = bid
  | { type: 'CHOOSE_TRUMP'; player: number; suit: Suit }
  | { type: 'PLAY_CARD'; player: number; cardId: string };

export function batakRankPower(rank: Rank): number {
  return rank === 1 ? 14 : rank; // A > K > Q > J > 10..2
}

function cloneState(s: BatakState): BatakState {
  return {
    ...s,
    hands: s.hands.map((h) => h.map((c) => ({ ...c }))),
    passed: [...s.passed],
    trick: s.trick.map((t) => ({ player: t.player, card: { ...t.card } })),
    tricksWon: [...s.tricksWon] as [number, number, number, number],
    scores: [...s.scores] as [number, number, number, number],
  };
}

export function getLegalBatakCards(state: BatakState, player: number): Card[] {
  const hand = state.hands[player];
  if (hand.length === 0) return [];
  const trump = state.trump!;

  // Leading a trick: cannot lead trump unless trumpBroken OR hand has ONLY trumps
  if (state.trick.length === 0) {
    if (state.trumpBroken) return hand;
    const nonTrumps = hand.filter((c) => c.suit !== trump);
    return nonTrumps.length > 0 ? nonTrumps : hand;
  }

  const leadSuit = state.trick[0].card.suit;
  const sameSuit = hand.filter((c) => c.suit === leadSuit);
  const trumpsInTrick = state.trick.filter((t) => t.card.suit === trump);
  const trickWasTrumped = leadSuit !== trump && trumpsInTrick.length > 0;

  // 1. Must follow lead suit if held
  if (sameSuit.length > 0) {
    if (trickWasTrumped) {
      // Ele koz çakılmışsa yükseltme şartı aranmaz (Spec Section 12)
      return sameSuit;
    }
    const maxLeadPower = Math.max(
      ...state.trick.filter((t) => t.card.suit === leadSuit).map((t) => batakRankPower(t.card.rank))
    );
    const higher = sameSuit.filter((c) => batakRankPower(c.rank) > maxLeadPower);
    return higher.length > 0 ? higher : sameSuit;
  }

  // 2. Void in lead suit: must play trump if held; must beat highest trump on table if able
  const trumpsInHand = hand.filter((c) => c.suit === trump);
  if (trumpsInHand.length > 0) {
    if (trumpsInTrick.length > 0) {
      const maxTrump = Math.max(...trumpsInTrick.map((t) => batakRankPower(t.card.rank)));
      const higherTrump = trumpsInHand.filter((c) => batakRankPower(c.rank) > maxTrump);
      return higherTrump.length > 0 ? higherTrump : trumpsInHand;
    }
    return trumpsInHand;
  }

  // 3. Neither lead suit nor trump: any card
  return hand;
}

export function chooseBatakBotMove(state: BatakState, player: number): BatakMove {
  if (state.phase === 'BIDDING') {
    const hand = state.hands[player];
    const highCards = hand.filter((c) => c.rank === 1 || c.rank === 13 || c.rank === 12).length;
    const est = Math.min(9, Math.max(4, highCards + 2));
    if (est > state.highestBid && est >= 5) {
      return { type: 'BID', player, amount: Math.max(5, state.highestBid + 1) };
    }
    return { type: 'BID', player, amount: 0 };
  }
  if (state.phase === 'CHOOSE_TRUMP') {
    const counts: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
    for (const c of state.hands[player]) counts[c.suit]++;
    const bestSuit = (Object.keys(counts) as Suit[]).sort((a, b) => counts[b] - counts[a])[0];
    return { type: 'CHOOSE_TRUMP', player, suit: bestSuit };
  }
  const legal = getLegalBatakCards(state, player);
  legal.sort((a, b) => batakRankPower(b.rank) - batakRankPower(a.rank));
  return { type: 'PLAY_CARD', player, cardId: legal[0].id };
}

export const batakGame: GameModule<BatakState, BatakMove> = {
  id: 'batak',

  deal(seed: number): BatakState {
    const deck = shuffle(createDeck(1, false), seed);
    const hands: Card[][] = Array.from({ length: 4 }, (_, p) =>
      deck
        .slice(p * 13, (p + 1) * 13)
        .map((c) => ({ ...c, faceUp: p === 0 }))
        .sort((a, b) => a.suit.localeCompare(b.suit) || batakRankPower(b.rank) - batakRankPower(a.rank))
    );
    return {
      seed,
      phase: 'BIDDING',
      dealer: 3,
      currentPlayer: 0, // dealer's right (counter-clockwise 0->1->2->3)
      hands,
      highestBid: 0,
      highestBidder: null,
      passed: [false, false, false, false],
      trump: null,
      trumpBroken: false,
      trick: [],
      tricksWon: [0, 0, 0, 0],
      scores: [0, 0, 0, 0],
      handNumber: 1,
      totalHands: 11,
      lastInfo: 'İhale başladı — teklif ver (5-13) veya Pas geç.',
    };
  },

  legalMoves(state: BatakState): BatakMove[] {
    const p = state.currentPlayer;
    if (state.phase === 'BIDDING') {
      const moves: BatakMove[] = [{ type: 'BID', player: p, amount: 0 }];
      const minBid = Math.max(5, state.highestBid + 1);
      for (let b = minBid; b <= 13; b++) moves.push({ type: 'BID', player: p, amount: b });
      return moves;
    }
    if (state.phase === 'CHOOSE_TRUMP') {
      return (['S', 'H', 'D', 'C'] as Suit[]).map((suit) => ({ type: 'CHOOSE_TRUMP', player: p, suit }));
    }
    if (state.phase === 'PLAYING') {
      return getLegalBatakCards(state, p).map((c) => ({ type: 'PLAY_CARD', player: p, cardId: c.id }));
    }
    return [];
  },

  apply(state: BatakState, move: BatakMove): { state: BatakState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    if (move.player !== state.currentPlayer) return invalid('Sıra bu oyuncuda değil.');

    const next = cloneState(state);
    const events: GameEvent[] = [];

    if (move.type === 'BID') {
      if (next.phase !== 'BIDDING') return invalid('İhale aşamasında değil.');
      if (move.amount === 0) {
        next.passed[move.player] = true;
      } else {
        if (move.amount < 5 || move.amount > 13 || move.amount <= next.highestBid) {
          return invalid('Teklif en az 5 ve önceki tekliften yüksek olmalı.');
        }
        next.highestBid = move.amount;
        next.highestBidder = move.player;
      }

      const activeCount = next.passed.filter((x) => !x).length;
      if (activeCount === 1 && next.highestBidder !== null) {
        next.phase = 'CHOOSE_TRUMP';
        next.currentPlayer = next.highestBidder;
        next.lastInfo = `İhale ${next.highestBid} ile alındı — Koz seçiliyor.`;
      } else if (activeCount === 0 || (activeCount === 1 && next.highestBidder === null && next.passed.filter(Boolean).length === 3)) {
        // 3 pas geldiyse dağıtıcı 4 ile alır (Spec Section 12)
        next.highestBid = 4;
        next.highestBidder = next.dealer;
        next.phase = 'CHOOSE_TRUMP';
        next.currentPlayer = next.dealer;
        next.lastInfo = 'Herkes pas geçti — Dağıtıcı 4 ile ihaleyi aldı.';
      } else {
        let nxt = (move.player + 1) % 4;
        while (next.passed[nxt]) nxt = (nxt + 1) % 4;
        next.currentPlayer = nxt;
      }
      events.push({ type: 'MOVE' });
      return { state: next, events };
    }

    if (move.type === 'CHOOSE_TRUMP') {
      if (next.phase !== 'CHOOSE_TRUMP') return invalid('Koz seçme aşamasında değil.');
      next.trump = move.suit;
      next.phase = 'PLAYING';
      next.currentPlayer = move.player;
      const suitName: Record<Suit, string> = { S: 'Maça ♠', H: 'Kupa ♥', D: 'Karo ♦', C: 'Sinek ♣' };
      next.lastInfo = `Koz: ${suitName[move.suit]} · İhale: ${next.highestBid}`;
      events.push({ type: 'MOVE' });
      return { state: next, events };
    }

    if (move.type === 'PLAY_CARD') {
      if (next.phase !== 'PLAYING') return invalid('Oyun aşamasında değil.');
      const legal = getLegalBatakCards(next, move.player);
      if (!legal.some((c) => c.id === move.cardId)) {
        return invalid('Batak kuralına aykırı kart (tür takip / yükseltme / koz kırma).');
      }
      const hand = next.hands[move.player];
      const idx = hand.findIndex((c) => c.id === move.cardId);
      const card = hand.splice(idx, 1)[0];
      card.faceUp = true;
      if (card.suit === next.trump) next.trumpBroken = true;
      next.trick.push({ player: move.player, card });
      events.push({ type: 'MOVE', cardIds: [card.id], to: 'table' });

      if (next.trick.length === 4) {
        // Resolve trick winner
        const leadSuit = next.trick[0].card.suit;
        const trumps = next.trick.filter((t) => t.card.suit === next.trump);
        const candidates = trumps.length > 0 ? trumps : next.trick.filter((t) => t.card.suit === leadSuit);
        candidates.sort((a, b) => batakRankPower(b.card.rank) - batakRankPower(a.card.rank));
        const winner = candidates[0].player;
        next.tricksWon[winner]++;
        next.trick = [];
        next.currentPlayer = winner;
        next.lastInfo = winner === 0 ? 'Eli sen aldın!' : `Eli Oyuncu ${winner + 1} aldı.`;

        // Check hand end (13 tricks played)
        if (next.hands.every((h) => h.length === 0)) {
          const bidder = next.highestBidder!;
          for (let p = 0; p < 4; p++) {
            if (p === bidder) {
              next.scores[p] +=
                next.tricksWon[p] >= next.highestBid
                  ? next.tricksWon[p] * 10
                  : -(next.highestBid * 10);
            } else {
              next.scores[p] += next.tricksWon[p] * 10;
            }
          }
          next.phase = 'HAND_OVER';
          events.push({ type: 'WIN' });
        }
      } else {
        next.currentPlayer = (move.player + 1) % 4;
      }
    }

    return { state: next, events };
  },

  isOver(state: BatakState) {
    const over = state.phase === 'HAND_OVER';
    const maxScore = Math.max(...state.scores);
    return { over, won: over && state.scores[0] === maxScore };
  },

  score(state: BatakState) {
    return [...state.scores];
  },
};
