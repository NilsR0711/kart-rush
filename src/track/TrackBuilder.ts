/**
 * TrackBuilder: baut aus einer TrackDef die komplette Strecke (Straße, Terrain,
 * Deko) und implementiert die `Track`-Schnittstelle aus core/types.
 *
 * Performance-Vertrag für die Abfragen (siehe auch spatial.ts):
 * - `sample(t)` und `closestPoint(pos)` liefern gepoolte Objekte (Ring mit 8
 *   Einträgen). Ein Rückgabewert ist gültig, bis dieselbe Methode 8-mal erneut
 *   aufgerufen wurde – bei Bedarf kopieren.
 * - `surfaceAt(pos)` liefert ein gepooltes SurfaceInfo (Ring mit 8 Einträgen),
 *   dieselbe Regel.
 * - Keine Allokationen pro Aufruf.
 */
import * as THREE from 'three';
import { RACE } from '../core/constants';
import type {
  BoostPad,
  MinimapData,
  ObstacleCollider,
  StartSlot,
  SurfaceInfo,
  Track,
  TrackDef,
  TrackQuery,
  TrackSample,
} from '../core/types';
import { getLayout, type TrackLayout } from './curves';
import { buildDecorations } from './decorations';
import { buildRoad } from './road';
import { TrackSampler, buildSamplerFromLayout, createTrackQuery, deltaT, wrapT } from './spatial';
import { TerrainField, buildTerrainMesh, type FlatSpot } from './terrain';
import { createTrackTextures } from './textures';

export { createTrackLighting, type TrackLighting } from './lighting';
export { createSky, type SkyMesh } from './sky';

/** Ab dieser horizontalen Entfernung zur Mittellinie meldet surfaceAt 'wall'. */
export const WALL_DISTANCE = 80;
/** Anzahl der Minimap-Punkte */
const MINIMAP_POINTS = 200;
const SURFACE_POOL = 8;

/**
 * Flachstellen je Strecke (See, Oase, Pyramide, Ruine) – Positionen relativ zur
 * Strecken-Bounding-Box, damit sie sicher außerhalb der Fahrbahn liegen.
 */
function flatSpotsFor(layout: TrackLayout, sampler: TrackSampler): FlatSpot[] {
  const b = sampler.bounds;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  switch (layout.id) {
    case 'sunny-circuit':
      // See südlich der Strecke (außerhalb des Wall-Radius)
      return [{ x: cx + 40, z: b.minZ - 150, radius: 55, y: -3 }];
    case 'dune-drift': {
      // Oase am streckenfernsten Punkt im Inneren der Bounding-Box
      const inner = mostInteriorPoint(sampler);
      return [
        { x: inner.x, z: inner.z, radius: Math.max(10, Math.min(22, inner.distance - 34)), y: inner.y - 1 },
        // Pyramide weit im Süden
        { x: cx + 30, z: b.minZ - 190, radius: 90, y: 0 },
        // Ruine im Westen
        { x: b.minX - 120, z: cz - 40, radius: 20, y: 2 },
      ];
    }
    default:
      return [];
  }
}

/**
 * Punkt innerhalb der Strecken-Bounding-Box mit maximalem Abstand zur Mittellinie
 * (Rastersuche, 8 m). Liefert zusätzlich die Straßenhöhe des nächsten Abschnitts.
 */
function mostInteriorPoint(sampler: TrackSampler): { x: number; z: number; y: number; distance: number } {
  const b = sampler.bounds;
  const probe = new THREE.Vector3();
  let best = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, y: 0, distance: 0 };
  for (let z = b.minZ; z <= b.maxZ; z += 8) {
    for (let x = b.minX; x <= b.maxX; x += 8) {
      probe.set(x, 0, z);
      const q = sampler.closestPoint(probe);
      if (q.distance > best.distance) best = { x, z, y: q.sample.position.y, distance: q.distance };
    }
  }
  return best;
}

/** Boost-Pad-Trefferprüfung in Streckenkoordinaten (t, lateral). */
interface PadZone {
  t: number;
  halfLenT: number;
  halfWidth: number;
}

class BuiltTrack implements Track {
  readonly def: TrackDef;
  readonly group: THREE.Group;
  readonly curve: THREE.CatmullRomCurve3;
  readonly length: number;
  readonly startSlots: StartSlot[];
  readonly checkpoints: number[];
  readonly itemBoxSpawns: THREE.Vector3[];
  readonly boostPads: BoostPad[];
  readonly obstacles: ObstacleCollider[];
  readonly minimap: MinimapData;

  private readonly sampler: TrackSampler;
  private readonly field: TerrainField;
  private readonly padZones: PadZone[];
  private readonly gap0: number;
  private readonly gap1: number;
  private readonly hasGap: boolean;
  private readonly surfaceQuery: TrackQuery = createTrackQuery();
  private readonly surfacePool: SurfaceInfo[] = [];
  private surfacePoolIdx = 0;
  private readonly disposers: Array<() => void> = [];
  private readonly updaters: Array<(dt: number, elapsed: number) => void> = [];

  constructor(def: TrackDef, layout: TrackLayout, renderer?: THREE.WebGLRenderer) {
    this.def = def;
    const anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

    // --- Mittellinie & Sampler ---
    const { curve, sampler } = buildSamplerFromLayout(layout, 2048);
    this.curve = curve;
    this.sampler = sampler;
    this.length = sampler.length;

    // --- Terrain-Höhenfeld ---
    const flatSpots = flatSpotsFor(layout, sampler);
    this.field = new TerrainField({ theme: def.theme, layout, sampler, flatSpots });

    // --- Lücke (Void) ---
    this.hasGap = !!layout.gap;
    this.gap0 = layout.gap ? layout.gap.t : 0;
    this.gap1 = layout.gap ? layout.gap.t + layout.gap.length / sampler.length : 0;

    // --- Szene ---
    this.group = new THREE.Group();
    this.group.name = `Track:${def.id}`;

    const textures = createTrackTextures(def.theme, def.name, anisotropy);
    this.disposers.push(() => textures.all.forEach((t) => t.dispose()));

    const terrain = buildTerrainMesh(this.field, sampler, 1200, 220);
    this.group.add(terrain);
    this.disposers.push(() => {
      terrain.geometry.dispose();
      (terrain.material as THREE.Material).dispose();
    });

    const road = buildRoad(sampler, layout, def.theme, textures);
    this.group.add(road.group);
    this.disposers.push(() => {
      road.geometries.forEach((g) => g.dispose());
      road.materials.forEach((m) => m.dispose());
    });
    this.updaters.push((_dt, elapsed) => {
      road.boostTime.value = elapsed;
      if (road.emissiveMaterials.length > 0) {
        const pulse = 0.8 + 0.2 * Math.sin(elapsed * 2.4);
        for (const m of road.emissiveMaterials) m.emissiveIntensity = pulse;
      }
    });
    this.boostPads = road.boostPads;
    this.padZones = layout.boostPads.map((t) => {
      const s = sampler.sample(t);
      return { t: wrapT(t), halfLenT: 3.2 / sampler.length, halfWidth: s.halfWidth * 0.6 };
    });

    const deco = buildDecorations({ theme: def.theme, layout, sampler, field: this.field, anisotropy, flatSpots });
    this.group.add(deco.group);
    this.disposers.push(() => deco.dispose());
    this.updaters.push(deco.update);
    this.obstacles = deco.colliders;

    // --- Gameplay-Daten ---
    this.startSlots = this.buildStartSlots();
    this.checkpoints = layout.checkpoints.slice().sort((a, b) => a - b);
    if (this.checkpoints[0] !== 0) this.checkpoints[0] = 0;
    this.itemBoxSpawns = this.buildItemBoxSpawns(layout);
    this.minimap = this.buildMinimap();

    for (let i = 0; i < SURFACE_POOL; i++) {
      this.surfacePool.push({ height: 0, type: 'road', normal: new THREE.Vector3(0, 1, 0) });
    }
  }

  // -------------------------------------------------------------------------
  // Abfragen
  // -------------------------------------------------------------------------

  sample(t: number): TrackSample {
    return this.sampler.sample(t);
  }

  closestPoint(position: THREE.Vector3): TrackQuery {
    return this.sampler.closestPoint(position);
  }

  /**
   * Oberfläche an einer Weltposition:
   * - innerhalb der Straßenbreite: 'road' (Höhe inkl. Überhöhung) bzw. 'boost' auf Pads,
   *   'void' in der Sprung-Lücke (Höhe = Schluchtboden)
   * - daneben bis 80 m: 'offroad' (Terrainhöhe)
   * - weiter als 80 m: 'wall' (unsichtbare Begrenzung)
   */
  surfaceAt(position: THREE.Vector3): SurfaceInfo {
    const out = this.surfacePool[(this.surfacePoolIdx = (this.surfacePoolIdx + 1) % SURFACE_POOL)];
    const q = this.sampler.closestPoint(position, this.surfaceQuery);
    const s = q.sample;
    const hw = s.halfWidth;
    const lat = q.lateral;
    const absLat = lat < 0 ? -lat : lat;

    if (q.distance > WALL_DISTANCE) {
      out.type = 'wall';
      out.height = this.field.heightAt(position.x, position.z, q);
      out.normal.set(0, 1, 0);
      return out;
    }

    if (absLat <= hw) {
      if (this.hasGap && q.t > this.gap0 && q.t < this.gap1) {
        out.type = 'void';
        out.height = this.field.heightAt(position.x, position.z, q);
        out.normal.set(0, 1, 0);
        return out;
      }
      out.height = s.position.y + lat * s.right.y;
      out.normal.copy(s.normal);
      out.type = 'road';
      for (let i = 0; i < this.padZones.length; i++) {
        const z = this.padZones[i];
        const dt = deltaT(q.t, z.t);
        if ((dt < 0 ? -dt : dt) <= z.halfLenT && absLat <= z.halfWidth) {
          out.type = 'boost';
          break;
        }
      }
      return out;
    }

    out.type = 'offroad';
    out.height = this.field.heightAt(position.x, position.z, q);
    this.field.normalAt(position.x, position.z, out.height, out.normal);
    return out;
  }

  // -------------------------------------------------------------------------
  // Gameplay-Daten
  // -------------------------------------------------------------------------

  /** 8 Start-Slots in zwei versetzten Spalten hinter der Ziellinie. */
  private buildStartSlots(): StartSlot[] {
    const slots: StartSlot[] = [];
    const L = this.sampler.length;
    for (let i = 0; i < RACE.KART_COUNT; i++) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const back = 6 + row * 5.2 + col * 2.6;
      const s = this.sampler.sample(1 - back / L);
      const lateral = col === 0 ? -2.6 : 2.6;
      const position = s.position.clone().addScaledVector(s.right, lateral);
      position.y = s.position.y + lateral * s.right.y;
      const rotationY = Math.atan2(s.tangent.x, s.tangent.z);
      slots.push({ position, rotationY });
    }
    return slots;
  }

  /** Item-Box-Reihen: 5 Boxen quer über die Straße, leicht schwebend. */
  private buildItemBoxSpawns(layout: TrackLayout): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const t of layout.itemRows) {
      const s = this.sampler.sample(t);
      const n = 5;
      for (let k = 0; k < n; k++) {
        const f = (k / (n - 1)) * 2 - 1;
        const lateral = f * s.halfWidth * 0.72;
        const p = s.position.clone().addScaledVector(s.right, lateral);
        p.y = s.position.y + lateral * s.right.y + 1.3;
        out.push(p);
      }
    }
    return out;
  }

  private buildMinimap(): MinimapData {
    const b = this.sampler.bounds;
    const margin = 20;
    const minX = b.minX - margin;
    const maxX = b.maxX + margin;
    const minZ = b.minZ - margin;
    const maxZ = b.maxZ + margin;
    // Quadratischer Bereich, damit die Minimap nicht verzerrt
    const span = Math.max(maxX - minX, maxZ - minZ);
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const bounds = { minX: cx - span / 2, minZ: cz - span / 2, maxX: cx + span / 2, maxZ: cz + span / 2 };
    const toMinimap = (worldX: number, worldZ: number): THREE.Vector2 =>
      new THREE.Vector2((worldX - bounds.minX) / span, (worldZ - bounds.minZ) / span);
    const points: THREE.Vector2[] = [];
    for (let i = 0; i < MINIMAP_POINTS; i++) {
      const s = this.sampler.sample(i / MINIMAP_POINTS);
      points.push(toMinimap(s.position.x, s.position.z));
    }
    return { points, bounds, toMinimap };
  }

  // -------------------------------------------------------------------------
  // Lebenszyklus
  // -------------------------------------------------------------------------

  update(dt: number, elapsed: number): void {
    for (let i = 0; i < this.updaters.length; i++) this.updaters[i](dt, elapsed);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.updaters.length = 0;
    this.group.removeFromParent();
    this.group.clear();
  }
}

/**
 * Baut die Strecke zu einer TrackDef. `renderer` wird optional für die
 * Anisotropie der Texturen verwendet.
 */
export function buildTrack(def: TrackDef, renderer?: THREE.WebGLRenderer): Track {
  const layout = getLayout(def.id);
  return new BuiltTrack(def, layout, renderer);
}
