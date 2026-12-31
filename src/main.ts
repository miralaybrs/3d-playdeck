import './ui/styles.css';
import { randomSeed } from './engine/rng';
import { ActionFeedback, PlayableGameAdapter } from './engine/sceneSpec';
import { createGameAdapter } from './games/registry';
import { getDict } from './i18n/i18n';
import { PlatformService, SoundEngine, UserSettings } from './platform/platform';
import { SceneManager } from './render3d/SceneManager';
import { UIManager } from './ui/UIManager';

class PlayDeck3DApp {
  private platform = new PlatformService();
  private sound = new SoundEngine();

  private settings!: UserSettings;
  private adapter: PlayableGameAdapter = createGameAdapter('klondike');
  private scene!: SceneManager;
  private ui!: UIManager;

  private elapsedSeconds = 0;
  private timerInterval = 0;
  private autoCompleting = false;
  private hasStarted = false;

  async start(): Promise<void> {
    await this.platform.init();
    this.settings = await this.platform.loadSettings();
    this.sound.enabled = this.settings.soundEnabled;

    const webglRoot = document.getElementById('webgl-container')!;
    const uiRoot = document.getElementById('ui-layer')!;

    this.ui = new UIManager(uiRoot, this.settings, {
      onStartFromSplash: () => {
        this.hasStarted = true;
        void this.startNewGame();
      },
      onUndo: () => this.applyFeedback(this.adapter.onUndo()),
      onHint: () => this.handleHint(),
      onNewDeal: () => void this.startNewGame(),
      onAutoComplete: () => this.runAutoComplete(),
      onExtraAction: (actionId) => {
        if (this.adapter.onExtraAction) {
          this.applyFeedback(this.adapter.onExtraAction(actionId));
        }
      },
      onSelectGame: (gameId) => void this.switchGame(gameId),
      onUpdateSettings: (patch) => void this.handleSettingsUpdate(patch),
    });

    this.scene = new SceneManager(webglRoot, {
      onTapSlot: (slotId) => this.applyFeedback(this.adapter.onTapSlot(slotId)),
      onTapCard: (cardId) => this.applyFeedback(this.adapter.onTapCard(cardId)),
      onGetDraggableStack: (cardId) => this.adapter.getDraggableStack(cardId),
      onGetValidDropZones: (cardId) => this.adapter.getValidDropZones(cardId),
      onGetDropTargetCard: (zoneId) => this.adapter.getDropTargetCard(zoneId),
      onDropStack: (cardIds, zone) => {
        if (zone === '__cancel__') {
          void this.syncScene(false);
          return false;
        }
        const fb = this.adapter.onDropStack(cardIds, zone);
        this.applyFeedback(fb);
        return fb.changed;
      },
      onDealCardSound: () => this.sound.playCardSlide(),
    });

    this.scene.setTheme(this.settings.theme);
    await this.scene.preloadAssets(this.settings.cardBack);

    this.scene.setOnLayoutChanged(() => {
      if (this.hasStarted) {
        void this.syncScene(true);
      }
    });

    this.scene.setOnFps((fps) => this.ui.updateFps(fps));
    this.ui.setSplashReady();

    // Quick test shortcut (Shift+W) to preview 3D victory waterfall & applause anytime
    window.addEventListener('keydown', (e) => {
      if (e.shiftKey && (e.key === 'W' || e.key === 'w') && this.hasStarted) {
        this.sound.playWin();
        void this.platform.haptic('heavy', this.settings.hapticsEnabled);
        this.triggerEndOverlay({ won: true, title: 'TEBRİKLER!', subtitle: '3D Zafer Şöleni!' });
      }
    });
  }

  private async switchGame(gameId: string): Promise<void> {
    this.autoCompleting = false;
    this.adapter = createGameAdapter(gameId);
    this.ui.setCurrentGame(gameId);
    this.hasStarted = true;
    await this.startNewGame();
  }

  private async startNewGame(seed = randomSeed()): Promise<void> {
    this.autoCompleting = false;
    this.adapter.deal(seed, this.settings);
    this.resetTimer();
    this.refreshHUD();
    this.sound.playCardFlip();
    const { width, height } = this.scene.getViewportSize();
    const spec = this.adapter.getBoardSpec(width, height);
    await this.scene.syncBoardSpec(spec, { isNewDeal: true });
  }

  private async syncScene(instant = false): Promise<void> {
    const { width, height } = this.scene.getViewportSize();
    const spec = this.adapter.getBoardSpec(width, height);
    await this.scene.syncBoardSpec(spec, { instant });
  }

  private resetTimer(): void {
    window.clearInterval(this.timerInterval);
    this.elapsedSeconds = 0;
    this.ui.updateTimer(0);
    this.timerInterval = window.setInterval(() => {
      if (!this.adapter.isOver().over) {
        this.elapsedSeconds++;
        this.ui.updateTimer(this.elapsedSeconds);
      }
    }, 1000);
  }

  private refreshHUD(): void {
    this.ui.updateHUD(this.adapter.getHUD());
  }

  private applyFeedback(fb: ActionFeedback): void {
    if (fb.toast) this.ui.showToast(fb.toast);

    switch (fb.sound) {
      case 'win':
        this.sound.playWin();
        void this.platform.haptic('heavy', this.settings.hapticsEnabled);
        break;
      case 'foundation':
        this.sound.playFoundation();
        void this.platform.haptic('medium', this.settings.hapticsEnabled);
        break;
      case 'slide':
        this.sound.playCardSlide();
        void this.platform.haptic('light', this.settings.hapticsEnabled);
        break;
      case 'flip':
        this.sound.playCardFlip();
        void this.platform.haptic('light', this.settings.hapticsEnabled);
        break;
      case 'place':
        this.sound.playCardPlace();
        void this.platform.haptic('light', this.settings.hapticsEnabled);
        break;
      case 'invalid':
        this.sound.playInvalid();
        void this.platform.haptic('light', this.settings.hapticsEnabled);
        break;
    }

    this.refreshHUD();
    const { width, height } = this.scene.getViewportSize();
    const spec = this.adapter.getBoardSpec(width, height);
    void this.scene.syncBoardSpec(spec, { isNewDeal: fb.dealAnimation });

    const status = this.adapter.isOver();
    if (fb.changed && status.over) {
      this.triggerEndOverlay(status);
    }
  }

  private handleHint(): void {
    if (this.autoCompleting) return;
    const hint = this.adapter.onHint();
    if (!hint) {
      this.ui.showToast(getDict(this.settings.language).noHintToast);
      this.sound.playInvalid();
      return;
    }
    this.sound.playCardFlip();
    if (hint.toast) this.ui.showToast(hint.toast);
    this.scene.showHintPulse(hint.cardId, hint.zoneId);
  }

  private runAutoComplete(): void {
    if (this.autoCompleting || !this.adapter.onAutoStep) return;
    this.autoCompleting = true;

    const step = () => {
      if (!this.autoCompleting || !this.adapter.onAutoStep) return;
      const fb = this.adapter.onAutoStep();
      if (!fb || !fb.changed) {
        this.autoCompleting = false;
        this.refreshHUD();
        return;
      }
      this.applyFeedback(fb);
      if (!this.adapter.isOver().over) {
        window.setTimeout(step, 110);
      } else {
        this.autoCompleting = false;
      }
    };
    step();
  }

  private triggerEndOverlay(status: { won?: boolean; title?: string; subtitle?: string }): void {
    this.autoCompleting = false;
    window.clearInterval(this.timerInterval);
    if (status.won !== false) {
      this.scene.playWinCelebration();
    }
    const hud = this.adapter.getHUD();
    const m = Math.floor(this.elapsedSeconds / 60);
    const s = this.elapsedSeconds % 60;
    const timeText = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    window.setTimeout(() => {
      this.ui.openWinModal({
        score: hud.score,
        moves: hud.moves,
        timeText,
        title: status.title,
        subtitle: status.subtitle ?? `${hud.title} tamamlandı!`,
        won: status.won,
      });
    }, status.won !== false ? 950 : 350);
  }

  private async handleSettingsUpdate(patch: Partial<UserSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    this.sound.enabled = this.settings.soundEnabled;
    this.ui.syncSettings(this.settings);
    await this.platform.saveSettings(this.settings);

    if (patch.theme) this.scene.setTheme(patch.theme);
    if (patch.cardBack) await this.scene.setCardBack(patch.cardBack);
    if (patch.drawCount) {
      this.ui.showToast(getDict(this.settings.language).drawModeToast);
    }
  }
}

const app = new PlayDeck3DApp();
void app.start();
