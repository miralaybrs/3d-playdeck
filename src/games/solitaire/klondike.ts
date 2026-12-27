import { createDeck, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, isOppositeColor } from '../../engine/types';

export interface KlondikeOptions {
  drawCount?: 1 | 3;
}

export interface KlondikeState {
  seed: number;
  drawCount: 1 | 3;
  stock: Card[];
  waste: Card[];
  tableau: Card[][]; // 7 columns
  foundation: Card[][]; // 4 piles
  score: number;
  moves: number;
}

export type KlondikeMove =
  | { type: 'DRAW' }
  | { type: 'WASTE_TO_TABLEAU'; toCol: number }
  | { type: 'WASTE_TO_FOUNDATION'; toFoundation: number }
  | { type: 'TABLEAU_TO_TABLEAU'; fromCol: number; cardIndex: number; toCol: number }
  | { type: 'TABLEAU_TO_FOUNDATION'; fromCol: number; toFoundation: number }
  | { type: 'FOUNDATION_TO_TABLEAU'; fromFoundation: number; toCol: number };

function cloneCards(cards: readonly Card[]): Card[] {
  return cards.map((c) => ({ ...c }));
}

function cloneState(state: KlondikeState): KlondikeState {
  return {
    seed: state.seed,
    drawCount: state.drawCount,
    stock: cloneCards(state.stock),
    waste: cloneCards(state.waste),
    tableau: state.tableau.map(cloneCards),
    foundation: state.foundation.map(cloneCards),
    score: state.score,
    moves: state.moves,
  };
}

export function canPlaceOnTableau(movingBottom: Card, targetCol: readonly Card[]): boolean {
  if (targetCol.length === 0) {
    return movingBottom.rank === 13; // Boş sütuna yalnız K
  }
  const top = targetCol[targetCol.length - 1];
  if (!top.faceUp) return false;
  return isOppositeColor(movingBottom.suit, top.suit) && movingBottom.rank === top.rank - 1;
}

export function canPlaceOnFoundation(card: Card, targetPile: readonly Card[]): boolean {
  if (targetPile.length === 0) {
    return card.rank === 1; // A'dan başlar
  }
  const top = targetPile[targetPile.length - 1];
  return card.suit === top.suit && card.rank === top.rank + 1;
}

function isValidTableauRun(cards: readonly Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 0; i < cards.length; i++) {
    if (!cards[i].faceUp) return false;
    if (i > 0) {
      const prev = cards[i - 1];
      const curr = cards[i];
      if (!isOppositeColor(prev.suit, curr.suit) || curr.rank !== prev.rank - 1) {
        return false;
      }
    }
  }
  return true;
}

export function canAutoCompleteKlondike(state: KlondikeState): boolean {
  if (state.stock.length > 0 || state.waste.length > 0) return false;
  for (const col of state.tableau) {
    for (const card of col) {
      if (!card.faceUp) return false;
    }
  }
  const totalInFoundation = state.foundation.reduce((sum, p) => sum + p.length, 0);
  return totalInFoundation < 52;
}

/**
 * Returns the next single foundation move for smooth auto-complete animation.
 */
export function getNextAutoCompleteMove(state: KlondikeState): KlondikeMove | null {
  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    if (pile.length === 0) continue;
    const top = pile[pile.length - 1];
    for (let f = 0; f < 4; f++) {
      if (canPlaceOnFoundation(top, state.foundation[f])) {
        return { type: 'TABLEAU_TO_FOUNDATION', fromCol: col, toFoundation: f };
      }
    }
  }
  return null;
}

/**
 * Smart Tap: finds the highest-priority legal destination for a clicked card.
 * Priority per spec: foundation -> non-empty tableau -> empty tableau.
 */
export function findSmartTapMove(state: KlondikeState, cardId: string): KlondikeMove | null {
  // Check waste top
  if (state.waste.length > 0 && state.waste[state.waste.length - 1].id === cardId) {
    const card = state.waste[state.waste.length - 1];
    for (let f = 0; f < 4; f++) {
      if (canPlaceOnFoundation(card, state.foundation[f])) {
        return { type: 'WASTE_TO_FOUNDATION', toFoundation: f };
      }
    }
    for (let c = 0; c < 7; c++) {
      if (state.tableau[c].length > 0 && canPlaceOnTableau(card, state.tableau[c])) {
        return { type: 'WASTE_TO_TABLEAU', toCol: c };
      }
    }
    for (let c = 0; c < 7; c++) {
      if (state.tableau[c].length === 0 && canPlaceOnTableau(card, state.tableau[c])) {
        return { type: 'WASTE_TO_TABLEAU', toCol: c };
      }
    }
    return null;
  }

  // Check tableau cards
  for (let fromCol = 0; fromCol < 7; fromCol++) {
    const pile = state.tableau[fromCol];
    const idx = pile.findIndex((c) => c.id === cardId);
    if (idx === -1) continue;
    const card = pile[idx];
    if (!card.faceUp) return null;

    const isTop = idx === pile.length - 1;
    // 1. Foundation (only single top card)
    if (isTop) {
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(card, state.foundation[f])) {
          return { type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f };
        }
      }
    }
    // 2. Non-empty tableau
    const movingRun = pile.slice(idx);
    if (!isValidTableauRun(movingRun)) return null;

    for (let toCol = 0; toCol < 7; toCol++) {
      if (toCol === fromCol) continue;
      if (state.tableau[toCol].length > 0 && canPlaceOnTableau(card, state.tableau[toCol])) {
        return { type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol };
      }
    }
    // 3. Empty tableau
    for (let toCol = 0; toCol < 7; toCol++) {
      if (toCol === fromCol) continue;
      if (state.tableau[toCol].length === 0 && canPlaceOnTableau(card, state.tableau[toCol])) {
        return { type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol };
      }
    }
    return null;
  }

  // Check foundation top -> tableau
  for (let f = 0; f < 4; f++) {
    const pile = state.foundation[f];
    if (pile.length > 0 && pile[pile.length - 1].id === cardId) {
      const card = pile[pile.length - 1];
      for (let c = 0; c < 7; c++) {
        if (state.tableau[c].length > 0 && canPlaceOnTableau(card, state.tableau[c])) {
          return { type: 'FOUNDATION_TO_TABLEAU', fromFoundation: f, toCol: c };
        }
      }
      for (let c = 0; c < 7; c++) {
        if (state.tableau[c].length === 0 && canPlaceOnTableau(card, state.tableau[c])) {
          return { type: 'FOUNDATION_TO_TABLEAU', fromFoundation: f, toCol: c };
        }
      }
    }
  }

  return null;
}

/**
 * Useful hint prioritizing progression (foundation, uncovering face-down cards, waste->tableau, draw).
 */
export function getKlondikeHint(state: KlondikeState): KlondikeMove | null {
  const moves = klondikeGame.legalMoves(state);
  // 1. Any move to foundation
  const toFound = moves.find(
    (m) => m.type === 'TABLEAU_TO_FOUNDATION' || m.type === 'WASTE_TO_FOUNDATION'
  );
  if (toFound) return toFound;

  // 2. Tableau move that reveals a face-down card or frees an empty column for a King
  const revealMove = moves.find((m) => {
    if (m.type !== 'TABLEAU_TO_TABLEAU') return false;
    const col = state.tableau[m.fromCol];
    if (m.cardIndex > 0 && !col[m.cardIndex - 1].faceUp) return true;
    // Moving a non-King base stack to a non-empty column frees a column
    if (m.cardIndex === 0 && col[0].rank !== 13 && state.tableau[m.toCol].length > 0) return true;
    return false;
  });
  if (revealMove) return revealMove;

  // 3. Waste to tableau
  const wasteToTab = moves.find((m) => m.type === 'WASTE_TO_TABLEAU');
  if (wasteToTab) return wasteToTab;

  // 4. Draw from stock / recycle
  const draw = moves.find((m) => m.type === 'DRAW');
  if (draw) return draw;

  return null;
}

export const klondikeGame: GameModule<KlondikeState, KlondikeMove, KlondikeOptions> = {
  id: 'klondike',

  deal(seed: number, options?: KlondikeOptions): KlondikeState {
    const drawCount: 1 | 3 = options?.drawCount === 3 ? 3 : 1;
    const deck = shuffle(createDeck(1, false), seed);
    const tableau: Card[][] = [[], [], [], [], [], [], []];
    let cursor = 0;

    for (let col = 0; col < 7; col++) {
      for (let row = 0; row <= col; row++) {
        const card = { ...deck[cursor++], faceUp: row === col };
        tableau[col].push(card);
      }
    }

    const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));

    return {
      seed,
      drawCount,
      stock,
      waste: [],
      tableau,
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };
  },

  legalMoves(state: KlondikeState): KlondikeMove[] {
    const moves: KlondikeMove[] = [];

    // Stock draw or recycle
    if (state.stock.length > 0 || state.waste.length > 0) {
      moves.push({ type: 'DRAW' });
    }

    // Waste top moves
    if (state.waste.length > 0) {
      const topWaste = state.waste[state.waste.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(topWaste, state.foundation[f])) {
          moves.push({ type: 'WASTE_TO_FOUNDATION', toFoundation: f });
          break; // Equivalent empty foundation piles only need one representative
        }
      }
      for (let c = 0; c < 7; c++) {
        if (canPlaceOnTableau(topWaste, state.tableau[c])) {
          moves.push({ type: 'WASTE_TO_TABLEAU', toCol: c });
        }
      }
    }

    // Tableau moves
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const col = state.tableau[fromCol];
      if (col.length === 0) continue;

      const topCard = col[col.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(topCard, state.foundation[f])) {
          moves.push({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
          break;
        }
      }

      for (let idx = 0; idx < col.length; idx++) {
        if (!col[idx].faceUp) continue;
        const slice = col.slice(idx);
        if (!isValidTableauRun(slice)) continue;
        for (let toCol = 0; toCol < 7; toCol++) {
          if (toCol === fromCol) continue;
          if (canPlaceOnTableau(slice[0], state.tableau[toCol])) {
            moves.push({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
      }
    }

    // Foundation -> Tableau
    for (let f = 0; f < 4; f++) {
      const pile = state.foundation[f];
      if (pile.length === 0) continue;
      const top = pile[pile.length - 1];
      for (let c = 0; c < 7; c++) {
        if (canPlaceOnTableau(top, state.tableau[c])) {
          moves.push({ type: 'FOUNDATION_TO_TABLEAU', fromFoundation: f, toCol: c });
        }
      }
    }

    return moves;
  },

  apply(state: KlondikeState, move: KlondikeMove): { state: KlondikeState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });

    const next = cloneState(state);
    const events: GameEvent[] = [];

    const addScore = (delta: number) => {
      const prev = next.score;
      next.score = Math.max(0, next.score + delta);
      if (next.score !== prev) {
        events.push({ type: 'SCORE', deltaScore: next.score - prev });
      }
    };

    const maybeFlipTop = (colIdx: number) => {
      const col = next.tableau[colIdx];
      if (col.length > 0 && !col[col.length - 1].faceUp) {
        col[col.length - 1].faceUp = true;
        events.push({
          type: 'FLIP',
          cardIds: [col[col.length - 1].id],
          to: `tableau_${colIdx}`,
        });
        addScore(5);
      }
    };

    switch (move.type) {
      case 'DRAW': {
        if (next.stock.length > 0) {
          const count = Math.min(next.drawCount, next.stock.length);
          const drawnIds: string[] = [];
          for (let i = 0; i < count; i++) {
            const card = next.stock.pop()!;
            card.faceUp = true;
            next.waste.push(card);
            drawnIds.push(card.id);
          }
          next.moves++;
          events.push({ type: 'MOVE', cardIds: drawnIds, from: 'stock', to: 'waste' });
        } else if (next.waste.length > 0) {
          // Order preserved when recycled back to stock
          const recycledIds: string[] = [];
          while (next.waste.length > 0) {
            const card = next.waste.pop()!;
            card.faceUp = false;
            next.stock.push(card);
            recycledIds.push(card.id);
          }
          next.moves++;
          events.push({ type: 'RECYCLE', cardIds: recycledIds, from: 'waste', to: 'stock' });
        } else {
          return invalid('Deste ve atık boş.');
        }
        break;
      }

      case 'WASTE_TO_TABLEAU': {
        if (next.waste.length === 0) return invalid('Atık boş.');
        if (move.toCol < 0 || move.toCol > 6) return invalid('Geçersiz sütun.');
        const card = next.waste[next.waste.length - 1];
        if (!canPlaceOnTableau(card, next.tableau[move.toCol])) {
          return invalid('Bu kart hedef sütuna konulamaz.');
        }
        next.waste.pop();
        next.tableau[move.toCol].push(card);
        next.moves++;
        events.push({ type: 'MOVE', cardIds: [card.id], from: 'waste', to: `tableau_${move.toCol}` });
        addScore(5);
        break;
      }

      case 'WASTE_TO_FOUNDATION': {
        if (next.waste.length === 0) return invalid('Atık boş.');
        if (move.toFoundation < 0 || move.toFoundation > 3) return invalid('Geçersiz temel.');
        const card = next.waste[next.waste.length - 1];
        if (!canPlaceOnFoundation(card, next.foundation[move.toFoundation])) {
          return invalid('Bu kart temele konulamaz.');
        }
        next.waste.pop();
        next.foundation[move.toFoundation].push(card);
        next.moves++;
        events.push({
          type: 'MOVE',
          cardIds: [card.id],
          from: 'waste',
          to: `foundation_${move.toFoundation}`,
        });
        addScore(10);
        break;
      }

      case 'TABLEAU_TO_TABLEAU': {
        if (
          move.fromCol < 0 ||
          move.fromCol > 6 ||
          move.toCol < 0 ||
          move.toCol > 6 ||
          move.fromCol === move.toCol
        ) {
          return invalid('Geçersiz sütun seçimi.');
        }
        const fromPile = next.tableau[move.fromCol];
        if (move.cardIndex < 0 || move.cardIndex >= fromPile.length) {
          return invalid('Geçersiz kart indeksi.');
        }
        const moving = fromPile.slice(move.cardIndex);
        if (!isValidTableauRun(moving)) {
          return invalid('Seçilen dizi geçerli sıralı değil.');
        }
        if (!canPlaceOnTableau(moving[0], next.tableau[move.toCol])) {
          return invalid('Hedef sütun kuralına uymuyor.');
        }
        next.tableau[move.fromCol] = fromPile.slice(0, move.cardIndex);
        next.tableau[move.toCol].push(...moving);
        next.moves++;
        events.push({
          type: 'MOVE',
          cardIds: moving.map((c) => c.id),
          from: `tableau_${move.fromCol}`,
          to: `tableau_${move.toCol}`,
        });
        maybeFlipTop(move.fromCol);
        break;
      }

      case 'TABLEAU_TO_FOUNDATION': {
        if (move.fromCol < 0 || move.fromCol > 6 || move.toFoundation < 0 || move.toFoundation > 3) {
          return invalid('Geçersiz bölge.');
        }
        const fromPile = next.tableau[move.fromCol];
        if (fromPile.length === 0) return invalid('Kaynak sütun boş.');
        const card = fromPile[fromPile.length - 1];
        if (!card.faceUp || !canPlaceOnFoundation(card, next.foundation[move.toFoundation])) {
          return invalid('Kart temele konulamaz.');
        }
        fromPile.pop();
        next.foundation[move.toFoundation].push(card);
        next.moves++;
        events.push({
          type: 'MOVE',
          cardIds: [card.id],
          from: `tableau_${move.fromCol}`,
          to: `foundation_${move.toFoundation}`,
        });
        addScore(10);
        maybeFlipTop(move.fromCol);
        break;
      }

      case 'FOUNDATION_TO_TABLEAU': {
        if (move.fromFoundation < 0 || move.fromFoundation > 3 || move.toCol < 0 || move.toCol > 6) {
          return invalid('Geçersiz bölge.');
        }
        const fromPile = next.foundation[move.fromFoundation];
        if (fromPile.length === 0) return invalid('Temel boş.');
        const card = fromPile[fromPile.length - 1];
        if (!canPlaceOnTableau(card, next.tableau[move.toCol])) {
          return invalid('Kart hedef sütuna konulamaz.');
        }
        fromPile.pop();
        next.tableau[move.toCol].push(card);
        next.moves++;
        events.push({
          type: 'MOVE',
          cardIds: [card.id],
          from: `foundation_${move.fromFoundation}`,
          to: `tableau_${move.toCol}`,
        });
        addScore(-15);
        break;
      }
    }

    if (klondikeGame.isOver(next).won) {
      events.push({ type: 'WIN' });
    }

    return { state: next, events };
  },

  isOver(state: KlondikeState): { over: boolean; won?: boolean } {
    const totalFoundation = state.foundation.reduce((acc, pile) => acc + pile.length, 0);
    if (totalFoundation === 52) {
      return { over: true, won: true };
    }
    return { over: false, won: false };
  },

  score(state: KlondikeState): number[] {
    return [state.score];
  },
};
