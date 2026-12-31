import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { StatusBar, Style } from '@capacitor/status-bar';

export type TableThemeId = 'fon_01' | 'fon_02' | 'fon_03' | 'fon_04' | 'fon_05';
export type CardBackId = 'back_red' | 'back_blue';
export type LanguageCode = 'tr' | 'en' | 'de' | 'es' | 'fr' | 'ru';

export interface UserSettings {
  language: LanguageCode;
  theme: TableThemeId;
  cardBack: CardBackId;
  drawCount: 1 | 3;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

function detectDefaultLanguage(): LanguageCode {
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'tr').toLowerCase();
  if (nav.startsWith('en')) return 'en';
  if (nav.startsWith('de')) return 'de';
  if (nav.startsWith('es')) return 'es';
  if (nav.startsWith('fr')) return 'fr';
  if (nav.startsWith('ru')) return 'ru';
  return 'tr';
}

export const DEFAULT_SETTINGS: UserSettings = {
  language: detectDefaultLanguage(),
  theme: 'fon_03',
  cardBack: 'back_red',
  drawCount: 1,
  soundEnabled: true,
  hapticsEnabled: true,
};

const SETTINGS_KEY = 'playdeck3d_settings_v2';

export class PlatformService {
  readonly isNative = Capacitor.isNativePlatform();

  async init(): Promise<void> {
    if (this.isNative) {
      try {
        await StatusBar.setStyle({ style: Style.Dark });
        await StatusBar.setOverlaysWebView({ overlay: true });
      } catch {
        // Ignore on platforms where StatusBar plugin is unavailable
      }
      try {
        await ScreenOrientation.lock({ orientation: 'landscape' });
      } catch {
        // Ignore if orientation lock is restricted
      }
    } else {
      // Best-effort browser orientation lock on mobile devices
      const orient = screen.orientation as unknown as { lock?: (o: string) => Promise<void> };
      if (orient?.lock && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        orient.lock('landscape').catch(() => {
          // Fallback handled smoothly by CSS auto-landscape rotation
        });
      }
    }
  }

  async loadSettings(): Promise<UserSettings> {
    const validThemes: TableThemeId[] = ['fon_01', 'fon_02', 'fon_03', 'fon_04', 'fon_05'];
    const validLangs: LanguageCode[] = ['tr', 'en', 'de', 'es', 'fr', 'ru'];
    const sanitize = (rawObj: Partial<UserSettings>): UserSettings => {
      const merged = { ...DEFAULT_SETTINGS, ...rawObj };
      if (!validThemes.includes(merged.theme)) {
        merged.theme = DEFAULT_SETTINGS.theme;
      }
      if (!validLangs.includes(merged.language)) {
        merged.language = DEFAULT_SETTINGS.language;
      }
      return merged;
    };
    try {
      const { value } = await Preferences.get({ key: SETTINGS_KEY });
      if (value) {
        return sanitize(JSON.parse(value));
      }
    } catch {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        try {
          return sanitize(JSON.parse(raw));
        } catch {
          // ignore
        }
      }
    }
    return { ...DEFAULT_SETTINGS };
  }

  async saveSettings(settings: UserSettings): Promise<void> {
    const serialized = JSON.stringify(settings);
    try {
      await Preferences.set({ key: SETTINGS_KEY, value: serialized });
    } catch {
      localStorage.setItem(SETTINGS_KEY, serialized);
    }
  }

  async haptic(kind: 'light' | 'medium' | 'heavy', enabled: boolean): Promise<void> {
    if (!enabled) return;
    if (this.isNative) {
      const style =
        kind === 'heavy'
          ? ImpactStyle.Heavy
          : kind === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
      try {
        await Haptics.impact({ style });
      } catch {
        // ignore
      }
    } else if ('vibrate' in navigator) {
      const ms = kind === 'heavy' ? 28 : kind === 'medium' ? 14 : 7;
      try {
        navigator.vibrate(ms);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Zero-latency procedural Web Audio API card sound synthesizer.
 * Works offline, in WebViews, iOS Safari, and Android without external MP3 failures.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playFilteredNoise(duration: number, freq: number, q: number, gainPeak: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + duration * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playCardSlide(): void {
    this.playFilteredNoise(0.075, 1900, 1.4, 0.14);
  }

  playCardPlace(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playFilteredNoise(0.055, 1200, 1.8, 0.16);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.045);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playCardFlip(): void {
    this.playFilteredNoise(0.085, 2500, 1.2, 0.13);
  }

  playFoundation(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playCardPlace();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.11); // A5
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playInvalid(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playWin(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Triumphant warm major-9th bell/brass fanfare
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc2.type = 'sine';
      const t = now + i * 0.085;
      osc.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq * 2, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc2.start(t);
      osc.stop(t + 0.74);
      osc2.stop(t + 0.74);
    });

    // 2. Realistic multi-person crowd applause (staggered filtered clap bursts over 3.2s)
    const clapCount = 64;
    for (let i = 0; i < clapCount; i++) {
      const progress = i / clapCount;
      // Natural swell-in then gentle fade-out
      const t = now + 0.15 + progress * 2.8 + (Math.random() - 0.5) * 0.09;
      const envGain = Math.sin(progress * Math.PI) * (0.045 + Math.random() * 0.04);
      const dur = 0.028 + Math.random() * 0.024;
      const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let s = 0; s < bufSize; s++) {
        const decay = Math.pow(1 - s / bufSize, 1.8);
        ch[s] = (Math.random() * 2 - 1) * decay;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(950 + Math.random() * 1450, t);
      bp.Q.setValueAtTime(1.1 + Math.random() * 1.2, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.001, envGain), t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
    }
  }
}
