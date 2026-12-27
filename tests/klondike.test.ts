import { describe, expect, it } from 'vitest';
import {
  canAutoCompleteKlondike,
  findSmartTapMove,
  klondikeGame,
  KlondikeState,
} from '../src/games/solitaire/klondike';
import { Card } from '../src/engine/types';

function makeCard(suit: Card['suit'], rank: Card['rank'], faceUp = true): Card {
  return { id: `t_${suit}_${rank}`, suit, rank, faceUp };
}

describe('Klondike Solitaire (Bölüm 1 & 16 Kabul Testleri)', () => {
  it('52 benzersiz kart dağıtır: sütunlarda 1..7 (toplam 28), destede 24', () => {
    const state = klondikeGame.deal(12345, { drawCount: 1 });
    expect(state.tableau.map((c) => c.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(state.stock.length).toBe(24);
    expect(state.waste.length).toBe(0);
    expect(state.foundation.every((f) => f.length === 0)).toBe(true);

    // Yalnız sütunların üst kartları açık
    for (const col of state.tableau) {
      col.forEach((c, idx) => {
        expect(c.faceUp).toBe(idx === col.length - 1);
      });
    }

    // Toplam 52 benzersiz kart
    const allIds = new Set([
      ...state.stock.map((c) => c.id),
      ...state.tableau.flat().map((c) => c.id),
    ]);
    expect(allIds.size).toBe(52);
  });

  it('aynı tohum (seed) ile birebir aynı dağıtımı üretir', () => {
    const a = klondikeGame.deal(777);
    const b = klondikeGame.deal(777);
    expect(a).toEqual(b);
  });

  it('boş sütuna K dışı kartı reddeder, K kabul eder (Özel Test)', () => {
    const base: KlondikeState = {
      seed: 1,
      drawCount: 1,
      stock: [],
      waste: [makeCard('H', 12, true)], // Kupa Q
      tableau: [[], [makeCard('S', 13, true)], [], [], [], [], []],
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };

    const resInvalid = klondikeGame.apply(base, { type: 'WASTE_TO_TABLEAU', toCol: 0 });
    expect(resInvalid.events[0].type).toBe('INVALID_MOVE');
    expect(resInvalid.state).toBe(base);

    const resKing = klondikeGame.apply(base, {
      type: 'TABLEAU_TO_TABLEAU',
      fromCol: 1,
      cardIndex: 0,
      toCol: 0,
    });
    expect(resKing.events[0].type).toBe('MOVE');
    expect(resKing.state.tableau[0].length).toBe(1);
    expect(resKing.state.tableau[0][0].rank).toBe(13);
  });

  it('puanlama kurallarını doğru uygular (atık->sütun +5, ->temel +10, açma +5, temel->sütun -15 alt sınır 0)', () => {
    const state: KlondikeState = {
      seed: 1,
      drawCount: 1,
      stock: [],
      waste: [makeCard('S', 1, true)],
      tableau: [
        [makeCard('D', 5, false), makeCard('H', 2, true)],
        [makeCard('C', 3, true)],
        [],
        [],
        [],
        [],
        [],
      ],
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };

    // Waste -> Foundation (+10)
    const s1 = klondikeGame.apply(state, { type: 'WASTE_TO_FOUNDATION', toFoundation: 0 }).state;
    expect(s1.score).toBe(10);

    // Tableau -> Tableau (H2 -> C3) flips D5 (+5)
    const s2 = klondikeGame.apply(s1, {
      type: 'TABLEAU_TO_TABLEAU',
      fromCol: 0,
      cardIndex: 1,
      toCol: 1,
    }).state;
    expect(s2.tableau[0][0].faceUp).toBe(true);
    expect(s2.score).toBe(15);

    // Foundation -> Tableau (-15 -> 0)
    const s3 = klondikeGame.apply(s2, {
      type: 'FOUNDATION_TO_TABLEAU',
      fromFoundation: 0,
      toCol: 1,
    }).state;
    expect(s3.score).toBe(0);
  });

  it('deste bitince atık sırası korunarak desteye döner', () => {
    const state: KlondikeState = {
      seed: 1,
      drawCount: 1,
      stock: [makeCard('S', 2, false), makeCard('H', 3, false)],
      waste: [],
      tableau: [[], [], [], [], [], [], []],
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };
    const d1 = klondikeGame.apply(state, { type: 'DRAW' }).state;
    expect(d1.waste[0].id).toBe('t_H_3');
    const d2 = klondikeGame.apply(d1, { type: 'DRAW' }).state;
    expect(d2.waste.map((c) => c.id)).toEqual(['t_H_3', 't_S_2']);
    const recycled = klondikeGame.apply(d2, { type: 'DRAW' }).state;
    expect(recycled.waste.length).toBe(0);
    expect(recycled.stock.map((c) => c.id)).toEqual(['t_S_2', 't_H_3']);
  });

  it('dokunma önceliği (temel -> dolu sütun -> boş sütun) ve otomatik tamamlama doğru çalışır', () => {
    const state: KlondikeState = {
      seed: 1,
      drawCount: 1,
      stock: [],
      waste: [],
      tableau: [[makeCard('H', 1, true)], [makeCard('S', 2, true)], [], [], [], [], []],
      foundation: [[], [], [], []],
      score: 0,
      moves: 0,
    };
    expect(canAutoCompleteKlondike(state)).toBe(true);
    const tap = findSmartTapMove(state, 't_H_1');
    expect(tap).toEqual({ type: 'TABLEAU_TO_FOUNDATION', fromCol: 0, toFoundation: 0 });
  });
});
