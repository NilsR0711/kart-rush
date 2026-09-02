/**
 * Räumliche Abfragen auf der Streckenmittellinie.
 *
 * Beim Bau werden `count` bogenlängen-gleichverteilte Samples der Kurve berechnet
 * (Position, Tangente, Normale, Rechts-Vektor, halbe Breite, Krümmung, kumulierte
 * Länge). Darüber liegt ein Hash-Gitter (Zellgröße ~20 m), sodass `closestPoint`
 * in O(1) Kandidaten findet und dann lokal auf das Segment projiziert.
 *
 * WICHTIG (Performance-Vertrag): `sample()` und `closestPoint()` geben gepoolte
 * Objekte aus einem Ring von POOL_SIZE Einträgen zurück. Ein Rückgabewert ist nur
 * gültig, bis dieselbe Methode POOL_SIZE-mal erneut aufgerufen wurde. Wer Werte
 * länger halten will, muss sie kopieren (`clone()` / `copy()`).
 */
import * as THREE from 'three';
import type { TrackQuery, TrackSample } from '../core/types';

const UP = new THREE.Vector3(0, 1, 0);
const POOL_SIZE = 8;

export interface SamplerOptions {
  /** Anzahl Samples entlang der Strecke (Standard 2048) */
  count?: number;
  /** Halbe Straßenbreite bei t */
  widthAt: (t: number) => number;
  /** Höhen-Modifikator (Rampen); erhält t und Ausgangs-Y, liefert neues Y */
  heightMod?: (t: number, y: number) => number;
  /** Überhöhung: Radiant pro Krümmung (1/m) */
  bankGain?: number;
  /** Maximale Überhöhung (Radiant) */
  maxBank?: number;
  /** Zellgröße des Hash-Gitters in Metern */
  cellSize?: number;
}

/** Neues, unabhängiges TrackSample-Objekt (nicht gepoolt) – für eigene Puffer. */
export function createTrackSample(): TrackSample {
  return makeSample();
}

/** Neues, unabhängiges TrackQuery-Objekt (nicht gepoolt). */
export function createTrackQuery(): TrackQuery {
  return { t: 0, distance: 0, lateral: 0, sample: makeSample() };
}

function makeSample(): TrackSample {
  return {
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, 1),
    normal: new THREE.Vector3(0, 1, 0),
    right: new THREE.Vector3(1, 0, 0),
    halfWidth: 8,
    t: 0,
  };
}

/** Wrappt t zyklisch in [0,1). */
export function wrapT(t: number): number {
  return t - Math.floor(t);
}

/** Kürzeste zyklische Differenz a-b in t-Einheiten (Bereich -0.5..0.5). */
export function deltaT(a: number, b: number): number {
  let d = a - b;
  d -= Math.round(d);
  return d;
}

export class TrackSampler {
  readonly count: number;
  readonly length: number;
  /** Flache Arrays (x,y,z) je Sample */
  readonly positions: Float32Array;
  readonly tangents: Float32Array;
  readonly normals: Float32Array;
  readonly rights: Float32Array;
  readonly halfWidths: Float32Array;
  /** Vorzeichenbehaftete Krümmung (positiv = Rechtskurve), geglättet */
  readonly curvature: Float32Array;
  /** Überhöhungswinkel je Sample (Radiant, positiv = rechte Seite tiefer) */
  readonly bank: Float32Array;
  /** Kumulierte Bogenlänge am Sample-Index */
  readonly cumLength: Float32Array;
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number; minY: number; maxY: number };

  private readonly cellSize: number;
  private readonly gridMinX: number;
  private readonly gridMinZ: number;
  private readonly gridW: number;
  private readonly gridH: number;
  /** CSR-Layout: cellStart[c]..cellStart[c+1] indiziert cellItems */
  private readonly cellStart: Int32Array;
  private readonly cellItems: Int32Array;
  /** Grobe Kandidatenliste für Positionen weit außerhalb des Gitters */
  private readonly coarseStep: number;

  private readonly samplePool: TrackSample[] = [];
  private samplePoolIdx = 0;
  private readonly queryPool: TrackQuery[] = [];
  private queryPoolIdx = 0;

  constructor(curve: THREE.CatmullRomCurve3, opts: SamplerOptions) {
    const count = opts.count ?? 2048;
    const bankGain = opts.bankGain ?? 5;
    const maxBank = opts.maxBank ?? (8 * Math.PI) / 180;
    this.count = count;
    this.cellSize = opts.cellSize ?? 20;
    this.positions = new Float32Array(count * 3);
    this.tangents = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    this.rights = new Float32Array(count * 3);
    this.halfWidths = new Float32Array(count);
    this.curvature = new Float32Array(count);
    this.bank = new Float32Array(count);
    this.cumLength = new Float32Array(count + 1);

    for (let i = 0; i < POOL_SIZE; i++) {
      this.samplePool.push(makeSample());
      this.queryPool.push({ t: 0, distance: 0, lateral: 0, sample: makeSample() });
    }

    // --- 1) Feine Abtastung der Kurve, um die Bogenlänge zu bestimmen ---
    const fine = count * 4;
    const finePts: THREE.Vector3[] = new Array(fine + 1);
    const fineCum = new Float64Array(fine + 1);
    const tmp = new THREE.Vector3();
    for (let i = 0; i <= fine; i++) {
      finePts[i] = curve.getPoint(i / fine, new THREE.Vector3());
      if (i > 0) fineCum[i] = fineCum[i - 1] + tmp.subVectors(finePts[i], finePts[i - 1]).length();
    }
    const total = fineCum[fine];
    this.length = total;

    // --- 2) Gleichverteilte Samples nach Bogenlänge ---
    let k = 0;
    for (let i = 0; i < count; i++) {
      const s = (i / count) * total;
      while (k < fine - 1 && fineCum[k + 1] < s) k++;
      const segLen = fineCum[k + 1] - fineCum[k];
      const f = segLen > 1e-9 ? (s - fineCum[k]) / segLen : 0;
      const a = finePts[k];
      const b = finePts[k + 1];
      const t = i / count;
      let y = a.y + (b.y - a.y) * f;
      if (opts.heightMod) y = opts.heightMod(t, y);
      this.positions[i * 3] = a.x + (b.x - a.x) * f;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = a.z + (b.z - a.z) * f;
      this.halfWidths[i] = opts.widthAt(t);
      this.cumLength[i] = s;
    }
    this.cumLength[count] = total;

    // --- 3) Tangenten (zentrale Differenz, zyklisch) ---
    const tA = new THREE.Vector3();
    const tB = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const p = (i + count - 1) % count;
      const n = (i + 1) % count;
      tA.set(
        this.positions[n * 3] - this.positions[p * 3],
        this.positions[n * 3 + 1] - this.positions[p * 3 + 1],
        this.positions[n * 3 + 2] - this.positions[p * 3 + 2],
      ).normalize();
      this.tangents[i * 3] = tA.x;
      this.tangents[i * 3 + 1] = tA.y;
      this.tangents[i * 3 + 2] = tA.z;
    }

    // --- 4) Krümmung (horizontal, vorzeichenbehaftet) und Glättung ---
    const rawK = new Float32Array(count);
    const ds = total / count;
    for (let i = 0; i < count; i++) {
      const p = (i + count - 1) % count;
      const n = (i + 1) % count;
      tA.set(this.tangents[p * 3], 0, this.tangents[p * 3 + 2]).normalize();
      tB.set(this.tangents[n * 3], 0, this.tangents[n * 3 + 2]).normalize();
      const crossY = tA.x * tB.z - tA.z * tB.x; // (tA × tB).y
      const dot = Math.max(-1, Math.min(1, tA.dot(tB)));
      const angle = Math.acos(dot);
      // crossY > 0 bedeutet Linkskurve → positiv soll Rechtskurve sein
      rawK[i] = (crossY > 0 ? -angle : angle) / (2 * ds);
    }
    // Box-Glättung über ~24 m
    const halfWin = Math.max(1, Math.round(12 / ds));
    const prefix = new Float64Array(count * 3 + 1);
    for (let i = 0; i < count * 3; i++) prefix[i + 1] = prefix[i] + rawK[i % count];
    for (let i = 0; i < count; i++) {
      const lo = i + count - halfWin;
      const hi = i + count + halfWin + 1;
      const kSmooth = (prefix[hi] - prefix[lo]) / (hi - lo);
      this.curvature[i] = kSmooth;
      const b = kSmooth * bankGain;
      this.bank[i] = b > maxBank ? maxBank : b < -maxBank ? -maxBank : b;
    }

    // --- 5) Frames: Rechts-Vektor mit Überhöhung, Normale ---
    const T = new THREE.Vector3();
    const Rflat = new THREE.Vector3();
    const N0 = new THREE.Vector3();
    const R = new THREE.Vector3();
    const Nn = new THREE.Vector3();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      T.set(this.tangents[i * 3], this.tangents[i * 3 + 1], this.tangents[i * 3 + 2]);
      // rechts = T × UP (bei Fahrt +Z zeigt rechts nach -X, siehe core/types)
      Rflat.crossVectors(T, UP).normalize();
      N0.crossVectors(Rflat, T).normalize();
      const a = this.bank[i];
      R.copy(Rflat).multiplyScalar(Math.cos(a)).addScaledVector(N0, -Math.sin(a)).normalize();
      Nn.crossVectors(R, T).normalize();
      this.rights[i * 3] = R.x;
      this.rights[i * 3 + 1] = R.y;
      this.rights[i * 3 + 2] = R.z;
      this.normals[i * 3] = Nn.x;
      this.normals[i * 3 + 1] = Nn.y;
      this.normals[i * 3 + 2] = Nn.z;
      const px = this.positions[i * 3];
      const py = this.positions[i * 3 + 1];
      const pz = this.positions[i * 3 + 2];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    this.bounds = { minX, maxX, minZ, maxZ, minY, maxY };

    // --- 6) Hash-Gitter (CSR) ---
    const margin = this.cellSize * 2;
    this.gridMinX = minX - margin;
    this.gridMinZ = minZ - margin;
    this.gridW = Math.ceil((maxX - minX + 2 * margin) / this.cellSize) + 1;
    this.gridH = Math.ceil((maxZ - minZ + 2 * margin) / this.cellSize) + 1;
    const cellCount = this.gridW * this.gridH;
    const counts = new Int32Array(cellCount);
    const cellOf = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const c = this.cellIndex(this.positions[i * 3], this.positions[i * 3 + 2]);
      cellOf[i] = c;
      counts[c]++;
    }
    this.cellStart = new Int32Array(cellCount + 1);
    for (let c = 0; c < cellCount; c++) this.cellStart[c + 1] = this.cellStart[c] + counts[c];
    this.cellItems = new Int32Array(count);
    const fill = new Int32Array(cellCount);
    for (let i = 0; i < count; i++) {
      const c = cellOf[i];
      this.cellItems[this.cellStart[c] + fill[c]] = i;
      fill[c]++;
    }
    this.coarseStep = Math.max(1, Math.floor(count / 128));
  }

  private cellIndex(x: number, z: number): number {
    let cx = Math.floor((x - this.gridMinX) / this.cellSize);
    let cz = Math.floor((z - this.gridMinZ) / this.cellSize);
    if (cx < 0) cx = 0;
    else if (cx >= this.gridW) cx = this.gridW - 1;
    if (cz < 0) cz = 0;
    else if (cz >= this.gridH) cz = this.gridH - 1;
    return cz * this.gridW + cx;
  }

  /** Bogenlänge (Meter) bei Parameter t. */
  distanceAt(t: number): number {
    return wrapT(t) * this.length;
  }

  /** Parameter t zu einer Bogenlänge in Metern. */
  tAtDistance(meters: number): number {
    return wrapT(meters / this.length);
  }

  /**
   * Interpoliertes Sample bei t (zyklisch). Ohne `out` wird ein Objekt aus dem
   * Ring-Pool zurückgegeben (siehe Kopfkommentar).
   */
  sample(t: number, out?: TrackSample): TrackSample {
    const s = out ?? this.samplePool[(this.samplePoolIdx = (this.samplePoolIdx + 1) % POOL_SIZE)];
    const u = wrapT(t);
    const fi = u * this.count;
    const i0 = Math.floor(fi) % this.count;
    const i1 = (i0 + 1) % this.count;
    const f = fi - Math.floor(fi);
    this.writeSample(s, i0, i1, f);
    s.t = u;
    return s;
  }

  private writeSample(s: TrackSample, i0: number, i1: number, f: number): void {
    const P = this.positions;
    const T = this.tangents;
    const Nn = this.normals;
    const R = this.rights;
    const a = i0 * 3;
    const b = i1 * 3;
    const g = 1 - f;
    s.position.set(P[a] * g + P[b] * f, P[a + 1] * g + P[b + 1] * f, P[a + 2] * g + P[b + 2] * f);
    s.tangent.set(T[a] * g + T[b] * f, T[a + 1] * g + T[b + 1] * f, T[a + 2] * g + T[b + 2] * f).normalize();
    s.normal.set(Nn[a] * g + Nn[b] * f, Nn[a + 1] * g + Nn[b + 1] * f, Nn[a + 2] * g + Nn[b + 2] * f).normalize();
    s.right.set(R[a] * g + R[b] * f, R[a + 1] * g + R[b + 1] * f, R[a + 2] * g + R[b + 2] * f).normalize();
    s.halfWidth = this.halfWidths[i0] * g + this.halfWidths[i1] * f;
  }

  /** Index des nächsten Samples (nur XZ) – via Hash-Gitter, Fallback grob. */
  nearestIndex(x: number, z: number): number {
    const cx = Math.floor((x - this.gridMinX) / this.cellSize);
    const cz = Math.floor((z - this.gridMinZ) / this.cellSize);
    let best = -1;
    let bestD = Infinity;
    const P = this.positions;
    const cs = this.cellSize;
    // Ringweise Suche: Ring r deckt garantiert alle Samples im Umkreis r*cellSize ab.
    // Sobald der beste Treffer näher als dieser Radius ist, kann kein näheres
    // Sample mehr außerhalb liegen → Abbruch. Maximal 4 Ringe (~80 m).
    const MAX_RING = 4;
    if (cx >= -MAX_RING && cx < this.gridW + MAX_RING && cz >= -MAX_RING && cz < this.gridH + MAX_RING) {
      for (let r = 0; r <= MAX_RING; r++) {
        for (let dz = -r; dz <= r; dz++) {
          const zz = cz + dz;
          if (zz < 0 || zz >= this.gridH) continue;
          const edgeZ = dz === -r || dz === r;
          for (let dx = -r; dx <= r; dx++) {
            // nur den äußeren Ring besuchen (innere Zellen sind schon geprüft)
            if (!edgeZ && dx !== -r && dx !== r) continue;
            const xx = cx + dx;
            if (xx < 0 || xx >= this.gridW) continue;
            const c = zz * this.gridW + xx;
            const end = this.cellStart[c + 1];
            for (let k = this.cellStart[c]; k < end; k++) {
              const i = this.cellItems[k];
              const ex = P[i * 3] - x;
              const ez = P[i * 3 + 2] - z;
              const d = ex * ex + ez * ez;
              if (d < bestD) {
                bestD = d;
                best = i;
              }
            }
          }
        }
        const guaranteed = r * cs;
        if (best >= 0 && bestD <= guaranteed * guaranteed) return best;
      }
    }
    if (best >= 0 && bestD <= (MAX_RING * cs) * (MAX_RING * cs)) return best;
    // Grober Fallback (Position weit weg von der Strecke)
    for (let i = 0; i < this.count; i += this.coarseStep) {
      const ex = P[i * 3] - x;
      const ez = P[i * 3 + 2] - z;
      const d = ex * ex + ez * ez;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // lokale Verfeinerung um den groben Treffer
    const lo = best - this.coarseStep;
    const hi = best + this.coarseStep;
    let refined = best;
    for (let i = lo; i <= hi; i++) {
      const j = ((i % this.count) + this.count) % this.count;
      const ex = P[j * 3] - x;
      const ez = P[j * 3 + 2] - z;
      const d = ex * ex + ez * ez;
      if (d < bestD) {
        bestD = d;
        refined = j;
      }
    }
    return refined;
  }

  /**
   * Nächster Punkt auf der Mittellinie (horizontal). Ergebnis gepoolt.
   * `lateral` ist vorzeichenbehaftet (negativ = links in Fahrtrichtung).
   */
  closestPoint(position: THREE.Vector3, out?: TrackQuery): TrackQuery {
    const q = out ?? this.queryPool[(this.queryPoolIdx = (this.queryPoolIdx + 1) % POOL_SIZE)];
    const x = position.x;
    const z = position.z;
    const i = this.nearestIndex(x, z);
    const P = this.positions;
    const n = this.count;

    // Projektion auf die beiden angrenzenden Segmente (XZ)
    let bestI0 = i;
    let bestF = 0;
    let bestD = Infinity;
    for (let s = 0; s < 2; s++) {
      const i0 = s === 0 ? (i + n - 1) % n : i;
      const i1 = (i0 + 1) % n;
      const ax = P[i0 * 3];
      const az = P[i0 * 3 + 2];
      const bx = P[i1 * 3];
      const bz = P[i1 * 3 + 2];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      let f = len2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
      if (f < 0) f = 0;
      else if (f > 1) f = 1;
      const px = ax + dx * f - x;
      const pz = az + dz * f - z;
      const d = px * px + pz * pz;
      if (d < bestD) {
        bestD = d;
        bestI0 = i0;
        bestF = f;
      }
    }
    const sample = q.sample;
    this.writeSample(sample, bestI0, (bestI0 + 1) % n, bestF);
    const t = wrapT((bestI0 + bestF) / n);
    sample.t = t;
    q.t = t;
    q.distance = Math.sqrt(bestD);
    const ex = x - sample.position.x;
    const ez = z - sample.position.z;
    const rx = sample.right.x;
    const rz = sample.right.z;
    const rl = Math.sqrt(rx * rx + rz * rz) || 1;
    q.lateral = (ex * rx + ez * rz) / rl;
    return q;
  }

  /** Brute-Force-Referenz (nur für Tests/Validierung, langsam). */
  closestPointBruteForce(position: THREE.Vector3): { t: number; distance: number } {
    const P = this.positions;
    const n = this.count;
    let bestD = Infinity;
    let bestT = 0;
    for (let i0 = 0; i0 < n; i0++) {
      const i1 = (i0 + 1) % n;
      const ax = P[i0 * 3];
      const az = P[i0 * 3 + 2];
      const dx = P[i1 * 3] - ax;
      const dz = P[i1 * 3 + 2] - az;
      const len2 = dx * dx + dz * dz;
      let f = len2 > 1e-9 ? ((position.x - ax) * dx + (position.z - az) * dz) / len2 : 0;
      f = Math.max(0, Math.min(1, f));
      const px = ax + dx * f - position.x;
      const pz = az + dz * f - position.z;
      const d = px * px + pz * pz;
      if (d < bestD) {
        bestD = d;
        bestT = (i0 + f) / n;
      }
    }
    return { t: wrapT(bestT), distance: Math.sqrt(bestD) };
  }
}

// ---------------------------------------------------------------------------
// Aufbau aus einem Layout
// ---------------------------------------------------------------------------
import { widthAt, type TrackLayout } from './curves';

/** Kurve + Sampler aus einem handgestalteten Layout erzeugen. */
export function buildSamplerFromLayout(layout: TrackLayout, count = 2048): { curve: THREE.CatmullRomCurve3; sampler: TrackSampler } {
  const pts = layout.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');

  // Rampen als Höhen-Modifikator: sanfte Anhebung bis zur Absprungkante.
  // Hinter der Kante (in der Lücke, die als 'void' zählt) läuft die Anhebung
  // linear aus, damit die Tangente an der Kante nach oben zeigt und die
  // Landeseite stetig bleibt.
  const approxLength = curve.getLength();
  const gapLen = layout.gap?.length ?? 16;
  const heightMod = (t: number, y: number): number => {
    let add = 0;
    for (const r of layout.ramps) {
      const dMeters = (t - r.t) * approxLength; // negativ = vor der Kante
      if (dMeters <= 0 && dMeters > -r.length) {
        const f = 1 + dMeters / r.length; // 0 am Rampenanfang, 1 an der Kante
        add += r.height * f * f;
      } else if (dMeters > 0 && dMeters < gapLen) {
        add += r.height * (1 - dMeters / gapLen);
      }
    }
    return y + add;
  };

  const sampler = new TrackSampler(curve, {
    count,
    widthAt: (t) => widthAt(layout.widthProfile, t),
    heightMod,
    bankGain: layout.bankGain,
    maxBank: layout.maxBank,
  });
  return { curve, sampler };
}
