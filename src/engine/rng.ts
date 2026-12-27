import { Card, RANKS, SUITS } from './types';

/**
 * Deterministic Mulberry32 PRNG for reproducible deals (seed sharing & acceptance tests).
 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded Fisher-Yates shuffle returning a new array.
 */
export function shuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rand = createRng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Creates a standard 52-card deck (or multiple decks for Spider / 40 Thieves / 51).
 */
export function createDeck(deckCount = 1, includeJokers = false): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < deckCount; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          id: `d${d}_${suit}_${rank}`,
          suit,
          rank,
          faceUp: false,
        });
      }
    }
  }
  if (includeJokers) {
    cards.push(
      { id: 'joker_0', suit: 'H', rank: 1, faceUp: false, joker: true },
      { id: 'joker_1', suit: 'S', rank: 1, faceUp: false, joker: true }
    );
  }
  return cards;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 999_999) + 1;
}
