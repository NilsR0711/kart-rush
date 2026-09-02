/**
 * KartModelFactory – baut prozedurale Low-Poly-Karts samt Fahrer.
 *
 * Konventionen:
 *  - Ursprung am Boden, mittig unter dem Kart.
 *  - Lokale Fahrtrichtung = +Z (KartVisuals erkennt die Konvention der Physik
 *    automatisch und dreht das Modell bei Bedarf um 180°).
 *  - Maße: ca. 2.2 m lang (Z), 1.4 m breit (X).
 *
 * Hierarchie:
 *   root (Hop/Spin/Flip/Squash/Scale)
 *   ├── body (Lean/Pitch) – Chassis, Spoiler, Sitz, Lenkrad, Fahrer
 *   ├── steerPivots.l/r (Lenkung um Y) → wheels.fl/fr (Rotation um X)
 *   └── wheels.rl/rr (Rotation um X)
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CharacterDef } from '../core/types';
import { CHARACTERS } from '../core/constants';

export interface KartModel {
  root: THREE.Group;
  body: THREE.Group;
  wheels: { fl: THREE.Object3D; fr: THREE.Object3D; rl: THREE.Object3D; rr: THREE.Object3D };
  /** Eltern-Objekte der Vorderräder – Rotation um Y = Lenkeinschlag */
  steerPivots: { l: THREE.Object3D; r: THREE.Object3D };
  driver: THREE.Group;
  head: THREE.Object3D;
  /** Auspuff-Endpunkte (Welt-Position per getWorldPosition abfragbar) */
  exhausts: THREE.Object3D[];
  steeringWheel: THREE.Object3D;
  /** Stern-Modus: pulsierendes Regenbogen-Emissive auf allen Lackteilen */
  setStar(active: boolean): void;
  /** Weißes Aufblitzen (0 = aus, 1 = voll) – z. B. Unverwundbarkeit nach Respawn */
  setColorFlash(t: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Canvas-Texturen (werden einmalig erzeugt und von allen Modellen geteilt)
// ---------------------------------------------------------------------------

let tireTexture: THREE.CanvasTexture | null = null;
const plateTextures = new Map<number, THREE.CanvasTexture>();

/** Reifenprofil: dunkles Gummi mit hellen Querrillen */
function getTireTexture(): THREE.CanvasTexture {
  if (tireTexture) return tireTexture;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1c1c1e';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#2f2f33';
  for (let i = 0; i < 16; i++) {
    const x = i * 16;
    ctx.fillRect(x + 3, 6, 10, 52);
    ctx.fillStyle = '#111114';
    ctx.fillRect(x + 6, 12, 4, 40);
    ctx.fillStyle = '#2f2f33';
  }
  tireTexture = new THREE.CanvasTexture(c);
  tireTexture.wrapS = tireTexture.wrapT = THREE.RepeatWrapping;
  tireTexture.repeat.set(3, 1);
  tireTexture.colorSpace = THREE.SRGBColorSpace;
  return tireTexture;
}

/** Nummernschild mit Kart-Nummer */
function getPlateTexture(num: number, accent: number): THREE.CanvasTexture {
  const key = num * 0x1000000 + accent;
  const cached = plateTextures.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fafafa';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 88, 14);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#' + accent.toString(16).padStart(6, '0');
  ctx.stroke();
  ctx.fillStyle = '#1a1a1a';
  ctx.font = 'bold 64px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 64, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateTextures.set(key, tex);
  return tex;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/** Kleiner Helfer, der alle erzeugten Ressourcen für dispose() sammelt */
class Builder {
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly materials: THREE.Material[] = [];
  /** Lackteile (Karosserie + Akzent) – werden beim Stern eingefärbt */
  readonly paint: THREE.MeshStandardMaterial[] = [];
  /** Alle Standard-Materialien – für den weißen Flash */
  readonly flashable: THREE.MeshStandardMaterial[] = [];

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  mat(opts: THREE.MeshStandardMaterialParameters, paint = false): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial(opts);
    this.materials.push(m);
    this.flashable.push(m);
    if (paint) this.paint.push(m);
    return m;
  }

  mesh(
    g: THREE.BufferGeometry,
    m: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    parent?: THREE.Object3D,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (parent) parent.add(mesh);
    return mesh;
  }

  box(w: number, h: number, d: number, r = 0.04): RoundedBoxGeometry {
    return this.geo(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)));
  }

  /** Zylinder von a nach b (für Arme, Hörner, Streben) */
  limb(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    const len = a.distanceTo(b);
    const g = this.geo(new THREE.CapsuleGeometry(r, len, 4, 10));
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.position.copy(a).lerp(b, 0.5);
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    parent.add(mesh);
    return mesh;
  }
}

/** Erzeugt ein Rad (Reifen + Felge + Nabe), Achse entlang X, Pivot in der Achse */
function buildWheel(b: Builder, radius: number, width: number, accent: number): THREE.Object3D {
  const pivot = new THREE.Object3D();
  const tireMat = b.mat({ map: getTireTexture(), color: 0xffffff, roughness: 0.95, metalness: 0.0 });
  const rimMat = b.mat({ color: accent, roughness: 0.35, metalness: 0.6 }, true);
  const hubMat = b.mat({ color: 0xd8d8dc, roughness: 0.3, metalness: 0.6 });

  const tire = b.mesh(b.geo(new THREE.CylinderGeometry(radius, radius, width, 22, 1)), tireMat, 0, 0, 0, pivot);
  tire.rotation.z = Math.PI / 2;
  const rim = b.mesh(b.geo(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 12, 1)), rimMat, 0, 0, 0, pivot);
  rim.rotation.z = Math.PI / 2;
  const hub = b.mesh(b.geo(new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.06, 8, 1)), hubMat, 0, 0, 0, pivot);
  hub.rotation.z = Math.PI / 2;
  // Speichen-Optik: 5 Boxen auf der Felge
  const spokeGeo = b.geo(new THREE.BoxGeometry(width + 0.03, radius * 0.5, radius * 0.1));
  for (let i = 0; i < 5; i++) {
    const s = b.mesh(spokeGeo, hubMat, 0, 0, 0, pivot);
    s.rotation.x = (i / 5) * Math.PI * 2;
    s.position.y = 0;
    s.castShadow = false;
    s.translateY(radius * 0.3);
  }
  return pivot;
}

/** Kopfbedeckung je Charakter-ID */
function buildHat(b: Builder, id: string, character: CharacterDef, head: THREE.Object3D, headR: number): void {
  const color = b.mat({ color: character.color, roughness: 0.55, metalness: 0.05 }, true);
  const accent = b.mat({ color: character.accent, roughness: 0.5, metalness: 0.1 }, true);
  const white = b.mat({ color: 0xffffff, roughness: 0.7 });
  const gold = b.mat({ color: 0xffd54f, roughness: 0.3, metalness: 0.8 });
  const ivory = b.mat({ color: 0xf5f0e1, roughness: 0.6 });

  switch (id) {
    case 'luna': {
      // Wollmütze mit Bommel und Akzent-Band
      const dome = b.mesh(b.geo(new THREE.SphereGeometry(headR * 1.05, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), color, 0, headR * 0.05, 0, head);
      dome.scale.y = 1.15;
      const band = b.mesh(b.geo(new THREE.TorusGeometry(headR * 0.98, headR * 0.12, 8, 24)), accent, 0, headR * 0.12, 0, head);
      band.rotation.x = Math.PI / 2;
      b.mesh(b.geo(new THREE.SphereGeometry(headR * 0.3, 10, 8)), white, 0, headR * 1.35, 0, head);
      break;
    }
    case 'bella': {
      // Krone: Ring + Zacken
      const ring = b.mesh(b.geo(new THREE.CylinderGeometry(headR * 0.62, headR * 0.7, headR * 0.35, 12, 1, true)), gold, 0, headR * 0.95, 0, head);
      ring.material = gold;
      const spikeGeo = b.geo(new THREE.ConeGeometry(headR * 0.14, headR * 0.4, 4));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const s = b.mesh(spikeGeo, gold, Math.cos(a) * headR * 0.6, headR * 1.3, Math.sin(a) * headR * 0.6, head);
        s.rotation.y = -a;
      }
      const gem = b.mesh(b.geo(new THREE.OctahedronGeometry(headR * 0.16)), accent, 0, headR * 1.05, headR * 0.7, head);
      gem.material = b.mat({ color: character.accent, emissive: character.accent, emissiveIntensity: 0.4, roughness: 0.2 });
      break;
    }
    case 'brutus': {
      // Panzerhelm mit zwei Hörnern
      const helm = b.mesh(b.geo(new THREE.SphereGeometry(headR * 1.12, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)), accent, 0, headR * 0.02, 0, head);
      helm.material = b.mat({ color: character.accent, roughness: 0.5, metalness: 0.2 }, true);
      const rim = b.mesh(b.geo(new THREE.TorusGeometry(headR * 1.05, headR * 0.09, 8, 24)), gold, 0, headR * 0.1, 0, head);
      rim.rotation.x = Math.PI / 2;
      const hornGeo = b.geo(new THREE.ConeGeometry(headR * 0.22, headR * 1.0, 8));
      for (const side of [-1, 1]) {
        const h = b.mesh(hornGeo, ivory, side * headR * 1.2, headR * 0.6, 0, head);
        h.rotation.z = -side * 1.0;
      }
      break;
    }
    case 'pip': {
      // Pilzkappe mit weißen Punkten
      const cap = b.mesh(b.geo(new THREE.SphereGeometry(headR * 1.35, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), color, 0, headR * 0.2, 0, head);
      cap.scale.y = 0.75;
      const dotGeo = b.geo(new THREE.SphereGeometry(headR * 0.22, 8, 6));
      const dots: [number, number, number][] = [
        [0, 1.0, 0.85],
        [0.9, 0.9, -0.3],
        [-0.9, 0.9, -0.3],
        [0.5, 1.35, 0.1],
        [-0.5, 1.35, 0.1],
      ];
      for (const [x, y, z] of dots) {
        const d = b.mesh(dotGeo, white, x * headR, y * headR * 0.75 + headR * 0.2, z * headR, head);
        d.scale.set(1, 0.5, 1);
      }
      break;
    }
    case 'shelly': {
      // Kapuze (Panzer wird am Körper gebaut)
      const hood = b.mesh(b.geo(new THREE.SphereGeometry(headR * 1.12, 18, 12, Math.PI * 0.2, Math.PI * 1.6, 0, Math.PI * 0.72)), color, 0, headR * 0.02, 0, head);
      hood.rotation.y = -Math.PI / 2;
      const brim = b.mesh(b.geo(new THREE.TorusGeometry(headR * 0.9, headR * 0.08, 6, 24, Math.PI * 1.3)), accent, 0, headR * 0.15, 0, head);
      brim.rotation.set(Math.PI / 2, 0, -Math.PI * 0.35);
      break;
    }
    case 'ember': {
      // Flammen-Frisur
      const flameGeo = b.geo(new THREE.ConeGeometry(headR * 0.28, headR * 0.9, 6));
      const flameMat = b.mat({ color: 0xff8f00, emissive: 0xff5722, emissiveIntensity: 0.9, roughness: 0.6 });
      const flameMat2 = b.mat({ color: 0xffd740, emissive: 0xffab00, emissiveIntensity: 0.9, roughness: 0.6 });
      const pos: [number, number, number, number][] = [
        [0, 1.0, 0, 1.3],
        [0.45, 0.85, 0.2, 1.0],
        [-0.45, 0.85, 0.2, 1.0],
        [0.25, 0.85, -0.45, 0.9],
        [-0.25, 0.85, -0.45, 0.9],
        [0, 0.9, 0.5, 0.8],
      ];
      pos.forEach(([x, y, z, s], i) => {
        const f = b.mesh(flameGeo, i % 2 ? flameMat2 : flameMat, x * headR, y * headR, z * headR, head);
        f.scale.setScalar(s);
        f.rotation.z = -x * 0.5;
        f.rotation.x = z * 0.5;
      });
      break;
    }
    case 'frost': {
      // Zipfelmütze
      const cone = b.mesh(b.geo(new THREE.ConeGeometry(headR * 1.05, headR * 1.6, 14)), accent, 0, headR * 1.0, 0, head);
      cone.rotation.z = -0.25;
      cone.position.x = headR * 0.2;
      const band = b.mesh(b.geo(new THREE.TorusGeometry(headR * 1.0, headR * 0.13, 8, 24)), white, 0, headR * 0.2, 0, head);
      band.rotation.x = Math.PI / 2;
      b.mesh(b.geo(new THREE.SphereGeometry(headR * 0.28, 10, 8)), white, headR * 0.55, headR * 1.75, 0, head);
      break;
    }
    case 'rocco':
    default: {
      // Klassische Schirmmütze mit Emblem
      const cap = b.mesh(b.geo(new THREE.SphereGeometry(headR * 1.06, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), color, 0, headR * 0.05, 0, head);
      cap.scale.y = 0.9;
      const brim = b.mesh(b.geo(new THREE.CylinderGeometry(headR * 1.0, headR * 1.0, headR * 0.08, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9)), color, 0, headR * 0.12, headR * 0.12, head);
      brim.scale.z = 1.35;
      const emblem = b.mesh(b.geo(new THREE.CylinderGeometry(headR * 0.28, headR * 0.28, 0.02, 16)), accent, 0, headR * 0.5, headR * 0.98, head);
      emblem.rotation.x = Math.PI / 2 - 0.5;
      const dot = b.mesh(b.geo(new THREE.CylinderGeometry(headR * 0.13, headR * 0.13, 0.025, 12)), white, 0, headR * 0.5, headR * 1.0, head);
      dot.rotation.x = Math.PI / 2 - 0.5;
      break;
    }
  }
}

/**
 * Baut ein komplettes Kart-Modell für den gegebenen Charakter.
 */
export function buildKartModel(character: CharacterDef): KartModel {
  const b = new Builder();
  const root = new THREE.Group();
  root.name = `kart-${character.id}`;
  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);

  // --- Materialien ------------------------------------------------------
  const paintMat = b.mat({ color: character.color, roughness: 0.38, metalness: 0.15 }, true);
  const accentMat = b.mat({ color: character.accent, roughness: 0.45, metalness: 0.2 }, true);
  const darkMat = b.mat({ color: 0x24262b, roughness: 0.8, metalness: 0.1 });
  const chromeMat = b.mat({ color: 0xdfe4ea, roughness: 0.28, metalness: 0.65 });
  const seatMat = b.mat({ color: 0x3b2a20, roughness: 0.9 });
  const skinMat = b.mat({ color: character.skin, roughness: 0.6 });
  const whiteMat = b.mat({ color: 0xffffff, roughness: 0.5 });
  const blackMat = b.mat({ color: 0x111111, roughness: 0.4 });
  const headlightMat = b.mat({ color: 0xfff6d5, emissive: 0xffe9a8, emissiveIntensity: 1.6, roughness: 0.3 });
  const taillightMat = b.mat({ color: 0xff1744, emissive: 0xff1744, emissiveIntensity: 1.2, roughness: 0.4 });

  // --- Chassis ----------------------------------------------------------
  // Hauptwanne
  const tub = b.mesh(b.box(0.98, 0.3, 1.75, 0.09), paintMat, 0, 0.42, -0.05, body);
  tub.name = 'tub';
  // Nase (leicht abfallend)
  const nose = b.mesh(b.box(0.72, 0.24, 0.62, 0.09), paintMat, 0, 0.42, 0.98, body);
  nose.rotation.x = 0.12;
  // Motorhaube-Erhöhung vor dem Cockpit
  b.mesh(b.box(0.6, 0.12, 0.5, 0.05), paintMat, 0, 0.6, 0.45, body);
  // Cockpit-Einsatz (dunkel)
  b.mesh(b.box(0.62, 0.08, 0.8, 0.03), darkMat, 0, 0.58, -0.15, body);
  // Seitenkästen (Akzent)
  for (const s of [-1, 1]) {
    b.mesh(b.box(0.26, 0.2, 0.6, 0.06), accentMat, s * 0.58, 0.36, 0.02, body);
    // Streifen auf der Wanne
    b.mesh(b.box(0.08, 0.02, 1.5, 0.01), accentMat, s * 0.34, 0.575, 0.05, body);
  }
  // Frontspoiler
  b.mesh(b.box(1.3, 0.09, 0.26, 0.04), accentMat, 0, 0.2, 1.1, body);
  b.mesh(b.box(0.14, 0.16, 0.2, 0.03), darkMat, 0, 0.3, 1.16, body);
  // Heckflügel
  const wing = b.mesh(b.box(1.25, 0.06, 0.32, 0.03), accentMat, 0, 0.88, -0.98, body);
  wing.rotation.x = -0.18;
  for (const s of [-1, 1]) {
    b.mesh(b.box(0.06, 0.34, 0.1, 0.02), darkMat, s * 0.42, 0.7, -0.98, body);
  }
  // Heckblende
  b.mesh(b.box(0.9, 0.22, 0.18, 0.05), darkMat, 0, 0.4, -0.92, body);
  // Auspuffrohre (Chrom)
  const exhausts: THREE.Object3D[] = [];
  const pipeGeo = b.geo(new THREE.CylinderGeometry(0.055, 0.05, 0.4, 12, 1, true));
  for (const s of [-1, 1]) {
    const pipe = b.mesh(pipeGeo, chromeMat, s * 0.28, 0.34, -1.05, body);
    pipe.rotation.x = Math.PI / 2 + 0.15;
    const tip = new THREE.Object3D();
    tip.position.set(s * 0.28, 0.32, -1.24);
    body.add(tip);
    exhausts.push(tip);
  }
  // Nummernschild
  const plate = b.mesh(b.geo(new THREE.PlaneGeometry(0.34, 0.25)), b.mat({ map: getPlateTexture(kartNumber(character), character.accent), roughness: 0.6 }), 0, 0.44, 1.3, body);
  plate.rotation.x = -0.12;
  plate.castShadow = false;
  // Scheinwerfer
  const lightGeo = b.geo(new THREE.SphereGeometry(0.065, 10, 8));
  for (const s of [-1, 1]) {
    const hl = b.mesh(lightGeo, headlightMat, s * 0.26, 0.5, 1.26, body);
    hl.scale.z = 0.6;
    hl.castShadow = false;
    const tl = b.mesh(b.box(0.14, 0.06, 0.03, 0.01), taillightMat, s * 0.34, 0.5, -1.02, body);
    tl.castShadow = false;
  }
  // Sitz
  b.mesh(b.box(0.5, 0.12, 0.44, 0.05), seatMat, 0, 0.6, -0.35, body);
  const backrest = b.mesh(b.box(0.52, 0.42, 0.12, 0.05), seatMat, 0, 0.8, -0.6, body);
  backrest.rotation.x = -0.15;
  // Lenkrad
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.8, 0.22);
  steeringWheel.rotation.x = -0.9;
  body.add(steeringWheel);
  b.mesh(b.geo(new THREE.TorusGeometry(0.15, 0.028, 8, 20)), darkMat, 0, 0, 0, steeringWheel);
  const spokeGeo = b.geo(new THREE.BoxGeometry(0.28, 0.03, 0.02));
  const spokeA = b.mesh(spokeGeo, chromeMat, 0, 0, 0, steeringWheel);
  spokeA.rotation.z = 0.3;
  const spokeB = b.mesh(spokeGeo, chromeMat, 0, 0, 0, steeringWheel);
  spokeB.rotation.z = -0.3;
  b.mesh(b.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12)), accentMat, 0, 0, 0, steeringWheel).rotation.x = Math.PI / 2;
  // Lenksäule
  const column = b.mesh(b.geo(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 8)), chromeMat, 0, 0.66, 0.36, body);
  column.rotation.x = 0.9;

  // --- Räder -----------------------------------------------------------
  const rearR = 0.32;
  const frontR = 0.28;
  const steerL = new THREE.Object3D();
  const steerR = new THREE.Object3D();
  steerL.position.set(-0.64, frontR, 0.72);
  steerR.position.set(0.64, frontR, 0.72);
  root.add(steerL, steerR);
  const fl = buildWheel(b, frontR, 0.24, character.accent);
  const fr = buildWheel(b, frontR, 0.24, character.accent);
  steerL.add(fl);
  steerR.add(fr);
  const rl = buildWheel(b, rearR, 0.3, character.accent);
  const rr = buildWheel(b, rearR, 0.3, character.accent);
  rl.position.set(-0.66, rearR, -0.72);
  rr.position.set(0.66, rearR, -0.72);
  root.add(rl, rr);
  // Achsen
  const axleGeo = b.geo(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 8));
  const axleF = b.mesh(axleGeo, chromeMat, 0, frontR, 0.72, body);
  axleF.rotation.z = Math.PI / 2;
  const axleB = b.mesh(axleGeo, chromeMat, 0, rearR, -0.72, body);
  axleB.rotation.z = Math.PI / 2;

  // --- Fahrer ----------------------------------------------------------
  const driver = new THREE.Group();
  driver.name = 'driver';
  driver.position.set(0, 0.62, -0.32);
  body.add(driver);

  const torsoMat = b.mat({ color: character.color, roughness: 0.6 }, true);
  const torso = b.mesh(b.box(0.44, 0.44, 0.3, 0.12), torsoMat, 0, 0.26, 0, driver);
  torso.rotation.x = -0.1;
  // Brust-Emblem
  b.mesh(b.geo(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 12)), accentMat, 0, 0.3, 0.16, driver).rotation.x = Math.PI / 2;
  // Beine (kurz, unter dem Armaturenbrett)
  const legGeo = b.geo(new THREE.CapsuleGeometry(0.07, 0.35, 3, 8));
  for (const s of [-1, 1]) {
    const leg = b.mesh(legGeo, darkMat, s * 0.13, 0.12, 0.28, driver);
    leg.rotation.x = Math.PI / 2 - 0.35;
  }
  // Kopf
  const headR = 0.26;
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.62 + headR * 0.55, 0.02);
  driver.add(head);
  b.mesh(b.geo(new THREE.SphereGeometry(headR, 22, 16)), skinMat, 0, 0, 0, head);
  // Augen (groß, freundlich)
  const eyeGeo = b.geo(new THREE.SphereGeometry(headR * 0.3, 12, 10));
  const pupilGeo = b.geo(new THREE.SphereGeometry(headR * 0.14, 10, 8));
  const glintGeo = b.geo(new THREE.SphereGeometry(headR * 0.05, 6, 6));
  for (const s of [-1, 1]) {
    const eye = b.mesh(eyeGeo, whiteMat, s * headR * 0.36, headR * 0.1, headR * 0.82, head);
    eye.scale.set(0.85, 1.1, 0.6);
    eye.castShadow = false;
    const pupil = b.mesh(pupilGeo, blackMat, s * headR * 0.36, headR * 0.1, headR * 0.98, head);
    pupil.scale.set(0.9, 1.1, 0.5);
    pupil.castShadow = false;
    const glint = b.mesh(glintGeo, whiteMat, s * headR * 0.36 + headR * 0.05, headR * 0.16, headR * 1.03, head);
    glint.castShadow = false;
  }
  // Mund
  const mouth = b.mesh(b.geo(new THREE.TorusGeometry(headR * 0.18, headR * 0.035, 6, 12, Math.PI)), blackMat, 0, -headR * 0.28, headR * 0.92, head);
  mouth.rotation.z = Math.PI;
  mouth.castShadow = false;
  // Ohren
  const earGeo = b.geo(new THREE.SphereGeometry(headR * 0.18, 8, 6));
  for (const s of [-1, 1]) {
    b.mesh(earGeo, skinMat, s * headR * 0.98, 0, 0, head);
  }
  buildHat(b, character.id, character, head, headR);

  // Panzer für Shelly (auf dem Rücken)
  if (character.id === 'shelly') {
    const shellMat = b.mat({ color: character.accent, roughness: 0.4, metalness: 0.15 }, true);
    const shell = b.mesh(b.geo(new THREE.SphereGeometry(0.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)), shellMat, 0, 0.25, -0.2, driver);
    shell.rotation.x = -Math.PI / 2 + 0.2;
    shell.scale.set(1, 1, 0.8);
    const rim = b.mesh(b.geo(new THREE.TorusGeometry(0.29, 0.05, 8, 20)), whiteMat, 0, 0.25, -0.22, driver);
    rim.rotation.x = 0.2;
  }

  // Arme zum Lenkrad (mit Handschuhen)
  const shoulderL = new THREE.Vector3(-0.24, 0.42, 0.05);
  const shoulderR = new THREE.Vector3(0.24, 0.42, 0.05);
  const handL = new THREE.Vector3(-0.13, 0.26, 0.5);
  const handR = new THREE.Vector3(0.13, 0.26, 0.5);
  const sleeveMat = torsoMat;
  b.limb(shoulderL, handL, 0.055, sleeveMat, driver);
  b.limb(shoulderR, handR, 0.055, sleeveMat, driver);
  const gloveGeo = b.geo(new THREE.SphereGeometry(0.075, 10, 8));
  b.mesh(gloveGeo, whiteMat, handL.x, handL.y, handL.z, driver);
  b.mesh(gloveGeo, whiteMat, handR.x, handR.y, handR.z, driver);

  // --- Stern / Flash ----------------------------------------------------
  let starActive = false;
  let flash = 0;
  const tmpColor = new THREE.Color();

  const applyEmissive = (): void => {
    if (starActive) {
      const t = performance.now() * 0.001;
      for (let i = 0; i < b.paint.length; i++) {
        const m = b.paint[i];
        const hue = (t * 0.9 + i * 0.07) % 1;
        tmpColor.setHSL(hue, 1, 0.55);
        m.emissive.copy(tmpColor);
        m.emissiveIntensity = 0.7 + 0.35 * Math.sin(t * 9);
      }
    } else {
      for (const m of b.paint) {
        m.emissive.setRGB(0, 0, 0);
        m.emissiveIntensity = 1;
      }
    }
    if (flash > 0) {
      for (const m of b.flashable) {
        m.emissive.lerp(tmpColor.setRGB(1, 1, 1), flash);
        m.emissiveIntensity = Math.max(m.emissiveIntensity, flash * 1.5);
      }
    }
  };

  // Emissive-Grundwerte merken (Scheinwerfer, Flammen etc. sollen nach dem Flash zurückkehren)
  const baseEmissive = b.flashable.map((m) => ({ color: m.emissive.clone(), intensity: m.emissiveIntensity }));
  const restoreBase = (): void => {
    for (let i = 0; i < b.flashable.length; i++) {
      b.flashable[i].emissive.copy(baseEmissive[i].color);
      b.flashable[i].emissiveIntensity = baseEmissive[i].intensity;
    }
  };

  const model: KartModel = {
    root,
    body,
    wheels: { fl, fr, rl, rr },
    steerPivots: { l: steerL, r: steerR },
    driver,
    head,
    exhausts,
    steeringWheel,
    setStar(active: boolean): void {
      if (!active && !starActive && flash === 0) return;
      starActive = active;
      restoreBase();
      applyEmissive();
    },
    setColorFlash(t: number): void {
      const v = Math.max(0, Math.min(1, t));
      if (v === 0 && flash === 0) return;
      flash = v;
      restoreBase();
      applyEmissive();
    },
    dispose(): void {
      for (const g of b.geometries) g.dispose();
      for (const m of b.materials) m.dispose();
      root.removeFromParent();
    },
  };
  return model;
}

/** Kart-Nummer = Index in der Charakterliste (1-basiert), sonst 8 */
function kartNumber(character: CharacterDef): number {
  const idx = CHARACTERS.findIndex((c) => c.id === character.id);
  return idx >= 0 ? idx + 1 : 8;
}
