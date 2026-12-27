import * as THREE from 'three';
import { KlondikeState } from '../games/solitaire/klondike';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from './CardMesh';

export type ZoneId =
  | 'stock'
  | 'waste'
  | 'foundation_0'
  | 'foundation_1'
  | 'foundation_2'
  | 'foundation_3'
  | 'tableau_0'
  | 'tableau_1'
  | 'tableau_2'
  | 'tableau_3'
  | 'tableau_4'
  | 'tableau_5'
  | 'tableau_6';

export interface ZoneAnchor {
  id: ZoneId;
  position: THREE.Vector3;
  label: string;
}

export interface CardTargetTransform {
  cardId: string;
  position: THREE.Vector3;
  faceUp: boolean;
  zone: ZoneId;
  orderInPile: number;
}

export interface BoardLayout {
  isPortrait: boolean;
  cameraPosition: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  fov: number;
  zones: Record<ZoneId, ZoneAnchor>;
  colGap: number;
  tableauMaxZ: number;
}

export function computeKlondikeLayout(viewportW: number, viewportH: number): BoardLayout {
  const safeW = Math.max(240, viewportW);
  const safeH = Math.max(220, viewportH);
  const aspect = Math.max(0.35, safeW / safeH);
  const isPortrait = aspect < 0.98;
  const isCompactMobileLandscape = !isPortrait && safeH <= 540;

  // Exact pixel safe-insets reserved for UI controls so cards NEVER touch any HUD element!
  const insetTop = isCompactMobileLandscape ? 10 : 78;
  const insetBottom = isCompactMobileLandscape ? 10 : 80;
  const insetLeft = isCompactMobileLandscape ? 78 : 20;
  const insetRight = isCompactMobileLandscape ? 78 : 20;

  const usableWFrac = Math.max(0.45, (safeW - insetLeft - insetRight) / safeW);
  const usableHFrac = Math.max(0.45, (safeH - insetTop - insetBottom) / safeH);

  const colGap = isPortrait ? 0.08 : isCompactMobileLandscape ? 0.14 : 0.16;
  const colPitch = CARD_WIDTH + colGap;
  const startX = -3 * colPitch; // 7 columns centered at X = 0

  const topRowZ = isPortrait ? -3.8 : -2.18;
  const tableauStartZ = isPortrait ? -1.95 : -0.42;
  const tableauMaxZ = isPortrait ? 4.35 : 3.05;

  const zones = {} as Record<ZoneId, ZoneAnchor>;

  zones.stock = {
    id: 'stock',
    position: new THREE.Vector3(startX + 0 * colPitch, 0.01, topRowZ),
    label: '↻',
  };

  zones.waste = {
    id: 'waste',
    position: new THREE.Vector3(startX + 1 * colPitch, 0.01, topRowZ),
    label: '',
  };

  const suitIcons = ['♠', '♥', '♦', '♣'];
  for (let f = 0; f < 4; f++) {
    const id = `foundation_${f}` as ZoneId;
    zones[id] = {
      id,
      position: new THREE.Vector3(startX + (3 + f) * colPitch, 0.01, topRowZ),
      label: suitIcons[f],
    };
  }

  for (let c = 0; c < 7; c++) {
    const id = `tableau_${c}` as ZoneId;
    zones[id] = {
      id,
      position: new THREE.Vector3(startX + c * colPitch, 0.01, tableauStartZ),
      label: 'K',
    };
  }

  // Exact 3D bounding box of the card playfield (from top of topRow cards to bottom of tableauMaxZ)
  const minZ = topRowZ - CARD_HEIGHT * 0.52;
  const maxZ = tableauMaxZ + CARD_HEIGHT * 0.12;
  const boardWidth = 7 * CARD_WIDTH + 6 * colGap + 0.18;
  const boardHeight = maxZ - minZ;
  const boardCenterZ = (minZ + maxZ) / 2;

  const fov = isPortrait ? 38 : 36;
  const halfVFov = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const halfHFov = halfVFov * aspect;

  // Solve exact camera distance so the entire card playfield fits 100% inside the UI-free safe rect!
  const distW = boardWidth / 2 / (halfHFov * usableWFrac);
  const distH = boardHeight / 2 / (halfVFov * usableHFrac);
  const dist = Math.max(distW, distH);

  // Subtle vertical offset when top/bottom UI insets are asymmetric
  const visHeightAtDist = 2 * dist * halfVFov;
  const yBiasFrac = (insetTop - insetBottom) / (2 * safeH);
  const centerZ = boardCenterZ - yBiasFrac * visHeightAtDist;

  // Subtle 3D tilt angle for tactile depth without hurting touch precision
  const tiltRad = THREE.MathUtils.degToRad(isPortrait ? 7 : isCompactMobileLandscape ? 9 : 12);
  const camY = Math.cos(tiltRad) * dist;
  const camZ = centerZ + Math.sin(tiltRad) * dist;

  return {
    isPortrait,
    cameraPosition: new THREE.Vector3(0, camY, camZ),
    cameraTarget: new THREE.Vector3(0, 0, centerZ),
    fov,
    zones,
    colGap,
    tableauMaxZ,
  };
}

export function computeKlondikeCardTransforms(
  state: KlondikeState,
  layout: BoardLayout
): Map<string, CardTargetTransform> {
  const result = new Map<string, CardTargetTransform>();

  // 1. Stock pile (stacked tightly with subtle physical height)
  const stockAnchor = layout.zones.stock.position;
  state.stock.forEach((card, i) => {
    result.set(card.id, {
      cardId: card.id,
      position: new THREE.Vector3(
        stockAnchor.x - i * 0.002,
        0.014 + i * (CARD_THICKNESS * 0.72),
        stockAnchor.z - i * 0.0015
      ),
      faceUp: false,
      zone: 'stock',
      orderInPile: i,
    });
  });

  // 2. Waste pile (fans top 3 cards slightly when drawCount === 3)
  const wasteAnchor = layout.zones.waste.position;
  const fanVisible = state.drawCount === 3 ? Math.min(3, state.waste.length) : 1;
  const fanStartIdx = Math.max(0, state.waste.length - fanVisible);
  const fanOffset = layout.isPortrait ? 0.24 : 0.34;

  state.waste.forEach((card, i) => {
    const fanSlot = i >= fanStartIdx ? i - fanStartIdx : 0;
    result.set(card.id, {
      cardId: card.id,
      position: new THREE.Vector3(
        wasteAnchor.x + fanSlot * fanOffset,
        0.014 + i * (CARD_THICKNESS * 0.78),
        wasteAnchor.z
      ),
      faceUp: true,
      zone: 'waste',
      orderInPile: i,
    });
  });

  // 3. Foundations (4 piles)
  for (let f = 0; f < 4; f++) {
    const id = `foundation_${f}` as ZoneId;
    const anchor = layout.zones[id].position;
    state.foundation[f].forEach((card, i) => {
      result.set(card.id, {
        cardId: card.id,
        position: new THREE.Vector3(
          anchor.x,
          0.014 + i * (CARD_THICKNESS * 0.8),
          anchor.z
        ),
        faceUp: true,
        zone: id,
        orderInPile: i,
      });
    });
  }

  // 4. Tableau (7 columns with dynamic vertical compression so tall stacks never clip)
  const baseDownStep = layout.isPortrait ? 0.16 : 0.17;
  const baseUpStep = layout.isPortrait ? 0.38 : 0.36;

  for (let c = 0; c < 7; c++) {
    const id = `tableau_${c}` as ZoneId;
    const anchor = layout.zones[id].position;
    const col = state.tableau[c];

    let downCount = 0;
    let upCount = 0;
    for (let i = 0; i < col.length - 1; i++) {
      if (col[i].faceUp) upCount++;
      else downCount++;
    }

    const availableZ = Math.max(2.0, layout.tableauMaxZ - anchor.z - CARD_HEIGHT * 0.45);
    const rawSpan = downCount * baseDownStep + upCount * baseUpStep;
    const scale = rawSpan > availableZ ? availableZ / rawSpan : 1.0;
    const downStep = baseDownStep * scale;
    const upStep = baseUpStep * scale;

    let zCursor = anchor.z;
    col.forEach((card, i) => {
      result.set(card.id, {
        cardId: card.id,
        position: new THREE.Vector3(
          anchor.x,
          0.015 + i * (CARD_THICKNESS * 1.15),
          zCursor
        ),
        faceUp: card.faceUp,
        zone: id,
        orderInPile: i,
      });
      zCursor += card.faceUp ? upStep : downStep;
    });
  }

  return result;
}
