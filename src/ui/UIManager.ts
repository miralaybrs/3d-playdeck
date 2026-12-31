import { createIcons, LayoutGrid, Settings, Undo2, Lightbulb, RotateCw, Sparkles, X, Play, ExternalLink, Maximize2, HelpCircle } from 'lucide';
import { AdapterHUDInfo } from '../engine/sceneSpec';
import { GAME_CATALOG } from '../engine/types';
import { getGameGuide } from '../games/gameGuides';
import { getDict, LANGUAGES, setLanguage } from '../i18n/i18n';
import { CardBackId, LanguageCode, TableThemeId, UserSettings } from '../platform/platform';
import { TABLE_THEMES } from '../render3d/TableThemes';

export interface UICallbacks {
  onStartFromSplash: () => void;
  onUndo: () => void;
  onHint: () => void;
  onNewDeal: () => void;
  onAutoComplete: () => void;
  onExtraAction: (actionId: string) => void;
  onSelectGame: (gameId: string) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
}

export class UIManager {
  private root: HTMLElement;
  private callbacks: UICallbacks;
  private settings: UserSettings;

  private scoreEl!: HTMLElement;
  private movesEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private undoBtn!: HTMLButtonElement;
  private hintBtn!: HTMLButtonElement;
  private autoBtn!: HTMLButtonElement;
  private bannerEl!: HTMLElement;
  private extraBarEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private modalHost!: HTMLElement;
  private splashEl!: HTMLElement;
  private splashStartBtn!: HTMLButtonElement;
  private fpsEl!: HTMLElement;
  private currentGameId = 'klondike';
  private toastTimer = 0;

  constructor(root: HTMLElement, initialSettings: UserSettings, callbacks: UICallbacks) {
    this.root = root;
    this.settings = { ...initialSettings };
    setLanguage(this.settings.language);
    this.callbacks = callbacks;
    this.renderBase();
  }

  private buildFallingCardsHtml(): string {
    const sampleCards = [
      'S_1', 'H_13', 'D_12', 'C_11', 'H_1', 'S_13', 'D_1', 'C_13',
      'H_12', 'S_11', 'D_13', 'C_1', 'back_red', 'back_blue', 'H_10',
      'S_12', 'D_11', 'C_12', 'H_11', 'S_10', 'back_red', 'back_blue',
    ];
    // 3 camera depth planes: far (blurred small), mid (razor-sharp hero), near (bokeh foreground)
    return sampleCards
      .map((cardKey, idx) => {
        const layer = idx % 3 === 0 ? 'near' : idx % 3 === 1 ? 'mid' : 'far';
        const left = ((idx * 17 + 7) % 94) + 3;
        const duration = layer === 'near' ? 7.5 + (idx % 4) * 1.1 : layer === 'mid' ? 10.5 + (idx % 5) * 1.3 : 14 + (idx % 5) * 1.5;
        const delay = -((idx * 1.37) % duration);
        const spin = idx % 2 === 0 ? 1 : -1;
        return `
          <div class="falling-card layer-${layer}" style="left:${left}%; animation-duration:${duration}s; animation-delay:${delay}s; --spin-dir:${spin};">
            <img src="./cards/${cardKey}.svg" alt="" draggable="false" />
          </div>
        `;
      })
      .join('');
  }

  private renderBase(): void {
    const d = getDict(this.settings.language);
    const splashLangPills = LANGUAGES.map(
      (l) =>
        `<button class="splash-lang-btn ${this.settings.language === l.code ? 'active' : ''}" data-splash-lang="${l.code}">${l.short}</button>`
    ).join('');

    this.root.innerHTML = `
      <div class="splash-screen" id="splash-screen">
        <div class="splash-cards-stage" aria-hidden="true">
          ${this.buildFallingCardsHtml()}
        </div>
        <div class="splash-vignette"></div>
        <div class="splash-center">
          <div class="splash-logo-wrap">
            <div class="splash-logo-halo"></div>
            <img class="splash-logo" src="./logo.png" alt="3D PlayDeck Card Games" draggable="false" />
          </div>
          <button class="splash-start-btn liquid-glass" id="btn-splash-start" disabled>
            <i data-lucide="play"></i>
            <span id="splash-btn-label">${d.loading}</span>
          </button>
          <div class="splash-lang-row liquid-glass" id="splash-lang-row">${splashLangPills}</div>
          <div class="splash-credit">HAKAN GERMAN · www.markadestek.com</div>
        </div>
      </div>

      <header class="hud-top">
        <div class="hud-brand">
          <button class="icon-btn liquid-glass" id="btn-menu" title="${d.gamesTitle}" aria-label="${d.gamesTitle}">
            <i data-lucide="layout-grid"></i>
          </button>
          <div class="brand-pill liquid-glass">
            <img class="hud-logo" src="./logo.png" alt="3D PlayDeck" draggable="false" />
            <div>
              <h1 class="brand-title">3D PLAYDECK</h1>
              <span class="brand-sub" id="game-subtitle">Klondike Solitaire · 1 Kart</span>
            </div>
          </div>
        </div>

        <div class="hud-stats liquid-glass" aria-label="Stats">
          <div class="stat-item">
            <span class="stat-label" id="lbl-score">${d.score}</span>
            <span class="stat-value accent" id="stat-score">0</span>
          </div>
          <div class="stat-item">
            <span class="stat-label" id="lbl-moves">${d.moves}</span>
            <span class="stat-value" id="stat-moves">0</span>
          </div>
          <div class="stat-item">
            <span class="stat-label" id="lbl-time">${d.time}</span>
            <span class="stat-value" id="stat-timer">00:00</span>
          </div>
        </div>

        <div class="hud-right">
          <button class="icon-btn liquid-glass" id="btn-help" title="${d.howToPlay}" aria-label="${d.howToPlay}">
            <i data-lucide="help-circle"></i>
          </button>
          <button class="icon-btn liquid-glass" id="btn-fullscreen" title="Fullscreen" aria-label="Fullscreen">
            <i data-lucide="maximize-2"></i>
          </button>
          <button class="icon-btn liquid-glass" id="btn-settings" title="${d.settingsTitle}" aria-label="${d.settingsTitle}">
            <i data-lucide="settings"></i>
          </button>
        </div>
      </header>

      <div class="fps-badge liquid-glass" id="fps-badge" aria-label="FPS">-- FPS</div>
      <div class="context-banner liquid-glass hidden" id="context-banner"></div>
      <div class="extra-actions-bar hidden" id="extra-actions-bar"></div>
      <div class="toast liquid-glass" id="toast"></div>
      <div id="modal-host"></div>

      <footer class="hud-bottom">
        <div class="dock-capsule liquid-glass">
          <button class="action-btn" id="btn-undo" disabled>
            <i data-lucide="undo-2"></i>
            <span id="lbl-undo">${d.undo}</span>
          </button>
          <button class="action-btn" id="btn-hint">
            <i data-lucide="lightbulb"></i>
            <span id="lbl-hint">${d.hint}</span>
          </button>
          <button class="action-btn primary hidden" id="btn-auto">
            <i data-lucide="sparkles"></i>
            <span id="lbl-finish">${d.finish}</span>
          </button>
          <button class="action-btn" id="btn-new">
            <i data-lucide="rotate-cw"></i>
            <span id="lbl-new">${d.newDeal}</span>
          </button>
        </div>
      </footer>
    `;

    createIcons({
      icons: { LayoutGrid, Settings, Undo2, Lightbulb, RotateCw, Sparkles, X, Play, ExternalLink, Maximize2, HelpCircle },
    });

    this.scoreEl = this.root.querySelector('#stat-score')!;
    this.movesEl = this.root.querySelector('#stat-moves')!;
    this.timerEl = this.root.querySelector('#stat-timer')!;
    this.undoBtn = this.root.querySelector('#btn-undo')!;
    this.hintBtn = this.root.querySelector('#btn-hint')!;
    this.autoBtn = this.root.querySelector('#btn-auto')!;
    this.bannerEl = this.root.querySelector('#context-banner')!;
    this.extraBarEl = this.root.querySelector('#extra-actions-bar')!;
    this.toastEl = this.root.querySelector('#toast')!;
    this.modalHost = this.root.querySelector('#modal-host')!;
    this.splashEl = this.root.querySelector('#splash-screen')!;
    this.splashStartBtn = this.root.querySelector('#btn-splash-start')!;
    this.fpsEl = this.root.querySelector('#fps-badge')!;

    this.splashStartBtn.addEventListener('click', () => {
      // Request fullscreen on any device/browser that supports Fullscreen API
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        (docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.())?.catch(() => {});
      }
      this.splashEl.classList.add('splash-exit');
      this.callbacks.onStartFromSplash();
      setTimeout(() => this.splashEl.remove(), 520);
    });

    this.root.querySelector('#btn-help')!.addEventListener('click', () => this.openHowToPlayModal());
    this.root.querySelector('#btn-fullscreen')!.addEventListener('click', () => this.toggleFullscreen());

    this.root.querySelectorAll<HTMLButtonElement>('[data-splash-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const language = btn.dataset.splashLang as LanguageCode;
        this.settings.language = language;
        setLanguage(language);
        this.applyLanguageToHUD();
        this.callbacks.onUpdateSettings({ language });
        this.root.querySelectorAll<HTMLButtonElement>('[data-splash-lang]').forEach((b) => {
          b.classList.toggle('active', b.dataset.splashLang === language);
        });
      });
    });

    this.root.querySelector('#btn-menu')!.addEventListener('click', () => this.openGamesModal());
    this.root.querySelector('#btn-settings')!.addEventListener('click', () => this.openSettingsModal());
    this.undoBtn.addEventListener('click', () => this.callbacks.onUndo());
    this.root.querySelector('#btn-hint')!.addEventListener('click', () => this.callbacks.onHint());
    this.autoBtn.addEventListener('click', () => this.callbacks.onAutoComplete());
    this.root.querySelector('#btn-new')!.addEventListener('click', () => this.callbacks.onNewDeal());
  }

  setSplashReady(): void {
    this.splashStartBtn.disabled = false;
    const lbl = this.root.querySelector('#splash-btn-label');
    if (lbl) lbl.textContent = getDict(this.settings.language).start;
  }

  applyLanguageToHUD(): void {
    const d = getDict(this.settings.language);
    const setText = (sel: string, val: string) => {
      const el = this.root.querySelector(sel);
      if (el) el.textContent = val;
    };
    setText('#lbl-score', d.score);
    setText('#lbl-moves', d.moves);
    setText('#lbl-time', d.time);
    setText('#lbl-undo', d.undo);
    setText('#lbl-hint', d.hint);
    setText('#lbl-finish', d.finish);
    setText('#lbl-new', d.newDeal);
    if (this.splashStartBtn && !this.splashStartBtn.disabled) {
      setText('#splash-btn-label', d.start);
    }
  }

  updateHUD(info: AdapterHUDInfo): void {
    this.scoreEl.textContent = String(info.score);
    this.movesEl.textContent = String(info.moves);
    this.undoBtn.disabled = !info.canUndo;
    this.hintBtn.classList.toggle('hidden', !info.canHint);
    this.autoBtn.classList.toggle('hidden', !info.canAutoComplete);
    const sub = this.root.querySelector('#game-subtitle');
    if (sub) sub.textContent = info.subtitle;

    if (info.bannerText) {
      this.bannerEl.textContent = info.bannerText;
      this.bannerEl.classList.remove('hidden');
    } else {
      this.bannerEl.classList.add('hidden');
    }

    if (info.extraActions && info.extraActions.length > 0) {
      this.extraBarEl.innerHTML = info.extraActions
        .map(
          (a) =>
            `<button class="action-btn liquid-glass ${a.primary ? 'primary' : ''}" data-extra-id="${a.id}" ${
              a.disabled ? 'disabled' : ''
            }>${a.label}</button>`
        )
        .join('');
      this.extraBarEl.classList.remove('hidden');
      this.extraBarEl.querySelectorAll<HTMLButtonElement>('[data-extra-id]').forEach((btn) => {
        btn.addEventListener('click', () => this.callbacks.onExtraAction(btn.dataset.extraId!));
      });
    } else {
      this.extraBarEl.innerHTML = '';
      this.extraBarEl.classList.add('hidden');
    }
  }

  updateTimer(seconds: number): void {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    this.timerEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  syncSettings(settings: UserSettings): void {
    this.settings = { ...settings };
    setLanguage(this.settings.language);
    this.applyLanguageToHUD();
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('show');
    }, 2200);
  }

  updateFps(fps: number): void {
    this.fpsEl.textContent = `${fps} FPS`;
    this.fpsEl.classList.toggle('fps-good', fps >= 50);
    this.fpsEl.classList.toggle('fps-mid', fps >= 30 && fps < 50);
    this.fpsEl.classList.toggle('fps-low', fps < 30);
  }

  private toggleFullscreen(): void {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const d = getDict(this.settings.language);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (docEl.requestFullscreen) {
      docEl.requestFullscreen().catch(() => {
        this.showToast(d.iosFullscreenToast);
      });
    } else if (docEl.webkitRequestFullscreen) {
      docEl.webkitRequestFullscreen().catch(() => {
        this.showToast(d.iosFullscreenToast);
      });
    } else {
      this.showToast(d.iosFullscreenToast);
    }
  }

  closeModal(): void {
    const backdrop = this.modalHost.querySelector('.modal-backdrop');
    if (!backdrop) {
      this.modalHost.innerHTML = '';
      return;
    }
    if (backdrop.classList.contains('closing')) return;
    backdrop.classList.add('closing');
    window.setTimeout(() => {
      if (this.modalHost.contains(backdrop)) {
        this.modalHost.innerHTML = '';
      }
    }, 220);
  }

  setCurrentGame(gameId: string): void {
    this.currentGameId = gameId;
  }

  openHowToPlayModal(gameId = this.currentGameId): void {
    const d = getDict(this.settings.language);
    const meta = GAME_CATALOG.find((g) => g.id === gameId) ?? GAME_CATALOG[0];
    const guide = getGameGuide(meta.id, this.settings.language);
    const localizedTitle = d.gameTitles[meta.id] ?? meta.title;
    const rulesHtml = guide.rules.map((r) => `<li>${r}</li>`).join('');

    this.modalHost.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card guide-modal-card" style="--game-color: ${meta.color};">
          <div class="modal-header">
            <div class="guide-header-left">
              <div class="guide-icon-wrap">
                <img src="${meta.iconUrl}" alt="${localizedTitle}" />
              </div>
              <div>
                <div class="guide-kicker">${d.howToPlay}</div>
                <h2 class="modal-title" style="color: ${meta.color};">${localizedTitle}</h2>
              </div>
            </div>
            <button class="icon-btn liquid-glass" id="modal-close" aria-label="Close">
              <i data-lucide="x"></i>
            </button>
          </div>

          <div class="guide-section">
            <div class="guide-section-title">${d.guideGoal}</div>
            <p class="guide-text">${guide.goal}</p>
          </div>

          <div class="guide-section">
            <div class="guide-section-title">${d.guideSetup}</div>
            <p class="guide-text">${guide.setup}</p>
          </div>

          <div class="guide-section">
            <div class="guide-section-title">${d.guideRules}</div>
            <ul class="guide-list">${rulesHtml}</ul>
          </div>

          <div class="guide-section">
            <div class="guide-section-title">${d.guideScoring}</div>
            <p class="guide-text">${guide.scoring}</p>
          </div>

          <div class="guide-tip">
            <span class="guide-tip-label">${d.guideTip}</span> ${guide.tip}
          </div>

          <div style="display:flex; justify-content:flex-end; margin-top:16px;">
            <button class="action-btn primary" id="guide-ok">${d.guideOk}</button>
          </div>
        </div>
      </div>
    `;
    createIcons({ icons: { X } });

    this.modalHost.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());
    this.modalHost.querySelector('#guide-ok')!.addEventListener('click', () => this.closeModal());
    this.modalHost.querySelector('#modal-backdrop')!.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeModal();
    });
  }

  openGamesModal(): void {
    const d = getDict(this.settings.language);
    const groups: { title: string; category: 'solitaire' | 'table' | 'fortune' }[] = [
      { title: d.catSolitaire, category: 'solitaire' },
      { title: d.catTable, category: 'table' },
      { title: d.catFortune, category: 'fortune' },
    ];

    const sectionsHtml = groups
      .map((g) => {
        const items = GAME_CATALOG.filter((item) => item.category === g.category);
        const tiles = items
          .map(
            (item) => `
            <button class="game-tile ${item.ready ? 'ready' : 'locked'}" style="--game-color: ${item.color};" data-game-id="${item.id}" ${
              item.ready ? '' : 'disabled'
            }>
              <div class="game-tile-icon-wrap">
                <img class="game-tile-icon" src="${item.iconUrl}" alt="${d.gameTitles[item.id] ?? item.title}" loading="lazy" />
              </div>
              <div class="game-tile-body">
                <div class="game-tile-top">
                  <span class="game-tile-name">${d.gameTitles[item.id] ?? item.title}</span>
                  <span class="badge ${item.ready ? 'play' : 'soon'}">${item.ready ? d.playBadge : d.soonBadge}</span>
                </div>
                <span class="game-tile-sub">${d.gameSubtitles[item.id] ?? item.subtitle}</span>
              </div>
            </button>`
          )
          .join('');
        return `<div class="section-heading">${g.title}</div><div class="games-grid">${tiles}</div>`;
      })
      .join('');

    this.modalHost.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card games-modal-card">
          <div class="modal-header">
            <h2 class="modal-title">${d.gamesTitle}</h2>
            <button class="icon-btn liquid-glass" id="modal-close" aria-label="Close">
              <i data-lucide="x"></i>
            </button>
          </div>
          ${sectionsHtml}
        </div>
      </div>
    `;
    createIcons({ icons: { X } });

    this.modalHost.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());
    this.modalHost.querySelector('#modal-backdrop')!.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeModal();
    });
    this.modalHost.querySelectorAll<HTMLButtonElement>('.game-tile.ready').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.gameId!;
        this.closeModal();
        this.callbacks.onSelectGame(id);
      });
    });
  }

  openSettingsModal(): void {
    const d = getDict(this.settings.language);
    const themeEntries = Object.values(TABLE_THEMES);
    const swatches = themeEntries
      .map(
        (t) => `
        <button class="swatch-btn ${this.settings.theme === t.id ? 'active' : ''}" data-theme="${t.id}">
          <span class="swatch-thumb" style="background-image: url('${t.imageUrl}');"></span>
          <span>${d.themes[t.id] ?? t.label}</span>
        </button>`
      )
      .join('');

    const langButtons = LANGUAGES.map(
      (l) => `
      <button class="seg-btn ${this.settings.language === l.code ? 'active' : ''}" data-lang="${l.code}">
        ${l.name}
      </button>`
    ).join('');

    this.modalHost.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" style="max-width: 560px;">
          <div class="modal-header">
            <h2 class="modal-title">${d.settingsTitle}</h2>
            <button class="icon-btn liquid-glass" id="modal-close" aria-label="Close">
              <i data-lucide="x"></i>
            </button>
          </div>

          <div class="settings-group">
            <span class="settings-label">${d.languageLabel}</span>
            <div class="lang-grid">${langButtons}</div>
          </div>

          <div class="settings-group">
            <span class="settings-label">${d.tableBgLabel}</span>
            <div class="swatch-row">${swatches}</div>
          </div>

          <div class="settings-group">
            <span class="settings-label">${d.cardBackLabel}</span>
            <div class="segmented">
              <button class="seg-btn ${this.settings.cardBack === 'back_red' ? 'active' : ''}" data-back="back_red">
                ${d.backRed}
              </button>
              <button class="seg-btn ${this.settings.cardBack === 'back_blue' ? 'active' : ''}" data-back="back_blue">
                ${d.backBlue}
              </button>
            </div>
          </div>

          <div class="settings-group">
            <span class="settings-label">${d.drawModeLabel}</span>
            <div class="segmented">
              <button class="seg-btn ${this.settings.drawCount === 1 ? 'active' : ''}" data-draw="1">
                ${d.draw1}
              </button>
              <button class="seg-btn ${this.settings.drawCount === 3 ? 'active' : ''}" data-draw="3">
                ${d.draw3}
              </button>
            </div>
          </div>

          <div class="settings-group">
            <div class="toggle-row">
              <span>${d.soundToggle}</span>
              <button class="toggle-switch ${this.settings.soundEnabled ? 'on' : ''}" id="toggle-sound" aria-label="Sound"></button>
            </div>
            <div class="toggle-row">
              <span>${d.hapticsToggle}</span>
              <button class="toggle-switch ${this.settings.hapticsEnabled ? 'on' : ''}" id="toggle-haptics" aria-label="Haptics"></button>
            </div>
          </div>

          <div class="settings-credits">
            <div class="credits-brand">3D PlayDeck</div>
            <div class="credits-author">HAKAN GERMAN</div>
            <a class="credits-link" href="https://www.markadestek.com" target="_blank" rel="noopener noreferrer">
              <span>www.markadestek.com</span>
              <i data-lucide="external-link"></i>
            </a>
          </div>
        </div>
      </div>
    `;
    createIcons({ icons: { X, ExternalLink } });

    this.modalHost.querySelector('#modal-close')!.addEventListener('click', () => this.closeModal());
    this.modalHost.querySelector('#modal-backdrop')!.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeModal();
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const language = btn.dataset.lang as LanguageCode;
        this.settings.language = language;
        setLanguage(language);
        this.applyLanguageToHUD();
        this.callbacks.onUpdateSettings({ language });
        this.openSettingsModal();
      });
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.theme as TableThemeId;
        this.settings.theme = theme;
        this.callbacks.onUpdateSettings({ theme });
        this.openSettingsModal();
      });
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cardBack = btn.dataset.back as CardBackId;
        this.settings.cardBack = cardBack;
        this.callbacks.onUpdateSettings({ cardBack });
        this.openSettingsModal();
      });
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-draw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const drawCount = Number(btn.dataset.draw) as 1 | 3;
        this.settings.drawCount = drawCount;
        this.callbacks.onUpdateSettings({ drawCount });
        this.openSettingsModal();
      });
    });

    this.modalHost.querySelector('#toggle-sound')!.addEventListener('click', () => {
      const soundEnabled = !this.settings.soundEnabled;
      this.settings.soundEnabled = soundEnabled;
      this.callbacks.onUpdateSettings({ soundEnabled });
      this.openSettingsModal();
    });

    this.modalHost.querySelector('#toggle-haptics')!.addEventListener('click', () => {
      const hapticsEnabled = !this.settings.hapticsEnabled;
      this.settings.hapticsEnabled = hapticsEnabled;
      this.callbacks.onUpdateSettings({ hapticsEnabled });
      this.openSettingsModal();
    });
  }

  openWinModal(stats: {
    score: number;
    moves: number;
    timeText: string;
    title?: string;
    subtitle?: string;
    won?: boolean;
  }): void {
    const d = getDict(this.settings.language);
    const title = stats.title ?? (stats.won === false ? d.gameOverTitle : d.winTitle);
    const subtitle = (stats.subtitle ?? d.winSubtitleDefault).replace(/\n/g, '<br/>');
    this.modalHost.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card win-card">
          <div class="win-trophy">${stats.won === false ? '🃏' : '🏆'}</div>
          <h2 class="modal-title">${title}</h2>
          <p style="font-size: 0.9rem; color: #e2e8f0; margin: 10px 0 0; line-height: 1.45;">
            ${subtitle}
          </p>
          <div class="win-stats">
            <div class="win-stat-box">
              <div class="stat-label">${d.score}</div>
              <div class="stat-value accent">${stats.score}</div>
            </div>
            <div class="win-stat-box">
              <div class="stat-label">${d.moves}</div>
              <div class="stat-value">${stats.moves}</div>
            </div>
            <div class="win-stat-box">
              <div class="stat-label">${d.time}</div>
              <div class="stat-value">${stats.timeText}</div>
            </div>
          </div>
          <div style="display:flex; gap:10px; justify-content:center;">
            <button class="action-btn primary" id="win-new">${d.newDeal}</button>
            <button class="action-btn" id="win-menu">${d.selectGameBtn}</button>
          </div>
        </div>
      </div>
    `;
    this.modalHost.querySelector('#win-new')!.addEventListener('click', () => {
      this.closeModal();
      this.callbacks.onNewDeal();
    });
    this.modalHost.querySelector('#win-menu')!.addEventListener('click', () => {
      this.closeModal();
      this.openGamesModal();
    });
  }
}
