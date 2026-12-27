import * as THREE from 'three';
import { TableThemeId } from '../platform/platform';

export interface TableThemeConfig {
  id: TableThemeId;
  label: string;
  imageUrl: string;
  accentHex: string;
  accentColor: number;
  woodColor: number;
  bgColor: number;
}

export const TABLE_THEMES: Record<TableThemeId, TableThemeConfig> = {
  fon_01: {
    id: 'fon_01',
    label: 'Turkuaz Petrol',
    imageUrl: './backgrounds/fon_01.png',
    accentHex: '#e8c775',
    accentColor: 0xe8c775,
    woodColor: 0x2c1b12,
    bgColor: 0x041d20,
  },
  fon_02: {
    id: 'fon_02',
    label: 'Kraliyet Bordo',
    imageUrl: './backgrounds/fon_02.png',
    accentHex: '#f2d388',
    accentColor: 0xf2d388,
    woodColor: 0x2c1410,
    bgColor: 0x240708,
  },
  fon_03: {
    id: 'fon_03',
    label: 'Safir Lacivert',
    imageUrl: './backgrounds/fon_03.png',
    accentHex: '#ecd084',
    accentColor: 0xecd084,
    woodColor: 0x241913,
    bgColor: 0x05162c,
  },
  fon_04: {
    id: 'fon_04',
    label: 'Kupa Yeşili',
    imageUrl: './backgrounds/fon_04.png',
    accentHex: '#f0d486',
    accentColor: 0xf0d486,
    woodColor: 0x321d12,
    bgColor: 0x08230c,
  },
  fon_05: {
    id: 'fon_05',
    label: 'Kadife Çuha',
    imageUrl: './backgrounds/fon_05.png',
    accentHex: '#ebd082',
    accentColor: 0xebd082,
    woodColor: 0x352014,
    bgColor: 0x101c08,
  },
};

const bgTextureCache = new Map<TableThemeId, THREE.Texture>();
const loader = new THREE.TextureLoader();

/**
 * Loads one of the real high-resolution table background textures with caching & anisotropy.
 */
export function loadTableBackgroundTexture(
  theme: TableThemeConfig,
  maxAnisotropy = 8,
  onReady?: (tex: THREE.Texture) => void
): THREE.Texture {
  const cached = bgTextureCache.get(theme.id);
  if (cached) {
    onReady?.(cached);
    return cached;
  }

  const tex = loader.load(theme.imageUrl, (loaded) => {
    loaded.colorSpace = THREE.SRGBColorSpace;
    loaded.anisotropy = Math.min(maxAnisotropy, 8);
    loaded.minFilter = THREE.LinearMipmapLinearFilter;
    loaded.magFilter = THREE.LinearFilter;
    loaded.wrapS = THREE.ClampToEdgeWrapping;
    loaded.wrapT = THREE.ClampToEdgeWrapping;
    loaded.needsUpdate = true;
    onReady?.(loaded);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  bgTextureCache.set(theme.id, tex);
  return tex;
}

/**
 * Generates a crisp rounded-rectangle slot marker texture for empty piles (Stock, Foundation, Tableau).
 */
export function createSlotMarkerTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const w = 256;
  const h = 390;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Soft translucent inset pad
  const pad = 12;
  const r = 24;
  ctx.beginPath();
  ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, r);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.42;
  ctx.stroke();

  if (label) {
    ctx.globalAlpha = 0.38;
    ctx.fillStyle = accentHex;
    ctx.font = '600 76px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
