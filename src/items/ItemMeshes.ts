/**
 * Prozedurale Meshes für alle Items (keine externen Assets).
 * Geometrien, Texturen und geteilte Materialien werden gecacht, damit
 * das ItemSystem viele Instanzen ohne Mehrkosten poolen kann.
 *
 * Konvention: Der Ursprung jedes Meshes liegt an seiner Unterkante, damit
 * `position.y = Bodenhöhe` das Objekt sauber auf den Boden stellt.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Cache für geteilte Ressourcen
// ---------------------------------------------------------------------------

type Disposable = THREE.BufferGeometry | THREE.Material | THREE.Texture;
const cache = new Map<string, Disposable>();

function cached<T extends Disposable>(key: string, make: () => T): T {
  const existing = cache.get(key);
  if (existing) return existing as T;
  const created = make();
  cache.set(key, created);
  return created;
}

/**
 * Gibt alle gecachten Geometrien/Materialien/Texturen frei.
 * Nur beim kompletten Abbau der Szene aufrufen (ItemSystem.dispose()).
 */
export function disposeItemMeshAssets(): void {
  for (const res of cache.values()) res.dispose();
  cache.clear();
}

/**
 * Erzeugt eine Canvas-Textur. Liefert `null`, wenn kein DOM vorhanden ist
 * (z. B. in Node-Tests) – die Materialien fallen dann auf reine Farben zurück.
 */
function makeCanvasTexture(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const existing = cache.get(key);
  if (existing) return existing as THREE.CanvasTexture;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

function shadowed<T extends THREE.Object3D>(obj: T): T {
  obj.castShadow = true;
  obj.receiveShadow = false;
  return obj;
}

// ---------------------------------------------------------------------------
// Banane
// ---------------------------------------------------------------------------

/**
 * Gebogener Bananenkörper: Kreisprofil wird entlang eines Kreisbogens geführt,
 * Radius in der Mitte dick, an den Enden dünn. Vertex-Farben färben die
 * Spitzen braun.
 */
function buildBananaGeometry(): THREE.BufferGeometry {
  const segments = 28;
  const ring = 12;
  const arcRadius = 0.85;
  const arcSpan = Math.PI * 0.62;
  const maxR = 0.2;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const yellow = new THREE.Color(0xffd23c);
  const brown = new THREE.Color(0x5a3a12);
  const tmp = new THREE.Color();
  const center = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const n1 = new THREE.Vector3(0, 0, 1);
  const n2 = new THREE.Vector3();
  const p = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = -arcSpan / 2 + arcSpan * t;
    center.set(arcRadius * Math.sin(a), arcRadius * (1 - Math.cos(a)) + maxR, 0);
    tangent.set(Math.cos(a), Math.sin(a), 0);
    n2.crossVectors(tangent, n1).normalize();
    const profile = 0.035 + (maxR - 0.035) * Math.pow(Math.sin(Math.PI * t), 0.65);
    const brownness = THREE.MathUtils.smoothstep(0.1 - t, 0, 0.1) + THREE.MathUtils.smoothstep(t - 0.9, 0, 0.1);
    tmp.copy(yellow).lerp(brown, brownness);

    for (let j = 0; j <= ring; j++) {
      const phi = (j / ring) * Math.PI * 2;
      // leicht fünfkantiges Profil wie bei einer echten Banane
      const r = profile * (1 + 0.07 * Math.cos(5 * phi));
      p.copy(center)
        .addScaledVector(n1, r * Math.cos(phi))
        .addScaledVector(n2, r * Math.sin(phi));
      positions.push(p.x, p.y, p.z);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * (ring + 1) + j;
      const b = a + ring + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Banane (gelb, braune Spitzen, kleiner Stiel). Ursprung an der Unterkante. */
export function createBananaMesh(): THREE.Group {
  const group = new THREE.Group();
  const geo = cached('banana.geo', buildBananaGeometry);
  const mat = cached(
    'banana.mat',
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.0 }),
  );
  group.add(shadowed(new THREE.Mesh(geo, mat)));

  // Stiel am einen Ende
  const stemGeo = cached('banana.stem.geo', () => new THREE.CylinderGeometry(0.035, 0.05, 0.16, 8));
  const stemMat = cached('banana.stem.mat', () => new THREE.MeshStandardMaterial({ color: 0x4a2f0c, roughness: 0.8 }));
  const stem = shadowed(new THREE.Mesh(stemGeo, stemMat));
  stem.position.set(0.85 * Math.sin(-Math.PI * 0.31) - 0.05, 0.85 * (1 - Math.cos(Math.PI * 0.31)) + 0.26, 0);
  stem.rotation.z = -0.9;
  group.add(stem);
  return group;
}

// ---------------------------------------------------------------------------
// Panzer
// ---------------------------------------------------------------------------

function drawShellPattern(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  // Sechseck-Schuppen
  const r = size / 8;
  const h = Math.sqrt(3) * r;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = size / 48;
  for (let row = -1; row < size / h + 1; row++) {
    for (let col = -1; col < size / (1.5 * r) + 1; col++) {
      const cx = col * 1.5 * r;
      const cy = row * h + (col % 2 ? h / 2 : 0);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k;
        const x = cx + r * 0.92 * Math.cos(ang);
        const y = cy + r * 0.92 * Math.sin(ang);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      // sanfte Aufhellung in der Mitte jeder Schuppe
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
}

/**
 * Panzer: Halbkugel mit Schuppenmuster, weißer Rand, helle Unterseite.
 * @param color Farbe der Kuppel (z. B. 0x2ecc40 grün, 0xe53935 rot)
 */
export function createShellMesh(color: number): THREE.Group {
  const group = new THREE.Group();
  const key = color.toString(16);
  const domeGeo = cached('shell.dome.geo', () => new THREE.SphereGeometry(0.55, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2));
  const domeMat = cached(`shell.dome.mat.${key}`, () => {
    const map = makeCanvasTexture('shell.pattern.tex', 256, drawShellPattern);
    if (map) {
      map.repeat.set(3, 1.5);
    }
    return new THREE.MeshStandardMaterial({ color, map: map ?? undefined, roughness: 0.32, metalness: 0.05 });
  });
  const dome = shadowed(new THREE.Mesh(domeGeo, domeMat));
  dome.position.y = 0.12;
  group.add(dome);

  const rimGeo = cached('shell.rim.geo', () => new THREE.TorusGeometry(0.52, 0.1, 10, 28));
  const rimMat = cached('shell.rim.mat', () => new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.5 }));
  const rim = shadowed(new THREE.Mesh(rimGeo, rimMat));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.12;
  group.add(rim);

  const baseGeo = cached('shell.base.geo', () => new THREE.CylinderGeometry(0.5, 0.42, 0.12, 28));
  const baseMat = cached('shell.base.mat', () => new THREE.MeshStandardMaterial({ color: 0xf1e6c8, roughness: 0.7 }));
  const base = shadowed(new THREE.Mesh(baseGeo, baseMat));
  base.position.y = 0.06;
  group.add(base);
  return group;
}

// ---------------------------------------------------------------------------
// Pilz
// ---------------------------------------------------------------------------

function drawMushroomCap(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = '#e8322a';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  const dots = [
    [0.15, 0.3, 0.11],
    [0.5, 0.2, 0.13],
    [0.85, 0.3, 0.11],
    [0.32, 0.62, 0.12],
    [0.68, 0.62, 0.12],
    [0.05, 0.75, 0.08],
    [0.95, 0.75, 0.08],
  ];
  for (const [x, y, r] of dots) {
    ctx.beginPath();
    ctx.ellipse(x * size, y * size, r * size, r * size * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Pilz: roter Hut mit weißen Punkten, cremefarbener Stiel, Augen. */
export function createMushroomMesh(): THREE.Group {
  const group = new THREE.Group();
  const capGeo = cached('mushroom.cap.geo', () => new THREE.SphereGeometry(0.44, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2));
  const capMat = cached('mushroom.cap.mat', () => {
    const map = makeCanvasTexture('mushroom.cap.tex', 256, drawMushroomCap);
    return new THREE.MeshStandardMaterial({ color: map ? 0xffffff : 0xe8322a, map: map ?? undefined, roughness: 0.4 });
  });
  const cap = shadowed(new THREE.Mesh(capGeo, capMat));
  cap.position.y = 0.4;
  cap.scale.set(1, 0.9, 1);
  group.add(cap);

  const stemGeo = cached('mushroom.stem.geo', () => new THREE.CylinderGeometry(0.22, 0.27, 0.42, 18));
  const stemMat = cached('mushroom.stem.mat', () => new THREE.MeshStandardMaterial({ color: 0xfff1d6, roughness: 0.6 }));
  const stem = shadowed(new THREE.Mesh(stemGeo, stemMat));
  stem.position.y = 0.21;
  group.add(stem);

  const eyeGeo = cached('mushroom.eye.geo', () => new THREE.BoxGeometry(0.05, 0.14, 0.03));
  const eyeMat = cached('eye.black.mat', () => new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }));
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.08, 0.24, 0.25);
    group.add(eye);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Stern
// ---------------------------------------------------------------------------

/** Fünfzackiger, leuchtender Stern mit Augen. */
export function createStarMesh(): THREE.Group {
  const group = new THREE.Group();
  const geo = cached('star.geo', () => {
    const shape = new THREE.Shape();
    const outer = 0.5;
    const inner = 0.22;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
    g.translate(0, 0.5, -0.08);
    return g;
  });
  const mat = cached(
    'star.mat',
    () => new THREE.MeshStandardMaterial({ color: 0xffd400, emissive: 0xffa000, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.1 }),
  );
  group.add(shadowed(new THREE.Mesh(geo, mat)));

  const eyeGeo = cached('star.eye.geo', () => new THREE.SphereGeometry(0.045, 8, 8));
  const eyeMat = cached('eye.black.mat', () => new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }));
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.09, 0.54, 0.13);
    eye.scale.set(1, 1.6, 0.6);
    group.add(eye);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Bob-omb
// ---------------------------------------------------------------------------

export interface BobombMesh {
  group: THREE.Group;
  /** Eigenes Material pro Instanz – wird für das rote Blinken animiert. */
  bodyMaterial: THREE.MeshStandardMaterial;
  /** Funke an der Zündschnur (Emissive-Flackern). */
  spark: THREE.Mesh;
}

/** Bob-omb: schwarze Kugel, Zündschnur mit Funke, Aufziehschlüssel, Augen, Füße. */
export function createBobombMesh(): BobombMesh {
  const group = new THREE.Group();
  const bodyGeo = cached('bobomb.body.geo', () => new THREE.SphereGeometry(0.42, 26, 18));
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x14182a, roughness: 0.35, metalness: 0.25, emissive: 0xff2200, emissiveIntensity: 0 });
  const body = shadowed(new THREE.Mesh(bodyGeo, bodyMaterial));
  body.position.y = 0.5;
  group.add(body);

  const eyeGeo = cached('bobomb.eye.geo', () => new THREE.SphereGeometry(0.075, 10, 10));
  const eyeMat = cached('eye.white.mat', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.13, 0.58, 0.37);
    eye.scale.set(0.9, 1.5, 0.5);
    group.add(eye);
  }

  const fuseGeo = cached('bobomb.fuse.geo', () => new THREE.CylinderGeometry(0.045, 0.05, 0.28, 8));
  const fuseMat = cached('bobomb.fuse.mat', () => new THREE.MeshStandardMaterial({ color: 0xe0e0e0, roughness: 0.8 }));
  const fuse = shadowed(new THREE.Mesh(fuseGeo, fuseMat));
  fuse.position.set(0, 1.02, 0);
  fuse.rotation.z = 0.15;
  group.add(fuse);

  const sparkGeo = cached('bobomb.spark.geo', () => new THREE.SphereGeometry(0.075, 8, 8));
  const spark = new THREE.Mesh(
    sparkGeo,
    new THREE.MeshStandardMaterial({ color: 0xffd080, emissive: 0xff8800, emissiveIntensity: 2.5, roughness: 1 }),
  );
  spark.position.set(-0.02, 1.17, 0);
  group.add(spark);

  // Aufziehschlüssel auf dem Rücken
  const keyMat = cached('bobomb.key.mat', () => new THREE.MeshStandardMaterial({ color: 0xc9c9c9, roughness: 0.3, metalness: 0.7 }));
  const keyShaftGeo = cached('bobomb.keyshaft.geo', () => new THREE.CylinderGeometry(0.04, 0.04, 0.26, 8));
  const shaft = shadowed(new THREE.Mesh(keyShaftGeo, keyMat));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0.55, -0.5);
  group.add(shaft);
  const keyHeadGeo = cached('bobomb.keyhead.geo', () => new THREE.BoxGeometry(0.3, 0.14, 0.04));
  const head = shadowed(new THREE.Mesh(keyHeadGeo, keyMat));
  head.position.set(0, 0.55, -0.64);
  group.add(head);

  // Füße
  const footGeo = cached('bobomb.foot.geo', () => new THREE.SphereGeometry(0.14, 12, 8));
  const footMat = cached('bobomb.foot.mat', () => new THREE.MeshStandardMaterial({ color: 0xffa726, roughness: 0.6 }));
  for (const sx of [-1, 1]) {
    const foot = shadowed(new THREE.Mesh(footGeo, footMat));
    foot.position.set(sx * 0.19, 0.07, 0.06);
    foot.scale.set(1, 0.5, 1.3);
    group.add(foot);
  }

  return { group, bodyMaterial, spark };
}

// ---------------------------------------------------------------------------
// Item-Box
// ---------------------------------------------------------------------------

export interface ItemBoxMesh {
  group: THREE.Group;
  /** Der irisierende Würfel (rotiert). */
  cube: THREE.Mesh;
  /** Leuchtende Kanten (rotieren mit dem Würfel). */
  edges: THREE.LineSegments;
  /** Das "?"-Symbol – ein Sprite, das immer zur Kamera zeigt. */
  symbol: THREE.Sprite;
  /** Geteiltes Würfelmaterial (Farbverlauf wird vom ItemSystem animiert). */
  material: THREE.MeshPhysicalMaterial;
}

function drawQuestionMark(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.clearRect(0, 0, size, size);
  ctx.font = `bold ${Math.round(size * 0.78)}px "Arial Black", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.09;
  ctx.strokeStyle = '#3b2a00';
  ctx.strokeText('?', size / 2, size / 2 + size * 0.04);
  const grad = ctx.createLinearGradient(0, size * 0.2, 0, size * 0.8);
  grad.addColorStop(0, '#fff7c2');
  grad.addColorStop(0.5, '#ffd000');
  grad.addColorStop(1, '#ff9a00');
  ctx.fillStyle = grad;
  ctx.fillText('?', size / 2, size / 2 + size * 0.04);
}

/** Schwebende, halbtransparente, irisierende Item-Box mit "?"-Symbol. */
export function createItemBoxMesh(): ItemBoxMesh {
  const group = new THREE.Group();
  const geo = cached('itembox.geo', () => new THREE.BoxGeometry(1.15, 1.15, 1.15));
  const material = cached(
    'itembox.mat',
    () =>
      new THREE.MeshPhysicalMaterial({
        color: 0x9fd8ff,
        transparent: true,
        opacity: 0.55,
        roughness: 0.08,
        metalness: 0.15,
        iridescence: 1,
        iridescenceIOR: 1.6,
        iridescenceThicknessRange: [120, 480],
        clearcoat: 1,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
  );
  const cube = shadowed(new THREE.Mesh(geo, material));
  cube.renderOrder = 2;
  group.add(cube);

  const edgesGeo = cached('itembox.edges.geo', () => new THREE.EdgesGeometry(geo));
  const edgesMat = cached(
    'itembox.edges.mat',
    () => new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }),
  );
  const edges = new THREE.LineSegments(edgesGeo, edgesMat);
  edges.renderOrder = 3;
  cube.add(edges);

  const symbolTex = makeCanvasTexture('itembox.symbol.tex', 256, drawQuestionMark);
  const symbolMat = cached(
    'itembox.symbol.mat',
    () =>
      new THREE.SpriteMaterial({
        map: symbolTex ?? undefined,
        color: symbolTex ? 0xffffff : 0xffd000,
        transparent: true,
        depthWrite: false,
      }),
  );
  const symbol = new THREE.Sprite(symbolMat);
  symbol.scale.set(0.8, 0.8, 1);
  symbol.renderOrder = 1;
  group.add(symbol);

  return { group, cube, edges, symbol, material };
}
