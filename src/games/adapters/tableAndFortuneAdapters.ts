import * as THREE from 'three';
import {
  ActionFeedback,
  AdapterHUDInfo,
  CardPlacementSpec,
  ExtraActionButton,
  PlayableGameAdapter,
  SlotSpec,
  solveSafeCamera,
  UniversalBoardSpec,
} from '../../engine/sceneSpec';
import { Suit } from '../../engine/types';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from '../../render3d/CardMesh';
import { choosePistiBotMove, pistiGame, PistiState } from '../table/pisti';
import { batakGame, BatakState, chooseBatakBotMove } from '../table/batak';
import {
  elliBirGame,
  ElliBirState,
  findBestMeldsInHand,
  runElliBirBotTurn,
} from '../table/elliBir';
import { saatFaliGame, SaatFaliState } from '../fortune/saatFali';
import { ucKartFaliGame, UcKartFaliState } from '../fortune/ucKartFali';

// ============================================================
// 11. PİŞTİ ADAPTER (2-player vs Bot)
// ============================================================
export class PistiAdapter implements PlayableGameAdapter {
  readonly id = 'pisti';
  private state!: PistiState;
  private moves = 0;

  deal(seed: number): void {
    this.moves = 0;
    this.state = pistiGame.deal(seed, { players: 2, targetScore: 101 });
  }

  getHUD(): AdapterHUDInfo {
    const extra: ExtraActionButton[] = [];
    if (this.state.handOver && !this.state.gameOver) {
      extra.push({ id: 'next_hand', label: 'Sonraki El', primary: true });
    }
    return {
      title: 'Pişti',
      subtitle: `Pişti · Sen ${this.state.totalScores[0]} – ${this.state.totalScores[1]} Bot`,
      score: this.state.totalScores[0],
      moves: this.moves,
      canUndo: false,
      canHint: false,
      canAutoComplete: false,
      bannerText: this.state.lastActionText,
      extraActions: extra,
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    if (actionId === 'next_hand' && this.state.handOver && !this.state.gameOver) {
      const prevScores = [...this.state.totalScores] as [number, number];
      this.state = pistiGame.deal(this.state.seed + 17, { players: 2, targetScore: 101 });
      this.state.totalScores = prevScores;
      return { changed: true, sound: 'flip', dealAnimation: true };
    }
    return { changed: false };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(-3.0, 0.01, 0), label: `${this.state.stock.length}` },
      { id: 'table', position: new THREE.Vector3(0, 0.01, 0), label: 'PİŞTİ' },
    ];
    const cards: CardPlacementSpec[] = [];

    // Stock
    this.state.stock.forEach((c, i) => {
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3(-3.0 - i * 0.002, 0.015 + i * 0.008, 0),
        faceUp: false,
        zone: 'stock',
      });
    });

    // Center table pile with slight natural fanned rotation
    this.state.table.forEach((c, i) => {
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3((i % 3 - 1) * 0.04, 0.015 + i * 0.012, (i % 2) * 0.03),
        faceUp: c.faceUp,
        zone: 'table',
        rotationY: ((i * 7) % 11 - 5) * 0.035,
      });
    });

    // Player 0 hand (South)
    const p0 = this.state.hands[0];
    p0.forEach((c, i) => {
      const x = (i - (p0.length - 1) / 2) * 1.25;
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3(x, 0.03 + i * 0.005, 2.25),
        faceUp: true,
        zone: 'hand_0',
      });
    });

    // Bot hand (North)
    const p1 = this.state.hands[1];
    p1.forEach((c, i) => {
      const x = (i - (p1.length - 1) / 2) * 1.05;
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3(x, 0.03 + i * 0.005, -2.25),
        faceUp: false,
        zone: 'hand_1',
      });
    });

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -4.1,
      maxX: 3.6,
      minZ: -3.15,
      maxZ: 3.15,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.2 };
  }

  onTapSlot(): ActionFeedback {
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.handOver || this.state.gameOver || this.state.currentPlayer !== 0) {
      return { changed: false };
    }
    const { state: next, events } = pistiGame.apply(this.state, {
      type: 'PLAY_CARD',
      player: 0,
      cardId,
    });
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.state = next;
    this.moves++;

    // Bot immediately responds if it's bot's turn
    if (!this.state.handOver && !this.state.gameOver && this.state.currentPlayer === 1) {
      const botMove = choosePistiBotMove(this.state, 1);
      this.state = pistiGame.apply(this.state, botMove).state;
    }

    const won = this.state.gameOver && this.state.winnerTeam === 0;
    const pistiScored = events.some((e) => e.type === 'SCORE');
    return {
      changed: true,
      sound: won ? 'win' : pistiScored ? 'foundation' : 'place',
      toast: pistiScored ? 'PİŞTİ! Harika hamle!' : undefined,
    };
  }

  getDraggableStack(cardId: string): string[] {
    return this.state.hands[0].some((c) => c.id === cardId) ? [cardId] : [];
  }
  getValidDropZones(): string[] {
    return ['table'];
  }
  getDropTargetCard(): string | null {
    return this.state.table.slice(-1)[0]?.id ?? null;
  }
  onDropStack(cardIds: string[]): ActionFeedback {
    return this.onTapCard(cardIds[0]);
  }
  onUndo(): ActionFeedback {
    return { changed: false };
  }
  onHint() {
    return null;
  }
  isOver() {
    return pistiGame.isOver(this.state);
  }
}

// ============================================================
// 12. İHALELİ BATAK ADAPTER (4 Players)
// ============================================================
export class BatakAdapter implements PlayableGameAdapter {
  readonly id = 'batak';
  private state!: BatakState;
  private moves = 0;

  deal(seed: number): void {
    this.moves = 0;
    this.state = batakGame.deal(seed);
    this.advanceBots();
  }

  private advanceBots(): void {
    let guard = 0;
    while (this.state.phase !== 'HAND_OVER' && this.state.currentPlayer !== 0 && guard < 20) {
      const botMove = chooseBatakBotMove(this.state, this.state.currentPlayer);
      this.state = batakGame.apply(this.state, botMove).state;
      guard++;
    }
  }

  getHUD(): AdapterHUDInfo {
    const extra: ExtraActionButton[] = [];
    if (this.state.phase === 'BIDDING' && this.state.currentPlayer === 0) {
      extra.push({ id: 'bid_0', label: 'Pas' });
      const minB = Math.max(5, this.state.highestBid + 1);
      for (let b = minB; b <= Math.min(13, minB + 3); b++) {
        extra.push({ id: `bid_${b}`, label: `İhale ${b}`, primary: b === minB });
      }
    } else if (this.state.phase === 'CHOOSE_TRUMP' && this.state.currentPlayer === 0) {
      extra.push(
        { id: 'trump_S', label: '♠ Maça', primary: true },
        { id: 'trump_H', label: '♥ Kupa' },
        { id: 'trump_D', label: '♦ Karo' },
        { id: 'trump_C', label: '♣ Sinek' }
      );
    }

    const trumpSym: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
    return {
      title: 'İhaleli Batak',
      subtitle: `Batak · İhale: ${this.state.highestBid || '-'} · Koz: ${this.state.trump ? trumpSym[this.state.trump] : '-'} · Aldığın El: ${this.state.tricksWon[0]}`,
      score: this.state.scores[0],
      moves: this.moves,
      canUndo: false,
      canHint: false,
      canAutoComplete: false,
      bannerText: this.state.lastInfo,
      extraActions: extra,
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    if (actionId.startsWith('bid_')) {
      const amount = Number(actionId.split('_')[1]);
      const res = batakGame.apply(this.state, { type: 'BID', player: 0, amount });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.state = res.state;
      this.advanceBots();
      return { changed: true, sound: 'flip' };
    }
    if (actionId.startsWith('trump_')) {
      const suit = actionId.split('_')[1] as Suit;
      const res = batakGame.apply(this.state, { type: 'CHOOSE_TRUMP', player: 0, suit });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.state = res.state;
      this.advanceBots();
      return { changed: true, sound: 'foundation' };
    }
    return { changed: false };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const slots: SlotSpec[] = [{ id: 'table', position: new THREE.Vector3(0, 0.01, -0.2), label: 'BATAK' }];
    const cards: CardPlacementSpec[] = [];

    // Trick cards on center table (South, East, North, West)
    const trickPos = [
      new THREE.Vector3(0, 0.02, 0.55),
      new THREE.Vector3(1.15, 0.025, -0.2),
      new THREE.Vector3(0, 0.03, -0.95),
      new THREE.Vector3(-1.15, 0.035, -0.2),
    ];
    this.state.trick.forEach((t) => {
      cards.push({
        cardId: t.card.id,
        card: t.card,
        position: trickPos[t.player],
        faceUp: true,
        zone: 'table',
      });
    });

    // Player 0 hand (South fan)
    const p0 = this.state.hands[0];
    const step = Math.min(0.68, 8.2 / Math.max(1, p0.length));
    p0.forEach((c, i) => {
      const x = (i - (p0.length - 1) / 2) * step;
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3(x, 0.03 + i * 0.008, 2.35),
        faceUp: true,
        zone: 'hand_0',
      });
    });

    // Bot hands (East, North, West — compact face-down stacks)
    const botAnchors = [
      { pos: new THREE.Vector3(4.2, 0.02, -0.2), rot: Math.PI / 2 },
      { pos: new THREE.Vector3(0, 0.02, -2.55), rot: 0 },
      { pos: new THREE.Vector3(-4.2, 0.02, -0.2), rot: Math.PI / 2 },
    ];
    for (let b = 1; b <= 3; b++) {
      this.state.hands[b].forEach((c, i) => {
        const cfg = botAnchors[b - 1];
        cards.push({
          cardId: c.id,
          card: c,
          position: new THREE.Vector3(cfg.pos.x, 0.015 + i * 0.008, cfg.pos.z),
          faceUp: false,
          zone: `hand_${b}`,
          rotationY: cfg.rot,
        });
      });
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -5.1,
      maxX: 5.1,
      minZ: -3.35,
      maxZ: 3.25,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.3 };
  }

  onTapSlot(): ActionFeedback {
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.phase !== 'PLAYING' || this.state.currentPlayer !== 0) return { changed: false };
    const { state: next, events } = batakGame.apply(this.state, { type: 'PLAY_CARD', player: 0, cardId });
    if (events.some((e) => e.type === 'INVALID_MOVE')) {
      return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    }
    this.state = next;
    this.moves++;
    this.advanceBots();
    const status = batakGame.isOver(this.state);
    return { changed: true, sound: status.won ? 'win' : 'place' };
  }

  getDraggableStack(cardId: string): string[] {
    return this.state.phase === 'PLAYING' && this.state.hands[0].some((c) => c.id === cardId) ? [cardId] : [];
  }
  getValidDropZones(): string[] {
    return ['table'];
  }
  getDropTargetCard(): string | null {
    return null;
  }
  onDropStack(cardIds: string[]): ActionFeedback {
    return this.onTapCard(cardIds[0]);
  }
  onUndo(): ActionFeedback {
    return { changed: false };
  }
  onHint() {
    return null;
  }
  isOver() {
    return batakGame.isOver(this.state);
  }
}

// ============================================================
// 13. 51 ADAPTER (106 Cards + 2 Jokers, 4 Players)
// ============================================================
export class ElliBirAdapter implements PlayableGameAdapter {
  readonly id = 'elli-bir';
  private state!: ElliBirState;
  private moves = 0;

  deal(seed: number): void {
    this.moves = 0;
    this.state = elliBirGame.deal(seed);
  }

  private advanceBots(): void {
    let guard = 0;
    while (this.state.winner === null && this.state.currentPlayer !== 0 && guard < 10) {
      this.state = runElliBirBotTurn(this.state, this.state.currentPlayer);
      guard++;
    }
  }

  getHUD(): AdapterHUDInfo {
    const extra: ExtraActionButton[] = [];
    if (this.state.winner === null && this.state.currentPlayer === 0) {
      if (this.state.turnPhase === 'DRAW') {
        extra.push({ id: 'draw_stock', label: 'Desteden Çek', primary: true });
        if (this.state.discard.length > 0) extra.push({ id: 'draw_discard', label: 'Atıktan Al' });
      } else {
        const found = findBestMeldsInHand(this.state.hands[0]);
        const canOpen =
          (!this.state.opened[0] && found.totalPoints >= 51) ||
          (this.state.opened[0] && found.groups.length > 0);
        if (canOpen) {
          extra.push({ id: 'auto_open', label: `Per Aç (${found.totalPoints}p)`, primary: true });
        }
      }
    }
    return {
      title: '51',
      subtitle: `51 · El: ${this.state.hands[0].length} Kart · Masada ${this.state.tableMelds.length} Per`,
      score: this.state.penalties[0],
      moves: this.moves,
      canUndo: false,
      canHint: false,
      canAutoComplete: false,
      bannerText: this.state.lastInfo,
      extraActions: extra,
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    if (actionId === 'draw_stock') {
      const res = elliBirGame.apply(this.state, { type: 'DRAW_STOCK', player: 0 });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.state = res.state;
      return { changed: true, sound: 'slide' };
    }
    if (actionId === 'draw_discard') {
      const res = elliBirGame.apply(this.state, { type: 'DRAW_DISCARD', player: 0 });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.state = res.state;
      return { changed: true, sound: 'slide' };
    }
    if (actionId === 'auto_open') {
      const found = findBestMeldsInHand(this.state.hands[0]);
      const groups = found.groups.map((g) => g.map((c) => c.id));
      const res = elliBirGame.apply(this.state, { type: 'OPEN_MELDS', player: 0, groups });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) {
        return { changed: false, sound: 'invalid', toast: res.events[0]?.reason };
      }
      this.state = res.state;
      return { changed: true, sound: 'foundation', toast: `${found.totalPoints} puanlık per açıldı!` };
    }
    return { changed: false };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(-1.3, 0.01, -1.9), label: `${this.state.stock.length}` },
      { id: 'discard', position: new THREE.Vector3(0.4, 0.01, -1.9), label: 'ATIK' },
    ];
    const cards: CardPlacementSpec[] = [];

    this.state.stock.forEach((c, i) => {
      cards.push({ cardId: c.id, card: c, position: new THREE.Vector3(-1.3, 0.014 + i * 0.005, -1.9), faceUp: false, zone: 'stock' });
    });
    this.state.discard.forEach((c, i) => {
      cards.push({ cardId: c.id, card: c, position: new THREE.Vector3(0.4, 0.014 + i * 0.008, -1.9), faceUp: true, zone: 'discard' });
    });

    // Opened melds on center table
    this.state.tableMelds.forEach((meld, mIdx) => {
      const row = Math.floor(mIdx / 3);
      const col = mIdx % 3;
      const baseX = (col - 1) * 3.1;
      const baseZ = -0.3 + row * 1.1;
      meld.cards.forEach((c, ci) => {
        cards.push({
          cardId: c.id,
          card: c,
          position: new THREE.Vector3(baseX + ci * 0.42, 0.02 + ci * 0.008, baseZ),
          faceUp: true,
          zone: `meld_${mIdx}`,
        });
      });
    });

    // Player 0 hand (South)
    const p0 = this.state.hands[0];
    const step = Math.min(0.62, 9.2 / Math.max(1, p0.length));
    p0.forEach((c, i) => {
      const x = (i - (p0.length - 1) / 2) * step;
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3(x, 0.03 + i * 0.008, 2.35),
        faceUp: true,
        zone: 'hand_0',
      });
    });

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -5.3,
      maxX: 5.3,
      minZ: -2.8,
      maxZ: 3.25,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.3 };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId === 'stock') return this.onExtraAction('draw_stock');
    if (slotId === 'discard') return this.onExtraAction('draw_discard');
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.onExtraAction('draw_stock');
    if (this.state.discard.slice(-1)[0]?.id === cardId && this.state.turnPhase === 'DRAW') {
      return this.onExtraAction('draw_discard');
    }
    if (this.state.turnPhase === 'ACTION' && this.state.hands[0].some((c) => c.id === cardId)) {
      const res = elliBirGame.apply(this.state, { type: 'DISCARD', player: 0, cardId });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) {
        return { changed: false, sound: 'invalid', toast: res.events[0]?.reason };
      }
      this.state = res.state;
      this.moves++;
      this.advanceBots();
      return { changed: true, sound: this.state.winner === 0 ? 'win' : 'place' };
    }
    return { changed: false, sound: 'invalid', toast: 'Önce desteden veya atıktan kart çek.' };
  }

  getDraggableStack(cardId: string): string[] {
    return this.state.turnPhase === 'ACTION' && this.state.hands[0].some((c) => c.id === cardId) ? [cardId] : [];
  }
  getValidDropZones(): string[] {
    return ['discard'];
  }
  getDropTargetCard(): string | null {
    return this.state.discard.slice(-1)[0]?.id ?? null;
  }
  onDropStack(cardIds: string[]): ActionFeedback {
    return this.onTapCard(cardIds[0]);
  }
  onUndo(): ActionFeedback {
    return { changed: false };
  }
  onHint() {
    return null;
  }
  isOver() {
    return elliBirGame.isOver(this.state);
  }
}

// ============================================================
// 14. SAAT FALI ADAPTER (12-Hour Circular Clock + Center)
// ============================================================
export class SaatFaliAdapter implements PlayableGameAdapter {
  readonly id = 'saat-fali';
  private state!: SaatFaliState;

  deal(seed: number): void {
    this.state = saatFaliGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    const extra: ExtraActionButton[] = [];
    if (!this.state.over) {
      extra.push({ id: 'step', label: 'Kart Aç', primary: true });
    }
    return {
      title: 'Saat Falı',
      subtitle: `Saat Falı · ${this.state.openedCount}/52 Kart · ${this.state.kingsOpened}/4 Papaz`,
      score: this.state.openedCount,
      moves: this.state.openedCount,
      canUndo: false,
      canHint: false,
      canAutoComplete: !this.state.over,
      bannerText: this.state.resultText,
      extraActions: extra,
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    if (actionId === 'step') return this.stepOnce();
    return { changed: false };
  }

  private stepOnce(): ActionFeedback {
    const res = saatFaliGame.apply(this.state, { type: 'STEP' });
    if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false };
    this.state = res.state;
    return {
      changed: true,
      sound: this.state.over ? (this.state.won ? 'win' : 'invalid') : 'flip',
    };
  }

  onAutoStep(): ActionFeedback | null {
    return this.state.over ? null : this.stepOnce();
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const radiusX = 3.55;
    const radiusZ = 2.65;
    const clockLabels = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const slots: SlotSpec[] = [];
    const cards: CardPlacementSpec[] = [];

    for (let i = 0; i < 13; i++) {
      let pos: THREE.Vector3;
      if (i === 12) {
        pos = new THREE.Vector3(0, 0.01, 0);
      } else {
        // 1 o'clock starts at -60 deg from +X (30 deg clockwise from 12 o'clock top)
        const angle = ((i + 1) / 12) * Math.PI * 2 - Math.PI / 2;
        pos = new THREE.Vector3(Math.cos(angle) * radiusX, 0.01, Math.sin(angle) * radiusZ);
      }
      slots.push({ id: `clock_${i}`, position: pos, label: clockLabels[i] });

      this.state.piles[i].forEach((c, idx) => {
        cards.push({
          cardId: c.id,
          card: c,
          position: new THREE.Vector3(pos.x, 0.015 + idx * (CARD_THICKNESS * 1.1), pos.z),
          faceUp: c.faceUp,
          zone: `clock_${i}`,
        });
      });
    }

    if (this.state.activeCard) {
      cards.push({
        cardId: this.state.activeCard.id,
        card: this.state.activeCard,
        position: new THREE.Vector3(0, 0.52, 0.35),
        faceUp: true,
        zone: 'active',
      });
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -radiusX - CARD_WIDTH * 0.7,
      maxX: radiusX + CARD_WIDTH * 0.7,
      minZ: -radiusZ - CARD_HEIGHT * 0.65,
      maxZ: radiusZ + CARD_HEIGHT * 0.65,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.4 };
  }

  onTapSlot(): ActionFeedback {
    return this.stepOnce();
  }
  onTapCard(): ActionFeedback {
    return this.stepOnce();
  }
  getDraggableStack(): string[] {
    return [];
  }
  getValidDropZones(): string[] {
    return [];
  }
  getDropTargetCard(): string | null {
    return null;
  }
  onDropStack(): ActionFeedback {
    return { changed: false };
  }
  onUndo(): ActionFeedback {
    return { changed: false };
  }
  onHint() {
    return null;
  }
  isOver() {
    return {
      over: this.state.over,
      won: this.state.won,
      title: this.state.won ? 'NİYETİN OLACAK!' : 'SAAT FALI TAMAMLANDI',
      subtitle: `${this.state.resultText} (Eğlence amaçlıdır.)`,
    };
  }
}

// ============================================================
// 15. ÜÇ KART FALI ADAPTER (NIYET -> KARISTIR -> KES -> SEC -> AC -> YORUM)
// ============================================================
export class UcKartFaliAdapter implements PlayableGameAdapter {
  readonly id = 'uc-kart-fali';
  private state!: UcKartFaliState;

  deal(seed: number): void {
    this.state = ucKartFaliGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    const phaseBanner: Record<UcKartFaliState['phase'], string> = {
      NIYET: 'İçinden güzel bir niyet tut ve başla.',
      KARISTIR: 'Desteyi karıştırarak enerjini kartlara aktar.',
      KES: 'Desteyi keserek üç kartını ortaya çıkar.',
      SEC: `Yelpazeden 3 kart seç (${this.state.selected.length}/3): Geçmiş · Şimdi · Gelecek`,
      AC: 'Üç kartın hazır — şimdi aç ve yorumunu oku!',
      YORUM: this.state.interpretations.join('  •  ') + '  (Eğlence amaçlıdır.)',
    };

    const actionLabels: Partial<Record<UcKartFaliState['phase'], string>> = {
      NIYET: 'Niyet Ettim',
      KARISTIR: 'Desteyi Karıştır',
      KES: 'Desteyi Kes',
      AC: 'Kartları Aç',
    };

    const extra: ExtraActionButton[] = [];
    const lbl = actionLabels[this.state.phase];
    if (lbl) extra.push({ id: 'next', label: lbl, primary: true });

    return {
      title: 'Üç Kart Falı',
      subtitle: `Üç Kart Falı · ${this.state.phase}`,
      score: this.state.selected.length,
      moves: this.state.selected.length,
      canUndo: false,
      canHint: false,
      canAutoComplete: false,
      bannerText: phaseBanner[this.state.phase],
      extraActions: extra,
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    if (actionId !== 'next') return { changed: false };
    const res = ucKartFaliGame.apply(this.state, { type: 'NEXT_PHASE' });
    if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false };
    this.state = res.state;
    return { changed: true, sound: this.state.phase === 'YORUM' ? 'win' : 'flip' };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const slotLabels = ['GEÇMİŞ', 'ŞİMDİ', 'GELECEK'];
    const slots: SlotSpec[] = slotLabels.map((lbl, i) => ({
      id: `fortune_${i}`,
      position: new THREE.Vector3((i - 1) * 1.9, 0.01, -1.2),
      label: lbl,
    }));
    const cards: CardPlacementSpec[] = [];

    // Selected 3 cards in Geçmiş / Şimdi / Gelecek slots
    this.state.selected.forEach((c, i) => {
      cards.push({
        cardId: c.id,
        card: c,
        position: new THREE.Vector3((i - 1) * 1.9, 0.03, -1.2),
        faceUp: c.faceUp,
        zone: `fortune_${i}`,
      });
    });

    // Fanned deck arc at bottom during SEC phase, or neat center stack otherwise
    const visibleDeck = this.state.phase === 'SEC' ? this.state.deck.slice(0, 15) : this.state.deck;
    visibleDeck.forEach((c, i) => {
      if (this.state.phase === 'SEC') {
        const t = (i - 7) / 7;
        const x = t * 4.2;
        const z = 1.65 + t * t * 0.55;
        cards.push({
          cardId: c.id,
          card: c,
          position: new THREE.Vector3(x, 0.02 + i * 0.01, z),
          faceUp: false,
          zone: 'deck_fan',
          rotationY: -t * 0.35,
        });
      } else {
        cards.push({
          cardId: c.id,
          card: c,
          position: new THREE.Vector3(0, 0.015 + i * 0.006, 1.55),
          faceUp: false,
          zone: 'deck_stack',
        });
      }
    });

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -4.9,
      maxX: 4.9,
      minZ: -2.25,
      maxZ: 3.1,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.2 };
  }

  onTapSlot(): ActionFeedback {
    return this.state.phase !== 'SEC' && this.state.phase !== 'YORUM'
      ? this.onExtraAction('next')
      : { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.phase === 'SEC') {
      const res = ucKartFaliGame.apply(this.state, { type: 'PICK_CARD', cardId });
      if (res.events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.state = res.state;
      return { changed: true, sound: 'place' };
    }
    if (this.state.phase !== 'YORUM') return this.onExtraAction('next');
    return { changed: false };
  }

  getDraggableStack(): string[] {
    return [];
  }
  getValidDropZones(): string[] {
    return [];
  }
  getDropTargetCard(): string | null {
    return null;
  }
  onDropStack(): ActionFeedback {
    return { changed: false };
  }
  onUndo(): ActionFeedback {
    return { changed: false };
  }
  onHint() {
    return null;
  }
  isOver() {
    return {
      over: this.state.phase === 'YORUM',
      won: this.state.phase === 'YORUM',
      title: 'ÜÇ KART FALI YORUMUN',
      subtitle: this.state.interpretations.join('\n\n') + '\n\n(Eğlence amaçlıdır.)',
    };
  }
}
