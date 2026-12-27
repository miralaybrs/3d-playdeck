import * as THREE from 'three';

// Exact SVG aspect ratio (40.93 x 62.29)
export const CARD_WIDTH = 1.0;
export const CARD_HEIGHT = 62.29 / 40.93; // ~1.52187
export const CARD_THICKNESS = 0.012;
export const CARD_RADIUS = (3.45 / 40.93) * CARD_WIDTH; // ~0.0843

let sharedFrontGeo: THREE.ShapeGeometry | null = null;
let sharedBackGeo: THREE.ShapeGeometry | null = null;
let sharedShimmerGeo: THREE.ShapeGeometry | null = null;
let sharedEdgeGeo: THREE.ExtrudeGeometry | null = null;
let sharedEdgeMat: THREE.MeshStandardMaterial | null = null;

const SHIMMER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHIMMER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    if (uStrength <= 0.001) discard;

    // Diagonal brushed-metal light sweep passing across the card
    float sweepPos = fract(uTime * 0.78) * 2.4 - 0.55;
    float diag = vUv.x * 0.85 + vUv.y * 0.55;
    float dist = abs(diag - sweepPos);

    // Dual-layer metallic specular band (soft glow + crisp highlight core)
    float broad = exp(-dist * dist * 16.0) * 0.34;
    float core = exp(-dist * dist * 95.0) * 0.48;

    // Subtle metallic rim glint around card borders
    vec2 edge = min(vUv, 1.0 - vUv);
    float border = 1.0 - smoothstep(0.0, 0.055, min(edge.x, edge.y));
    float rim = border * (0.14 + 0.10 * sin(uTime * 6.0));

    float alpha = (broad + core + rim) * uStrength;
    vec3 col = mix(uColor, vec3(1.0, 0.99, 0.94), core * 0.85);
    gl_FragColor = vec4(col, alpha);
  }
`;

function createRoundedCardShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function applyNormalizedPlanarUVs(geo: THREE.ShapeGeometry, w: number, h: number, flipX = false): void {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let u = (x + w / 2) / w;
    if (flipX) u = 1 - u;
    const v = (y + h / 2) / h;
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function createMetallicShimmerMaterial(colorHex = 0xf2d282): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SHIMMER_VERT,
    fragmentShader: SHIMMER_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function getCardShimmerGeometry(): THREE.ShapeGeometry {
  ensureSharedGeometry();
  return sharedShimmerGeo!;
}

function ensureSharedGeometry(): void {
  if (sharedFrontGeo) return;

  const shape = createRoundedCardShape(CARD_WIDTH, CARD_HEIGHT, CARD_RADIUS);

  // Front face (+Y normal when card lies flat on table)
  sharedFrontGeo = new THREE.ShapeGeometry(shape, 8);
  applyNormalizedPlanarUVs(sharedFrontGeo, CARD_WIDTH, CARD_HEIGHT, false);
  sharedFrontGeo.rotateX(-Math.PI / 2);
  sharedFrontGeo.translate(0, CARD_THICKNESS / 2 + 0.0006, 0);

  // Metallic sheen overlay sitting just above front face
  sharedShimmerGeo = new THREE.ShapeGeometry(shape, 8);
  applyNormalizedPlanarUVs(sharedShimmerGeo, CARD_WIDTH, CARD_HEIGHT, false);
  sharedShimmerGeo.rotateX(-Math.PI / 2);
  sharedShimmerGeo.translate(0, CARD_THICKNESS / 2 + 0.0018, 0);

  // Back face (-Y normal when card lies flat faceUp, +Y normal when flipped)
  sharedBackGeo = new THREE.ShapeGeometry(shape, 8);
  applyNormalizedPlanarUVs(sharedBackGeo, CARD_WIDTH, CARD_HEIGHT, false);
  sharedBackGeo.rotateX(Math.PI / 2);
  sharedBackGeo.translate(0, -CARD_THICKNESS / 2 - 0.0006, 0);

  // Subtle physical paper rim thickness
  sharedEdgeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: CARD_THICKNESS,
    bevelEnabled: false,
    curveSegments: 8,
  });
  sharedEdgeGeo.rotateX(-Math.PI / 2);
  sharedEdgeGeo.translate(0, -CARD_THICKNESS / 2, 0);

  sharedEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xd8d3c8,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0.15,
  });
}

export class Card3D {
  readonly group: THREE.Group;
  readonly body: THREE.Group;
  readonly frontMesh: THREE.Mesh;
  readonly backMesh: THREE.Mesh;
  readonly shimmerMesh: THREE.Mesh;
  readonly frontMat: THREE.MeshStandardMaterial;
  readonly backMat: THREE.MeshStandardMaterial;
  readonly shimmerMat: THREE.ShaderMaterial;

  cardId: string;
  faceUp = false;
  zone = '';

  constructor(cardId: string, frontTex: THREE.Texture, backTex: THREE.Texture) {
    ensureSharedGeometry();
    this.cardId = cardId;

    this.group = new THREE.Group();
    this.group.userData.cardId = cardId;

    this.body = new THREE.Group();
    this.group.add(this.body);

    // Matte-satin linen playing-card paper (warm ivory tint prevents blown-out white)
    this.frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      color: 0xe6e3dc,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.18,
      transparent: true,
      alphaTest: 0.05,
    });

    this.backMat = new THREE.MeshStandardMaterial({
      map: backTex,
      color: 0xe8e5de,
      roughness: 0.7,
      metalness: 0.0,
      envMapIntensity: 0.2,
      transparent: true,
      alphaTest: 0.05,
    });

    this.frontMesh = new THREE.Mesh(sharedFrontGeo!, this.frontMat);
    this.frontMesh.userData.cardId = cardId;
    this.frontMesh.castShadow = true;
    this.frontMesh.receiveShadow = true;

    this.backMesh = new THREE.Mesh(sharedBackGeo!, this.backMat);
    this.backMesh.userData.cardId = cardId;
    this.backMesh.castShadow = true;
    this.backMesh.receiveShadow = true;

    const rimMesh = new THREE.Mesh(sharedEdgeGeo!, sharedEdgeMat!);
    rimMesh.userData.cardId = cardId;
    rimMesh.castShadow = true;

    this.shimmerMat = createMetallicShimmerMaterial(0xf2d282);
    this.shimmerMesh = new THREE.Mesh(sharedShimmerGeo!, this.shimmerMat);
    this.shimmerMesh.visible = false;

    this.body.add(rimMesh, this.frontMesh, this.backMesh, this.shimmerMesh);
  }

  setShimmer(strength: number, time: number, isHovered = false): void {
    const active = strength > 0.001;
    this.shimmerMesh.visible = active;
    if (active) {
      this.shimmerMat.uniforms.uStrength.value = strength;
      this.shimmerMat.uniforms.uTime.value = time;
      (this.shimmerMat.uniforms.uColor.value as THREE.Color).setHex(
        isHovered ? 0xffe89e : 0xe8c775
      );
      this.frontMat.metalness = isHovered ? 0.16 : 0.1;
      this.frontMat.roughness = isHovered ? 0.45 : 0.56;
    } else {
      this.shimmerMat.uniforms.uStrength.value = 0;
      this.frontMat.metalness = 0.0;
      this.frontMat.roughness = 0.72;
    }
  }

  setFrontTexture(tex: THREE.Texture): void {
    this.frontMat.map = tex;
    this.frontMat.needsUpdate = true;
  }

  setBackTexture(tex: THREE.Texture): void {
    this.backMat.map = tex;
    this.backMat.needsUpdate = true;
  }

  setFaceUpImmediate(faceUp: boolean): void {
    this.faceUp = faceUp;
    this.body.rotation.set(0, 0, faceUp ? 0 : Math.PI);
  }

  setElevationShadow(_liftY: number): void {
    // Handled physically by the single real WebGL DirectionalLight PCFSoftShadowMap
  }

  dispose(): void {
    this.frontMat.dispose();
    this.backMat.dispose();
    this.shimmerMat.dispose();
  }
}
