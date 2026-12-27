import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { getCardTextureKey } from '../engine/types';
import { SlotSpec, UniversalBoardSpec } from '../engine/sceneSpec';
import { CardBackId, TableThemeId } from '../platform/platform';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  Card3D,
  createMetallicShimmerMaterial,
  getCardShimmerGeometry,
} from './CardMesh';
import { CardTextureStore } from './CardTextures';
import {
  createSlotMarkerTexture,
  loadTableBackgroundTexture,
  TABLE_THEMES,
} from './TableThemes';

export interface SceneCallbacks {
  onTapSlot: (slotId: string) => void;
  onTapCard: (cardId: string) => void;
  onGetDraggableStack: (cardId: string) => string[];
  onGetValidDropZones: (cardId: string) => string[];
  onGetDropTargetCard: (zoneId: string) => string | null;
  onDropStack: (cardIds: string[], targetZone: string) => boolean;
  onDealCardSound?: () => void;
}

interface ActiveDrag {
  cardIds: string[];
  startPointer: { x: number; y: number };
  startTime: number;
  isDragging: boolean;
  grabOffset: THREE.Vector3;
  validZones: string[];
  targetCards: Map<string, string>;
  targetCardBaseY: Map<string, number>;
  emptyValidZones: string[];
  targetWorldPos: THREE.Vector3;
  smoothWorldPos: THREE.Vector3;
  swayZ: number;
  swayX: number;
}

interface WinCardPhysics {
  card: Card3D;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  launchAt: number;
  launched: boolean;
}

interface ConfettiPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
}

export class SceneManager {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textureStore: CardTextureStore;
  private callbacks: SceneCallbacks;

  private feltMesh!: THREE.Mesh;
  private feltMat!: THREE.MeshStandardMaterial;

  private slotMeshes = new Map<string, THREE.Mesh>();
  private slotAnchors = new Map<string, SlotSpec>();
  private highlightMeshes = new Map<string, THREE.Mesh>();
  private cards = new Map<string, Card3D>();
  private selectedCardIds = new Set<string>();

  private hintZoneId: string | null = null;
  private hintZoneUntil = 0;

  private currentTheme: TableThemeId = 'fon_03';
  private currentCardBack: CardBackId = 'back_red';
  private tableauMaxZ = 3.2;
  private isPortrait = false;

  private raycaster = new THREE.Raycaster();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.55);
  private activeDrag: ActiveDrag | null = null;
  private hoveredZone: string | null = null;

  private rafId = 0;
  private clock = new THREE.Clock();
  private sparklePoints: THREE.Points | null = null;
  private winPhysics: WinCardPhysics[] = [];
  private confettiPieces: ConfettiPiece[] = [];
  private winActive = false;
  private resizeObserver: ResizeObserver;
  private fpsFrames = 0;
  private fpsLastTime = performance.now();
  private onFpsCallback: ((fps: number) => void) | null = null;
  private onResizeCallback: (() => void) | null = null;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const appEl = document.getElementById('app');
    if (appEl) {
      const shouldAutoLandscape = window.innerWidth < window.innerHeight && window.innerWidth <= 820;
      appEl.classList.toggle('auto-landscape', shouldAutoLandscape);
    }

    const w = container.offsetWidth || window.innerWidth;
    const h = container.offsetHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(36, w / Math.max(1, h), 0.1, 100);
    this.camera.position.set(0, 11.5, 2.6);
    this.camera.lookAt(0, 0, 0.35);

    this.textureStore = new CardTextureStore(this.renderer);

    this.setupLights();
    this.setupTable();
    this.fitTablePlaneToCamera();
    this.bindPointerEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('resize', () => this.handleResize());
    document.addEventListener('fullscreenchange', () => setTimeout(() => this.handleResize(), 80));
    window.addEventListener('orientationchange', () => setTimeout(() => this.handleResize(), 140));

    this.startLoop();
  }

  getViewportSize(): { width: number; height: number } {
    return {
      width: this.container.offsetWidth || window.innerWidth,
      height: this.container.offsetHeight || window.innerHeight,
    };
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xf6efe4, 0x0b1f18, 0.52);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 0.96);
    keyLight.position.set(-3.2, 11.5, -3.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    const d = 9.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 5.0;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9bc8e8, 0.16);
    rimLight.position.set(5, 6, 5);
    this.scene.add(rimLight);
  }

  private setupTable(): void {
    const theme = TABLE_THEMES[this.currentTheme];
    this.scene.background = new THREE.Color(theme.bgColor);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const feltTex = loadTableBackgroundTexture(theme, maxAniso);
    this.feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.12,
    });

    this.feltMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.feltMat);
    this.feltMesh.rotation.x = -Math.PI / 2;
    this.feltMesh.position.y = 0;
    this.feltMesh.receiveShadow = true;
    this.scene.add(this.feltMesh);
  }

  private fitTablePlaneToCamera(): void {
    if (!this.feltMesh) return;
    this.camera.updateMatrixWorld(true);
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const rc = new THREE.Raycaster();
    const corners: [number, number][] = [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const hit = new THREE.Vector3();

    for (const [cx, cy] of corners) {
      rc.setFromCamera(new THREE.Vector2(cx, cy), this.camera);
      if (rc.ray.intersectPlane(ground, hit)) {
        minX = Math.min(minX, hit.x);
        maxX = Math.max(maxX, hit.x);
        minZ = Math.min(minZ, hit.z);
        maxZ = Math.max(maxZ, hit.z);
      }
    }
    if (!Number.isFinite(minX)) return;
    const visW = maxX - minX;
    const visH = maxZ - minZ;
    const midZ = (minZ + maxZ) / 2;
    const imgAspect = 16 / 9;

    let planeW: number;
    let planeH: number;
    if (visW / visH > imgAspect) {
      planeW = visW * 1.04;
      planeH = planeW / imgAspect;
    } else {
      planeH = visH * 1.04;
      planeW = planeH * imgAspect;
    }

    this.feltMesh.scale.set(planeW, planeH, 1);
    this.feltMesh.position.set(0, 0, midZ);
  }

  private syncSlots(slots: SlotSpec[]): void {
    const theme = TABLE_THEMES[this.currentTheme];
    const desiredIds = new Set(slots.map((s) => s.id));

    // Remove obsolete slots from previous game
    for (const [id, mesh] of this.slotMeshes.entries()) {
      if (!desiredIds.has(id)) {
        this.scene.remove(mesh);
        (mesh.material as THREE.MeshBasicMaterial).map?.dispose();
        (mesh.material as THREE.Material).dispose();
        this.slotMeshes.delete(id);
        this.slotAnchors.delete(id);

        const hl = this.highlightMeshes.get(id);
        if (hl) {
          this.scene.remove(hl);
          (hl.material as THREE.Material).dispose();
          this.highlightMeshes.delete(id);
        }
      }
    }

    const planeGeo = new THREE.PlaneGeometry(CARD_WIDTH * 1.03, CARD_HEIGHT * 1.03);
    planeGeo.rotateX(-Math.PI / 2);
    const hlGeo = getCardShimmerGeometry();

    for (const slot of slots) {
      const prev = this.slotAnchors.get(slot.id);
      this.slotAnchors.set(slot.id, slot);

      let mesh = this.slotMeshes.get(slot.id);
      if (!mesh) {
        const mat = new THREE.MeshBasicMaterial({
          map: createSlotMarkerTexture(slot.label, theme.accentHex),
          transparent: true,
          depthWrite: false,
        });
        mesh = new THREE.Mesh(planeGeo, mat);
        mesh.userData.zoneId = slot.id;
        this.scene.add(mesh);
        this.slotMeshes.set(slot.id, mesh);

        const hlMat = createMetallicShimmerMaterial(theme.accentColor);
        const hl = new THREE.Mesh(hlGeo, hlMat);
        hl.visible = false;
        this.scene.add(hl);
        this.highlightMeshes.set(slot.id, hl);
      } else if (prev && prev.label !== slot.label) {
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.map = createSlotMarkerTexture(slot.label, theme.accentHex);
        mat.needsUpdate = true;
      }

      mesh.position.copy(slot.position);
      mesh.rotation.y = slot.rotationY ?? 0;

      const hl = this.highlightMeshes.get(slot.id);
      if (hl) {
        hl.position.set(slot.position.x, 0.012, slot.position.z);
        hl.rotation.y = slot.rotationY ?? 0;
      }
    }
  }

  async preloadAssets(cardBack: CardBackId): Promise<void> {
    this.currentCardBack = cardBack;
    await this.textureStore.preloadDeck(cardBack);
  }

  setTheme(themeId: TableThemeId): void {
    this.currentTheme = themeId;
    const theme = TABLE_THEMES[themeId] ?? TABLE_THEMES.fon_03;
    this.scene.background = new THREE.Color(theme.bgColor);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const tex = loadTableBackgroundTexture(theme, maxAniso, () => {
      this.feltMat.needsUpdate = true;
    });
    this.feltMat.map = tex;
    this.feltMat.needsUpdate = true;

    for (const [id, mesh] of this.slotMeshes.entries()) {
      const anchor = this.slotAnchors.get(id);
      if (!anchor) continue;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = createSlotMarkerTexture(anchor.label, theme.accentHex);
      mat.needsUpdate = true;

      const hl = this.highlightMeshes.get(id);
      if (hl) {
        ((hl.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).setHex(theme.accentColor);
      }
    }
  }

  async setCardBack(cardBack: CardBackId): Promise<void> {
    this.currentCardBack = cardBack;
    const backTex = await this.textureStore.getTexture(cardBack);
    for (const card3d of this.cards.values()) {
      card3d.setBackTexture(backTex);
    }
  }

  /**
   * Universal 3D board synchronizer — powers ALL 15 games seamlessly!
   */
  async syncBoardSpec(
    spec: UniversalBoardSpec,
    options?: { isNewDeal?: boolean; instant?: boolean }
  ): Promise<void> {
    this.clearSparkles();
    this.isPortrait = spec.isPortrait;
    this.tableauMaxZ = spec.tableauMaxZ;

    // Apply camera & refit 1920x1080 background plane
    this.camera.fov = spec.fov;
    this.camera.position.copy(spec.cameraPosition);
    this.camera.lookAt(spec.cameraTarget);
    this.camera.updateProjectionMatrix();
    this.fitTablePlaneToCamera();

    this.syncSlots(spec.slots);

    const backTex = await this.textureStore.getTexture(this.currentCardBack);
    const activeIds = new Set(spec.cards.map((c) => c.cardId));

    // Remove cards that no longer belong to the current game/state (e.g. removed Pyramid pairs or switched game)
    for (const [id, card3d] of this.cards.entries()) {
      if (!activeIds.has(id)) {
        gsap.killTweensOf(card3d.group.position);
        gsap.killTweensOf(card3d.body.rotation);
        this.scene.remove(card3d.group);
        card3d.dispose();
        this.cards.delete(id);
      }
    }

    this.selectedCardIds.clear();
    const dealOrigin = spec.slots[0]?.position ?? new THREE.Vector3(-3, 0.2, -2);

    // Ensure every card has a 3D mesh
    for (const item of spec.cards) {
      if (item.selected) this.selectedCardIds.add(item.cardId);
      if (!this.cards.has(item.cardId)) {
        const frontTex = await this.textureStore.getTexture(getCardTextureKey(item.card));
        const card3d = new Card3D(item.cardId, frontTex, backTex);
        card3d.group.position.set(dealOrigin.x, 0.15, dealOrigin.z);
        card3d.setFaceUpImmediate(false);
        this.scene.add(card3d.group);
        this.cards.set(item.cardId, card3d);
      }
    }

    if (options?.isNewDeal) {
      let dealIdx = 0;
      for (const item of spec.cards) {
        const card3d = this.cards.get(item.cardId);
        if (!card3d) continue;
        gsap.killTweensOf(card3d.group.position);
        gsap.killTweensOf(card3d.body.rotation);
        card3d.zone = item.zone;
        card3d.setShimmer(0, 0);

        if (item.zone === 'stock' || item.zone === 'deck_stack') {
          card3d.group.position.copy(item.position);
          card3d.setFaceUpImmediate(item.faceUp);
          card3d.body.rotation.y = item.rotationY ?? 0;
        } else {
          card3d.group.position.set(dealOrigin.x, 0.2 + Math.min(0.4, dealIdx * 0.008), dealOrigin.z);
          card3d.setFaceUpImmediate(false);
          const delay = 0.06 + Math.min(1.4, dealIdx * 0.032);
          this.animateDealCard(card3d, item.position, item.faceUp, item.rotationY ?? 0, 0.38, delay, dealIdx % 2 === 0);
          dealIdx++;
        }
      }
      return;
    }

    for (const item of spec.cards) {
      const card3d = this.cards.get(item.cardId);
      if (!card3d) continue;

      gsap.killTweensOf(card3d.group.position);
      gsap.killTweensOf(card3d.body.rotation);
      card3d.zone = item.zone;

      if (!item.selected) card3d.setShimmer(0, 0);

      const targetRotY = item.rotationY ?? 0;
      if (options?.instant) {
        card3d.group.position.copy(item.position);
        card3d.body.rotation.set(0, targetRotY, item.faceUp ? 0 : Math.PI);
        card3d.faceUp = item.faceUp;
        continue;
      }

      const moved = card3d.group.position.distanceTo(item.position) > 0.015;
      const flipped = card3d.faceUp !== item.faceUp;
      if (moved || flipped) {
        this.animateCardFlight(card3d, item.position, item.faceUp, targetRotY, moved ? 0.24 : 0.2, 0);
      } else {
        card3d.group.position.copy(item.position);
        card3d.body.rotation.set(0, targetRotY, item.faceUp ? 0 : Math.PI);
      }
    }
  }

  private animateDealCard(
    card3d: Card3D,
    targetPos: THREE.Vector3,
    targetFaceUp: boolean,
    targetRotY: number,
    duration: number,
    delay: number,
    playSound: boolean
  ): void {
    const startPos = card3d.group.position.clone();
    const dist = startPos.distanceTo(targetPos);
    const arcHeight = Math.min(1.45, Math.max(0.48, dist * 0.18));
    const startRotZ = Math.PI;
    const targetRotZ = targetFaceUp ? 0 : Math.PI;
    card3d.faceUp = targetFaceUp;

    const proxy = { t: 0 };
    gsap.to(proxy, {
      t: 1,
      duration,
      delay,
      ease: 'power2.out',
      onStart: () => {
        if (playSound) this.callbacks.onDealCardSound?.();
      },
      onUpdate: () => {
        const t = proxy.t;
        card3d.group.position.x = THREE.MathUtils.lerp(startPos.x, targetPos.x, t);
        card3d.group.position.z = THREE.MathUtils.lerp(startPos.z, targetPos.z, t);
        const lift = Math.sin(t * Math.PI) * arcHeight;
        card3d.group.position.y = THREE.MathUtils.lerp(startPos.y, targetPos.y, t) + lift;
        const flipT = targetFaceUp ? Math.max(0, (t - 0.35) / 0.65) : 0;
        card3d.body.rotation.z = THREE.MathUtils.lerp(startRotZ, targetRotZ, flipT);
        card3d.body.rotation.y = THREE.MathUtils.lerp(0, targetRotY, t) + Math.sin(t * Math.PI) * 0.35;
        card3d.body.rotation.x = Math.sin(t * Math.PI) * -0.14;
      },
      onComplete: () => {
        card3d.group.position.copy(targetPos);
        card3d.body.rotation.set(0, targetRotY, targetRotZ);
      },
    });
  }

  private animateCardFlight(
    card3d: Card3D,
    targetPos: THREE.Vector3,
    targetFaceUp: boolean,
    targetRotY: number,
    duration: number,
    delay: number
  ): void {
    const startPos = card3d.group.position.clone();
    const dist = startPos.distanceTo(targetPos);
    const arcHeight = Math.min(1.15, Math.max(0.28, dist * 0.16));
    const startRotZ = card3d.body.rotation.z;
    const startRotY = card3d.body.rotation.y;
    const targetRotZ = targetFaceUp ? 0 : Math.PI;
    card3d.faceUp = targetFaceUp;

    const proxy = { t: 0 };
    gsap.to(proxy, {
      t: 1,
      duration,
      delay,
      ease: 'power2.out',
      onUpdate: () => {
        const t = proxy.t;
        card3d.group.position.x = THREE.MathUtils.lerp(startPos.x, targetPos.x, t);
        card3d.group.position.z = THREE.MathUtils.lerp(startPos.z, targetPos.z, t);
        const lift = Math.sin(t * Math.PI) * arcHeight;
        card3d.group.position.y = THREE.MathUtils.lerp(startPos.y, targetPos.y, t) + lift;
        card3d.body.rotation.z = THREE.MathUtils.lerp(startRotZ, targetRotZ, t);
        card3d.body.rotation.y = THREE.MathUtils.lerp(startRotY, targetRotY, t);
        card3d.body.rotation.x = Math.sin(t * Math.PI) * -0.08;
      },
      onComplete: () => {
        card3d.group.position.copy(targetPos);
        card3d.body.rotation.set(0, targetRotY, targetRotZ);
      },
    });
  }

  showHintPulse(cardId?: string, zoneId?: string): void {
    if (cardId) {
      const c = this.cards.get(cardId);
      if (c) {
        const origY = c.group.position.y;
        gsap.fromTo(
          c.group.position,
          { y: origY },
          { y: origY + 0.35, duration: 0.22, yoyo: true, repeat: 3, ease: 'sine.inOut' }
        );
      }
    }
    if (zoneId) {
      this.hintZoneId = zoneId;
      this.hintZoneUntil = this.clock.elapsedTime + 1.8;
    }
  }

  playWinCelebration(): void {
    this.clearSparkles();
    this.winActive = true;

    const count = 220;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 11;
      positions[i * 3 + 1] = 0.4 + Math.random() * 5.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 0.14,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparklePoints = new THREE.Points(geo, mat);
    this.scene.add(this.sparklePoints);

    const confettiColors = [0xfde047, 0x38bdf8, 0xfb7185, 0x4ade80, 0xc084fc, 0xffffff];
    const confGeo = new THREE.PlaneGeometry(0.16, 0.09);
    for (let i = 0; i < 90; i++) {
      const cMat = new THREE.MeshStandardMaterial({
        color: confettiColors[i % confettiColors.length],
        roughness: 0.25,
        metalness: 0.65,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(confGeo, cMat);
      mesh.position.set(
        (Math.random() - 0.5) * 4.5,
        0.5 + Math.random() * 1.2,
        -1.5 + (Math.random() - 0.5) * 2.5
      );
      this.scene.add(mesh);
      this.confettiPieces.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 5.5,
          3.8 + Math.random() * 4.2,
          (Math.random() - 0.5) * 4.5
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
      });
    }

    const now = this.clock.elapsedTime;
    const allCards = Array.from(this.cards.values());
    allCards.forEach((card, idx) => {
      gsap.killTweensOf(card.group.position);
      gsap.killTweensOf(card.body.rotation);
      const dirX = (idx % 2 === 0 ? 1 : -1) * (1.4 + Math.random() * 3.4);
      this.winPhysics.push({
        card,
        vel: new THREE.Vector3(dirX, 3.8 + Math.random() * 2.6, 1.2 + Math.random() * 2.8),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 4.2,
          (Math.random() - 0.5) * 5.5,
          (Math.random() - 0.5) * 4.8
        ),
        launchAt: now + idx * 0.045,
        launched: false,
      });
    });
  }

  private clearSparkles(): void {
    this.winActive = false;
    this.winPhysics = [];

    if (this.confettiPieces.length > 0) {
      for (const p of this.confettiPieces) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
      }
      this.confettiPieces[0]?.mesh.geometry.dispose();
      this.confettiPieces = [];
    }

    if (this.sparklePoints) {
      this.scene.remove(this.sparklePoints);
      this.sparklePoints.geometry.dispose();
      (this.sparklePoints.material as THREE.Material).dispose();
      this.sparklePoints = null;
    }
  }

  // --- Pointer Events ---

  private bindPointerEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  private getNDC(e: PointerEvent): THREE.Vector2 {
    const appEl = document.getElementById('app');
    if (appEl?.classList.contains('auto-landscape')) {
      return new THREE.Vector2(
        (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1,
        (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1
      );
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  private raycastHit(e: PointerEvent): { cardId?: string; zoneId?: string } {
    const ndc = this.getNDC(e);
    this.raycaster.setFromCamera(ndc, this.camera);

    const cardMeshes: THREE.Object3D[] = [];
    for (const c of this.cards.values()) {
      cardMeshes.push(c.frontMesh, c.backMesh);
    }
    const cardHits = this.raycaster.intersectObjects(cardMeshes, false);
    if (cardHits.length > 0) {
      const cardId = cardHits[0].object.userData.cardId as string | undefined;
      if (cardId) return { cardId };
    }

    const slotList = Array.from(this.slotMeshes.values());
    const slotHits = this.raycaster.intersectObjects(slotList, false);
    if (slotHits.length > 0) {
      const zoneId = slotHits[0].object.userData.zoneId as string | undefined;
      if (zoneId) return { zoneId };
    }
    return {};
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.winActive) return;

    const hit = this.raycastHit(e);
    if (!hit.cardId && hit.zoneId) {
      this.callbacks.onTapSlot(hit.zoneId);
      return;
    }
    if (!hit.cardId) return;

    const card3d = this.cards.get(hit.cardId);
    if (!card3d) return;

    const stack = this.callbacks.onGetDraggableStack(hit.cardId);
    if (stack.length === 0) {
      this.callbacks.onTapCard(hit.cardId);
      return;
    }

    const ndc = this.getNDC(e);
    this.raycaster.setFromCamera(ndc, this.camera);
    const worldPt = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.dragPlane, worldPt);

    const grabOffset = card3d.group.position.clone().sub(worldPt);
    grabOffset.y = 0;

    const validZones = this.callbacks.onGetValidDropZones(hit.cardId);
    const targetCards = new Map<string, string>();
    const targetCardBaseY = new Map<string, number>();
    const emptyValidZones: string[] = [];
    for (const z of validZones) {
      const topId = this.callbacks.onGetDropTargetCard(z);
      if (topId) {
        targetCards.set(z, topId);
        const tc = this.cards.get(topId);
        if (tc) targetCardBaseY.set(topId, tc.group.position.y);
      } else {
        emptyValidZones.push(z);
      }
    }

    const startWorld = new THREE.Vector3(worldPt.x + grabOffset.x, 0.85, worldPt.z + grabOffset.z);
    this.activeDrag = {
      cardIds: stack,
      startPointer: { x: e.clientX, y: e.clientY },
      startTime: performance.now(),
      isDragging: false,
      grabOffset,
      validZones,
      targetCards,
      targetCardBaseY,
      emptyValidZones,
      targetWorldPos: startWorld.clone(),
      smoothWorldPos: startWorld.clone(),
      swayZ: 0,
      swayX: 0,
    };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.activeDrag) return;
    const dx = e.clientX - this.activeDrag.startPointer.x;
    const dy = e.clientY - this.activeDrag.startPointer.y;
    if (!this.activeDrag.isDragging && Math.hypot(dx, dy) > 8) {
      this.activeDrag.isDragging = true;
      this.setDropZoneHighlights(this.activeDrag.emptyValidZones);
      for (const id of this.activeDrag.cardIds) {
        const c = this.cards.get(id);
        if (c) gsap.killTweensOf(c.group.position);
      }
    }
    if (!this.activeDrag.isDragging) return;

    const ndc = this.getNDC(e);
    this.raycaster.setFromCamera(ndc, this.camera);
    const worldPt = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.dragPlane, worldPt)) return;

    const baseX = worldPt.x + this.activeDrag.grabOffset.x;
    const baseZ = worldPt.z + this.activeDrag.grabOffset.z;
    this.activeDrag.targetWorldPos.set(baseX, 0.85, baseZ);
    this.hoveredZone = this.findNearestValidZone(baseX, baseZ, this.activeDrag.validZones);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.activeDrag) return;
    const drag = this.activeDrag;
    this.activeDrag = null;

    this.setDropZoneHighlights([]);
    this.clearTargetCardEffects(drag.targetCardBaseY);
    const targetZone = this.hoveredZone;
    this.hoveredZone = null;

    const elapsed = performance.now() - drag.startTime;
    const dist = Math.hypot(e.clientX - drag.startPointer.x, e.clientY - drag.startPointer.y);

    if (!drag.isDragging && dist <= 10 && elapsed < 320) {
      this.callbacks.onTapCard(drag.cardIds[0]);
      return;
    }

    if (targetZone) {
      this.callbacks.onDropStack(drag.cardIds, targetZone);
    } else {
      this.callbacks.onDropStack(drag.cardIds, '__cancel__');
    }
  };

  private findNearestValidZone(x: number, z: number, validZones: string[]): string | null {
    let best: string | null = null;
    let bestDist = 1.45;
    for (const zoneId of validZones) {
      const anchor = this.slotAnchors.get(zoneId);
      if (!anchor) continue;
      if (zoneId.startsWith('tableau_')) {
        const dx = Math.abs(x - anchor.position.x);
        const withinZ = z >= anchor.position.z - 0.9 && z <= this.tableauMaxZ + 1.2;
        if (withinZ && dx < 0.72 && dx < bestDist) {
          bestDist = dx;
          best = zoneId;
        }
      } else {
        const d = Math.hypot(x - anchor.position.x, z - anchor.position.z);
        if (d < bestDist) {
          bestDist = d;
          best = zoneId;
        }
      }
    }
    return best;
  }

  private setDropZoneHighlights(zones: string[]): void {
    const activeSet = new Set(zones);
    for (const [id, mesh] of this.highlightMeshes.entries()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      const on = activeSet.has(id);
      mesh.visible = on;
      if (!on) mat.uniforms.uStrength.value = 0;
    }
  }

  private clearTargetCardEffects(baseYMap?: Map<string, number>): void {
    for (const c of this.cards.values()) {
      if (!this.selectedCardIds.has(c.cardId)) c.setShimmer(0, 0);
      if (baseYMap && baseYMap.has(c.cardId)) {
        const restY = baseYMap.get(c.cardId)!;
        gsap.to(c.group.position, { y: restY, duration: 0.16, ease: 'power2.out' });
        gsap.to(c.body.rotation, { x: 0, y: 0, z: c.faceUp ? 0 : Math.PI, duration: 0.16, ease: 'power2.out' });
      }
    }
  }

  setOnLayoutChanged(cb: () => void): void {
    this.onResizeCallback = cb;
  }

  setOnFps(cb: (fps: number) => void): void {
    this.onFpsCallback = cb;
  }

  handleResize(): void {
    const appEl = document.getElementById('app');
    if (appEl) {
      const shouldAutoLandscape = window.innerWidth < window.innerHeight && window.innerWidth <= 820;
      appEl.classList.toggle('auto-landscape', shouldAutoLandscape);
    }
    const w = this.container.offsetWidth || window.innerWidth;
    const h = this.container.offsetHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.fitTablePlaneToCamera();
    this.onResizeCallback?.();
  }

  private startLoop(): void {
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      // Selected cards metallic shimmer (e.g. Pyramid pair selection)
      for (const id of this.selectedCardIds) {
        const c = this.cards.get(id);
        if (c) c.setShimmer(0.88, elapsed, true);
      }

      if (this.activeDrag && this.activeDrag.isDragging) {
        const drag = this.activeDrag;
        const prevX = drag.smoothWorldPos.x;
        const prevZ = drag.smoothWorldPos.z;
        const follow = 1 - Math.exp(-26 * dt);
        drag.smoothWorldPos.lerp(drag.targetWorldPos, follow);

        const vx = (drag.smoothWorldPos.x - prevX) / Math.max(0.001, dt);
        const vz = (drag.smoothWorldPos.z - prevZ) / Math.max(0.001, dt);
        const idleWave = Math.sin(elapsed * 5.2) * 0.032;
        const targetSwayZ = THREE.MathUtils.clamp(-vx * 0.032, -0.34, 0.34) + idleWave;
        const targetSwayX = THREE.MathUtils.clamp(vz * 0.022 - 0.07, -0.28, 0.16);
        const swayLerp = 1 - Math.exp(-14 * dt);
        drag.swayZ = THREE.MathUtils.lerp(drag.swayZ, targetSwayZ, swayLerp);
        drag.swayX = THREE.MathUtils.lerp(drag.swayX, targetSwayX, swayLerp);

        const stepZ = this.isPortrait ? 0.34 : 0.32;
        drag.cardIds.forEach((id, idx) => {
          const c = this.cards.get(id);
          if (!c) return;
          const liftY = 0.82 + idx * 0.024;
          const trailLerp = idx === 0 ? 1 : 1 - Math.exp(-(20 - Math.min(8, idx * 2)) * dt);
          const targetX = drag.smoothWorldPos.x;
          const targetZ = drag.smoothWorldPos.z + idx * stepZ;
          if (idx === 0) {
            c.group.position.set(targetX, liftY, targetZ);
          } else {
            c.group.position.x = THREE.MathUtils.lerp(c.group.position.x, targetX, trailLerp);
            c.group.position.y = liftY;
            c.group.position.z = THREE.MathUtils.lerp(c.group.position.z, targetZ, trailLerp);
          }
          c.body.rotation.set(drag.swayX, drag.swayZ * 0.35 * (1 + idx * 0.08), drag.swayZ * (1 + idx * 0.06));
        });

        const liftLerp = 1 - Math.exp(-16 * dt);
        for (const [zoneId, cardId] of drag.targetCards.entries()) {
          const targetCard = this.cards.get(cardId);
          if (!targetCard) continue;
          const isHovered = this.hoveredZone === zoneId;
          const baseY = drag.targetCardBaseY.get(cardId) ?? targetCard.group.position.y;
          targetCard.group.position.y = THREE.MathUtils.lerp(
            targetCard.group.position.y,
            baseY + (isHovered ? 0.14 : 0.085),
            liftLerp
          );
          const amp = isHovered ? 0.028 : 0.016;
          targetCard.body.rotation.x = Math.cos(elapsed * 24) * amp * 0.7;
          targetCard.body.rotation.y = Math.sin(elapsed * 19) * amp * 0.5;
          targetCard.body.rotation.z = Math.sin(elapsed * 31) * amp;
          targetCard.setShimmer(isHovered ? 1.0 : 0.68, elapsed, isHovered);
        }

        for (const zoneId of drag.emptyValidZones) {
          const mesh = this.highlightMeshes.get(zoneId);
          if (!mesh) continue;
          const mat = mesh.material as THREE.ShaderMaterial;
          const isHovered = this.hoveredZone === zoneId;
          mesh.visible = true;
          mat.uniforms.uTime.value = elapsed;
          mat.uniforms.uStrength.value = isHovered ? 1.05 : 0.72;
          (mat.uniforms.uColor.value as THREE.Color).setHex(isHovered ? 0xffe89e : 0xe8c775);
        }
      } else if (this.hintZoneId) {
        const mesh = this.highlightMeshes.get(this.hintZoneId);
        if (elapsed < this.hintZoneUntil && mesh) {
          const mat = mesh.material as THREE.ShaderMaterial;
          mesh.visible = true;
          mat.uniforms.uTime.value = elapsed;
          mat.uniforms.uStrength.value = 0.88;
        } else {
          if (mesh) {
            mesh.visible = false;
            (mesh.material as THREE.ShaderMaterial).uniforms.uStrength.value = 0;
          }
          this.hintZoneId = null;
        }
      }

      if (this.winActive) {
        const gravity = -13.5;
        for (const item of this.winPhysics) {
          if (elapsed < item.launchAt) continue;
          if (!item.launched) {
            item.launched = true;
            item.card.setFaceUpImmediate(true);
          }
          item.vel.y += gravity * dt;
          item.card.group.position.addScaledVector(item.vel, dt);
          item.card.body.rotation.x += item.rotVel.x * dt;
          item.card.body.rotation.y += item.rotVel.y * dt;
          item.card.body.rotation.z += item.rotVel.z * dt;
          if (item.card.group.position.y <= 0.06 && item.vel.y < 0) {
            item.card.group.position.y = 0.06;
            item.vel.y = -item.vel.y * 0.72;
            item.vel.x *= 0.92;
            item.vel.z *= 0.92;
            item.rotVel.multiplyScalar(0.84);
          }
        }
        for (const piece of this.confettiPieces) {
          piece.vel.y -= 5.2 * dt;
          piece.vel.x *= 0.992;
          piece.vel.z *= 0.992;
          piece.mesh.position.addScaledVector(piece.vel, dt);
          piece.mesh.rotation.x += piece.rotVel.x * dt;
          piece.mesh.rotation.y += piece.rotVel.y * dt;
          piece.mesh.rotation.z += piece.rotVel.z * dt;
          if (piece.mesh.position.y < 0.03) {
            piece.mesh.position.set(
              (Math.random() - 0.5) * 6,
              4.2 + Math.random() * 1.5,
              (Math.random() - 0.5) * 5
            );
            piece.vel.set((Math.random() - 0.5) * 2.2, -0.5, (Math.random() - 0.5) * 2.2);
          }
        }
      }

      if (this.sparklePoints) {
        this.sparklePoints.rotation.y += dt * 0.25;
        const pos = this.sparklePoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - dt * 0.7;
          if (y < 0.2) y = 4.6;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }

      this.renderer.render(this.scene, this.camera);

      this.fpsFrames++;
      const now = performance.now();
      if (now - this.fpsLastTime >= 500) {
        const fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastTime));
        this.fpsFrames = 0;
        this.fpsLastTime = now;
        this.onFpsCallback?.(fps);
      }
    };
    tick();
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.textureStore.dispose();
    this.renderer.dispose();
  }
}
