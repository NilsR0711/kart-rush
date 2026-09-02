/**
 * Terrain: analytisches Höhenfeld (Rauschen + Korridor-Glättung entlang der Straße)
 * und daraus gebautes Mesh mit Vertex-Farben je Thema.
 *
 * Das Höhenfeld ist die einzige Wahrheit: `surfaceAt` (Off-Road) und das Mesh
 * benutzen dieselbe Funktion `heightAt`, damit Physik und Optik übereinstimmen.
 */
import * as THREE from 'three';
import type { TrackQuery, TrackTheme } from '../core/types';
import type { TrackLayout } from './curves';
import { SimplexNoise2D, clamp, hash2, lerp, smoothstep } from './noise';
import { paletteFor, type ThemePalette } from './palette';
import { TrackSampler, createTrackQuery } from './spatial';

/** Bereich, in dem das Terrain auf eine feste Höhe gezogen wird (See, Oase, Plateau). */
export interface FlatSpot {
  x: number;
  z: number;
  radius: number;
  y: number;
}

export interface TerrainOptions {
  theme: TrackTheme;
  layout: TrackLayout;
  sampler: TrackSampler;
  flatSpots?: FlatSpot[];
}

/** Ab dieser Entfernung zur Mittellinie beginnt das freie Terrain. */
export const CORRIDOR_INNER = 40;
export const CORRIDOR_OUTER = 85;
/** Tiefe der Schlucht (Sprung-Lücke) */
export const RAVINE_DEPTH = 38;
/** Schrittweite der Referenzhöhen-Interpolation (Samples) */
const REF_STRIDE = 8;

export class TerrainField {
  readonly theme: TrackTheme;
  readonly palette: ThemePalette;
  private readonly sampler: TrackSampler;
  private readonly noise: SimplexNoise2D;
  private readonly flatSpots: FlatSpot[];
  private readonly hasGap: boolean;
  /** Schluchtachse: Mittelpunkt der Lücke, Tangente/Rechts-Vektor (nur XZ) */
  private readonly ravineCenter = new THREE.Vector3();
  private readonly ravineTangent = new THREE.Vector3();
  private readonly ravineRight = new THREE.Vector3();
  private readonly ravineHalfWidth: number;
  /** Private Query, damit heightAt keine Pool-Einträge des Aufrufers verbraucht */
  private readonly query: TrackQuery;
  private readonly probe = new THREE.Vector3();

  constructor(opts: TerrainOptions) {
    this.theme = opts.theme;
    this.palette = paletteFor(opts.theme);
    this.sampler = opts.sampler;
    this.noise = new SimplexNoise2D(opts.layout.seed);
    this.flatSpots = opts.flatSpots ?? [];
    this.hasGap = !!opts.layout.gap;
    this.query = createTrackQuery();
    if (opts.layout.gap) {
      const gapMid = opts.layout.gap.t + (opts.layout.gap.length * 0.5) / opts.sampler.length;
      const s = opts.sampler.sample(gapMid, this.query.sample);
      this.ravineCenter.copy(s.position);
      this.ravineTangent.set(s.tangent.x, 0, s.tangent.z).normalize();
      this.ravineRight.set(s.right.x, 0, s.right.z).normalize();
      this.ravineHalfWidth = s.halfWidth;
    } else {
      this.ravineHalfWidth = 0;
    }
  }

  /** Freies Terrain (ohne Korridor), absolut in Metern. */
  private baseHeight(x: number, z: number, d: number): number {
    const n = this.noise;
    const amp = this.palette.terrainAmplitude;
    switch (this.theme) {
      case 'meadow':
        return n.fbm(x, z, 4, 1 / 170) * amp + n.fbm(x + 500, z - 300, 2, 1 / 38) * 1.6;
      case 'desert': {
        const dunes = Math.abs(n.fbm(x * 0.6 + 200, z + 900, 2, 1 / 55)) * 7;
        return n.fbm(x, z, 4, 1 / 150) * amp + dunes;
      }
      case 'snow': {
        const far = smoothstep(160, 320, d);
        const mountains = n.ridged(x + 40, z - 80, 3, 1 / 210) * 70 * far;
        return n.fbm(x, z, 4, 1 / 160) * amp + mountains + 10 * far;
      }
      case 'night':
        return n.fbm(x, z, 3, 1 / 120) * amp;
      default:
        return 0;
    }
  }

  /**
   * Schlucht-Absenkung (nur bei Strecken mit Sprung-Lücke). Rein geometrisch:
   * Abstand zur Schluchtachse (quer zur Strecke durch die Lückenmitte), damit
   * das Höhenfeld unabhängig davon stetig bleibt, welcher Streckenabschnitt
   * gerade der nächste ist.
   */
  ravineDepthAt(x: number, z: number): number {
    if (!this.hasGap) return 0;
    const dx = x - this.ravineCenter.x;
    const dz = z - this.ravineCenter.z;
    const along = Math.abs(dx * this.ravineTangent.x + dz * this.ravineTangent.z);
    if (along > 24) return 0;
    const side = Math.abs(dx * this.ravineRight.x + dz * this.ravineRight.z);
    if (side > 30) return 0;
    const f = 1 - smoothstep(8, 24, along);
    const sideF = 1 - smoothstep(this.ravineHalfWidth + 4, 30, side);
    return -RAVINE_DEPTH * f * sideF;
  }

  /**
   * Referenz-Straßenhöhe an (x,z): Shepard-Interpolation (inverse Distanz^4)
   * über jedes 8. Sample der Mittellinie. Stetig in der ganzen Ebene; nahe an
   * einem Abschnitt entspricht sie dessen Höhe, zwischen zwei Abschnitten wird
   * weich geblendet. ~256 Iterationen, allokationsfrei.
   */
  private referenceHeight(x: number, z: number): number {
    const P = this.sampler.positions;
    const n = this.sampler.count;
    let ws = 0;
    let hs = 0;
    for (let i = 0; i < n; i += REF_STRIDE) {
      const ex = P[i * 3] - x;
      const ez = P[i * 3 + 2] - z;
      const d = Math.sqrt(ex * ex + ez * ez) + 2;
      const d2 = d * d;
      const w = 1 / (d2 * d2);
      ws += w;
      hs += w * P[i * 3 + 1];
    }
    return hs / ws;
  }

  /**
   * Terrainhöhe an (x,z). Verwendet eine interne Query (allokationsfrei).
   * Wird `q` übergeben, wird die bereits berechnete Streckenabfrage benutzt.
   */
  heightAt(x: number, z: number, q?: TrackQuery): number {
    if (!q) {
      this.probe.set(x, 0, z);
      q = this.sampler.closestPoint(this.probe, this.query);
    }
    const s = q.sample;
    const hw = s.halfWidth;
    const d = q.distance;

    let h: number;
    if (d < 170) {
      const ref = this.referenceHeight(x, z);
      // Überhöhung nur direkt neben der Straße berücksichtigen (blendet nach außen aus)
      const lat = clamp(q.lateral, -(hw + 2), hw + 2);
      const bank = lat * s.right.y * (1 - smoothstep(hw + 2, hw + 8, d));
      const under = ref + bank - 0.6;
      const bumps = this.noise.fbm(x + 77, z + 31, 2, 1 / 7) * 0.22;
      const shoulder = ref + bank + 0.02 + bumps * smoothstep(hw + 1, hw + 5, d);
      const corridor = lerp(under, shoulder, smoothstep(hw + 1.2, hw + 4.5, d));
      if (d <= CORRIDOR_INNER) {
        h = corridor;
      } else {
        const inf = 1 - smoothstep(CORRIDOR_INNER, CORRIDOR_OUTER, d);
        const base = this.baseHeight(x, z, d) + ref * (1 - smoothstep(CORRIDOR_OUTER, 170, d));
        h = lerp(base, corridor, inf);
      }
    } else {
      h = this.baseHeight(x, z, d);
    }

    h += this.ravineDepthAt(x, z);

    // Flachstellen (See, Oase, ...) – im Straßenkorridor ausgeblendet, damit die
    // Schulter neben der Fahrbahn immer auf Straßenhöhe bleibt.
    if (this.flatSpots.length > 0) {
      const guard = smoothstep(hw + 4, hw + 18, d);
      if (guard > 0) {
        for (let i = 0; i < this.flatSpots.length; i++) {
          const fs = this.flatSpots[i];
          const dx = x - fs.x;
          const dz = z - fs.z;
          const dd = Math.sqrt(dx * dx + dz * dz);
          if (dd < fs.radius + 30) {
            const f = (1 - smoothstep(fs.radius, fs.radius + 30, dd)) * guard;
            h = lerp(h, fs.y, f);
          }
        }
      }
    }
    return h;
  }

  /**
   * Terrain-Normale via Vorwärtsdifferenz (2 zusätzliche Höhenabfragen). Allokationsfrei.
   * @param h bereits bekannte Höhe an (x,z)
   */
  normalAt(x: number, z: number, h: number, out: THREE.Vector3): THREE.Vector3 {
    const e = 0.6;
    const hx = this.heightAt(x + e, z);
    const hz = this.heightAt(x, z + e);
    return out.set(-(hx - h) / e, 1, -(hz - h) / e).normalize();
  }

  /** Vertex-Farbe je Thema (Höhe, Neigung, Abstand zur Straße). */
  colorAt(x: number, z: number, h: number, slope: number, d: number, halfWidth: number, out: THREE.Color): THREE.Color {
    const pal = this.palette;
    const n = this.noise;
    const v = n.fbm(x + 1000, z + 1000, 2, 1 / 26) * 0.5 + 0.5;
    const shoulderMix = 1 - smoothstep(halfWidth + 2.5, halfWidth + 7, d);
    switch (this.theme) {
      case 'meadow': {
        out.setHex(pal.groundA).lerp(TMP_COLOR.setHex(pal.groundB), v);
        const highMix = smoothstep(9, 22, h);
        out.lerp(TMP_COLOR.setHex(pal.groundFar), highMix * 0.7);
        out.lerp(TMP_COLOR.setHex(0x6b5a3c), smoothstep(0.45, 0.8, slope) * 0.8);
        // Blumen-Tupfer
        const fh = hash2(x * 0.7 + 3, z * 0.7 + 9);
        if (fh > 0.955 && d > halfWidth + 6 && slope < 0.4) {
          const f2 = hash2(x * 1.3, z * 1.7);
          out.setHex(f2 < 0.33 ? 0xff5f9e : f2 < 0.66 ? 0xffe14d : 0xffffff);
        }
        out.lerp(TMP_COLOR.setHex(pal.groundShoulder), shoulderMix);
        return out;
      }
      case 'desert': {
        out.setHex(pal.groundA).lerp(TMP_COLOR.setHex(pal.groundB), v);
        out.lerp(TMP_COLOR.setHex(pal.groundFar), smoothstep(0.3, 0.7, slope) * 0.8);
        const rocky = n.fbm(x - 700, z + 250, 2, 1 / 90);
        if (rocky > 0.42) out.lerp(TMP_COLOR.setHex(0x9a7d5f), smoothstep(0.42, 0.6, rocky));
        out.lerp(TMP_COLOR.setHex(pal.groundShoulder), shoulderMix);
        return out;
      }
      case 'snow': {
        out.setHex(pal.groundA).lerp(TMP_COLOR.setHex(pal.groundB), v);
        const ice = n.fbm(x + 300, z - 500, 2, 1 / 45);
        if (ice > 0.35) out.lerp(TMP_COLOR.setHex(0xa8d8ff), smoothstep(0.35, 0.6, ice) * 0.7);
        out.lerp(TMP_COLOR.setHex(0x6b7280), smoothstep(0.55, 0.9, slope) * 0.85);
        out.lerp(TMP_COLOR.setHex(pal.groundFar), smoothstep(40, 90, h) * 0.3);
        out.lerp(TMP_COLOR.setHex(pal.groundShoulder), shoulderMix);
        return out;
      }
      case 'night': {
        out.setHex(pal.groundA).lerp(TMP_COLOR.setHex(pal.groundB), v);
        // Neon-Gitterlinien alle 20 m
        const gx = Math.abs(x / 20 - Math.round(x / 20));
        const gz = Math.abs(z / 20 - Math.round(z / 20));
        if (gx < 0.035 || gz < 0.035) out.lerp(TMP_COLOR.setHex(0x1f6a7a), 0.85);
        out.lerp(TMP_COLOR.setHex(pal.groundShoulder), shoulderMix);
        return out;
      }
      default:
        return out.setHex(pal.groundA);
    }
  }
}

const TMP_COLOR = new THREE.Color();

/**
 * Terrain-Mesh (Größe × Größe Meter, res × res Quads) mit Vertex-Farben.
 */
export function buildTerrainMesh(field: TerrainField, sampler: TrackSampler, size = 1200, res = 220): THREE.Mesh {
  const verts = (res + 1) * (res + 1);
  const positions = new Float32Array(verts * 3);
  const colors = new Float32Array(verts * 3);
  const heights = new Float32Array(verts);
  const dists = new Float32Array(verts);
  const halfWidths = new Float32Array(verts);
  const cx = (sampler.bounds.minX + sampler.bounds.maxX) * 0.5;
  const cz = (sampler.bounds.minZ + sampler.bounds.maxZ) * 0.5;
  const step = size / res;
  const probe = new THREE.Vector3();

  for (let iz = 0; iz <= res; iz++) {
    for (let ix = 0; ix <= res; ix++) {
      const idx = iz * (res + 1) + ix;
      const x = cx - size / 2 + ix * step;
      const z = cz - size / 2 + iz * step;
      probe.set(x, 0, z);
      const q = sampler.closestPoint(probe);
      const h = field.heightAt(x, z, q);
      heights[idx] = h;
      dists[idx] = q.distance;
      halfWidths[idx] = q.sample.halfWidth;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = h;
      positions[idx * 3 + 2] = z;
    }
  }

  const col = new THREE.Color();
  for (let iz = 0; iz <= res; iz++) {
    for (let ix = 0; ix <= res; ix++) {
      const idx = iz * (res + 1) + ix;
      const l = heights[iz * (res + 1) + Math.max(0, ix - 1)];
      const r = heights[iz * (res + 1) + Math.min(res, ix + 1)];
      const u = heights[Math.max(0, iz - 1) * (res + 1) + ix];
      const dn = heights[Math.min(res, iz + 1) * (res + 1) + ix];
      const slope = Math.min(1, Math.hypot((r - l) / (2 * step), (dn - u) / (2 * step)));
      field.colorAt(positions[idx * 3], positions[idx * 3 + 2], heights[idx], slope, dists[idx], halfWidths[idx], col);
      colors[idx * 3] = col.r;
      colors[idx * 3 + 1] = col.g;
      colors[idx * 3 + 2] = col.b;
    }
  }

  const indices = new Uint32Array(res * res * 6);
  let k = 0;
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const a = iz * (res + 1) + ix;
      const b = a + 1;
      const c = a + (res + 1);
      const d = c + 1;
      // Diagonale abwechseln für gleichmäßigeres Low-Poly-Bild
      if ((ix + iz) % 2 === 0) {
        indices[k++] = a; indices[k++] = c; indices[k++] = b;
        indices[k++] = b; indices[k++] = c; indices[k++] = d;
      } else {
        indices[k++] = a; indices[k++] = c; indices[k++] = d;
        indices[k++] = a; indices[k++] = d; indices[k++] = b;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: field.theme === 'snow' ? 0.55 : 0.95,
    metalness: 0,
    emissive: field.theme === 'night' ? new THREE.Color(0x0a0f18) : new THREE.Color(0x000000),
    emissiveIntensity: 1,
  });
  if (field.theme === 'night') material.color.setHex(0xd0d0e0);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'Terrain';
  return mesh;
}

/**
 * Animierte Wasserfläche (Kreis) mit leichtem Wellen-Shader.
 */
export function createWaterMesh(x: number, z: number, y: number, radius: number, color: number): THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uFogColor: { value: new THREE.Color(0xffffff) },
      uFogNear: { value: 200 },
      uFogFar: { value: 800 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDepth;
      varying vec3 vWorld;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(p.x * 0.35 + uTime * 1.3) * 0.12 + cos(p.y * 0.4 - uTime * 1.1) * 0.1;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      varying float vDepth;
      varying vec3 vWorld;
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      void main() {
        float w1 = sin(vWorld.x * 0.8 + uTime * 1.6) * 0.5 + 0.5;
        float w2 = sin(vWorld.z * 0.9 - uTime * 1.2 + vWorld.x * 0.3) * 0.5 + 0.5;
        float sparkle = pow(w1 * w2, 6.0) * 0.9;
        float edge = smoothstep(0.98, 0.85, length(vUv - 0.5) * 2.0);
        vec3 col = uColor * (0.85 + 0.25 * w1) + vec3(sparkle);
        float fogF = smoothstep(uFogNear, uFogFar, vDepth);
        col = mix(col, uFogColor, fogF);
        gl_FragColor = vec4(col, 0.85 * edge + 0.1);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  const geometry = new THREE.CircleGeometry(radius, 48);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.name = 'Water';
  return mesh;
}
