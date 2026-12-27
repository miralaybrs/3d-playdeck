import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, Rank } from '../../engine/types';

export interface Meld {
  id: string;
  kind: 'SET' | 'RUN';
  cards: Card[];
  owner: number;
}

export interface ElliBirState {
  seed: number;
  stock: Card[];
  discard: Card[];
  hands: Card[][]; // 4 players (starter 15, others 14)
  tableMelds: Meld[];
  opened: boolean[];
  currentPlayer: number;
  turnPhase: 'DRAW' | 'ACTION'; // Starter begins in ACTION (discards 1 without drawing)
  drewFromDiscardId: string | null;
  usedDiscardCard: boolean;
  penalties: [number, number, number, number];
  winner: number | null;
  lastInfo: string;
}

export type ElliBirMove =
  | { type: 'DRAW_STOCK'; player: number }
  | { type: 'DRAW_DISCARD'; player: number }
  | { type: 'OPEN_MELDS'; player: number; groups: string[][] }
  | { type: 'DISCARD'; player: number; cardId: string };

function cloneState(s: ElliBirState): ElliBirState {
  return {
    ...s,
    stock: s.stock.map((c) => ({ ...c })),
    discard: s.discard.map((c) => ({ ...c })),
    hands: s.hands.map((h) => h.map((c) => ({ ...c }))),
    tableMelds: s.tableMelds.map((m) => ({ ...m, cards: m.cards.map((c) => ({ ...c })) })),
    opened: [...s.opened],
    penalties: [...s.penalties] as [number, number, number, number],
  };
}

export function cardPointValue51(rank: Rank, asLowAce = false): number {
  if (rank === 1) return asLowAce ? 1 : 11;
  if (rank >= 11) return 10;
  return rank;
}

/**
 * Validates a single meld (SET of 3-4 same rank diff suits, or RUN of 3+ same suit A-2-3 / Q-K-A; no K-A-2)
 * and returns its exact point value (or null if invalid).
 */
export function evaluateMeld51(cards: readonly Card[]): { kind: 'SET' | 'RUN'; points: number } | null {
  if (cards.length < 3) return null;
  const normals = cards.filter((c) => !c.joker);
  const jokers = cards.length - normals.length;
  if (normals.length === 0) return null;

  // 1. Check SET (3 or 4 cards, same rank, distinct suits)
  if (cards.length <= 4) {
    const rank = normals[0].rank;
    const suits = new Set(normals.map((c) => c.suit));
    if (normals.every((c) => c.rank === rank) && suits.size === normals.length) {
      const pt = cardPointValue51(rank, false) * cards.length;
      return { kind: 'SET', points: pt };
    }
  }

  // 2. Check RUN (3+ cards, same suit, consecutive ranks; A can be low A-2-3 or high Q-K-A, NOT K-A-2)
  const suit = normals[0].suit;
  if (normals.every((c) => c.suit === suit)) {
    for (const aceHigh of [false, true]) {
      const vals = normals.map((c) => (c.rank === 1 && aceHigh ? 14 : c.rank)).sort((a, b) => a - b);
      // No duplicates allowed in a run
      let hasDup = false;
      for (let i = 1; i < vals.length; i++) {
        if (vals[i] === vals[i - 1]) hasDup = true;
      }
      if (hasDup) continue;

      const minV = vals[0];
      const maxV = vals[vals.length - 1];
      const span = maxV - minV + 1;
      const neededGaps = span - vals.length;
      if (neededGaps <= jokers) {
        const extraJokers = jokers - neededGaps;
        // Extend start/end within [1..14]
        const start = Math.max(aceHigh ? 2 : 1, minV - extraJokers);
        const end = start + cards.length - 1;
        if (end <= (aceHigh ? 14 : 13)) {
          let pts = 0;
          for (let v = start; v <= end; v++) {
            const r = (v === 14 ? 1 : v) as Rank;
            pts += cardPointValue51(r, !aceHigh);
          }
          return { kind: 'RUN', points: pts };
        }
      }
    }
  }

  return null;
}

/**
 * Finds automatic valid melds in a hand (greedy) for quick one-tap opening & bot AI.
 */
export function findBestMeldsInHand(hand: readonly Card[]): { groups: Card[][]; totalPoints: number } {
  const used = new Set<string>();
  const groups: Card[][] = [];
  let totalPoints = 0;

  // Group by rank for sets
  const byRank = new Map<Rank, Card[]>();
  for (const c of hand) {
    if (c.joker) continue;
    const arr = byRank.get(c.rank) ?? [];
    if (!arr.some((x) => x.suit === c.suit)) arr.push(c);
    byRank.set(c.rank, arr);
  }
  for (const [, arr] of Array.from(byRank.entries()).sort((a, b) => cardPointValue51(b[0]) - cardPointValue51(a[0]))) {
    if (arr.length >= 3) {
      const ev = evaluateMeld51(arr);
      if (ev) {
        groups.push(arr);
        totalPoints += ev.points;
        arr.forEach((c) => used.add(c.id));
      }
    }
  }

  // Group remaining by suit for runs
  for (const suit of ['S', 'H', 'D', 'C'] as const) {
    const suitCards = hand
      .filter((c) => !c.joker && c.suit === suit && !used.has(c.id))
      .sort((a, b) => a.rank - b.rank);
    let run: Card[] = [];
    for (const c of suitCards) {
      if (run.length === 0) {
        run.push(c);
      } else if (c.rank === run[run.length - 1].rank + 1) {
        run.push(c);
      } else if (c.rank !== run[run.length - 1].rank) {
        if (run.length >= 3) {
          const ev = evaluateMeld51(run);
          if (ev) {
            groups.push([...run]);
            totalPoints += ev.points;
            run.forEach((x) => used.add(x.id));
          }
        }
        run = [c];
      }
    }
    if (run.length >= 3) {
      const ev = evaluateMeld51(run);
      if (ev) {
        groups.push([...run]);
        totalPoints += ev.points;
        run.forEach((x) => used.add(x.id));
      }
    }
  }

  return { groups, totalPoints };
}

export function runElliBirBotTurn(state: ElliBirState, player: number): ElliBirState {
  let s = state;
  if (s.turnPhase === 'DRAW') {
    s = elliBirGame.apply(s, { type: 'DRAW_STOCK', player }).state;
  }
  const found = findBestMeldsInHand(s.hands[player]);
  if ((!s.opened[player] && found.totalPoints >= 51) || (s.opened[player] && found.groups.length > 0)) {
    const groupIds = found.groups.map((g) => g.map((c) => c.id));
    // Ensure at least 1 card remains to discard
    const totalUsed = groupIds.reduce((acc, g) => acc + g.length, 0);
    if (totalUsed < s.hands[player].length) {
      s = elliBirGame.apply(s, { type: 'OPEN_MELDS', player, groups: groupIds }).state;
    }
  }
  if (s.winner === null && s.hands[player].length > 0) {
    const sorted = [...s.hands[player]].sort((a, b) => (b.joker ? -1 : cardPointValue51(b.rank)) - (a.joker ? -1 : cardPointValue51(a.rank)));
    s = elliBirGame.apply(s, { type: 'DISCARD', player, cardId: sorted[0].id }).state;
  }
  return s;
}

export const elliBirGame: GameModule<ElliBirState, ElliBirMove> = {
  id: 'elli-bir',

  deal(seed: number): ElliBirState {
    const deck = shuffle(createDeck(2, true), seed); // 106 cards (2 decks + 2 jokers)
    const hands: Card[][] = [[], [], [], []];
    let cursor = 0;
    for (let p = 0; p < 4; p++) {
      const count = p === 0 ? 15 : 14;
      for (let i = 0; i < count; i++) {
        hands[p].push({ ...deck[cursor++], faceUp: p === 0 });
      }
      hands[p].sort((a, b) => a.suit.localeCompare(b.suit) || a.rank - b.rank);
    }
    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
    return {
      seed,
      stock,
      discard: [],
      hands,
      tableMelds: [],
      opened: [false, false, false, false],
      currentPlayer: 0,
      turnPhase: 'ACTION', // Starter has 15 cards, discards 1 on first turn
      drewFromDiscardId: null,
      usedDiscardCard: false,
      penalties: [0, 0, 0, 0],
      winner: null,
      lastInfo: 'İlk tur: 15 kartın var, 1 kart at veya 51+ per aç!',
    };
  },

  legalMoves(state: ElliBirState): ElliBirMove[] {
    if (state.winner !== null) return [];
    const p = state.currentPlayer;
    if (state.turnPhase === 'DRAW') {
      const moves: ElliBirMove[] = [{ type: 'DRAW_STOCK', player: p }];
      if (state.discard.length > 0) moves.push({ type: 'DRAW_DISCARD', player: p });
      return moves;
    }
    return state.hands[p].map((c) => ({ type: 'DISCARD', player: p, cardId: c.id }));
  },

  apply(state: ElliBirState, move: ElliBirMove): { state: ElliBirState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    if (state.winner !== null) return invalid('El bitti.');
    if (move.player !== state.currentPlayer) return invalid('Sıra bu oyuncuda değil.');

    const next = cloneState(state);
    const events: GameEvent[] = [];

    if (move.type === 'DRAW_STOCK') {
      if (next.turnPhase !== 'DRAW') return invalid('Önce kart atmalısın.');
      if (next.stock.length === 0 && next.discard.length > 1) {
        const top = next.discard.pop()!;
        next.stock = shuffle(next.discard, next.seed + next.tableMelds.length + 7).map((c) => ({
          ...c,
          faceUp: false,
        }));
        next.discard = [top];
      }
      if (next.stock.length === 0) return invalid('Deste bitti.');
      const card = next.stock.pop()!;
      card.faceUp = move.player === 0;
      next.hands[move.player].push(card);
      next.turnPhase = 'ACTION';
      next.drewFromDiscardId = null;
      next.usedDiscardCard = false;
      next.lastInfo = 'Desteden kart çektin — per aç veya 1 kart at.';
      events.push({ type: 'MOVE', cardIds: [card.id] });
      return { state: next, events };
    }

    if (move.type === 'DRAW_DISCARD') {
      if (next.turnPhase !== 'DRAW' || next.discard.length === 0) return invalid('Atık boş.');
      const card = next.discard.pop()!;
      card.faceUp = move.player === 0;
      next.hands[move.player].push(card);
      next.turnPhase = 'ACTION';
      next.drewFromDiscardId = card.id;
      next.usedDiscardCard = false;
      next.lastInfo = 'Atıktan aldın — bu turda per açmada kullanmalısın.';
      events.push({ type: 'MOVE', cardIds: [card.id] });
      return { state: next, events };
    }

    if (move.type === 'OPEN_MELDS') {
      if (next.turnPhase !== 'ACTION') return invalid('Önce kart çekmelisin.');
      const hand = next.hands[move.player];
      let sumPoints = 0;
      const newMelds: Meld[] = [];
      const usedIds = new Set<string>();

      for (const ids of move.groups) {
        const cards: Card[] = [];
        for (const id of ids) {
          if (usedIds.has(id)) return invalid('Aynı kart iki kez kullanılamaz.');
          const found = hand.find((c) => c.id === id);
          if (!found) return invalid('Kart elde yok.');
          cards.push({ ...found, faceUp: true });
          usedIds.add(id);
        }
        const ev = evaluateMeld51(cards);
        if (!ev) return invalid('Geçersiz per (en az 3 kart, aynı değer veya sıralı aynı tür).');
        sumPoints += ev.points;
        newMelds.push({
          id: `meld_${next.tableMelds.length + newMelds.length}`,
          kind: ev.kind,
          cards,
          owner: move.player,
        });
      }

      if (!next.opened[move.player] && sumPoints < 51) {
        return invalid(`İlk açış en az 51 puan olmalı (şu an ${sumPoints}).`);
      }

      next.hands[move.player] = hand.filter((c) => !usedIds.has(c.id));
      next.tableMelds.push(...newMelds);
      next.opened[move.player] = true;
      if (next.drewFromDiscardId && usedIds.has(next.drewFromDiscardId)) {
        next.usedDiscardCard = true;
      }
      next.lastInfo = `${sumPoints} puanlık per açıldı!`;
      events.push({ type: 'SCORE', deltaScore: sumPoints });
      return { state: next, events };
    }

    if (move.type === 'DISCARD') {
      if (next.turnPhase !== 'ACTION') return invalid('Önce kart çekmelisin.');
      if (next.drewFromDiscardId && !next.usedDiscardCard) {
        return invalid('Atıktan aldığın kartı per açmada kullanmadan turu bitiremezsin.');
      }
      const hand = next.hands[move.player];
      const idx = hand.findIndex((c) => c.id === move.cardId);
      if (idx === -1) return invalid('Kart elde yok.');
      const card = hand.splice(idx, 1)[0];
      card.faceUp = true;
      next.discard.push(card);
      events.push({ type: 'MOVE', cardIds: [card.id], to: 'discard' });

      if (hand.length === 0) {
        next.winner = move.player;
        const mult = card.joker ? 2 : 1;
        for (let p = 0; p < 4; p++) {
          if (p === move.player) continue;
          if (!next.opened[p]) {
            next.penalties[p] += 100 * mult;
          } else {
            const sum = next.hands[p].reduce(
              (acc, c) => acc + (c.joker ? 25 : cardPointValue51(c.rank, false)),
              0
            );
            next.penalties[p] += sum * mult;
          }
        }
        next.lastInfo = move.player === 0 ? 'Tebrikler, 51 elini bitirdin!' : `Oyuncu ${move.player + 1} bitirdi!`;
        events.push({ type: 'WIN' });
      } else {
        next.currentPlayer = (move.player + 1) % 4;
        next.turnPhase = 'DRAW';
        next.drewFromDiscardId = null;
        next.usedDiscardCard = false;
      }
    }

    return { state: next, events };
  },

  isOver(state: ElliBirState) {
    return { over: state.winner !== null, won: state.winner === 0 };
  },

  score(state: ElliBirState) {
    return [...state.penalties];
  },
};
