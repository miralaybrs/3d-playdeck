import * as THREE from 'three';
import { HistoryStack } from '../../engine/history';
import {
  ActionFeedback,
  AdapterHUDInfo,
  CardPlacementSpec,
  PlayableGameAdapter,
  SlotSpec,
  solveSafeCamera,
  UniversalBoardSpec,
} from '../../engine/sceneSpec';
import { Card } from '../../engine/types';
import { UserSettings } from '../../platform/platform';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from '../../render3d/CardMesh';
import {
  canAutoCompleteKlondike,
  canPlaceOnFoundation,
  canPlaceOnTableau,
  findSmartTapMove,
  getKlondikeHint,
  getNextAutoCompleteMove,
  klondikeGame,
  KlondikeMove,
  KlondikeState,
} from '../solitaire/klondike';
import {
  canPlaceSpider,
  isSameSuitDescending,
  spiderGame,
  SpiderMove,
  SpiderState,
} from '../solitaire/spider';
import {
  canPlaceFreeCellFoundation,
  canPlaceFreeCellTableau,
  freeCellGame,
  FreeCellMove,
  FreeCellState,
  isAlternatingDescending,
  maxFreeCellSupermove,
} from '../solitaire/freecell';
import { isTriPeaksUncovered, triPeaksGame, TriPeaksState } from '../solitaire/tripeaks';
import { isPyramidFree, pyramidGame, PyramidState, PyramidTarget } from '../solitaire/pyramid';
import {
  canPlaceYukonFoundation,
  canPlaceYukonTableau,
  yukonGame,
  YukonMove,
  YukonState,
} from '../solitaire/yukon';
import { golfGame, GolfState } from '../solitaire/golf';
import {
  canPlaceFortyFoundation,
  canPlaceFortyTableau,
  fortyThievesGame,
  FortyThievesMove,
  FortyThievesState,
  maxFortyThievesMove,
} from '../solitaire/fortyThieves';
import { canPlaceScorpion, scorpionGame, ScorpionState } from '../solitaire/scorpion';
import {
  canfieldGame,
  CanfieldMove,
  CanfieldState,
  canPlaceCanfieldFoundation,
  canPlaceCanfieldTableau,
} from '../solitaire/canfield';

const SUIT_ICONS = ['♠', '♥', '♦', '♣'];

function placeStackColumn(
  cards: readonly Card[],
  anchorX: number,
  startZ: number,
  maxZ: number,
  zone: string,
  out: CardPlacementSpec[]
): void {
  const baseDown = 0.16;
  const baseUp = 0.36;
  let down = 0;
  let up = 0;
  for (let i = 0; i < cards.length - 1; i++) {
    if (cards[i].faceUp) up++;
    else down++;
  }
  const avail = Math.max(1.8, maxZ - startZ - CARD_HEIGHT * 0.45);
  const raw = down * baseDown + up * baseUp;
  const scale = raw > avail ? avail / raw : 1;
  let z = startZ;
  cards.forEach((card, i) => {
    out.push({
      cardId: card.id,
      card,
      position: new THREE.Vector3(anchorX, 0.015 + i * (CARD_THICKNESS * 1.15), z),
      faceUp: card.faceUp,
      zone,
    });
    z += card.faceUp ? baseUp * scale : baseDown * scale;
  });
}

function placePile(
  cards: readonly Card[],
  pos: THREE.Vector3,
  zone: string,
  faceUpOverride: boolean | null,
  out: CardPlacementSpec[],
  fanLast = 1,
  fanStep = 0.28
): void {
  const fanStart = Math.max(0, cards.length - fanLast);
  cards.forEach((card, i) => {
    const fanIdx = i >= fanStart ? i - fanStart : 0;
    out.push({
      cardId: card.id,
      card,
      position: new THREE.Vector3(
        pos.x + fanIdx * fanStep - (fanLast === 1 ? i * 0.0015 : 0),
        0.014 + i * (CARD_THICKNESS * 0.72),
        pos.z
      ),
      faceUp: faceUpOverride !== null ? faceUpOverride : card.faceUp,
      zone,
    });
  });
}

// ============================================================
// 1. KLONDIKE ADAPTER
// ============================================================
export class KlondikeAdapter implements PlayableGameAdapter {
  readonly id = 'klondike';
  private state!: KlondikeState;
  private history = new HistoryStack<KlondikeState>();

  deal(seed: number, settings: UserSettings): void {
    this.history.clear();
    this.state = klondikeGame.deal(seed, { drawCount: settings.drawCount });
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Klondike',
      subtitle: `Klondike Solitaire · ${this.state.drawCount} Kart`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: canAutoCompleteKlondike(this.state),
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const isPortrait = viewportW / Math.max(1, viewportH) < 0.98;
    const colGap = isPortrait ? 0.08 : 0.16;
    const pitch = CARD_WIDTH + colGap;
    const startX = -3 * pitch;
    const topZ = isPortrait ? -3.8 : -2.18;
    const tabZ = isPortrait ? -1.95 : -0.42;
    const maxZ = isPortrait ? 4.35 : 3.05;

    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(startX, 0.01, topZ), label: '↻' },
      ...SUIT_ICONS.map((lbl, f) => ({
        id: `foundation_${f}`,
        position: new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ),
        label: lbl,
      })),
      ...Array.from({ length: 7 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: 'K',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    placePile(this.state.stock, new THREE.Vector3(startX, 0.01, topZ), 'stock', false, cards);
    placePile(
      this.state.waste,
      new THREE.Vector3(startX + pitch, 0.01, topZ),
      'waste',
      true,
      cards,
      this.state.drawCount === 3 ? 3 : 1,
      isPortrait ? 0.22 : 0.3
    );
    for (let f = 0; f < 4; f++) {
      placePile(this.state.foundation[f], new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ), `foundation_${f}`, true, cards);
    }
    for (let c = 0; c < 7; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 6 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });

    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: KlondikeMove): ActionFeedback {
    const { state: next, events } = klondikeGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.history.push(this.state);
    this.state = next;
    const won = events.some((e) => e.type === 'WIN');
    const toFound = move.type === 'WASTE_TO_FOUNDATION' || move.type === 'TABLEAU_TO_FOUNDATION';
    return {
      changed: true,
      sound: won ? 'win' : toFound ? 'foundation' : move.type === 'DRAW' ? 'slide' : 'place',
    };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId === 'stock') return this.exec({ type: 'DRAW' });
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.exec({ type: 'DRAW' });
    const move = findSmartTapMove(this.state, cardId);
    return move ? this.exec(move) : { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    if (this.state.waste[this.state.waste.length - 1]?.id === cardId) return [cardId];
    for (const f of this.state.foundation) {
      if (f[f.length - 1]?.id === cardId) return [cardId];
    }
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && col[idx].faceUp) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead =
      this.state.waste.find((c) => c.id === cardId) ||
      this.state.tableau.flat().find((c) => c.id === cardId) ||
      this.state.foundation.flat().find((c) => c.id === cardId);
    if (!lead) return [];
    const zones: string[] = [];
    if (stack.length === 1) {
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(lead, this.state.foundation[f])) zones.push(`foundation_${f}`);
      }
    }
    for (let c = 0; c < 7; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (canPlaceOnTableau(lead, this.state.tableau[c])) zones.push(`tableau_${c}`);
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (zoneId.startsWith('tableau_')) {
      const col = this.state.tableau[Number(zoneId.split('_')[1])];
      return col?.[col.length - 1]?.id ?? null;
    }
    if (zoneId.startsWith('foundation_')) {
      const f = this.state.foundation[Number(zoneId.split('_')[1])];
      return f?.[f.length - 1]?.id ?? null;
    }
    return null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    const lead = cardIds[0];
    if (this.state.waste[this.state.waste.length - 1]?.id === lead) {
      if (targetZone.startsWith('foundation_')) return this.exec({ type: 'WASTE_TO_FOUNDATION', toFoundation: Number(targetZone.split('_')[1]) });
      if (targetZone.startsWith('tableau_')) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: Number(targetZone.split('_')[1]) });
    }
    for (let c = 0; c < 7; c++) {
      const idx = this.state.tableau[c].findIndex((x) => x.id === lead);
      if (idx !== -1) {
        if (targetZone.startsWith('foundation_') && idx === this.state.tableau[c].length - 1) {
          return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: Number(targetZone.split('_')[1]) });
        }
        if (targetZone.startsWith('tableau_')) {
          return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, cardIndex: idx, toCol: Number(targetZone.split('_')[1]) });
        }
      }
    }
    for (let f = 0; f < 4; f++) {
      if (this.state.foundation[f][this.state.foundation[f].length - 1]?.id === lead && targetZone.startsWith('tableau_')) {
        return this.exec({ type: 'FOUNDATION_TO_TABLEAU', fromFoundation: f, toCol: Number(targetZone.split('_')[1]) });
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const h = getKlondikeHint(this.state);
    if (!h) return null;
    if (h.type === 'DRAW') return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    if (h.type === 'WASTE_TO_FOUNDATION') return { cardId: this.state.waste[this.state.waste.length - 1].id, zoneId: `foundation_${h.toFoundation}` };
    if (h.type === 'WASTE_TO_TABLEAU') return { cardId: this.state.waste[this.state.waste.length - 1].id, zoneId: `tableau_${h.toCol}` };
    if (h.type === 'TABLEAU_TO_FOUNDATION') return { cardId: this.state.tableau[h.fromCol][this.state.tableau[h.fromCol].length - 1].id, zoneId: `foundation_${h.toFoundation}` };
    if (h.type === 'TABLEAU_TO_TABLEAU') return { cardId: this.state.tableau[h.fromCol][h.cardIndex].id, zoneId: `tableau_${h.toCol}` };
    return null;
  }

  onAutoStep(): ActionFeedback | null {
    const m = getNextAutoCompleteMove(this.state);
    return m ? this.exec(m) : null;
  }

  isOver() {
    return klondikeGame.isOver(this.state);
  }
}

// ============================================================
// 2. SPIDER ADAPTER
// ============================================================
export class SpiderAdapter implements PlayableGameAdapter {
  readonly id = 'spider';
  private state!: SpiderState;
  private history = new HistoryStack<SpiderState>();
  private suits: 1 | 2 | 4 = 1;

  deal(seed: number): void {
    this.history.clear();
    this.state = spiderGame.deal(seed, { suits: this.suits });
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Spider',
      subtitle: `Spider Solitaire · ${this.suits} Tür · ${this.state.completedSets}/8 Dizi`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
      extraActions: [
        { id: 'suits_1', label: '1 Tür', primary: this.suits === 1 },
        { id: 'suits_2', label: '2 Tür', primary: this.suits === 2 },
        { id: 'suits_4', label: '4 Tür', primary: this.suits === 4 },
      ],
    };
  }

  onExtraAction(actionId: string): ActionFeedback {
    const n = Number(actionId.split('_')[1]) as 1 | 2 | 4;
    if (n === 1 || n === 2 || n === 4) {
      this.suits = n;
      this.deal(this.state.seed + n);
      return { changed: true, sound: 'flip', dealAnimation: true, toast: `Spider ${n} Tür başlatıldı.` };
    }
    return { changed: false };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.1;
    const startX = -4.5 * pitch;
    const topZ = -2.35;
    const tabZ = -0.6;
    const maxZ = 3.35;

    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(startX, 0.01, topZ), label: `${Math.floor(this.state.stock.length / 10)}` },
      ...Array.from({ length: 10 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: '',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    placePile(this.state.stock, new THREE.Vector3(startX, 0.01, topZ), 'stock', false, cards);
    for (let c = 0; c < 10; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 9 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: SpiderMove): ActionFeedback {
    const { state: next, events } = spiderGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) {
      return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    }
    this.history.push(this.state);
    this.state = next;
    const won = events.some((e) => e.type === 'WIN');
    const scored = events.some((e) => e.type === 'SCORE');
    return { changed: true, sound: won ? 'win' : scored ? 'foundation' : 'place' };
  }

  onTapSlot(slotId: string): ActionFeedback {
    return slotId === 'stock' ? this.exec({ type: 'DEAL_ROW' }) : { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.exec({ type: 'DEAL_ROW' });
    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const col = this.state.tableau[fromCol];
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx === -1) continue;
      if (!isSameSuitDescending(col.slice(idx))) return { changed: false, sound: 'invalid' };
      // Prefer same-suit target, then any non-empty, then empty
      let bestCol = -1;
      for (let toCol = 0; toCol < 10; toCol++) {
        if (toCol === fromCol || this.state.tableau[toCol].length === 0) continue;
        const top = this.state.tableau[toCol][this.state.tableau[toCol].length - 1];
        if (canPlaceSpider(col[idx], this.state.tableau[toCol])) {
          if (top.suit === col[idx].suit) return this.exec({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
          if (bestCol === -1) bestCol = toCol;
        }
      }
      if (bestCol !== -1) return this.exec({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol: bestCol });
      const empty = this.state.tableau.findIndex((c, i) => i !== fromCol && c.length === 0);
      if (empty !== -1) return this.exec({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol: empty });
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && isSameSuitDescending(col.slice(idx))) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead = this.state.tableau.flat().find((c) => c.id === cardId);
    if (!lead) return [];
    const zones: string[] = [];
    for (let c = 0; c < 10; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (canPlaceSpider(lead, this.state.tableau[c])) zones.push(`tableau_${c}`);
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (!zoneId.startsWith('tableau_')) return null;
    const col = this.state.tableau[Number(zoneId.split('_')[1])];
    return col?.[col.length - 1]?.id ?? null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    if (!targetZone.startsWith('tableau_')) return { changed: false };
    const toCol = Number(targetZone.split('_')[1]);
    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const idx = this.state.tableau[fromCol].findIndex((c) => c.id === cardIds[0]);
      if (idx !== -1) return this.exec({ type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = spiderGame.legalMoves(this.state);
    const stackMove = moves.find((m) => m.type === 'MOVE_STACK');
    if (stackMove && stackMove.type === 'MOVE_STACK') {
      return { cardId: this.state.tableau[stackMove.fromCol][stackMove.cardIndex].id, zoneId: `tableau_${stackMove.toCol}` };
    }
    if (moves.some((m) => m.type === 'DEAL_ROW')) return { zoneId: 'stock', toast: 'İpucu: Desteden 10 kart dağıt.' };
    return null;
  }

  isOver() {
    return spiderGame.isOver(this.state);
  }
}

// ============================================================
// 3. FREECELL ADAPTER
// ============================================================
export class FreeCellAdapter implements PlayableGameAdapter {
  readonly id = 'freecell';
  private state!: FreeCellState;
  private history = new HistoryStack<FreeCellState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = freeCellGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'FreeCell',
      subtitle: `FreeCell · Dağıtım #${this.state.seed}`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.13;
    const startX = -3.5 * pitch;
    const topZ = -2.25;
    const tabZ = -0.5;
    const maxZ = 3.2;

    const slots: SlotSpec[] = [
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `cell_${i}`,
        position: new THREE.Vector3(startX + i * pitch, 0.01, topZ),
        label: '○',
      })),
      ...SUIT_ICONS.map((lbl, f) => ({
        id: `foundation_${f}`,
        position: new THREE.Vector3(startX + (4 + f) * pitch, 0.01, topZ),
        label: lbl,
      })),
      ...Array.from({ length: 8 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: '',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    for (let i = 0; i < 4; i++) {
      const c = this.state.cells[i];
      if (c) cards.push({ cardId: c.id, card: c, position: new THREE.Vector3(startX + i * pitch, 0.015, topZ), faceUp: true, zone: `cell_${i}` });
    }
    for (let f = 0; f < 4; f++) {
      placePile(this.state.foundation[f], new THREE.Vector3(startX + (4 + f) * pitch, 0.01, topZ), `foundation_${f}`, true, cards);
    }
    for (let c = 0; c < 8; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 7 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: FreeCellMove): ActionFeedback {
    const { state: next, events } = freeCellGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    this.history.push(this.state);
    this.state = next;
    const won = events.some((e) => e.type === 'WIN');
    const toFound = move.type === 'CELL_TO_FOUNDATION' || move.type === 'TABLEAU_TO_FOUNDATION';
    return { changed: true, sound: won ? 'win' : toFound ? 'foundation' : 'place' };
  }

  onTapSlot(): ActionFeedback {
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    // Check cells first
    const cellIdx = this.state.cells.findIndex((c) => c?.id === cardId);
    if (cellIdx !== -1) {
      const card = this.state.cells[cellIdx]!;
      for (let f = 0; f < 4; f++) if (canPlaceFreeCellFoundation(card, this.state.foundation[f])) return this.exec({ type: 'CELL_TO_FOUNDATION', fromCell: cellIdx, toFoundation: f });
      for (let c = 0; c < 8; c++) if (this.state.tableau[c].length > 0 && canPlaceFreeCellTableau(card, this.state.tableau[c])) return this.exec({ type: 'CELL_TO_TABLEAU', fromCell: cellIdx, toCol: c });
      for (let c = 0; c < 8; c++) if (this.state.tableau[c].length === 0) return this.exec({ type: 'CELL_TO_TABLEAU', fromCell: cellIdx, toCol: c });
      return { changed: false, sound: 'invalid' };
    }
    // Check tableau
    for (let fromCol = 0; fromCol < 8; fromCol++) {
      const col = this.state.tableau[fromCol];
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx === -1) continue;
      const slice = col.slice(idx);
      if (idx === col.length - 1) {
        for (let f = 0; f < 4; f++) if (canPlaceFreeCellFoundation(slice[0], this.state.foundation[f])) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
      }
      if (isAlternatingDescending(slice)) {
        for (let toCol = 0; toCol < 8; toCol++) {
          if (toCol === fromCol || this.state.tableau[toCol].length === 0) continue;
          if (slice.length <= maxFreeCellSupermove(this.state, false) && canPlaceFreeCellTableau(slice[0], this.state.tableau[toCol])) {
            return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
        for (let toCol = 0; toCol < 8; toCol++) {
          if (toCol === fromCol || this.state.tableau[toCol].length > 0) continue;
          if (slice.length <= maxFreeCellSupermove(this.state, true)) {
            return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
          }
        }
      }
      if (idx === col.length - 1) {
        const emptyCell = this.state.cells.findIndex((c) => c === null);
        if (emptyCell !== -1) return this.exec({ type: 'TABLEAU_TO_CELL', fromCol, toCell: emptyCell });
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    if (this.state.cells.some((c) => c?.id === cardId)) return [cardId];
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && isAlternatingDescending(col.slice(idx))) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead = this.state.cells.find((c) => c?.id === cardId) || this.state.tableau.flat().find((c) => c.id === cardId);
    if (!lead) return [];
    const zones: string[] = [];
    if (stack.length === 1) {
      for (let f = 0; f < 4; f++) if (canPlaceFreeCellFoundation(lead, this.state.foundation[f])) zones.push(`foundation_${f}`);
      for (let i = 0; i < 4; i++) if (this.state.cells[i] === null) zones.push(`cell_${i}`);
    }
    for (let c = 0; c < 8; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      const targetEmpty = this.state.tableau[c].length === 0;
      if (stack.length <= maxFreeCellSupermove(this.state, targetEmpty) && canPlaceFreeCellTableau(lead, this.state.tableau[c])) {
        zones.push(`tableau_${c}`);
      }
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (zoneId.startsWith('tableau_')) return this.state.tableau[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    if (zoneId.startsWith('foundation_')) return this.state.foundation[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    return null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    const lead = cardIds[0];
    const cellIdx = this.state.cells.findIndex((c) => c?.id === lead);
    if (cellIdx !== -1) {
      if (targetZone.startsWith('foundation_')) return this.exec({ type: 'CELL_TO_FOUNDATION', fromCell: cellIdx, toFoundation: Number(targetZone.split('_')[1]) });
      if (targetZone.startsWith('tableau_')) return this.exec({ type: 'CELL_TO_TABLEAU', fromCell: cellIdx, toCol: Number(targetZone.split('_')[1]) });
    }
    for (let c = 0; c < 8; c++) {
      const idx = this.state.tableau[c].findIndex((x) => x.id === lead);
      if (idx !== -1) {
        if (targetZone.startsWith('cell_') && idx === this.state.tableau[c].length - 1) return this.exec({ type: 'TABLEAU_TO_CELL', fromCol: c, toCell: Number(targetZone.split('_')[1]) });
        if (targetZone.startsWith('foundation_') && idx === this.state.tableau[c].length - 1) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: Number(targetZone.split('_')[1]) });
        if (targetZone.startsWith('tableau_')) return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, cardIndex: idx, toCol: Number(targetZone.split('_')[1]) });
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = freeCellGame.legalMoves(this.state);
    const toFound = moves.find((m) => m.type === 'TABLEAU_TO_FOUNDATION' || m.type === 'CELL_TO_FOUNDATION');
    if (toFound?.type === 'TABLEAU_TO_FOUNDATION') return { cardId: this.state.tableau[toFound.fromCol].slice(-1)[0].id, zoneId: `foundation_${toFound.toFoundation}` };
    if (toFound?.type === 'CELL_TO_FOUNDATION') return { cardId: this.state.cells[toFound.fromCell]!.id, zoneId: `foundation_${toFound.toFoundation}` };
    const tab = moves.find((m) => m.type === 'TABLEAU_TO_TABLEAU');
    if (tab?.type === 'TABLEAU_TO_TABLEAU') return { cardId: this.state.tableau[tab.fromCol][tab.cardIndex].id, zoneId: `tableau_${tab.toCol}` };
    return null;
  }

  isOver() {
    return freeCellGame.isOver(this.state);
  }
}

// ============================================================
// 4. TRIPEAKS ADAPTER
// ============================================================
export class TriPeaksAdapter implements PlayableGameAdapter {
  readonly id = 'tripeaks';
  private state!: TriPeaksState;
  private history = new HistoryStack<TriPeaksState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = triPeaksGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'TriPeaks',
      subtitle: `TriPeaks · Seri: ${this.state.streak}x · Deste: ${this.state.stock.length}`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const dx = CARD_WIDTH * 1.06;
    const dy = CARD_HEIGHT * 0.48;
    const baseZ = -2.2;
    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(-1.3, 0.01, 2.15), label: '↻' },
      { id: 'waste', position: new THREE.Vector3(0.4, 0.01, 2.15), label: '' },
    ];
    const cards: CardPlacementSpec[] = [];

    // Exact 3-peak x positions aligned with the 10-card base row (-4.5..+4.5 * dx)
    const rowX = [
      [-3, 0, 3],
      [-3.5, -2.5, -0.5, 0.5, 2.5, 3.5],
      [-4, -3, -2, -1, 0, 1, 2, 3, 4],
      [-4.5, -3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5, 4.5],
    ];

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < this.state.rows[r].length; c++) {
        const card = this.state.rows[r][c];
        if (!card) continue;
        cards.push({
          cardId: card.id,
          card,
          position: new THREE.Vector3(rowX[r][c] * dx, 0.015 + r * 0.025, baseZ + r * dy),
          faceUp: card.faceUp,
          zone: `peak_${r}_${c}`,
        });
      }
    }

    placePile(this.state.stock, new THREE.Vector3(-1.3, 0.01, 2.15), 'stock', false, cards);
    placePile(this.state.waste, new THREE.Vector3(0.4, 0.01, 2.15), 'waste', true, cards);

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -5.2 * dx,
      maxX: 5.2 * dx,
      minZ: baseZ - CARD_HEIGHT * 0.55,
      maxZ: 2.15 + CARD_HEIGHT * 0.55,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.0 };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId === 'stock') return this.draw();
    return { changed: false };
  }

  private draw(): ActionFeedback {
    const { state: next, events } = triPeaksGame.apply(this.state, { type: 'DRAW' });
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: 'slide' };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.draw();
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < this.state.rows[r].length; c++) {
        if (this.state.rows[r][c]?.id === cardId) {
          const { state: next, events } = triPeaksGame.apply(this.state, { type: 'PLAY_CARD', row: r, col: c });
          if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid', toast: events[0]?.reason };
          this.history.push(this.state);
          this.state = next;
          return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'foundation' };
        }
      }
    }
    return { changed: false };
  }

  getDraggableStack(cardId: string): string[] {
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < this.state.rows[r].length; c++) {
        if (this.state.rows[r][c]?.id === cardId && isTriPeaksUncovered(this.state.rows, r, c)) return [cardId];
      }
    }
    return [];
  }

  getValidDropZones(): string[] {
    return ['waste'];
  }

  getDropTargetCard(zoneId: string): string | null {
    return zoneId === 'waste' ? this.state.waste.slice(-1)[0]?.id ?? null : null;
  }

  onDropStack(cardIds: string[]): ActionFeedback {
    return this.onTapCard(cardIds[0]);
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = triPeaksGame.legalMoves(this.state);
    const play = moves.find((m) => m.type === 'PLAY_CARD');
    if (play?.type === 'PLAY_CARD') return { cardId: this.state.rows[play.row][play.col]!.id, zoneId: 'waste' };
    if (moves.some((m) => m.type === 'DRAW')) return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    return null;
  }

  isOver() {
    return triPeaksGame.isOver(this.state);
  }
}

// ============================================================
// 5. PYRAMID ADAPTER (Tap-to-Pair summing to 13)
// ============================================================
export class PyramidAdapter implements PlayableGameAdapter {
  readonly id = 'pyramid';
  private state!: PyramidState;
  private history = new HistoryStack<PyramidState>();
  private selected: { cardId: string; target: PyramidTarget } | null = null;

  deal(seed: number): void {
    this.history.clear();
    this.selected = null;
    this.state = pyramidGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Pyramid',
      subtitle: `Pyramid · Tur ${this.state.passesUsed}/3 · Toplamı 13 Eşle`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
      bannerText: this.selected ? 'Toplamı 13 yapan ikinci serbest kartı seç!' : undefined,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const dx = CARD_WIDTH * 1.1;
    const dy = CARD_HEIGHT * 0.42;
    const topZ = -2.65;
    const stockPos = new THREE.Vector3(-4.2, 0.01, 1.85);
    const wastePos = new THREE.Vector3(-2.9, 0.01, 1.85);

    const slots: SlotSpec[] = [
      { id: 'stock', position: stockPos, label: '↻' },
      { id: 'waste', position: wastePos, label: '' },
    ];
    const cards: CardPlacementSpec[] = [];

    for (let r = 0; r < 7; r++) {
      for (let c = 0; c <= r; c++) {
        const card = this.state.rows[r][c];
        if (!card) continue;
        const x = (c - r / 2) * dx;
        cards.push({
          cardId: card.id,
          card,
          position: new THREE.Vector3(x, 0.015 + r * 0.024, topZ + r * dy),
          faceUp: true,
          zone: `pyr_${r}_${c}`,
          selected: this.selected?.cardId === card.id,
        });
      }
    }

    placePile(this.state.stock, stockPos, 'stock', false, cards);
    placePile(this.state.waste, wastePos, 'waste', true, cards);
    if (this.selected?.target.zone === 'waste') {
      const top = cards.find((c) => c.cardId === this.selected?.cardId);
      if (top) top.selected = true;
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: -4.9,
      maxX: 4.1,
      minZ: topZ - CARD_HEIGHT * 0.55,
      maxZ: topZ + 6 * dy + CARD_HEIGHT * 0.58,
    });
    return { ...cam, slots, cards, tableauMaxZ: 3.2 };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId === 'stock') return this.draw();
    return { changed: false };
  }

  private draw(): ActionFeedback {
    this.selected = null;
    const { state: next, events } = pyramidGame.apply(this.state, { type: 'DRAW' });
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: 'slide' };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.draw();

    let target: PyramidTarget | null = null;
    let card: Card | null = null;

    if (this.state.waste.slice(-1)[0]?.id === cardId) {
      target = { zone: 'waste' };
      card = this.state.waste.slice(-1)[0];
    } else {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c <= r; c++) {
          if (this.state.rows[r][c]?.id === cardId) {
            if (!isPyramidFree(this.state.rows, r, c)) {
              return { changed: false, sound: 'invalid', toast: 'Bu kart örtülü.' };
            }
            target = { zone: 'pyramid', row: r, col: c };
            card = this.state.rows[r][c];
          }
        }
      }
    }
    if (!target || !card) return { changed: false };

    // Single-tap King (13) removes immediately!
    if (card.rank === 13) {
      this.selected = null;
      const { state: next, events } = pyramidGame.apply(this.state, { type: 'REMOVE_KING', target });
      if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
      this.history.push(this.state);
      this.state = next;
      return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'foundation' };
    }

    if (!this.selected) {
      this.selected = { cardId, target };
      return { changed: true, sound: 'flip' };
    }
    if (this.selected.cardId === cardId) {
      this.selected = null;
      return { changed: true, sound: 'slide' };
    }

    const { state: next, events } = pyramidGame.apply(this.state, {
      type: 'REMOVE_PAIR',
      a: this.selected.target,
      b: target,
    });
    this.selected = null;
    if (events.some((e) => e.type === 'INVALID_MOVE')) {
      return { changed: true, sound: 'invalid', toast: 'Toplamı 13 olmalı!' };
    }
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'foundation' };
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
    this.selected = null;
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = pyramidGame.legalMoves(this.state);
    const k = moves.find((m) => m.type === 'REMOVE_KING');
    if (k?.type === 'REMOVE_KING') {
      const id = k.target.zone === 'waste' ? this.state.waste.slice(-1)[0]?.id : k.target.zone === 'pyramid' ? this.state.rows[k.target.row][k.target.col]?.id : undefined;
      return { cardId: id, toast: 'İpucu: Serbest Papaz tek dokunuşla kalkar!' };
    }
    const pair = moves.find((m) => m.type === 'REMOVE_PAIR');
    if (pair?.type === 'REMOVE_PAIR') {
      const id = pair.a.zone === 'waste' ? this.state.waste.slice(-1)[0]?.id : pair.a.zone === 'pyramid' ? this.state.rows[pair.a.row][pair.a.col]?.id : undefined;
      return { cardId: id, toast: 'İpucu: Toplamı 13 yapan bir çift var!' };
    }
    if (moves.some((m) => m.type === 'DRAW')) return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    return null;
  }

  isOver() {
    return pyramidGame.isOver(this.state);
  }
}

// ============================================================
// 6. YUKON ADAPTER
// ============================================================
export class YukonAdapter implements PlayableGameAdapter {
  readonly id = 'yukon';
  private state!: YukonState;
  private history = new HistoryStack<YukonState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = yukonGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Yukon',
      subtitle: 'Yukon · Sırasız Yığın Taşıma',
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.16;
    const startX = -3 * pitch;
    const topZ = -2.18;
    const tabZ = -0.45;
    const maxZ = 3.2;

    const slots: SlotSpec[] = [
      ...SUIT_ICONS.map((lbl, f) => ({
        id: `foundation_${f}`,
        position: new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ),
        label: lbl,
      })),
      ...Array.from({ length: 7 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: 'K',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    for (let f = 0; f < 4; f++) {
      placePile(this.state.foundation[f], new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ), `foundation_${f}`, true, cards);
    }
    for (let c = 0; c < 7; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 6 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: YukonMove): ActionFeedback {
    const { state: next, events } = yukonGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : move.type === 'TABLEAU_TO_FOUNDATION' ? 'foundation' : 'place' };
  }

  onTapSlot(): ActionFeedback {
    return { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const col = this.state.tableau[fromCol];
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx === -1 || !col[idx].faceUp) continue;
      if (idx === col.length - 1) {
        for (let f = 0; f < 4; f++) if (canPlaceYukonFoundation(col[idx], this.state.foundation[f])) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
      }
      for (let toCol = 0; toCol < 7; toCol++) {
        if (toCol === fromCol || this.state.tableau[toCol].length === 0) continue;
        if (canPlaceYukonTableau(col[idx], this.state.tableau[toCol])) return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
      }
      for (let toCol = 0; toCol < 7; toCol++) {
        if (toCol !== fromCol && this.state.tableau[toCol].length === 0 && canPlaceYukonTableau(col[idx], this.state.tableau[toCol])) {
          return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
        }
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && col[idx].faceUp) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead = this.state.tableau.flat().find((c) => c.id === cardId);
    if (!lead) return [];
    const zones: string[] = [];
    if (stack.length === 1) {
      for (let f = 0; f < 4; f++) if (canPlaceYukonFoundation(lead, this.state.foundation[f])) zones.push(`foundation_${f}`);
    }
    for (let c = 0; c < 7; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (canPlaceYukonTableau(lead, this.state.tableau[c])) zones.push(`tableau_${c}`);
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (zoneId.startsWith('tableau_')) return this.state.tableau[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    if (zoneId.startsWith('foundation_')) return this.state.foundation[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    return null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    for (let c = 0; c < 7; c++) {
      const idx = this.state.tableau[c].findIndex((x) => x.id === cardIds[0]);
      if (idx !== -1) {
        if (targetZone.startsWith('foundation_') && idx === this.state.tableau[c].length - 1) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: Number(targetZone.split('_')[1]) });
        if (targetZone.startsWith('tableau_')) return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, cardIndex: idx, toCol: Number(targetZone.split('_')[1]) });
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = yukonGame.legalMoves(this.state);
    const f = moves.find((m) => m.type === 'TABLEAU_TO_FOUNDATION');
    if (f?.type === 'TABLEAU_TO_FOUNDATION') return { cardId: this.state.tableau[f.fromCol].slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    const t = moves.find((m) => m.type === 'TABLEAU_TO_TABLEAU');
    if (t?.type === 'TABLEAU_TO_TABLEAU') return { cardId: this.state.tableau[t.fromCol][t.cardIndex].id, zoneId: `tableau_${t.toCol}` };
    return null;
  }

  isOver() {
    return yukonGame.isOver(this.state);
  }
}

// ============================================================
// 7. GOLF ADAPTER
// ============================================================
export class GolfAdapter implements PlayableGameAdapter {
  readonly id = 'golf';
  private state!: GolfState;
  private history = new HistoryStack<GolfState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = golfGame.deal(seed, { wrap: true });
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Golf',
      subtitle: `Golf Solitaire · Kalan: ${this.state.tableau.flat().length} · Deste: ${this.state.stock.length}`,
      score: golfGame.score(this.state)[0],
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.16;
    const startX = -3 * pitch;
    const tabZ = -2.0;
    const bottomZ = 2.05;

    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(-1.1, 0.01, bottomZ), label: '↻' },
      { id: 'waste', position: new THREE.Vector3(0.4, 0.01, bottomZ), label: '' },
    ];
    const cards: CardPlacementSpec[] = [];
    for (let c = 0; c < 7; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, 1.0, `tableau_${c}`, cards);
    }
    placePile(this.state.stock, new THREE.Vector3(-1.1, 0.01, bottomZ), 'stock', false, cards);
    placePile(this.state.waste, new THREE.Vector3(0.4, 0.01, bottomZ), 'waste', true, cards);

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 6 * pitch + CARD_WIDTH * 0.56,
      minZ: tabZ - CARD_HEIGHT * 0.55,
      maxZ: bottomZ + CARD_HEIGHT * 0.55,
    });
    return { ...cam, slots, cards, tableauMaxZ: 2.6 };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId !== 'stock') return { changed: false };
    const { state: next, events } = golfGame.apply(this.state, { type: 'DRAW' });
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: 'slide' };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.onTapSlot('stock');
    for (let c = 0; c < 7; c++) {
      if (this.state.tableau[c].slice(-1)[0]?.id === cardId) {
        const { state: next, events } = golfGame.apply(this.state, { type: 'PLAY_COL', col: c });
        if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
        this.history.push(this.state);
        this.state = next;
        return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'foundation' };
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    for (const col of this.state.tableau) if (col.slice(-1)[0]?.id === cardId) return [cardId];
    return [];
  }
  getValidDropZones(): string[] {
    return ['waste'];
  }
  getDropTargetCard(zoneId: string): string | null {
    return zoneId === 'waste' ? this.state.waste.slice(-1)[0]?.id ?? null : null;
  }
  onDropStack(cardIds: string[]): ActionFeedback {
    return this.onTapCard(cardIds[0]);
  }
  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }
  onHint() {
    const moves = golfGame.legalMoves(this.state);
    const play = moves.find((m) => m.type === 'PLAY_COL');
    if (play?.type === 'PLAY_COL') return { cardId: this.state.tableau[play.col].slice(-1)[0].id, zoneId: 'waste' };
    if (moves.some((m) => m.type === 'DRAW')) return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    return null;
  }
  isOver() {
    return golfGame.isOver(this.state);
  }
}

// ============================================================
// 8. FORTY THIEVES ADAPTER
// ============================================================
export class FortyThievesAdapter implements PlayableGameAdapter {
  readonly id = 'forty-thieves';
  private state!: FortyThievesState;
  private history = new HistoryStack<FortyThievesState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = fortyThievesGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Forty Thieves',
      subtitle: `Forty Thieves · 2 Deste · Kalan: ${this.state.stock.length}`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.1;
    const startX = -4.5 * pitch;
    const topZ = -2.35;
    const tabZ = -0.6;
    const maxZ = 3.3;

    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(startX, 0.01, topZ), label: `${this.state.stock.length}` },
      ...Array.from({ length: 8 }, (_, f) => ({
        id: `foundation_${f}`,
        position: new THREE.Vector3(startX + (2 + f) * pitch, 0.01, topZ),
        label: SUIT_ICONS[f % 4],
      })),
      ...Array.from({ length: 10 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: '',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    placePile(this.state.stock, new THREE.Vector3(startX, 0.01, topZ), 'stock', false, cards);
    placePile(this.state.waste, new THREE.Vector3(startX + pitch, 0.01, topZ), 'waste', true, cards);
    for (let f = 0; f < 8; f++) {
      placePile(this.state.foundation[f], new THREE.Vector3(startX + (2 + f) * pitch, 0.01, topZ), `foundation_${f}`, true, cards);
    }
    for (let c = 0; c < 10; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 9 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: FortyThievesMove): ActionFeedback {
    const { state: next, events } = fortyThievesGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid', toast: events[0]?.reason };
    this.history.push(this.state);
    this.state = next;
    const toFound = move.type === 'WASTE_TO_FOUNDATION' || move.type === 'TABLEAU_TO_FOUNDATION';
    return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : toFound ? 'foundation' : 'place' };
  }

  onTapSlot(slotId: string): ActionFeedback {
    return slotId === 'stock' ? this.exec({ type: 'DRAW' }) : { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.exec({ type: 'DRAW' });
    if (this.state.waste.slice(-1)[0]?.id === cardId) {
      const top = this.state.waste.slice(-1)[0];
      for (let f = 0; f < 8; f++) if (canPlaceFortyFoundation(top, this.state.foundation[f])) return this.exec({ type: 'WASTE_TO_FOUNDATION', toFoundation: f });
      for (let c = 0; c < 10; c++) if (this.state.tableau[c].length > 0 && canPlaceFortyTableau(top, this.state.tableau[c])) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: c });
      for (let c = 0; c < 10; c++) if (this.state.tableau[c].length === 0) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: c });
      return { changed: false, sound: 'invalid' };
    }
    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const col = this.state.tableau[fromCol];
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx === -1) continue;
      if (idx === col.length - 1) {
        for (let f = 0; f < 8; f++) if (canPlaceFortyFoundation(col[idx], this.state.foundation[f])) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol, toFoundation: f });
      }
      for (let toCol = 0; toCol < 10; toCol++) {
        if (toCol === fromCol || this.state.tableau[toCol].length === 0) continue;
        if (col.length - idx <= maxFortyThievesMove(this.state, false) && canPlaceFortyTableau(col[idx], this.state.tableau[toCol])) {
          return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
        }
      }
      for (let toCol = 0; toCol < 10; toCol++) {
        if (toCol !== fromCol && this.state.tableau[toCol].length === 0 && col.length - idx <= maxFortyThievesMove(this.state, true)) {
          return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol, cardIndex: idx, toCol });
        }
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    if (this.state.waste.slice(-1)[0]?.id === cardId) return [cardId];
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && isSameSuitDescending(col.slice(idx))) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead = this.state.waste.find((c) => c.id === cardId) || this.state.tableau.flat().find((c) => c.id === cardId);
    if (!lead) return [];
    const zones: string[] = [];
    if (stack.length === 1) {
      for (let f = 0; f < 8; f++) if (canPlaceFortyFoundation(lead, this.state.foundation[f])) zones.push(`foundation_${f}`);
    }
    for (let c = 0; c < 10; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (stack.length <= maxFortyThievesMove(this.state, this.state.tableau[c].length === 0) && canPlaceFortyTableau(lead, this.state.tableau[c])) {
        zones.push(`tableau_${c}`);
      }
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (zoneId.startsWith('tableau_')) return this.state.tableau[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    if (zoneId.startsWith('foundation_')) return this.state.foundation[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    return null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    const lead = cardIds[0];
    if (this.state.waste.slice(-1)[0]?.id === lead) {
      if (targetZone.startsWith('foundation_')) return this.exec({ type: 'WASTE_TO_FOUNDATION', toFoundation: Number(targetZone.split('_')[1]) });
      if (targetZone.startsWith('tableau_')) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: Number(targetZone.split('_')[1]) });
    }
    for (let c = 0; c < 10; c++) {
      const idx = this.state.tableau[c].findIndex((x) => x.id === lead);
      if (idx !== -1) {
        if (targetZone.startsWith('foundation_') && idx === this.state.tableau[c].length - 1) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: Number(targetZone.split('_')[1]) });
        if (targetZone.startsWith('tableau_')) return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, cardIndex: idx, toCol: Number(targetZone.split('_')[1]) });
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = fortyThievesGame.legalMoves(this.state);
    const f = moves.find((m) => m.type === 'TABLEAU_TO_FOUNDATION' || m.type === 'WASTE_TO_FOUNDATION');
    if (f?.type === 'TABLEAU_TO_FOUNDATION') return { cardId: this.state.tableau[f.fromCol].slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    if (f?.type === 'WASTE_TO_FOUNDATION') return { cardId: this.state.waste.slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    if (moves.some((m) => m.type === 'DRAW')) return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    return null;
  }

  isOver() {
    return fortyThievesGame.isOver(this.state);
  }
}

// ============================================================
// 9. SCORPION ADAPTER
// ============================================================
export class ScorpionAdapter implements PlayableGameAdapter {
  readonly id = 'scorpion';
  private state!: ScorpionState;
  private history = new HistoryStack<ScorpionState>();

  deal(seed: number): void {
    this.history.clear();
    this.state = scorpionGame.deal(seed);
  }

  getHUD(): AdapterHUDInfo {
    return {
      title: 'Scorpion',
      subtitle: `Scorpion · ${this.state.completedSets}/4 Dizi · Yedek: ${this.state.reserve.length}`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.16;
    const startX = -3 * pitch;
    const topZ = -2.25;
    const tabZ = -0.5;
    const maxZ = 3.25;

    const slots: SlotSpec[] = [
      { id: 'reserve', position: new THREE.Vector3(startX, 0.01, topZ), label: `${this.state.reserve.length}` },
      ...Array.from({ length: 7 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + c * pitch, 0.01, tabZ),
        label: 'K',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    placePile(this.state.reserve, new THREE.Vector3(startX, 0.01, topZ), 'reserve', false, cards);
    for (let c = 0; c < 7; c++) {
      placeStackColumn(this.state.tableau[c], startX + c * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 6 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  onTapSlot(slotId: string): ActionFeedback {
    if (slotId !== 'reserve') return { changed: false };
    const { state: next, events } = scorpionGame.apply(this.state, { type: 'DEAL_RESERVE' });
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.history.push(this.state);
    this.state = next;
    return { changed: true, sound: 'flip' };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.reserve.some((c) => c.id === cardId)) return this.onTapSlot('reserve');
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const col = this.state.tableau[fromCol];
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx === -1 || !col[idx].faceUp) continue;
      for (let toCol = 0; toCol < 7; toCol++) {
        if (toCol === fromCol) continue;
        if (canPlaceScorpion(col[idx], this.state.tableau[toCol])) {
          const { state: next, events } = scorpionGame.apply(this.state, { type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
          if (!events.some((e) => e.type === 'INVALID_MOVE')) {
            this.history.push(this.state);
            this.state = next;
            return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'place' };
          }
        }
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    for (const col of this.state.tableau) {
      const idx = col.findIndex((c) => c.id === cardId);
      if (idx !== -1 && col[idx].faceUp) return col.slice(idx).map((c) => c.id);
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const lead = this.state.tableau.flat().find((c) => c.id === cardId);
    if (!lead || !lead.faceUp) return [];
    const zones: string[] = [];
    for (let c = 0; c < 7; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (canPlaceScorpion(lead, this.state.tableau[c])) zones.push(`tableau_${c}`);
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    return zoneId.startsWith('tableau_') ? this.state.tableau[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null : null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    if (!targetZone.startsWith('tableau_')) return { changed: false };
    const toCol = Number(targetZone.split('_')[1]);
    for (let fromCol = 0; fromCol < 7; fromCol++) {
      const idx = this.state.tableau[fromCol].findIndex((c) => c.id === cardIds[0]);
      if (idx !== -1) {
        const { state: next, events } = scorpionGame.apply(this.state, { type: 'MOVE_STACK', fromCol, cardIndex: idx, toCol });
        if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
        this.history.push(this.state);
        this.state = next;
        return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : 'place' };
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = scorpionGame.legalMoves(this.state);
    const m = moves.find((x) => x.type === 'MOVE_STACK');
    if (m?.type === 'MOVE_STACK') return { cardId: this.state.tableau[m.fromCol][m.cardIndex].id, zoneId: `tableau_${m.toCol}` };
    if (moves.some((x) => x.type === 'DEAL_RESERVE')) return { zoneId: 'reserve', toast: 'İpucu: 3 yedek kartı dağıt.' };
    return null;
  }

  isOver() {
    return scorpionGame.isOver(this.state);
  }
}

// ============================================================
// 10. CANFIELD ADAPTER
// ============================================================
export class CanfieldAdapter implements PlayableGameAdapter {
  readonly id = 'canfield';
  private state!: CanfieldState;
  private history = new HistoryStack<CanfieldState>();

  deal(seed: number, settings: UserSettings): void {
    this.history.clear();
    this.state = canfieldGame.deal(seed, { drawCount: settings.drawCount });
  }

  getHUD(): AdapterHUDInfo {
    const rankNames: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
    const baseStr = rankNames[this.state.baseRank] ?? String(this.state.baseRank);
    return {
      title: 'Canfield',
      subtitle: `Canfield · Temel: ${baseStr} · Yedek: ${this.state.reserve.length}`,
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo(),
      canHint: true,
      canAutoComplete: false,
    };
  }

  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec {
    const pitch = CARD_WIDTH + 0.2;
    const startX = -3 * pitch;
    const topZ = -2.1;
    const tabZ = -0.35;
    const maxZ = 3.0;

    const slots: SlotSpec[] = [
      { id: 'stock', position: new THREE.Vector3(startX, 0.01, topZ), label: '↻' },
      { id: 'reserve', position: new THREE.Vector3(startX, 0.01, tabZ), label: 'Y' },
      ...SUIT_ICONS.map((lbl, f) => ({
        id: `foundation_${f}`,
        position: new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ),
        label: lbl,
      })),
      ...Array.from({ length: 4 }, (_, c) => ({
        id: `tableau_${c}`,
        position: new THREE.Vector3(startX + (3 + c) * pitch, 0.01, tabZ),
        label: '',
      })),
    ];

    const cards: CardPlacementSpec[] = [];
    placePile(this.state.stock, new THREE.Vector3(startX, 0.01, topZ), 'stock', false, cards);
    placePile(this.state.waste, new THREE.Vector3(startX + pitch, 0.01, topZ), 'waste', true, cards, 3, 0.28);
    placePile(this.state.reserve, new THREE.Vector3(startX, 0.01, tabZ), 'reserve', null, cards);
    for (let f = 0; f < 4; f++) {
      placePile(this.state.foundation[f], new THREE.Vector3(startX + (3 + f) * pitch, 0.01, topZ), `foundation_${f}`, true, cards);
    }
    for (let c = 0; c < 4; c++) {
      placeStackColumn(this.state.tableau[c], startX + (3 + c) * pitch, tabZ, maxZ, `tableau_${c}`, cards);
    }

    const cam = solveSafeCamera(viewportW, viewportH, {
      minX: startX - CARD_WIDTH * 0.56,
      maxX: startX + 6 * pitch + CARD_WIDTH * 0.56,
      minZ: topZ - CARD_HEIGHT * 0.52,
      maxZ: maxZ + CARD_HEIGHT * 0.14,
    });
    return { ...cam, slots, cards, tableauMaxZ: maxZ };
  }

  private exec(move: CanfieldMove): ActionFeedback {
    const { state: next, events } = canfieldGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) return { changed: false, sound: 'invalid' };
    this.history.push(this.state);
    this.state = next;
    const toFound =
      move.type === 'RESERVE_TO_FOUNDATION' ||
      move.type === 'WASTE_TO_FOUNDATION' ||
      move.type === 'TABLEAU_TO_FOUNDATION';
    return { changed: true, sound: events.some((e) => e.type === 'WIN') ? 'win' : toFound ? 'foundation' : 'place' };
  }

  onTapSlot(slotId: string): ActionFeedback {
    return slotId === 'stock' ? this.exec({ type: 'DRAW' }) : { changed: false };
  }

  onTapCard(cardId: string): ActionFeedback {
    if (this.state.stock.some((c) => c.id === cardId)) return this.exec({ type: 'DRAW' });
    if (this.state.reserve.slice(-1)[0]?.id === cardId) {
      const top = this.state.reserve.slice(-1)[0];
      for (let f = 0; f < 4; f++) if (canPlaceCanfieldFoundation(top, this.state.foundation[f], this.state.baseRank)) return this.exec({ type: 'RESERVE_TO_FOUNDATION', toFoundation: f });
      for (let c = 0; c < 4; c++) if (canPlaceCanfieldTableau(top, this.state.tableau[c])) return this.exec({ type: 'RESERVE_TO_TABLEAU', toCol: c });
      return { changed: false, sound: 'invalid' };
    }
    if (this.state.waste.slice(-1)[0]?.id === cardId) {
      const top = this.state.waste.slice(-1)[0];
      for (let f = 0; f < 4; f++) if (canPlaceCanfieldFoundation(top, this.state.foundation[f], this.state.baseRank)) return this.exec({ type: 'WASTE_TO_FOUNDATION', toFoundation: f });
      for (let c = 0; c < 4; c++) if (canPlaceCanfieldTableau(top, this.state.tableau[c])) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: c });
      return { changed: false, sound: 'invalid' };
    }
    for (let c = 0; c < 4; c++) {
      const col = this.state.tableau[c];
      const idx = col.findIndex((x) => x.id === cardId);
      if (idx === -1) continue;
      if (idx === col.length - 1) {
        for (let f = 0; f < 4; f++) if (canPlaceCanfieldFoundation(col[idx], this.state.foundation[f], this.state.baseRank)) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: f });
      }
      for (let toCol = 0; toCol < 4; toCol++) {
        if (toCol !== c && this.state.tableau[toCol].length > 0 && canPlaceCanfieldTableau(col[0], this.state.tableau[toCol])) {
          return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, toCol });
        }
      }
    }
    return { changed: false, sound: 'invalid' };
  }

  getDraggableStack(cardId: string): string[] {
    if (this.state.reserve.slice(-1)[0]?.id === cardId || this.state.waste.slice(-1)[0]?.id === cardId) return [cardId];
    for (const col of this.state.tableau) {
      if (col.some((c) => c.id === cardId)) return col.map((c) => c.id); // whole column moves in Canfield
    }
    return [];
  }

  getValidDropZones(cardId: string): string[] {
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return [];
    const lead =
      this.state.reserve.find((c) => c.id === cardId) ||
      this.state.waste.find((c) => c.id === cardId) ||
      this.state.tableau.find((col) => col.some((x) => x.id === cardId))?.[0];
    if (!lead) return [];
    const zones: string[] = [];
    if (stack.length === 1) {
      for (let f = 0; f < 4; f++) if (canPlaceCanfieldFoundation(lead, this.state.foundation[f], this.state.baseRank)) zones.push(`foundation_${f}`);
    }
    for (let c = 0; c < 4; c++) {
      if (this.state.tableau[c].some((x) => x.id === cardId)) continue;
      if (canPlaceCanfieldTableau(lead, this.state.tableau[c])) zones.push(`tableau_${c}`);
    }
    return zones;
  }

  getDropTargetCard(zoneId: string): string | null {
    if (zoneId.startsWith('tableau_')) return this.state.tableau[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    if (zoneId.startsWith('foundation_')) return this.state.foundation[Number(zoneId.split('_')[1])]?.slice(-1)[0]?.id ?? null;
    return null;
  }

  onDropStack(cardIds: string[], targetZone: string): ActionFeedback {
    const lead = cardIds[0];
    if (this.state.reserve.slice(-1)[0]?.id === lead) {
      if (targetZone.startsWith('foundation_')) return this.exec({ type: 'RESERVE_TO_FOUNDATION', toFoundation: Number(targetZone.split('_')[1]) });
      if (targetZone.startsWith('tableau_')) return this.exec({ type: 'RESERVE_TO_TABLEAU', toCol: Number(targetZone.split('_')[1]) });
    }
    if (this.state.waste.slice(-1)[0]?.id === lead) {
      if (targetZone.startsWith('foundation_')) return this.exec({ type: 'WASTE_TO_FOUNDATION', toFoundation: Number(targetZone.split('_')[1]) });
      if (targetZone.startsWith('tableau_')) return this.exec({ type: 'WASTE_TO_TABLEAU', toCol: Number(targetZone.split('_')[1]) });
    }
    for (let c = 0; c < 4; c++) {
      if (this.state.tableau[c].some((x) => x.id === lead)) {
        if (targetZone.startsWith('foundation_')) return this.exec({ type: 'TABLEAU_TO_FOUNDATION', fromCol: c, toFoundation: Number(targetZone.split('_')[1]) });
        if (targetZone.startsWith('tableau_')) return this.exec({ type: 'TABLEAU_TO_TABLEAU', fromCol: c, toCol: Number(targetZone.split('_')[1]) });
      }
    }
    return { changed: false };
  }

  onUndo(): ActionFeedback {
    const prev = this.history.undo(this.state);
    if (!prev) return { changed: false };
    this.state = prev;
    return { changed: true, sound: 'slide' };
  }

  onHint() {
    const moves = canfieldGame.legalMoves(this.state);
    const f = moves.find((m) => m.type === 'RESERVE_TO_FOUNDATION' || m.type === 'TABLEAU_TO_FOUNDATION' || m.type === 'WASTE_TO_FOUNDATION');
    if (f?.type === 'RESERVE_TO_FOUNDATION') return { cardId: this.state.reserve.slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    if (f?.type === 'WASTE_TO_FOUNDATION') return { cardId: this.state.waste.slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    if (f?.type === 'TABLEAU_TO_FOUNDATION') return { cardId: this.state.tableau[f.fromCol].slice(-1)[0].id, zoneId: `foundation_${f.toFoundation}` };
    if (moves.some((m) => m.type === 'DRAW')) return { zoneId: 'stock', toast: 'İpucu: Desteden kart çek.' };
    return null;
  }

  isOver() {
    return canfieldGame.isOver(this.state);
  }
}
