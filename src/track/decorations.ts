/**
 * Prozedurale Streckendeko je Thema. Alles über InstancedMesh mit gemergten,
 * vertexgefärbten Low-Poly-Geometrien (ein Draw-Call pro Objektart).
 *
 * Enthält außerdem die Hindernisse aus dem Layout (Meshes + Kollider) und die
 * thema-übergreifenden Elemente: Streckenposten-Flaggen (wehend), Richtungspfeile,
 * Reifenstapel, Tribüne mit Publikum an Start/Ziel, Wolken.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ObstacleCollider, TrackTheme } from '../core/types';
import type { ObstacleDef, TrackLayout } from './curves';
import { mulberry32 } from './noise';
import { paletteFor, type ThemePalette } from './palette';
import { TrackSampler, createTrackQuery, createTrackSample, wrapT } from './spatial';
import { TerrainField, createWaterMesh, type FlatSpot } from './terrain';
import { createAdTexture, createNeonTextTexture, createWindowTextures } from './textures';

export interface DecoContext {
  theme: TrackTheme;
  layout: TrackLayout;
  sampler: TrackSampler;
  field: TerrainField;
  anisotropy: number;
  flatSpots: FlatSpot[];
}

export interface DecoBuild {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Geometrie-Helfer
// ---------------------------------------------------------------------------

/** Setzt eine konstante Vertex-Farbe auf die Geometrie (in-place) und gibt sie zurück. */
function colored(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Vertex-Farbe mit Verlauf von unten (a) nach oben (b). */
function gradientColored(g: THREE.BufferGeometry, a: number, b: number): THREE.BufferGeometry {
  g.computeBoundingBox();
  const bb = g.boundingBox ?? new THREE.Box3();
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  const pos = g.getAttribute('position');
  const arr = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();
  const span = Math.max(1e-4, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const f = (pos.getY(i) - bb.min.y) / span;
    tmp.copy(ca).lerp(cb, f);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Mergt Teile zu einer Geometrie; jedes Teil muss position/normal/uv/color haben. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Polyeder-Geometrien (Icosahedron/Dodecahedron) sind non-indexed, Box/Cylinder
  // indexed – für den Merge alles auf non-indexed vereinheitlichen.
  const normalized = parts.map((g) => {
    if (!g.index) return g;
    const ni = g.toNonIndexed();
    g.dispose();
    return ni;
  });
  const merged = mergeGeometries(normalized, false);
  if (!merged) throw new Error('[track] Geometrie-Merge fehlgeschlagen');
  for (const p of normalized) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return colored(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}
function cylinder(rTop: number, rBottom: number, h: number, color: number, x = 0, y = 0, z = 0, seg = 8): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(rTop, rBottom, h, seg).translate(x, y, z), color);
}
function cone(r: number, h: number, color: number, x = 0, y = 0, z = 0, seg = 8): THREE.BufferGeometry {
  return colored(new THREE.ConeGeometry(r, h, seg).translate(x, y, z), color);
}
function blob(r: number, color: number, x = 0, y = 0, z = 0, detail = 1): THREE.BufferGeometry {
  return colored(new THREE.IcosahedronGeometry(r, detail).translate(x, y, z), color);
}

// ---------------------------------------------------------------------------
// Modelle (Ursprung am Boden, +Y nach oben)
// ---------------------------------------------------------------------------

function modelTree(rng: () => number): THREE.BufferGeometry {
  const greens = [0x3f9a3a, 0x52b246, 0x2f8a4a, 0x6cc457];
  const g1 = greens[Math.floor(rng() * greens.length)];
  const g2 = greens[Math.floor(rng() * greens.length)];
  return merge([
    cylinder(0.28, 0.4, 2.4, 0x6b4a2e, 0, 1.2, 0, 7),
    blob(1.8, g1, 0, 3.6, 0),
    blob(1.3, g2, 0.9, 4.4, 0.4),
    blob(1.2, g1, -0.8, 4.6, -0.5),
    blob(1.0, g2, 0.1, 5.4, 0.2),
  ]);
}

function modelBush(): THREE.BufferGeometry {
  return merge([blob(1.1, 0x3e8f3c, 0, 0.8, 0), blob(0.8, 0x54a94a, 0.7, 0.7, 0.3), blob(0.7, 0x4a9d44, -0.6, 0.6, -0.2)]);
}

function modelFlower(): THREE.BufferGeometry {
  const stem = cylinder(0.03, 0.03, 0.5, 0x3f8f3a, 0, 0.25, 0, 4);
  const head = colored(new THREE.IcosahedronGeometry(0.16, 0).translate(0, 0.55, 0), 0xffffff);
  return merge([stem, head]);
}

function modelHay(): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(0.85, 0.85, 1.4, 12).rotateZ(Math.PI / 2).translate(0, 0.85, 0), 0xd9b25c);
}

function modelFencePost(): THREE.BufferGeometry {
  return merge([
    box(0.16, 1.1, 0.16, 0xd8cdb2, 0, 0.55, 0),
    box(0.08, 0.12, 3.0, 0xe8dfc6, 0, 0.9, 1.5),
    box(0.08, 0.12, 3.0, 0xe8dfc6, 0, 0.5, 1.5),
  ]);
}

function modelCactus(): THREE.BufferGeometry {
  return merge([
    cylinder(0.35, 0.42, 3.0, 0x2f8f4f, 0, 1.5, 0, 7),
    cylinder(0.22, 0.26, 1.4, 0x2f8f4f, 0.7, 1.9, 0, 6),
    box(0.44, 0.44, 0.44, 0x2f8f4f, 0.45, 1.3, 0),
    cylinder(0.2, 0.24, 1.1, 0x35a058, -0.65, 2.3, 0, 6),
    box(0.4, 0.4, 0.4, 0x35a058, -0.45, 1.8, 0),
  ]);
}

function modelRock(rng: () => number, color: number): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1, 0);
  g.scale(1 + rng() * 0.6, 0.7 + rng() * 0.5, 1 + rng() * 0.6);
  g.rotateY(rng() * Math.PI);
  g.translate(0, 0.55, 0);
  return gradientColored(g, new THREE.Color(color).multiplyScalar(0.7).getHex(), color);
}

function modelPalm(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.38, 7, 7).translate(0, 3.5, 0);
  trunk.rotateZ(0.12);
  parts.push(colored(trunk, 0x8a6a3d));
  for (let i = 0; i < 7; i++) {
    const frond = new THREE.BoxGeometry(0.5, 0.06, 3.4).translate(0, 0, 1.7);
    frond.rotateX(0.55);
    frond.rotateY((i / 7) * Math.PI * 2);
    frond.translate(0.8, 7.1, 0);
    parts.push(colored(frond, i % 2 === 0 ? 0x3f9a3a : 0x59b44a));
  }
  return merge(parts);
}

function modelFir(rng: () => number): THREE.BufferGeometry {
  const dark = 0x1f6b45;
  const mid = 0x2a7f52;
  const snowTop = 0xf1f7ff;
  const s = 0.9 + rng() * 0.5;
  return merge([
    cylinder(0.2, 0.3, 1.4, 0x5a3f28, 0, 0.7, 0, 6),
    cone(2.2 * s, 3.2 * s, dark, 0, 2.5 * s, 0, 7),
    cone(1.7 * s, 2.8 * s, mid, 0, 4.4 * s, 0, 7),
    cone(1.15 * s, 2.4 * s, snowTop, 0, 6.1 * s, 0, 7),
  ]);
}

function modelSnowman(): THREE.BufferGeometry {
  return merge([
    blob(0.9, 0xf7fbff, 0, 0.9, 0, 2),
    blob(0.65, 0xf7fbff, 0, 2.05, 0, 2),
    blob(0.45, 0xf7fbff, 0, 2.9, 0, 2),
    cone(0.08, 0.5, 0xff8a1f, 0, 2.9, 0.6, 6).rotateX(0),
    cylinder(0.3, 0.3, 0.35, 0x222222, 0, 3.4, 0, 8),
    cylinder(0.5, 0.5, 0.06, 0x222222, 0, 3.25, 0, 8),
  ]);
}

function modelIceBlock(): THREE.BufferGeometry {
  return gradientColored(new THREE.BoxGeometry(1.8, 1.6, 1.8).translate(0, 0.8, 0), 0x8fd0ff, 0xe6f6ff);
}

function modelHut(): THREE.BufferGeometry {
  const roof = new THREE.ConeGeometry(4.6, 3.2, 4).rotateY(Math.PI / 4).translate(0, 5.4, 0);
  return merge([
    box(5.5, 3.8, 5.5, 0x8b5e3c, 0, 1.9, 0),
    colored(roof, 0xe9f1fb),
    box(1.2, 1.4, 0.2, 0xffd27a, 1.3, 1.8, 2.8),
    box(1.2, 1.4, 0.2, 0xffd27a, -1.3, 1.8, 2.8),
    box(0.9, 0.9, 0.9, 0x6b6b6b, 1.5, 6.4, 1.0),
  ]);
}

function modelBarrel(color: number): THREE.BufferGeometry {
  return merge([
    cylinder(0.55, 0.55, 1.3, color, 0, 0.65, 0, 12),
    cylinder(0.58, 0.58, 0.12, 0x3a3a3a, 0, 0.3, 0, 12),
    cylinder(0.58, 0.58, 0.12, 0x3a3a3a, 0, 1.0, 0, 12),
  ]);
}

function modelCone(): THREE.BufferGeometry {
  return merge([
    box(0.9, 0.08, 0.9, 0xff6d1f, 0, 0.04, 0),
    cone(0.36, 1.0, 0xff6d1f, 0, 0.55, 0, 10),
    cylinder(0.24, 0.3, 0.14, 0xffffff, 0, 0.6, 0, 10),
  ]);
}

function modelCrate(): THREE.BufferGeometry {
  return merge([
    box(1.4, 1.4, 1.4, 0xb98a4f, 0, 0.7, 0),
    box(1.46, 0.16, 1.46, 0x7a5330, 0, 0.7, 0),
    box(0.16, 1.46, 1.46, 0x7a5330, 0, 0.7, 0),
    box(1.46, 1.46, 0.16, 0x7a5330, 0, 0.7, 0),
  ]);
}

function modelTireStack(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const t = new THREE.TorusGeometry(0.75, 0.32, 8, 14).rotateX(Math.PI / 2).translate(0, 0.32 + i * 0.6, 0);
    parts.push(colored(t, i === 1 ? 0xf2f2f2 : 0x1f1f1f));
  }
  return merge(parts);
}

function modelLamp(): THREE.BufferGeometry {
  return merge([
    cylinder(0.12, 0.18, 6.5, 0x3a3d48, 0, 3.25, 0, 8),
    box(0.16, 0.16, 2.2, 0x3a3d48, 0, 6.4, 1.1),
  ]);
}

function modelBuilding(w: number, h: number, d: number, tint: number): THREE.BufferGeometry {
  // Wände mit Fenster-UVs (Fenster ~3 m hoch, ~2,5 m breit)
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry-Reihenfolge der Gruppen: px, nx, py, ny, pz, nz – je 4 Vertices
  const faceRepeat: Array<[number, number]> = [
    [d / 2.5, h / 3],
    [d / 2.5, h / 3],
    [0, 0],
    [0, 0],
    [w / 2.5, h / 3],
    [w / 2.5, h / 3],
  ];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * faceRepeat[f][0], uv.getY(i) * faceRepeat[f][1]);
    }
  }
  uv.needsUpdate = true;
  return colored(g, tint);
}

function modelGrandstandTier(width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    parts.push(box(width, 0.9, 2.2, i % 2 === 0 ? 0x5b6470 : 0x6c7684, 0, 0.45 + i * 0.9, -i * 2.2));
  }
  // Dach + Stützen
  parts.push(box(width + 1, 0.3, 9.5, 0xd93535, 0, 5.6, -3.4));
  parts.push(box(0.3, 5.5, 0.3, 0x30343c, -width / 2, 2.8, -7.6));
  parts.push(box(0.3, 5.5, 0.3, 0x30343c, width / 2, 2.8, -7.6));
  return merge(parts);
}

function modelWindmillTower(): THREE.BufferGeometry {
  return merge([
    cylinder(1.6, 2.6, 9, 0xf1e8d6, 0, 4.5, 0, 10),
    cone(2.2, 2.2, 0xa04a2a, 0, 10.1, 0, 10),
    box(1.0, 1.4, 0.2, 0x3a3a3a, 0, 2.2, 2.4),
  ]);
}

function modelWindmillBlades(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.BoxGeometry(0.9, 6.0, 0.12).translate(0, 3.2, 0);
    blade.rotateZ((i / 4) * Math.PI * 2);
    parts.push(colored(blade, 0xf6f1e4));
    const spar = new THREE.BoxGeometry(0.18, 6.4, 0.2).translate(0, 3.2, 0);
    spar.rotateZ((i / 4) * Math.PI * 2);
    parts.push(colored(spar, 0x6b4a2e));
  }
  parts.push(colored(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 8).rotateX(Math.PI / 2), 0x6b4a2e));
  return merge(parts);
}

function modelBalloon(color: number): THREE.BufferGeometry {
  return merge([
    blob(1.1, color, 0, 3.4, 0, 2),
    cone(0.25, 0.4, color, 0, 2.2, 0, 6).rotateX(Math.PI),
    cylinder(0.02, 0.02, 2.2, 0x555555, 0, 1.1, 0, 3),
  ]);
}

function modelCloud(rng: () => number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    parts.push(blob(3 + rng() * 3, 0xffffff, (i - n / 2) * 3.4 + rng() * 2, rng() * 1.5, rng() * 2 - 1, 1));
  }
  return merge(parts);
}

function modelPyramid(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(70, 52, 4).rotateY(Math.PI / 4).translate(0, 26, 0);
  return gradientColored(g, 0xc2925a, 0xe8c58a);
}

function modelRuin(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [box(16, 1.2, 12, 0xcdb48a, 0, 0.6, 0)];
  for (let i = 0; i < 6; i++) {
    const h = 4 + ((i * 7) % 5);
    const x = -6 + (i % 3) * 6;
    const z = i < 3 ? -4 : 4;
    parts.push(cylinder(0.7, 0.8, h, 0xd9c39c, x, 1.2 + h / 2, z, 10));
    parts.push(box(1.9, 0.5, 1.9, 0xc9b28a, x, 1.2 + h + 0.25, z));
  }
  parts.push(box(13, 0.7, 1.6, 0xd2bc95, 0, 1.2 + 8.5, -4));
  return merge(parts);
}

// ---------------------------------------------------------------------------
// Wehendes Flaggen-Material (onBeforeCompile) – Aufhängung an uv.x = 0
// ---------------------------------------------------------------------------

function createFlagMaterial(time: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, vertexColors: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.21;
        #else
          float ph = 0.0;
        #endif
        float w = uv.x;
        transformed.z += sin(uv.x * 7.0 - uTime * 6.0 + ph) * 0.18 * w + sin(uv.y * 5.0 + uTime * 3.7 + ph) * 0.05 * w;
        transformed.y += cos(uv.x * 5.0 - uTime * 5.0 + ph) * 0.06 * w;`,
      );
  };
  mat.customProgramCacheKey = () => 'kart-rush-flag-wave';
  return mat;
}

// ---------------------------------------------------------------------------
// Richtungspfeil-Textur (gelb/schwarz Chevrons)
// ---------------------------------------------------------------------------

function createArrowTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('[track] 2D-Canvas-Kontext nicht verfügbar');
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#ffd21f';
  for (let i = 0; i < 3; i++) {
    const x = 30 + i * 70;
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x + 40, 64);
    ctx.lineTo(x, 108);
    ctx.lineTo(x + 22, 108);
    ctx.lineTo(x + 62, 64);
    ctx.lineTo(x + 22, 20);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

// ---------------------------------------------------------------------------
// Platzierung
// ---------------------------------------------------------------------------

interface Placement {
  x: number;
  y: number;
  z: number;
  /** Rotation um Y */
  yaw: number;
  scale: number;
  /** Abstand zur Mittellinie */
  d: number;
  t: number;
}

class Placer {
  private readonly q = createTrackQuery();
  private readonly probe = new THREE.Vector3();
  readonly rng: () => number;
  private readonly hasGap: boolean;

  constructor(private readonly ctx: DecoContext) {
    this.rng = mulberry32(ctx.layout.seed * 31 + 7);
    this.hasGap = !!ctx.layout.gap;
  }

  /** Gibt true, wenn (x,z) in der Schlucht oder auf einer Flachstelle (Wasser) liegt. */
  private blocked(x: number, z: number): boolean {
    if (this.hasGap && this.ctx.field.ravineDepthAt(x, z) < -0.5) return true;
    for (const fs of this.ctx.flatSpots) {
      const dx = x - fs.x;
      const dz = z - fs.z;
      if (dx * dx + dz * dz < (fs.radius + 6) * (fs.radius + 6)) return true;
    }
    return false;
  }

  /** Zufällige Punkte mit Abstand [minD, maxD] zur Mittellinie. */
  scatter(count: number, minD: number, maxD: number, scaleMin = 0.9, scaleMax = 1.2, minSpacing = 0): Placement[] {
    const b = this.ctx.sampler.bounds;
    const out: Placement[] = [];
    const rng = this.rng;
    let attempts = 0;
    const maxAttempts = count * 40;
    while (out.length < count && attempts++ < maxAttempts) {
      const x = b.minX - maxD + rng() * (b.maxX - b.minX + 2 * maxD);
      const z = b.minZ - maxD + rng() * (b.maxZ - b.minZ + 2 * maxD);
      this.probe.set(x, 0, z);
      const q = this.ctx.sampler.closestPoint(this.probe, this.q);
      const d = q.distance - q.sample.halfWidth;
      if (d < minD || d > maxD) continue;
      if (this.blocked(x, z)) continue;
      if (minSpacing > 0) {
        let tooClose = false;
        for (let i = 0; i < out.length; i++) {
          const dx = out[i].x - x;
          const dz = out[i].z - z;
          if (dx * dx + dz * dz < minSpacing * minSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
      }
      const y = this.ctx.field.heightAt(x, z, q);
      out.push({ x, y, z, yaw: rng() * Math.PI * 2, scale: scaleMin + rng() * (scaleMax - scaleMin), d: q.distance, t: q.t });
    }
    return out;
  }

  /** Punkte entlang der Strecke mit festem seitlichen Versatz (beide Seiten oder eine). */
  alongTrack(spacing: number, lateral: number, sides: Array<-1 | 1>, tFilter?: (t: number) => boolean): Placement[] {
    const s = createTrackSample();
    const out: Placement[] = [];
    const n = Math.floor(this.ctx.sampler.length / spacing);
    const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const t = i / n;
      if (tFilter && !tFilter(t)) continue;
      this.ctx.sampler.sample(t, s);
      for (const side of sides) {
        p.copy(s.position).addScaledVector(s.right, side * (s.halfWidth + lateral));
        this.probe.copy(p);
        const q = this.ctx.sampler.closestPoint(this.probe, this.q);
        if (this.blocked(p.x, p.z)) continue;
        const y = this.ctx.field.heightAt(p.x, p.z, q);
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        out.push({ x: p.x, y, z: p.z, yaw, scale: 1, d: q.distance, t });
      }
    }
    return out;
  }

  /** Position auf/neben der Straße bei (t, lateral); Höhe = Straße oder Terrain. */
  at(t: number, lateral: number): Placement {
    const s = this.ctx.sampler.sample(t, createTrackSample());
    const p = new THREE.Vector3().copy(s.position).addScaledVector(s.right, lateral);
    let y: number;
    if (Math.abs(lateral) <= s.halfWidth) {
      y = s.position.y + lateral * s.right.y;
    } else {
      this.probe.copy(p);
      const q = this.ctx.sampler.closestPoint(this.probe, this.q);
      y = this.ctx.field.heightAt(p.x, p.z, q);
    }
    return { x: p.x, y, z: p.z, yaw: Math.atan2(s.tangent.x, s.tangent.z), scale: 1, d: Math.abs(lateral), t: wrapT(t) };
  }
}

// ---------------------------------------------------------------------------
// Instanzierung
// ---------------------------------------------------------------------------

const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const V = new THREE.Vector3();
const SCL = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  placements: Placement[],
  opts: { castShadow?: boolean; receiveShadow?: boolean; yOffset?: number; scaleY?: number } = {},
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, placements.length));
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    Q.setFromAxisAngle(UP, p.yaw);
    V.set(p.x, p.y + (opts.yOffset ?? 0), p.z);
    SCL.set(p.scale, p.scale * (opts.scaleY ?? 1), p.scale);
    M4.compose(V, Q, SCL);
    mesh.setMatrixAt(i, M4);
  }
  mesh.count = placements.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  mesh.frustumCulled = true;
  return mesh;
}

function stdMat(opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, ...opts });
}

// ---------------------------------------------------------------------------
// Haupt-Builder
// ---------------------------------------------------------------------------

export function buildDecorations(ctx: DecoContext): DecoBuild {
  const { theme, layout, sampler } = ctx;
  const pal = paletteFor(theme);
  const group = new THREE.Group();
  group.name = 'Decorations';
  const colliders: ObstacleCollider[] = [];
  const disposables: Array<{ dispose(): void }> = [];
  const updaters: Array<(dt: number, elapsed: number) => void> = [];
  const placer = new Placer(ctx);
  const rng = placer.rng;
  const flagTime: THREE.IUniform<number> = { value: 0 };
  const L = sampler.length;

  const add = (mesh: THREE.Object3D, ...d: Array<{ dispose(): void }>): void => {
    group.add(mesh);
    disposables.push(...d);
  };

  // ---- Hindernisse aus dem Layout ----
  buildObstacles(ctx, placer, layout.obstacles, colliders, add, rng);

  // ---- Thema-Deko ----
  switch (theme) {
    case 'meadow':
      buildMeadow(ctx, placer, pal, add, updaters, colliders);
      break;
    case 'desert':
      buildDesert(ctx, placer, pal, add, updaters, colliders);
      break;
    case 'snow':
      buildSnow(ctx, placer, pal, add, updaters, colliders);
      break;
    case 'night':
      buildNight(ctx, placer, pal, add, updaters, colliders);
      break;
  }

  // ---- Streckenposten-Flaggen (wehend) in Kurven ----
  {
    const flagMat = createFlagMaterial(flagTime);
    const flagGeo = new THREE.PlaneGeometry(1.5, 1.0, 10, 4).translate(0.75, 0, 0);
    const postGeo = colored(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6).translate(0, 1.6, 0), 0xdddddd);
    const postMat = stdMat({ flatShading: false });
    const spots = placer.alongTrack(28, 2.9, [-1, 1], (t) => {
      const i = Math.floor(wrapT(t) * sampler.count);
      return Math.abs(sampler.curvature[i]) > 1 / 110;
    });
    const posts = instanced(postGeo, postMat, spots, { castShadow: true });
    const flags = new THREE.InstancedMesh(flagGeo, flagMat, Math.max(1, spots.length));
    const flagColors = theme === 'night' ? [0x00e5ff, 0xff3d8e, 0xffe14d] : [0xffd21f, 0xe23b3b, 0x1e88e5, 0x43a047];
    const col = new THREE.Color();
    for (let i = 0; i < spots.length; i++) {
      const p = spots[i];
      // Flagge weht "nach hinten" (entgegen der Fahrtrichtung)
      Q.setFromAxisAngle(UP, p.yaw + Math.PI / 2);
      V.set(p.x, p.y + 2.9, p.z);
      SCL.set(1, 1, 1);
      M4.compose(V, Q, SCL);
      flags.setMatrixAt(i, M4);
      flags.setColorAt(i, col.setHex(flagColors[i % flagColors.length]));
    }
    flags.count = spots.length;
    flags.instanceMatrix.needsUpdate = true;
    if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
    flags.castShadow = true;
    add(posts, postGeo, postMat);
    add(flags, flagGeo, flagMat);
  }

  // ---- Richtungspfeile vor scharfen Kurven ----
  {
    const arrowTex = createArrowTexture(ctx.anisotropy);
    const boardGeo = new THREE.PlaneGeometry(3.2, 1.6);
    const boardMat = new THREE.MeshStandardMaterial({
      map: arrowTex,
      side: THREE.DoubleSide,
      roughness: 0.6,
      emissive: theme === 'night' ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
      emissiveMap: theme === 'night' ? arrowTex : null,
      emissiveIntensity: theme === 'night' ? 0.7 : 0,
    });
    const legGeo = colored(new THREE.BoxGeometry(0.12, 1.6, 0.12).translate(0, 0.8, 0), 0x444444);
    const legMat = stdMat();
    const s = createTrackSample();
    for (const t of layout.arrowSpots) {
      sampler.sample(t + 40 / L, s);
      const i = Math.floor(wrapT(t + 40 / L) * sampler.count);
      const k = sampler.curvature[i];
      // Schild auf der Kurvenaußenseite, 30 m vor dem Scheitel
      const outside: -1 | 1 = k > 0 ? -1 : 1;
      const p = placer.at(t, outside * (s.halfWidth + 3.2));
      const yawFace = p.yaw + Math.PI; // Fläche zeigt zu den ankommenden Fahrern
      const board = new THREE.Mesh(boardGeo, boardMat);
      board.position.set(p.x, p.y + 2.3, p.z);
      board.rotation.y = yawFace;
      // Lokal +X der Tafel zeigt (nach der Drehung) nach links aus Fahrersicht; die
      // Textur-Chevrons zeigen nach +u → bei Rechtskurve spiegeln, damit sie nach rechts zeigen
      board.scale.x = k > 0 ? -1 : 1;
      board.castShadow = true;
      group.add(board);
      for (const dx of [-1.3, 1.3]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(p.x + Math.cos(yawFace) * dx, p.y, p.z - Math.sin(yawFace) * dx);
        leg.rotation.y = yawFace;
        group.add(leg);
      }
    }
    disposables.push(arrowTex, boardGeo, boardMat, legGeo, legMat);
  }

  // ---- Tribüne mit Publikum an Start/Ziel (links der Strecke) ----
  {
    const s = sampler.sample(20 / L, createTrackSample());
    const width = 26;
    const standGeo = modelGrandstandTier(width);
    const standMat = stdMat();
    const stand = new THREE.Mesh(standGeo, standMat);
    const p = placer.at(24 / L, -(s.halfWidth + 6.5));
    // Tribüne blickt zur Strecke: lokale -Z zeigt weg von der Strecke → um 90° drehen
    stand.position.set(p.x, p.y, p.z);
    stand.rotation.y = p.yaw + Math.PI / 2;
    stand.castShadow = true;
    stand.receiveShadow = true;
    add(stand, standGeo, standMat);

    // Publikum: kleine Kugeln in Zufallsfarben, wippen im update
    const headGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const bodyGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.7, 6).translate(0, -0.55, 0);
    const audienceGeo = merge([colored(headGeo, 0xffffff), colored(bodyGeo, 0xffffff)]);
    const audienceMat = stdMat({ vertexColors: false });
    const perRow = Math.floor(width / 0.9);
    const total = perRow * 4;
    const audience = new THREE.InstancedMesh(audienceGeo, audienceMat, total);
    const base: THREE.Matrix4[] = [];
    const phases: number[] = [];
    const colorsPool = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0xff7043, 0x8e24aa, 0xffffff, 0x00acc1];
    const col = new THREE.Color();
    const local = new THREE.Vector3();
    let k = 0;
    for (let row = 0; row < 4; row++) {
      for (let c = 0; c < perRow; c++) {
        if (rng() < 0.12) continue; // Lücken
        local.set(-width / 2 + 0.45 + c * 0.9 + (rng() - 0.5) * 0.3, 0.9 + row * 0.9 + 0.95, -row * 2.2 - 0.3);
        local.applyAxisAngle(UP, stand.rotation.y).add(stand.position);
        Q.setFromAxisAngle(UP, stand.rotation.y);
        SCL.set(1, 1, 1);
        M4.compose(local, Q, SCL);
        audience.setMatrixAt(k, M4);
        audience.setColorAt(k, col.setHex(colorsPool[Math.floor(rng() * colorsPool.length)]));
        base.push(M4.clone());
        phases.push(rng() * Math.PI * 2);
        k++;
      }
    }
    audience.count = k;
    audience.instanceMatrix.needsUpdate = true;
    if (audience.instanceColor) audience.instanceColor.needsUpdate = true;
    audience.castShadow = true;
    add(audience, audienceGeo, audienceMat);
    const tmp = new THREE.Matrix4();
    updaters.push((_dt, elapsed) => {
      for (let i = 0; i < base.length; i++) {
        const bob = Math.max(0, Math.sin(elapsed * 4.2 + phases[i])) * 0.28;
        tmp.copy(base[i]);
        tmp.elements[13] += bob;
        audience.setMatrixAt(i, tmp);
      }
      audience.instanceMatrix.needsUpdate = true;
    });
  }

  // ---- Wolken (nur tagsüber) ----
  if (theme !== 'night') {
    const cloudGeo = modelCloud(rng);
    const cloudMat = stdMat({ flatShading: true, roughness: 1, transparent: true, opacity: 0.92, depthWrite: false });
    const b = sampler.bounds;
    const clouds: Placement[] = [];
    for (let i = 0; i < 18; i++) {
      clouds.push({
        x: b.minX - 200 + rng() * (b.maxX - b.minX + 400),
        y: 110 + rng() * 60,
        z: b.minZ - 200 + rng() * (b.maxZ - b.minZ + 400),
        yaw: rng() * Math.PI,
        scale: 1.2 + rng() * 1.8,
        d: 0,
        t: 0,
      });
    }
    const cloudMesh = instanced(cloudGeo, cloudMat, clouds, { castShadow: false, receiveShadow: false });
    add(cloudMesh, cloudGeo, cloudMat);
    updaters.push((dt) => {
      cloudMesh.position.x += dt * 1.2;
      if (cloudMesh.position.x > 300) cloudMesh.position.x = -300;
    });
  }

  const update = (dt: number, elapsed: number): void => {
    flagTime.value = elapsed;
    for (let i = 0; i < updaters.length; i++) updaters[i](dt, elapsed);
  };
  const dispose = (): void => {
    for (const d of disposables) d.dispose();
    group.clear();
  };
  return { group, colliders, update, dispose };
}

type AddFn = (mesh: THREE.Object3D, ...d: Array<{ dispose(): void }>) => void;
type Updater = (dt: number, elapsed: number) => void;

// ---------------------------------------------------------------------------
// Hindernisse
// ---------------------------------------------------------------------------

function buildObstacles(ctx: DecoContext, placer: Placer, defs: ObstacleDef[], colliders: ObstacleCollider[], add: AddFn, rng: () => number): void {
  const byKind = new Map<string, { geo: THREE.BufferGeometry; placements: Placement[]; radius: number; box?: THREE.Vector3 }>();
  const rockColor = ctx.theme === 'desert' ? 0xb08a5e : ctx.theme === 'snow' ? 0x8a929c : 0x8b8f93;
  const proto = (kind: ObstacleDef['kind']): { geo: THREE.BufferGeometry; radius: number; box?: THREE.Vector3 } => {
    switch (kind) {
      case 'rock':
        return { geo: modelRock(rng, rockColor), radius: 1.35 };
      case 'barrel':
        return { geo: modelBarrel(ctx.theme === 'night' ? 0x2f80ed : 0xd9432f), radius: 0.75 };
      case 'hay':
        return { geo: modelHay(), box: new THREE.Vector3(0.9, 0.85, 0.85), radius: 1 };
      case 'snowman':
        return { geo: modelSnowman(), radius: 0.95 };
      case 'cactus':
        return { geo: modelCactus(), radius: 0.7 };
      case 'iceblock':
        return { geo: modelIceBlock(), box: new THREE.Vector3(0.9, 0.8, 0.9), radius: 1 };
      case 'cone':
        return { geo: modelCone(), radius: 0.5 };
      case 'crate':
        return { geo: modelCrate(), box: new THREE.Vector3(0.72, 0.72, 0.72), radius: 1 };
      case 'tireStack':
        return { geo: modelTireStack(), radius: 1.1 };
      default:
        return { geo: modelCone(), radius: 0.5 };
    }
  };
  for (const def of defs) {
    let entry = byKind.get(def.kind);
    if (!entry) {
      const p = proto(def.kind);
      entry = { geo: p.geo, placements: [], radius: p.radius, box: p.box };
      byKind.set(def.kind, entry);
    }
    const p = placer.at(def.t, def.lateral);
    p.scale = def.scale ?? 1;
    p.yaw += rng() * 0.6 - 0.3;
    entry.placements.push(p);
    if (entry.box) {
      colliders.push({
        kind: 'box',
        position: new THREE.Vector3(p.x, p.y + entry.box.y * p.scale, p.z),
        halfSize: entry.box.clone().multiplyScalar(p.scale),
        rotationY: p.yaw,
      });
    } else {
      colliders.push({
        kind: 'sphere',
        position: new THREE.Vector3(p.x, p.y + entry.radius * p.scale * 0.8, p.z),
        radius: entry.radius * p.scale,
      });
    }
  }
  for (const [kind, e] of byKind) {
    const mat = kind === 'iceblock' ? stdMat({ transparent: true, opacity: 0.8, roughness: 0.2 }) : stdMat();
    const mesh = instanced(e.geo, mat, e.placements);
    mesh.name = `Obstacle:${kind}`;
    add(mesh, e.geo, mat);
  }
}

/** Baum-/Objektkollider für Deko nahe der Strecke (Kugel am Stamm). */
function addNearColliders(placements: Placement[], colliders: ObstacleCollider[], maxD: number, radius: number): void {
  for (const p of placements) {
    if (p.d <= maxD) colliders.push({ kind: 'sphere', position: new THREE.Vector3(p.x, p.y + radius, p.z), radius: radius * p.scale });
  }
}

// ---------------------------------------------------------------------------
// Wiese
// ---------------------------------------------------------------------------

function buildMeadow(ctx: DecoContext, placer: Placer, pal: ThemePalette, add: AddFn, updaters: Updater[], colliders: ObstacleCollider[]): void {
  const rng = placer.rng;
  // Laubbäume: nah (mit Kollidern) und fern
  for (let variant = 0; variant < 3; variant++) {
    const geo = modelTree(rng);
    const mat = stdMat();
    const near = placer.scatter(60, 7, 30, 0.8, 1.3, 5);
    const far = placer.scatter(160, 30, 260, 0.9, 1.6, 6);
    addNearColliders(near, colliders, 32, 0.6);
    add(instanced(geo, mat, near.concat(far)), geo, mat);
  }
  // Büsche & Blumen
  {
    const geo = modelBush();
    const mat = stdMat();
    add(instanced(geo, mat, placer.scatter(140, 4, 120, 0.7, 1.4)), geo, mat);
  }
  {
    const geo = modelFlower();
    const mat = stdMat({ vertexColors: false });
    const spots = placer.scatter(700, 3, 90, 0.8, 1.4);
    const mesh = instanced(geo, mat, spots, { castShadow: false });
    // Blüten-Farbe per Instanz
    const col = new THREE.Color();
    const cols = [0xff5f9e, 0xffe14d, 0xffffff, 0xff8a3d, 0x9c6bff];
    for (let i = 0; i < spots.length; i++) mesh.setColorAt(i, col.setHex(cols[i % cols.length]));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    add(mesh, geo, mat);
  }
  // Zäune entlang ausgewählter Abschnitte
  {
    const geo = modelFencePost();
    const mat = stdMat();
    const spots = placer.alongTrack(3, 5.5, [-1, 1], (t) => (t > 0.05 && t < 0.2) || (t > 0.55 && t < 0.7) || (t > 0.86 && t < 0.98));
    add(instanced(geo, mat, spots), geo, mat);
  }
  // Heuballen
  {
    const geo = modelHay();
    const mat = stdMat();
    add(instanced(geo, mat, placer.scatter(30, 8, 80, 0.9, 1.2, 6)), geo, mat);
  }
  // Windmühle mit rotierenden Flügeln
  {
    const towerGeo = modelWindmillTower();
    const bladesGeo = modelWindmillBlades();
    const mat = stdMat();
    const spot = placer.scatter(1, 35, 60, 1, 1)[0];
    if (spot) {
      const tower = new THREE.Mesh(towerGeo, mat);
      tower.position.set(spot.x, spot.y, spot.z);
      tower.rotation.y = spot.yaw;
      tower.castShadow = true;
      const blades = new THREE.Mesh(bladesGeo, mat);
      blades.position.set(0, 8.6, 2.9);
      blades.castShadow = true;
      tower.add(blades);
      add(tower, towerGeo, bladesGeo, mat);
      updaters.push((dt) => {
        blades.rotation.z += dt * 0.9;
      });
    }
  }
  // Ballons (schweben & wippen)
  {
    const balloonGroup = new THREE.Group();
    const cols = [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047, 0xff7043];
    const geos: THREE.BufferGeometry[] = [];
    const mat = stdMat();
    const items: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    const spots = placer.scatter(10, 6, 40, 1, 1, 10);
    for (let i = 0; i < spots.length; i++) {
      const g = modelBalloon(cols[i % cols.length]);
      geos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(spots[i].x, spots[i].y + 3 + rng() * 3, spots[i].z);
      m.castShadow = true;
      balloonGroup.add(m);
      items.push({ mesh: m, baseY: m.position.y, phase: rng() * Math.PI * 2 });
    }
    add(balloonGroup, mat, ...geos);
    updaters.push((_dt, elapsed) => {
      for (const it of items) {
        it.mesh.position.y = it.baseY + Math.sin(elapsed * 0.9 + it.phase) * 0.6;
        it.mesh.rotation.z = Math.sin(elapsed * 0.7 + it.phase) * 0.08;
      }
    });
  }
  // See (dekorativ, weit weg)
  for (const fs of ctx.flatSpots) {
    const water = createWaterMesh(fs.x, fs.z, fs.y + 0.3, fs.radius, pal.water);
    water.material.uniforms.uFogColor.value.setHex(pal.fogColor);
    water.material.uniforms.uFogNear.value = pal.fogNear;
    water.material.uniforms.uFogFar.value = pal.fogFar;
    add(water, water.geometry, water.material);
    updaters.push((_dt, elapsed) => {
      water.material.uniforms.uTime.value = elapsed;
    });
    // Ein paar Bäume ums Ufer
    const geo = modelTree(rng);
    const mat = stdMat();
    const ring: Placement[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rng() * 0.3;
      const r = fs.radius + 6 + rng() * 12;
      const x = fs.x + Math.cos(a) * r;
      const z = fs.z + Math.sin(a) * r;
      ring.push({ x, y: ctx.field.heightAt(x, z), z, yaw: rng() * 6, scale: 1 + rng() * 0.5, d: 999, t: 0 });
    }
    add(instanced(geo, mat, ring), geo, mat);
  }
}

// ---------------------------------------------------------------------------
// Wüste
// ---------------------------------------------------------------------------

function buildDesert(ctx: DecoContext, placer: Placer, pal: ThemePalette, add: AddFn, updaters: Updater[], colliders: ObstacleCollider[]): void {
  const rng = placer.rng;
  // Kakteen
  {
    const geo = modelCactus();
    const mat = stdMat();
    const near = placer.scatter(50, 5, 30, 0.7, 1.3, 5);
    const far = placer.scatter(160, 30, 240, 0.8, 1.6, 5);
    addNearColliders(near, colliders, 32, 0.6);
    add(instanced(geo, mat, near.concat(far)), geo, mat);
  }
  // Felsformationen (mehrere Varianten, teils riesig)
  for (let v = 0; v < 4; v++) {
    const geo = modelRock(rng, [0xb08a5e, 0xc39a6a, 0x9d7a52, 0xa8825c][v]);
    const mat = stdMat();
    const near = placer.scatter(25, 4, 30, 1, 2.2, 6);
    const far = placer.scatter(70, 30, 260, 2.5, 7, 12);
    addNearColliders(near, colliders, 32, 1.2);
    add(instanced(geo, mat, near.concat(far)), geo, mat);
  }
  // Pyramide + Ruine (auf Flachstellen)
  const [oasis, pyramidSpot, ruinSpot] = ctx.flatSpots;
  if (pyramidSpot) {
    const geo = modelPyramid();
    const mat = stdMat({ roughness: 1 });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pyramidSpot.x, pyramidSpot.y, pyramidSpot.z);
    m.rotation.y = 0.4;
    m.castShadow = true;
    m.receiveShadow = true;
    add(m, geo, mat);
  }
  if (ruinSpot) {
    const geo = modelRuin();
    const mat = stdMat();
    const m = new THREE.Mesh(geo, mat);
    m.position.set(ruinSpot.x, ruinSpot.y, ruinSpot.z);
    m.rotation.y = rng() * Math.PI;
    m.castShadow = true;
    m.receiveShadow = true;
    add(m, geo, mat);
  }
  // Oase: Wasser + Palmen
  if (oasis) {
    const water = createWaterMesh(oasis.x, oasis.z, oasis.y + 0.25, oasis.radius * 0.8, pal.water);
    water.material.uniforms.uFogColor.value.setHex(pal.fogColor);
    water.material.uniforms.uFogNear.value = pal.fogNear;
    water.material.uniforms.uFogFar.value = pal.fogFar;
    add(water, water.geometry, water.material);
    updaters.push((_dt, elapsed) => {
      water.material.uniforms.uTime.value = elapsed;
    });
    const geo = modelPalm();
    const mat = stdMat();
    const ring: Placement[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng() * 0.4;
      const r = oasis.radius * 0.8 + 3 + rng() * 8;
      const x = oasis.x + Math.cos(a) * r;
      const z = oasis.z + Math.sin(a) * r;
      ring.push({ x, y: ctx.field.heightAt(x, z), z, yaw: rng() * 6, scale: 0.9 + rng() * 0.5, d: 999, t: 0 });
    }
    add(instanced(geo, mat, ring), geo, mat);
  }
  // Vereinzelte Palmen an der Strecke
  {
    const geo = modelPalm();
    const mat = stdMat();
    const spots = placer.scatter(24, 6, 40, 0.8, 1.3, 8);
    addNearColliders(spots, colliders, 32, 0.5);
    add(instanced(geo, mat, spots), geo, mat);
  }
}

// ---------------------------------------------------------------------------
// Schnee
// ---------------------------------------------------------------------------

function buildSnow(ctx: DecoContext, placer: Placer, _pal: ThemePalette, add: AddFn, _updaters: Updater[], colliders: ObstacleCollider[]): void {
  const rng = placer.rng;
  // Tannen
  for (let v = 0; v < 3; v++) {
    const geo = modelFir(rng);
    const mat = stdMat();
    const near = placer.scatter(60, 6, 30, 0.8, 1.3, 5);
    const far = placer.scatter(220, 30, 300, 0.9, 1.8, 6);
    addNearColliders(near, colliders, 32, 0.55);
    add(instanced(geo, mat, near.concat(far)), geo, mat);
  }
  // Schneemänner (dekorativ, abseits)
  {
    const geo = modelSnowman();
    const mat = stdMat();
    add(instanced(geo, mat, placer.scatter(18, 6, 60, 0.8, 1.2, 8)), geo, mat);
  }
  // Eisblöcke
  {
    const geo = modelIceBlock();
    const mat = stdMat({ transparent: true, opacity: 0.8, roughness: 0.2 });
    add(instanced(geo, mat, placer.scatter(40, 5, 90, 0.7, 1.8, 5)), geo, mat);
  }
  // Felsen
  {
    const geo = modelRock(rng, 0x8a929c);
    const mat = stdMat();
    add(instanced(geo, mat, placer.scatter(60, 6, 200, 1, 4, 8)), geo, mat);
  }
  // Hütten mit warmen Fenstern
  {
    const geo = modelHut();
    const mat = stdMat();
    const spots = placer.scatter(9, 14, 70, 0.9, 1.2, 25);
    for (const p of spots) colliders.push({ kind: 'box', position: new THREE.Vector3(p.x, p.y + 1.9, p.z), halfSize: new THREE.Vector3(2.8, 1.9, 2.8), rotationY: p.yaw });
    add(instanced(geo, mat, spots), geo, mat);
  }
}

// ---------------------------------------------------------------------------
// Nacht / Stadt
// ---------------------------------------------------------------------------

function buildNight(ctx: DecoContext, placer: Placer, _pal: ThemePalette, add: AddFn, updaters: Updater[], colliders: ObstacleCollider[]): void {
  const { sampler } = ctx;
  const neonMats: THREE.MeshBasicMaterial[] = [];

  // Hochhäuser: 6 Varianten, Fenster-Emissive
  const win = createWindowTextures(ctx.layout.seed, ctx.anisotropy);
  const roofMat = stdMat({ vertexColors: false, color: 0x161820, roughness: 0.9 });
  const variants: Array<[number, number, number, number]> = [
    [14, 38, 14, 0x9aa0b4],
    [18, 62, 16, 0x8a90a8],
    [12, 26, 20, 0xa2a8bc],
    [22, 84, 22, 0x7d84a0],
    [16, 48, 12, 0x949ab0],
    [10, 32, 10, 0xa8aec2],
  ];
  const wallMats: THREE.MeshStandardMaterial[] = [];
  for (const [w, h, d, tint] of variants) {
    const geo = modelBuilding(w, h, d, tint);
    const wallMat = new THREE.MeshStandardMaterial({
      map: win.map,
      emissiveMap: win.emissive,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.1,
      vertexColors: true,
      roughness: 0.6,
      metalness: 0.2,
    });
    wallMats.push(wallMat);
    const spots = placer.scatter(22, 16, 260, 0.85, 1.25, Math.max(w, d) * 1.3);
    for (const p of spots) {
      if (p.d < 60) {
        colliders.push({ kind: 'box', position: new THREE.Vector3(p.x, p.y + (h * p.scale) / 2, p.z), halfSize: new THREE.Vector3((w / 2) * p.scale, (h / 2) * p.scale, (d / 2) * p.scale), rotationY: p.yaw });
      }
    }
    const mesh = instanced(geo, [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat], spots, { castShadow: true });
    add(mesh, geo, wallMat);
  }
  add(new THREE.Group(), roofMat, win.map, win.emissive);

  // Straßenlaternen entlang der Strecke (+ wenige echte Punktlichter nahe Start)
  {
    const postGeo = modelLamp();
    const postMat = stdMat({ flatShading: false, metalness: 0.4, roughness: 0.5 });
    const spots = placer.alongTrack(26, 3.4, [-1, 1]);
    // Laternenkopf zeigt zur Straße: Arm entlang lokal +Z → Yaw so drehen, dass +Z zur Straße zeigt
    for (const p of spots) {
      const s = sampler.sample(p.t, createTrackSample());
      const toRoad = Math.atan2(s.position.x - p.x, s.position.z - p.z);
      p.yaw = toRoad;
    }
    add(instanced(postGeo, postMat, spots), postGeo, postMat);
    const headGeo = new THREE.SphereGeometry(0.42, 10, 8);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd889, emissiveIntensity: 2.2, roughness: 0.4 });
    const heads = spots.map((p) => ({ ...p, x: p.x + Math.sin(p.yaw) * 2.1, z: p.z + Math.cos(p.yaw) * 2.1, y: p.y + 6.35 }));
    add(instanced(headGeo, headMat, heads, { castShadow: false, receiveShadow: false }), headGeo, headMat);
    // Punktlichter: die 6 Laternen, die der Startlinie am nächsten sind
    const sorted = heads.slice().sort((a, b) => Math.min(a.t, 1 - a.t) - Math.min(b.t, 1 - b.t)).slice(0, 6);
    for (const p of sorted) {
      const light = new THREE.PointLight(0xffd889, 30, 40, 2);
      light.position.set(p.x, p.y - 0.4, p.z);
      add(light, light);
    }
  }

  // Neon-Schilder auf Masten nahe der Strecke
  {
    const texts: Array<[string, number]> = [['KART', 0xff3d8e], ['RUSH', 0x00e5ff], ['NEON', 0xffe14d], ['DRIFT', 0x7c4dff], ['NIGHT', 0x00ff9d], ['TURBO', 0xff8a3d]];
    const poleGeo = colored(new THREE.CylinderGeometry(0.15, 0.2, 7, 6).translate(0, 3.5, 0), 0x2a2d38);
    const poleMat = stdMat({ flatShading: false });
    const spots = placer.scatter(14, 5, 30, 1, 1, 30);
    const signGeo = new THREE.PlaneGeometry(6, 1.5);
    const geos: THREE.BufferGeometry[] = [poleGeo, signGeo];
    const mats: THREE.Material[] = [poleMat];
    const texList: THREE.Texture[] = [];
    add(instanced(poleGeo, poleMat, spots), ...geos, ...mats);
    for (let i = 0; i < spots.length; i++) {
      const [text, color] = texts[i % texts.length];
      const tex = createNeonTextTexture(text, color, ctx.anisotropy);
      texList.push(tex);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
      neonMats.push(mat);
      const p = spots[i];
      const s = sampler.sample(p.t, createTrackSample());
      const sign = new THREE.Mesh(signGeo, mat);
      sign.position.set(p.x, p.y + 6.6, p.z);
      // Schild quer zur Strecke – zu den ankommenden Fahrern gerichtet
      sign.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI;
      add(sign, mat, tex);
    }
  }

  // Werbebanner (Billboards)
  {
    const ads: Array<[string, number, number]> = [['KART RUSH', 0x111827, 0x00e5ff], ['TURBO OIL', 0x7f1d1d, 0xffe14d], ['NEON TIRES', 0x0f172a, 0xff3d8e], ['GO FAST', 0x052e16, 0x00ff9d]];
    const frameGeo = merge([box(0.3, 7, 0.3, 0x2a2d38, -4.2, 3.5, 0), box(0.3, 7, 0.3, 0x2a2d38, 4.2, 3.5, 0), box(9, 0.25, 0.4, 0x2a2d38, 0, 7.1, 0)]);
    const frameMat = stdMat();
    const boardGeo = new THREE.PlaneGeometry(8.4, 2.1);
    const spots = placer.scatter(8, 6, 26, 1, 1, 50);
    add(instanced(frameGeo, frameMat, spots), frameGeo, frameMat, boardGeo);
    for (let i = 0; i < spots.length; i++) {
      const [text, bg, fg] = ads[i % ads.length];
      const tex = createAdTexture(text, bg, fg, ctx.anisotropy);
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.7 });
      const p = spots[i];
      const s = sampler.sample(p.t, createTrackSample());
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.set(p.x, p.y + 5.9, p.z);
      board.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI;
      add(board, mat, tex);
      // Rahmen mit dem Schild ausrichten
      p.yaw = board.rotation.y;
    }
  }

  updaters.push((_dt, elapsed) => {
    const pulse = 0.82 + 0.18 * Math.sin(elapsed * 3.1);
    for (let i = 0; i < neonMats.length; i++) {
      const flicker = i % 5 === 3 ? (Math.sin(elapsed * 23 + i) > 0.92 ? 0.35 : 1) : 1;
      neonMats[i].color.setScalar(pulse * flicker);
    }
    const winPulse = 1.0 + 0.12 * Math.sin(elapsed * 0.7);
    for (const m of wallMats) m.emissiveIntensity = winPulse;
  });
}
