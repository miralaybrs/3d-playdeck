import './ui/styles.css';
import { HistoryStack } from './engine/history';
import { randomSeed } from './engine/rng';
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
} from './games/solitaire/klondike';
import { PlatformService, SoundEngine, UserSettings } from './platform/platform';
import { ZoneId } from './render3d/LayoutSolver';
import { SceneManager } from './render3d/SceneManager';
import { UIManager } from './ui/UIManager';

class CardMasterApp {
  private platform = new PlatformService();
  private sound = new SoundEngine();
  private history = new HistoryStack<KlondikeState>();

  private settings!: UserSettings;
  private state!: KlondikeState;
  private scene!: SceneManager;
  private ui!: UIManager;

  private elapsedSeconds = 0;
  private timerInterval = 0;
  private autoCompleting = false;

  async start(): Promise<void> {
    await this.platform.init();
    this.settings = await this.platform.loadSettings();
    this.sound.enabled = this.settings.soundEnabled;

    const webglRoot = document.getElementById('webgl-container')!;
    const uiRoot = document.getElementById('ui-layer')!;

    this.ui = new UIManager(uiRoot, this.settings, {
      onStartFromSplash: () => {
        void this.startNewGame();
      },
      onUndo: () => this.handleUndo(),
      onHint: () => this.handleHint(),
      onNewDeal: () => this.startNewGame(),
      onAutoComplete: () => this.runAutoComplete(),
      onSelectGame: (id) => {
        if (id === 'klondike') {
          this.startNewGame();
        }
      },
      onUpdateSettings: (patch) => this.handleSettingsUpdate(patch),
    });

    this.scene = new SceneManager(webglRoot, {
      onTapStock: () => this.executeMove({ type: 'DRAW' }),
      onTapCard: (cardId) => this.handleSmartTap(cardId),
      onGetDraggableStack: (cardId) => this.getDraggableStack(cardId),
      onGetValidDropZones: (cardId) => this.getValidDropZones(cardId),
      onGetDropTargetCard: (zoneId) => this.getDropTargetCard(zoneId),
      onDropStack: (cardIds, zone) => this.handleDrop(cardIds, zone),
      onDealCardSound: () => this.sound.playCardSlide(),
    });

    this.scene.setTheme(this.settings.theme);
    await this.scene.preloadAssets(this.settings.cardBack);

    this.scene.setOnLayoutChanged(() => {
      if (this.state) {
        void this.scene.syncState(this.state, { instant: true });
      }
    });

    this.scene.setOnFps((fps) => this.ui.updateFps(fps));

    // Ready on splash screen — cards deal dramatically the moment user clicks BAŞLA!
    this.ui.setSplashReady();

    // Quick test shortcut (Shift+W) to preview the 3D victory waterfall & applause anytime
    window.addEventListener('keydown', (e) => {
      if (e.shiftKey && (e.key === 'W' || e.key === 'w') && this.state) {
        this.sound.playWin();
        void this.platform.haptic('heavy', this.settings.hapticsEnabled);
        this.onWin();
      }
    });
  }

  private async startNewGame(seed = randomSeed()): Promise<void> {
    this.autoCompleting = false;
    this.history.clear();
    this.state = klondikeGame.deal(seed, { drawCount: this.settings.drawCount });
    this.resetTimer();
    this.refreshHUD();
    this.sound.playCardFlip();
    await this.scene.syncState(this.state, { isNewDeal: true });
  }

  private resetTimer(): void {
    window.clearInterval(this.timerInterval);
    this.elapsedSeconds = 0;
    this.ui.updateTimer(0);
    this.timerInterval = window.setInterval(() => {
      if (!klondikeGame.isOver(this.state).over) {
        this.elapsedSeconds++;
        this.ui.updateTimer(this.elapsedSeconds);
      }
    }, 1000);
  }

  private refreshHUD(): void {
    this.ui.updateHUD({
      score: this.state.score,
      moves: this.state.moves,
      canUndo: this.history.canUndo() && !this.autoCompleting,
      canAutoComplete: canAutoCompleteKlondike(this.state) && !this.autoCompleting,
      drawCount: this.state.drawCount,
    });
  }

  private executeMove(move: KlondikeMove): boolean {
    if (this.autoCompleting && move.type !== 'TABLEAU_TO_FOUNDATION') return false;

    const { state: next, events } = klondikeGame.apply(this.state, move);
    if (events.some((e) => e.type === 'INVALID_MOVE')) {
      this.sound.playInvalid();
      void this.platform.haptic('light', this.settings.hapticsEnabled);
      void this.scene.syncState(this.state);
      return false;
    }

    this.history.push(this.state);
    this.state = next;

    // Audio & Haptic feedback based on GameEvents
    const wentToFoundation =
      move.type === 'WASTE_TO_FOUNDATION' || move.type === 'TABLEAU_TO_FOUNDATION';
    if (events.some((e) => e.type === 'WIN')) {
      this.sound.playWin();
      void this.platform.haptic('heavy', this.settings.hapticsEnabled);
    } else if (wentToFoundation) {
      this.sound.playFoundation();
      void this.platform.haptic('medium', this.settings.hapticsEnabled);
    } else if (move.type === 'DRAW') {
      this.sound.playCardSlide();
      void this.platform.haptic('light', this.settings.hapticsEnabled);
    } else {
      this.sound.playCardPlace();
      void this.platform.haptic('light', this.settings.hapticsEnabled);
    }

    this.refreshHUD();
    void this.scene.syncState(this.state);

    if (events.some((e) => e.type === 'WIN')) {
      this.onWin();
    }
    return true;
  }

  private handleSmartTap(cardId: string): void {
    if (this.autoCompleting) return;
    const move = findSmartTapMove(this.state, cardId);
    if (move) {
      this.executeMove(move);
    } else {
      this.sound.playInvalid();
      void this.platform.haptic('light', this.settings.hapticsEnabled);
      void this.scene.syncState(this.state);
    }
  }

  private getDraggableStack(cardId: string): string[] {
    if (this.autoCompleting) return [];
    // Waste top card
    if (this.state.waste.length > 0 && this.state.waste[this.state.waste.length - 1].id === cardId) {
      return [cardId];
    }
    // Foundation top card
    for (let f = 0; f < 4; f++) {
      const pile = this.state.foundation[f];
      if (pile.length > 0 && pile[pile.length - 1].id === cardId) {
        return [cardId];
      }
    }
    // Tableau face-up stack
    for (let c = 0; c < 7; c++) {
      const col = this.state.tableau[c];
      const idx = col.findIndex((card) => card.id === cardId);
      if (idx !== -1 && col[idx].faceUp) {
        return col.slice(idx).map((card) => card.id);
      }
    }
    return [];
  }

  private getDropTargetCard(zoneId: ZoneId): string | null {
    if (zoneId.startsWith('tableau_')) {
      const col = this.state.tableau[Number(zoneId.split('_')[1])];
      return col && col.length > 0 ? col[col.length - 1].id : null;
    }
    if (zoneId.startsWith('foundation_')) {
      const pile = this.state.foundation[Number(zoneId.split('_')[1])];
      return pile && pile.length > 0 ? pile[pile.length - 1].id : null;
    }
    return null;
  }

  private getValidDropZones(cardId: string): ZoneId[] {
    const zones: ZoneId[] = [];
    const stack = this.getDraggableStack(cardId);
    if (stack.length === 0) return zones;

    const leadCard = this.findCardById(cardId);
    if (!leadCard) return zones;

    // Can drop on foundation only if single card
    if (stack.length === 1) {
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(leadCard, this.state.foundation[f])) {
          zones.push(`foundation_${f}` as ZoneId);
        }
      }
    }
    // Can drop on tableau
    for (let c = 0; c < 7; c++) {
      // Skip own column
      if (this.state.tableau[c].some((card) => card.id === cardId)) continue;
      if (canPlaceOnTableau(leadCard, this.state.tableau[c])) {
        zones.push(`tableau_${c}` as ZoneId);
      }
    }
    return zones;
  }

  private handleDrop(cardIds: string[], targetZone: ZoneId): boolean {
    const leadId = cardIds[0];
    if (targetZone === 'stock' || targetZone === 'waste') {
      void this.scene.syncState(this.state);
      return false;
    }

    // Locate source
    if (this.state.waste.length > 0 && this.state.waste[this.state.waste.length - 1].id === leadId) {
      if (targetZone.startsWith('foundation_')) {
        return this.executeMove({
          type: 'WASTE_TO_FOUNDATION',
          toFoundation: Number(targetZone.split('_')[1]),
        });
      }
      if (targetZone.startsWith('tableau_')) {
        return this.executeMove({
          type: 'WASTE_TO_TABLEAU',
          toCol: Number(targetZone.split('_')[1]),
        });
      }
    }

    for (let c = 0; c < 7; c++) {
      const idx = this.state.tableau[c].findIndex((card) => card.id === leadId);
      if (idx !== -1) {
        if (targetZone.startsWith('foundation_') && idx === this.state.tableau[c].length - 1) {
          return this.executeMove({
            type: 'TABLEAU_TO_FOUNDATION',
            fromCol: c,
            toFoundation: Number(targetZone.split('_')[1]),
          });
        }
        if (targetZone.startsWith('tableau_')) {
          return this.executeMove({
            type: 'TABLEAU_TO_TABLEAU',
            fromCol: c,
            cardIndex: idx,
            toCol: Number(targetZone.split('_')[1]),
          });
        }
      }
    }

    for (let f = 0; f < 4; f++) {
      const pile = this.state.foundation[f];
      if (pile.length > 0 && pile[pile.length - 1].id === leadId) {
        if (targetZone.startsWith('tableau_')) {
          return this.executeMove({
            type: 'FOUNDATION_TO_TABLEAU',
            fromFoundation: f,
            toCol: Number(targetZone.split('_')[1]),
          });
        }
      }
    }

    void this.scene.syncState(this.state);
    return false;
  }

  private findCardById(cardId: string) {
    return (
      this.state.waste.find((c) => c.id === cardId) ||
      this.state.tableau.flat().find((c) => c.id === cardId) ||
      this.state.foundation.flat().find((c) => c.id === cardId)
    );
  }

  private handleUndo(): void {
    if (this.autoCompleting) return;
    const prev = this.history.undo(this.state);
    if (!prev) return;
    this.state = prev;
    this.sound.playCardSlide();
    void this.platform.haptic('light', this.settings.hapticsEnabled);
    this.refreshHUD();
    void this.scene.syncState(this.state);
  }

  private handleHint(): void {
    if (this.autoCompleting) return;
    const hint = getKlondikeHint(this.state);
    if (!hint) {
      this.ui.showToast('Uygun hamle kalmadı — Yeni el dağıtabilirsin.');
      this.sound.playInvalid();
      return;
    }

    this.sound.playCardFlip();
    if (hint.type === 'DRAW') {
      this.scene.showHintPulse(undefined, 'stock');
      this.ui.showToast('İpucu: Desteden kart çek.');
    } else if (hint.type === 'WASTE_TO_FOUNDATION') {
      const card = this.state.waste[this.state.waste.length - 1];
      this.scene.showHintPulse(card.id, `foundation_${hint.toFoundation}` as ZoneId);
    } else if (hint.type === 'WASTE_TO_TABLEAU') {
      const card = this.state.waste[this.state.waste.length - 1];
      this.scene.showHintPulse(card.id, `tableau_${hint.toCol}` as ZoneId);
    } else if (hint.type === 'TABLEAU_TO_FOUNDATION') {
      const col = this.state.tableau[hint.fromCol];
      this.scene.showHintPulse(col[col.length - 1].id, `foundation_${hint.toFoundation}` as ZoneId);
    } else if (hint.type === 'TABLEAU_TO_TABLEAU') {
      const card = this.state.tableau[hint.fromCol][hint.cardIndex];
      this.scene.showHintPulse(card.id, `tableau_${hint.toCol}` as ZoneId);
    }
  }

  private async runAutoComplete(): Promise<void> {
    if (this.autoCompleting) return;
    this.autoCompleting = true;
    this.refreshHUD();

    const step = () => {
      if (!this.autoCompleting) return;
      const nextMove = getNextAutoCompleteMove(this.state);
      if (!nextMove) {
        this.autoCompleting = false;
        this.refreshHUD();
        return;
      }
      this.executeMove(nextMove);
      if (!klondikeGame.isOver(this.state).won) {
        window.setTimeout(step, 95);
      } else {
        this.autoCompleting = false;
      }
    };
    step();
  }

  private onWin(): void {
    window.clearInterval(this.timerInterval);
    this.scene.playWinCelebration();
    const m = Math.floor(this.elapsedSeconds / 60);
    const s = this.elapsedSeconds % 60;
    const timeText = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    window.setTimeout(() => {
      this.ui.openWinModal({
        score: this.state.score,
        moves: this.state.moves,
        timeText,
      });
    }, 850);
  }

  private async handleSettingsUpdate(patch: Partial<UserSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    this.sound.enabled = this.settings.soundEnabled;
    this.ui.syncSettings(this.settings);
    await this.platform.saveSettings(this.settings);

    if (patch.theme) {
      this.scene.setTheme(patch.theme);
    }
    if (patch.cardBack) {
      await this.scene.setCardBack(patch.cardBack);
    }
    if (patch.drawCount) {
      this.ui.showToast(`${patch.drawCount} Kart modu yeni elde aktif olacak.`);
    }
  }
}

const app = new CardMasterApp();
void app.start();
