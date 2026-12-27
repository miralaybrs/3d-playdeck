import * as THREE from 'three';

/**
 * Loads vector SVG playing cards and rasterizes them into crisp, anisotropic WebGL textures.
 * Automatically adapts texture resolution to device capabilities (mobile vs desktop).
 */
export class CardTextureStore {
  private cache = new Map<string, THREE.CanvasTexture>();
  private loading = new Map<string, Promise<THREE.CanvasTexture>>();
  private maxAnisotropy: number;
  private texWidth: number;
  private texHeight: number;

  constructor(renderer: THREE.WebGLRenderer) {
    this.maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
    // Exact aspect ratio of SVG.zip: 40.93 / 62.29
    this.texWidth = isMobile ? 384 : 512;
    this.texHeight = Math.round(this.texWidth * (62.29 / 40.93));
  }

  async getTexture(key: string): Promise<THREE.CanvasTexture> {
    const existing = this.cache.get(key);
    if (existing) return existing;

    const inFlight = this.loading.get(key);
    if (inFlight) return inFlight;

    const promise = this.loadSvgAsTexture(key);
    this.loading.set(key, promise);
    const tex = await promise;
    this.cache.set(key, tex);
    this.loading.delete(key);
    return tex;
  }

  getCached(key: string): THREE.CanvasTexture | undefined {
    return this.cache.get(key);
  }

  async preloadDeck(backKey: string): Promise<void> {
    const keys: string[] = [backKey, 'back_red', 'back_blue', 'joker_red', 'joker_black'];
    const suits = ['S', 'H', 'D', 'C'];
    for (const s of suits) {
      for (let r = 1; r <= 13; r++) {
        keys.push(`${s}_${r}`);
      }
    }
    const unique = Array.from(new Set(keys));
    // Load in batches of 12 to keep main thread responsive on mobile
    for (let i = 0; i < unique.length; i += 12) {
      await Promise.all(unique.slice(i, i + 12).map((k) => this.getTexture(k)));
    }
  }

  private loadSvgAsTexture(key: string): Promise<THREE.CanvasTexture> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = this.texWidth;
        canvas.height = this.texHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = this.maxAnisotropy;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        resolve(tex);
      };
      img.onerror = (err) => reject(new Error(`SVG kart yüklenemedi: ${key} (${String(err)})`));
      img.src = `./cards/${key}.svg`;
    });
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      tex.dispose();
    }
    this.cache.clear();
  }
}
