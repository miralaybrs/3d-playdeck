import { describe, expect, it } from 'vitest';
import { spiderGame } from '../src/games/solitaire/spider';
import { freeCellGame, maxFreeCellSupermove } from '../src/games/solitaire/freecell';
import { isTriPeaksAdjacent, triPeaksGame } from '../src/games/solitaire/tripeaks';
import { pyramidGame } from '../src/games/solitaire/pyramid';
import { yukonGame } from '../src/games/solitaire/yukon';
import { canPlayGolfCard, golfGame } from '../src/games/solitaire/golf';
import { fortyThievesGame } from '../src/games/solitaire/fortyThieves';
import { scorpionGame } from '../src/games/solitaire/scorpion';
import { canfieldGame, canPlaceCanfieldFoundation } from '../src/games/solitaire/canfield';
import { pistiGame } from '../src/games/table/pisti';
import { batakGame, getLegalBatakCards } from '../src/games/table/batak';
import { elliBirGame } from '../src/games/table/elliBir';
import { saatFaliGame } from '../src/games/fortune/saatFali';
import { ucKartFaliGame } from '../src/games/fortune/ucKartFali';
import { Card } from '../src/engine/types';

function c(suit: Card['suit'], rank: Card['rank'], faceUp = true, id?: string): Card {
  return { id: id ?? `t_${suit}_${rank}`, suit, rank, faceUp };
}

describe('Bölüm 16 — 15 Oyunun Kabul Testleri', () => {
  it('2. Spider: 104 kart dağıtır, aynı tohum deterministik, boş sütun varken dağıtım reddedilir', () => {
    const s1 = spiderGame.deal(42, { suits: 1 });
    const s2 = spiderGame.deal(42, { suits: 1 });
    expect(s1).toEqual(s2);
    expect(s1.stock.length + s1.tableau.flat().length).toBe(104);

    // Boş sütun varken DEAL_ROW reddedilir
    const withEmpty = { ...s1, tableau: s1.tableau.map((col, i) => (i === 0 ? [] : col)) };
    const res = spiderGame.apply(withEmpty, { type: 'DEAL_ROW' });
    expect(res.events[0].type).toBe('INVALID_MOVE');
  });

  it('3. FreeCell: 2 boş hücre ve 1 boş sütunla en fazla 6 kart taşınır', () => {
    const s = freeCellGame.deal(100);
    expect(s.tableau.flat().length).toBe(52);
    const custom = {
      ...s,
      cells: [null, null, c('S', 2), c('H', 3)],
      tableau: [[], ...s.tableau.slice(1)],
    };
    // (2 empty cells + 1) * 2^1 = 6
    expect(maxFreeCellSupermove(custom, false)).toBe(6);
    // Hedef boş sütunsa 1 azaltılır: (2+1) * 2^0 = 3
    expect(maxFreeCellSupermove(custom, true)).toBe(3);
  });

  it('4. TriPeaks & 7. Golf: K-A komşuluk kuralı', () => {
    expect(isTriPeaksAdjacent(13, 1)).toBe(true);
    expect(isTriPeaksAdjacent(1, 13)).toBe(true);
    expect(canPlayGolfCard(1, 13, false)).toBe(false);
    expect(canPlayGolfCard(1, 13, true)).toBe(true);

    const tp = triPeaksGame.deal(55);
    expect(tp.rows.flat().length + tp.stock.length + tp.waste.length).toBe(52);
    const gf = golfGame.deal(55);
    expect(gf.tableau.flat().length + gf.stock.length + gf.waste.length).toBe(52);
  });

  it('5. Pyramid: örtülü kart eşleşmez', () => {
    const p = pyramidGame.deal(99);
    // (0,0) zirve kartı örtülüdür
    const res = pyramidGame.apply(p, {
      type: 'REMOVE_PAIR',
      a: { zone: 'pyramid', row: 0, col: 0 },
      b: { zone: 'pyramid', row: 6, col: 0 },
    });
    expect(res.events[0].type).toBe('INVALID_MOVE');
  });

  it('6. Yukon & 9. Scorpion: sırasız yığın taşınır, hedef kuralı korunur', () => {
    const y = yukonGame.deal(10);
    expect(y.tableau.flat().length).toBe(52);
    const customY = {
      ...y,
      tableau: [
        [c('S', 7, true), c('S', 2, true)], // Sırasız açık yığın!
        [c('H', 8, true)],
        [], [], [], [], [],
      ],
    };
    const yRes = yukonGame.apply(customY, { type: 'TABLEAU_TO_TABLEAU', fromCol: 0, cardIndex: 0, toCol: 1 });
    expect(yRes.events[0].type).toBe('MOVE');
    expect(yRes.state.tableau[1].length).toBe(3);

    const sc = scorpionGame.deal(10);
    expect(sc.tableau.flat().length + sc.reserve.length).toBe(52);
    const customSc = {
      ...sc,
      tableau: [
        [c('H', 5, true), c('C', 9, true)], // Sırasız açık yığın!
        [c('H', 6, true)],
        [], [], [], [], [],
      ],
    };
    const scRes = scorpionGame.apply(customSc, { type: 'MOVE_STACK', fromCol: 0, cardIndex: 0, toCol: 1 });
    expect(scRes.events[0].type).toBe('MOVE');
    expect(scRes.state.tableau[1].length).toBe(3);
  });

  it('8. Forty Thieves: 104 kart dağıtır ve atık desteye dönmez', () => {
    const f = fortyThievesGame.deal(33);
    expect(f.tableau.flat().length + f.stock.length).toBe(104);
    const emptyStock = { ...f, stock: [], waste: [c('H', 5, true)] };
    const res = fortyThievesGame.apply(emptyStock, { type: 'DRAW' });
    expect(res.events[0].type).toBe('INVALID_MOVE');
  });

  it('10. Canfield: K->A dönüşü temelde çalışır', () => {
    const cf = canfieldGame.deal(7);
    expect(cf.reserve.length + cf.stock.length + cf.tableau.flat().length + cf.foundation.flat().length).toBe(52);
    expect(canPlaceCanfieldFoundation(c('H', 1, true), [c('H', 13, true)], 5)).toBe(true);
  });

  it('11. Pişti: J üstüne J 20 puan, son kartta pişti yok', () => {
    const base = pistiGame.deal(11);
    const jjState = {
      ...base,
      currentPlayer: 0,
      stock: [c('C', 5, false)], // son kart değil
      table: [c('S', 11, true)],
      hands: [[c('H', 11, true)], [c('D', 4, false)]],
      pistiBonus: [0, 0] as [number, number],
    };
    const res = pistiGame.apply(jjState, { type: 'PLAY_CARD', player: 0, cardId: 't_H_11' });
    expect(res.state.pistiBonus[0]).toBe(20);

    // Destenin son kartıyla pişti yok
    const lastCardState = {
      ...jjState,
      stock: [],
      hands: [[c('H', 11, true)], []],
    };
    const resLast = pistiGame.apply(lastCardState, { type: 'PLAY_CARD', player: 0, cardId: 't_H_11' });
    expect(resLast.state.pistiBonus[0]).toBe(0);
  });

  it('12. Batak: zorunlu yükseltme ve koz kırma kuralları', () => {
    const b = batakGame.deal(12);
    const playing = {
      ...b,
      phase: 'PLAYING' as const,
      trump: 'S' as const,
      trumpBroken: false,
      currentPlayer: 0,
      trick: [],
      hands: [[c('S', 1, true), c('H', 5, true)], [], [], []],
    };
    // Koz kırılmamışken elde başka tür varsa kozla başlanamaz
    const leadLegal = getLegalBatakCards(playing, 0);
    expect(leadLegal.map((x) => x.id)).toEqual(['t_H_5']);

    // Zorunlu yükseltme: masada H7 varsa ve elde H10 ile H3 varsa sadece H10 yasal
    const raiseState = {
      ...playing,
      trick: [{ player: 3, card: c('H', 7, true) }],
      hands: [[c('H', 10, true), c('H', 3, true)], [], [], []],
    };
    const raiseLegal = getLegalBatakCards(raiseState, 0);
    expect(raiseLegal.map((x) => x.id)).toEqual(['t_H_10']);
  });

  it('13. 51: 50 puanla açış reddedilir, 51 puan kabul edilir', () => {
    const s = elliBirGame.deal(51);
    expect(s.stock.length + s.hands.flat().length).toBe(106);

    // 50 puan: K(10)+K(10)+K(10)=30 + 6+7+7(no) -> 10+10+10=30 + 6+7+7? Let's make exact 50: [Q,Q,Q]=30 + [6,7,7]? No: [10,10,10]=30 + [5,7,8]? No: [5,6,7]=18 -> 30+18=48, or [J,Q,K]=30 + [6,7,7]? Exact 50: [K,K,K]=30 + [6,6,6? 18] + ... Wait: [9,9,9]=27 + [7,8,8?], exact 50: [10,10,10]=30 + [4,5,6? 15], exact 50: [8,8,8,8]=32 + [5,6,7]=18 => 32+18 = 50!
    // Exact 51: [8,8,8,8]=32 + [6,7,6? no] -> [9,9,9]=27 + [8,8,8]=24 => 51!
    const h50: Card[] = [
      c('S', 8, true, 'a1'), c('H', 8, true, 'a2'), c('D', 8, true, 'a3'), c('C', 8, true, 'a4'), // 32
      c('S', 5, true, 'b1'), c('S', 6, true, 'b2'), c('S', 7, true, 'b3'), // 18 -> total 50
      c('D', 2, true, 'extra'),
    ];
    const st50 = { ...s, hands: [h50, s.hands[1], s.hands[2], s.hands[3]], turnPhase: 'ACTION' as const };
    const r50 = elliBirGame.apply(st50, {
      type: 'OPEN_MELDS',
      player: 0,
      groups: [['a1', 'a2', 'a3', 'a4'], ['b1', 'b2', 'b3']],
    });
    expect(r50.events[0].type).toBe('INVALID_MOVE');

    const h51: Card[] = [
      c('S', 9, true, 'c1'), c('H', 9, true, 'c2'), c('D', 9, true, 'c3'), // 27
      c('S', 8, true, 'd1'), c('H', 8, true, 'd2'), c('D', 8, true, 'd3'), // 24 -> total 51
      c('C', 2, true, 'extra2'),
    ];
    const st51 = { ...s, hands: [h51, s.hands[1], s.hands[2], s.hands[3]], turnPhase: 'ACTION' as const };
    const r51 = elliBirGame.apply(st51, {
      type: 'OPEN_MELDS',
      player: 0,
      groups: [['c1', 'c2', 'c3'], ['d1', 'd2', 'd3']],
    });
    expect(r51.events[0].type).toBe('SCORE');
    expect(r51.state.opened[0]).toBe(true);
  });

  it('14. Saat Falı: 4. K açılınca durur', () => {
    let s = saatFaliGame.deal(14);
    expect(s.piles.flat().length).toBe(52);
    let steps = 0;
    while (!s.over && steps < 100) {
      s = saatFaliGame.apply(s, { type: 'STEP' }).state;
      steps++;
    }
    expect(s.over).toBe(true);
    expect(s.kingsOpened).toBe(4);
  });

  it('15. Üç Kart Falı: üç farklı kart seçilir, aynı kart reddedilir', () => {
    let s = ucKartFaliGame.deal(15);
    s = ucKartFaliGame.apply(s, { type: 'NEXT_PHASE' }).state; // KARISTIR
    s = ucKartFaliGame.apply(s, { type: 'NEXT_PHASE' }).state; // KES
    s = ucKartFaliGame.apply(s, { type: 'NEXT_PHASE' }).state; // SEC
    const id0 = s.deck[0].id;
    const id1 = s.deck[1].id;
    const id2 = s.deck[2].id;
    s = ucKartFaliGame.apply(s, { type: 'PICK_CARD', cardId: id0 }).state;
    const dup = ucKartFaliGame.apply(s, { type: 'PICK_CARD', cardId: id0 });
    expect(dup.events[0].type).toBe('INVALID_MOVE');
    s = ucKartFaliGame.apply(s, { type: 'PICK_CARD', cardId: id1 }).state;
    s = ucKartFaliGame.apply(s, { type: 'PICK_CARD', cardId: id2 }).state;
    expect(s.phase).toBe('AC');
    s = ucKartFaliGame.apply(s, { type: 'NEXT_PHASE' }).state;
    expect(s.phase).toBe('YORUM');
    expect(s.interpretations.length).toBe(3);
  });
});
