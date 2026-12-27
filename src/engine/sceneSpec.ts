import * as THREE from 'three';
import { Card } from './types';
import { UserSettings } from '../platform/platform';

export interface SlotSpec {
  id: string;
  position: THREE.Vector3;
  label: string;
  rotationY?: number;
}

export interface CardPlacementSpec {
  cardId: string;
  card: Card;
  position: THREE.Vector3;
  faceUp: boolean;
  zone: string;
  rotationY?: number;
  selected?: boolean;
}

export interface UniversalBoardSpec {
  isPortrait: boolean;
  cameraPosition: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  fov: number;
  slots: SlotSpec[];
  cards: CardPlacementSpec[];
  tableauMaxZ: number;
}

export interface ExtraActionButton {
  id: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
}

export interface AdapterHUDInfo {
  title: string;
  subtitle: string;
  score: number;
  moves: number;
  canUndo: boolean;
  canHint: boolean;
  canAutoComplete: boolean;
  bannerText?: string;
  extraActions?: ExtraActionButton[];
}

export interface ActionFeedback {
  changed: boolean;
  sound?: 'slide' | 'place' | 'flip' | 'foundation' | 'invalid' | 'win';
  toast?: string;
  dealAnimation?: boolean;
  winSummary?: { title: string; subtitle: string; won: boolean };
}

export interface PlayableGameAdapter {
  readonly id: string;
  deal(seed: number, settings: UserSettings): void;
  getHUD(): AdapterHUDInfo;
  getBoardSpec(viewportW: number, viewportH: number): UniversalBoardSpec;
  onTapCard(cardId: string): ActionFeedback;
  onTapSlot(slotId: string): ActionFeedback;
  getDraggableStack(cardId: string): string[];
  getValidDropZones(cardId: string): string[];
  getDropTargetCard(zoneId: string): string | null;
  onDropStack(cardIds: string[], targetZone: string): ActionFeedback;
  onUndo(): ActionFeedback;
  onHint(): { cardId?: string; zoneId?: string; toast?: string } | null;
  onExtraAction?(actionId: string): ActionFeedback;
  onAutoStep?(): ActionFeedback | null;
  isOver(): { over: boolean; won?: boolean; title?: string; subtitle?: string };
}

/**
 * Shared Safe-Viewport Camera Frustum Solver so ALL 15 games fit 100% inside the UI-free safe area!
 */
export function solveSafeCamera(
  viewportW: number,
  viewportH: number,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
): {
  isPortrait: boolean;
  cameraPosition: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  fov: number;
} {
  const safeW = Math.max(240, viewportW);
  const safeH = Math.max(220, viewportH);
  const aspect = Math.max(0.35, safeW / safeH);
  const isPortrait = aspect < 0.98;
  const isCompactMobileLandscape = !isPortrait && safeH <= 540;

  const insetTop = isCompactMobileLandscape ? 10 : 78;
  const insetBottom = isCompactMobileLandscape ? 10 : 80;
  const insetLeft = isCompactMobileLandscape ? 78 : 20;
  const insetRight = isCompactMobileLandscape ? 78 : 20;

  const usableWFrac = Math.max(0.45, (safeW - insetLeft - insetRight) / safeW);
  const usableHFrac = Math.max(0.45, (safeH - insetTop - insetBottom) / safeH);

  const boardWidth = Math.max(4, bounds.maxX - bounds.minX);
  const boardHeight = Math.max(4, bounds.maxZ - bounds.minZ);
  const boardCenterX = (bounds.minX + bounds.maxX) / 2;
  const boardCenterZ = (bounds.minZ + bounds.maxZ) / 2;

  const fov = isPortrait ? 38 : 36;
  const halfVFov = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const halfHFov = halfVFov * aspect;

  const distW = boardWidth / 2 / (halfHFov * usableWFrac);
  const distH = boardHeight / 2 / (halfVFov * usableHFrac);
  const dist = Math.max(distW, distH);

  const visHeightAtDist = 2 * dist * halfVFov;
  const yBiasFrac = (insetTop - insetBottom) / (2 * safeH);
  const centerZ = boardCenterZ - yBiasFrac * visHeightAtDist;

  const tiltRad = THREE.MathUtils.degToRad(isPortrait ? 7 : isCompactMobileLandscape ? 9 : 12);
  const camY = Math.cos(tiltRad) * dist;
  const camZ = centerZ + Math.sin(tiltRad) * dist;

  return {
    isPortrait,
    cameraPosition: new THREE.Vector3(boardCenterX, camY, camZ),
    cameraTarget: new THREE.Vector3(boardCenterX, 0, centerZ),
    fov,
  };
}
