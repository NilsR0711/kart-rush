/**
 * Handgestaltete Streckenführungen: Kontrollpunkte, Breitenprofile und
 * Feature-Positionen (Boost-Pads, Item-Reihen, Hindernisse, Sprung-Lücke).
 *
 * Alle Positionen von Features werden als Streckenparameter t (0..1, bogenlängen-
 * normiert) angegeben, damit sie unabhängig von der Kurvenauflösung stabil bleiben.
 *
 * Koordinaten: X nach rechts, Z nach "unten" (Draufsicht), Y = Höhe.
 * Die Startlinie liegt immer am ersten Kontrollpunkt (t = 0), Fahrtrichtung +X.
 * Diese Datei ist bewusst DOM-frei und ohne Three.js-Import, damit sie in
 * Node-Testskripten isoliert geladen werden kann.
 */

export type Vec3Tuple = readonly [number, number, number];

/** Stützpunkt des Breitenprofils: halbe Straßenbreite bei Parameter t. */
export interface WidthKey {
  t: number;
  halfWidth: number;
}

/** Sprungschanze: hebt die Straße über `length` Meter vor `t` um bis zu `height` an. */
export interface RampDef {
  /** Parameter der Absprungkante */
  t: number;
  /** Länge der Anhebung in Metern (vor der Kante) */
  length: number;
  /** Maximale Anhebung in Metern (an der Kante) */
  height: number;
}

/** Lücke in der Straße (Void-Surface). Beginnt bei t, ist `length` Meter lang. */
export interface GapDef {
  t: number;
  length: number;
}

export type ObstacleKind =
  | 'rock'
  | 'barrel'
  | 'hay'
  | 'snowman'
  | 'cactus'
  | 'iceblock'
  | 'cone'
  | 'crate'
  | 'tireStack';

export interface ObstacleDef {
  kind: ObstacleKind;
  /** Parameter entlang der Strecke */
  t: number;
  /** Seitlicher Versatz in Metern (negativ = links in Fahrtrichtung) */
  lateral: number;
  /** Optionaler Skalierungsfaktor */
  scale?: number;
}

export interface TrackLayout {
  id: string;
  /** Zufalls-Seed für Terrain und Deko */
  seed: number;
  controlPoints: Vec3Tuple[];
  /** Halbe Straßenbreite als Profil (linear interpoliert, zyklisch) */
  widthProfile: WidthKey[];
  /** Verstärkung der Kurvenüberhöhung (Radiant pro Krümmung 1/m) */
  bankGain: number;
  /** Maximale Überhöhung in Radiant */
  maxBank: number;
  /** Boost-Pad-Mittelpunkte (t) */
  boostPads: number[];
  /** Item-Box-Reihen (t) */
  itemRows: number[];
  /** Checkpoints (t), erster = 0 */
  checkpoints: number[];
  /** Hindernisse auf/neben der Strecke */
  obstacles: ObstacleDef[];
  ramps: RampDef[];
  gap?: GapDef;
  /** t-Werte, vor denen Richtungspfeile stehen (scharfe Kurven) */
  arrowSpots: number[];
}

// ---------------------------------------------------------------------------
// Sonnen-Rundkurs (Wiese): weite Kurven, sanfte Hügel, eine Haarnadel im Osten
// ---------------------------------------------------------------------------
const SUNNY_CIRCUIT: TrackLayout = {
  id: 'sunny-circuit',
  seed: 101,
  controlPoints: [
    [-60, 0, 0],      // Start/Ziel – lange Gerade nach Osten
    [40, 0, 0],
    [140, 0, 0],
    [232, 0, -8],
    [268, 1, -42],    // Haarnadel Ost
    [250, 2, -78],
    [200, 3, -92],
    [140, 5, -98],
    [88, 8, -132],    // S-Kurve 1
    [30, 10, -102],   // S-Kurve 2 (Kuppe)
    [-30, 9, -142],   // S-Kurve 3
    [-110, 7, -164],
    [-190, 5, -172],
    [-252, 3, -140],  // großer Sweeper West
    [-278, 1, -80],
    [-250, 0, -26],
    [-172, 0, 0],
  ],
  widthProfile: [
    { t: 0.0, halfWidth: 9.5 },
    { t: 0.2, halfWidth: 8.5 },
    { t: 0.3, halfWidth: 7.5 },
    { t: 0.45, halfWidth: 7.5 },
    { t: 0.6, halfWidth: 8.5 },
    { t: 0.8, halfWidth: 10 },
    { t: 0.92, halfWidth: 9.5 },
  ],
  bankGain: 5,
  maxBank: (8 * Math.PI) / 180,
  boostPads: [0.055, 0.36, 0.58, 0.83],
  itemRows: [0.12, 0.42, 0.7, 0.9],
  checkpoints: [0, 0.12, 0.25, 0.38, 0.5, 0.63, 0.76, 0.89],
  obstacles: [
    { kind: 'hay', t: 0.22, lateral: 9.5 },
    { kind: 'hay', t: 0.225, lateral: 11 },
    { kind: 'hay', t: 0.31, lateral: -6 },
    { kind: 'barrel', t: 0.47, lateral: 4 },
    { kind: 'barrel', t: 0.48, lateral: 6 },
    { kind: 'hay', t: 0.66, lateral: -9 },
    { kind: 'hay', t: 0.665, lateral: -11 },
    { kind: 'tireStack', t: 0.2, lateral: -12, scale: 1.2 },
    { kind: 'tireStack', t: 0.8, lateral: 13 },
    { kind: 'cone', t: 0.75, lateral: -3 },
    { kind: 'cone', t: 0.755, lateral: -1 },
  ],
  ramps: [],
  arrowSpots: [0.17, 0.42, 0.74],
};

// ---------------------------------------------------------------------------
// Dünen-Drift (Wüste): Serpentine mit zwei Haarnadeln zwischen Felsen
// ---------------------------------------------------------------------------
const D = 0.72; // Grundriss-Skalierung
const DUNE_DRIFT: TrackLayout = {
  id: 'dune-drift',
  seed: 202,
  controlPoints: [
    [-50 * D, 0, 0 * D],      // Start – Gerade nach Osten
    [60 * D, 0, 0 * D],
    [150 * D, 1, -8 * D],
    [204 * D, 3, -48 * D],    // Haarnadel 1
    [188 * D, 5, -108 * D],
    [132 * D, 6, -118 * D],
    [104 * D, 8, -72 * D],    // kurzer Stich nach Norden
    [44 * D, 10, -60 * D],
    [-18 * D, 9, -100 * D],
    [-42 * D, 7, -160 * D],   // Bogen nach Süden
    [8 * D, 5, -200 * D],
    [90 * D, 3, -214 * D],
    [160 * D, 2, -192 * D],
    [206 * D, 3, -250 * D],   // Haarnadel 2
    [166 * D, 2, -294 * D],
    [80 * D, 1, -288 * D],
    [-40 * D, 0, -262 * D],
    [-150 * D, 2, -232 * D],
    [-222 * D, 5, -170 * D],  // großer Sweeper West
    [-234 * D, 6, -92 * D],
    [-194 * D, 3, -30 * D],
    [-130 * D, 0, 0 * D],
  ],
  widthProfile: [
    { t: 0.0, halfWidth: 8.5 },
    { t: 0.15, halfWidth: 7.5 },
    { t: 0.25, halfWidth: 7 },
    { t: 0.4, halfWidth: 8 },
    { t: 0.55, halfWidth: 7 },
    { t: 0.7, halfWidth: 8 },
    { t: 0.85, halfWidth: 9 },
  ],
  bankGain: 5.5,
  maxBank: (8 * Math.PI) / 180,
  boostPads: [0.04, 0.3, 0.47, 0.64, 0.86],
  itemRows: [0.1, 0.37, 0.56, 0.78],
  checkpoints: [0, 0.11, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.92],
  obstacles: [
    { kind: 'rock', t: 0.15, lateral: 10, scale: 1.4 },
    { kind: 'rock', t: 0.16, lateral: -10, scale: 1.1 },
    { kind: 'rock', t: 0.26, lateral: 4, scale: 0.8 },
    { kind: 'barrel', t: 0.33, lateral: -5 },
    { kind: 'barrel', t: 0.335, lateral: -3 },
    { kind: 'rock', t: 0.41, lateral: -9, scale: 1.6 },
    { kind: 'cactus', t: 0.5, lateral: 10 },
    { kind: 'rock', t: 0.6, lateral: 5, scale: 0.9 },
    { kind: 'rock', t: 0.605, lateral: -4, scale: 0.7 },
    { kind: 'crate', t: 0.72, lateral: 3 },
    { kind: 'crate', t: 0.722, lateral: 5 },
    { kind: 'tireStack', t: 0.2, lateral: 12 },
    { kind: 'tireStack', t: 0.56, lateral: 11 },
    { kind: 'rock', t: 0.9, lateral: -11, scale: 1.8 },
  ],
  ramps: [],
  arrowSpots: [0.14, 0.27, 0.42, 0.55, 0.8],
};

// ---------------------------------------------------------------------------
// Frostgipfel (Schnee): Bergauf-Passage, Haarnadel, großer Sprung über eine Schlucht
// ---------------------------------------------------------------------------
const S = 0.61; // Grundriss-Skalierung
const FROST_PEAK: TrackLayout = {
  id: 'frost-peak',
  seed: 303,
  controlPoints: [
    [-60 * S, 0, 0],       // Start
    [40 * S, 0, 0],
    [130 * S, 0, 0],
    [185 * S, 1, -28 * S],
    [192 * S, 3, -78 * S],
    [146 * S, 5, -100 * S],
    [82 * S, 7, -88 * S],     // Chicane
    [30 * S, 9, -108 * S],
    [-42 * S, 11, -96 * S],
    [-108 * S, 13, -112 * S], // Haarnadel (bergauf)
    [-142 * S, 15, -156 * S],
    [-100 * S, 17, -186 * S],
    [-30 * S, 18, -180 * S],
    [32 * S, 17.5, -176 * S], // Absprung
    [104 * S, 10, -176 * S],  // Landung (tiefer)
    [172 * S, 8, -196 * S],
    [222 * S, 7, -256 * S],   // Sweeper Ost
    [186 * S, 6, -312 * S],
    [100 * S, 5, -318 * S],
    [0, 4, -306 * S],
    [-124 * S, 3, -306 * S],
    [-228 * S, 2, -276 * S],
    [-276 * S, 1, -192 * S],  // Sweeper West
    [-268 * S, 0, -100 * S],
    [-226 * S, 0, -30 * S],
    [-150 * S, 0, -2 * S],
  ],
  widthProfile: [
    { t: 0.0, halfWidth: 9 },
    { t: 0.2, halfWidth: 7.5 },
    { t: 0.32, halfWidth: 7 },
    { t: 0.42, halfWidth: 8.5 },
    { t: 0.5, halfWidth: 8.5 },
    { t: 0.62, halfWidth: 7.5 },
    { t: 0.8, halfWidth: 9 },
    { t: 0.9, halfWidth: 9.5 },
  ],
  bankGain: 4.5,
  maxBank: (7 * Math.PI) / 180,
  boostPads: [0.05, 0.28, 0.41, 0.68, 0.88],
  itemRows: [0.11, 0.36, 0.6, 0.82],
  checkpoints: [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 0.93],
  obstacles: [
    { kind: 'snowman', t: 0.18, lateral: 9 },
    { kind: 'iceblock', t: 0.24, lateral: -4 },
    { kind: 'iceblock', t: 0.243, lateral: -2 },
    { kind: 'snowman', t: 0.33, lateral: -9 },
    { kind: 'rock', t: 0.4, lateral: 10, scale: 1.5 },
    { kind: 'iceblock', t: 0.56, lateral: 5 },
    { kind: 'snowman', t: 0.64, lateral: 3 },
    { kind: 'snowman', t: 0.642, lateral: -3 },
    { kind: 'rock', t: 0.74, lateral: -10, scale: 1.3 },
    { kind: 'iceblock', t: 0.78, lateral: 0 },
    { kind: 'tireStack', t: 0.42, lateral: 12 },
    { kind: 'tireStack', t: 0.76, lateral: -12 },
  ],
  ramps: [{ t: 0.436, length: 26, height: 4.0 }],
  gap: { t: 0.436, length: 16 },
  arrowSpots: [0.15, 0.32, 0.38, 0.55, 0.72],
};

// ---------------------------------------------------------------------------
// Neon-Nacht (Stadt): 90°-Ecken, Chicane, Haarnadel, großer Sweeper
// ---------------------------------------------------------------------------
const N = 0.62; // Grundriss-Skalierung
const NEON_NIGHT: TrackLayout = {
  id: 'neon-night',
  seed: 404,
  controlPoints: [
    [-50 * N, 0, 0],       // Start
    [60 * N, 0, 0],
    [150 * N, 0, 0],
    [206 * N, 0, -16 * N],  // 90°-Ecke
    [216 * N, 0, -72 * N],
    [190 * N, 0, -112 * N],
    [130 * N, 0, -116 * N],
    [60 * N, 3, -100 * N],  // Chicane
    [0, 5, -126 * N],
    [-70 * N, 6, -116 * N],
    [-122 * N, 5, -152 * N], // Serpentinen-Bogen
    [-100 * N, 3, -202 * N],
    [-40 * N, 1, -216 * N],
    [60 * N, 0, -222 * N],
    [150 * N, 0, -226 * N],
    [218 * N, 0, -252 * N],  // Haarnadel
    [202 * N, 2, -304 * N],
    [130 * N, 4, -312 * N],
    [20 * N, 5, -306 * N],
    [-100 * N, 4, -302 * N],
    [-202 * N, 2, -282 * N],
    [-254 * N, 0, -212 * N], // Sweeper
    [-258 * N, 0, -120 * N],
    [-232 * N, 0, -40 * N],
    [-180 * N, 0, -6 * N],
    [-120 * N, 0, 0],
  ],
  widthProfile: [
    { t: 0.0, halfWidth: 9 },
    { t: 0.14, halfWidth: 8 },
    { t: 0.3, halfWidth: 7.5 },
    { t: 0.45, halfWidth: 8.5 },
    { t: 0.6, halfWidth: 8 },
    { t: 0.75, halfWidth: 9 },
    { t: 0.9, halfWidth: 10 },
  ],
  bankGain: 5,
  maxBank: (8 * Math.PI) / 180,
  boostPads: [0.05, 0.27, 0.5, 0.7, 0.9],
  itemRows: [0.1, 0.38, 0.62, 0.84],
  checkpoints: [0, 0.11, 0.22, 0.33, 0.45, 0.57, 0.68, 0.8, 0.9],
  obstacles: [
    { kind: 'cone', t: 0.13, lateral: 6 },
    { kind: 'cone', t: 0.132, lateral: 8 },
    { kind: 'barrel', t: 0.24, lateral: -5 },
    { kind: 'barrel', t: 0.243, lateral: -7 },
    { kind: 'crate', t: 0.33, lateral: 4 },
    { kind: 'crate', t: 0.332, lateral: 6 },
    { kind: 'cone', t: 0.46, lateral: -2 },
    { kind: 'cone', t: 0.462, lateral: 0 },
    { kind: 'cone', t: 0.464, lateral: 2 },
    { kind: 'barrel', t: 0.58, lateral: 6 },
    { kind: 'tireStack', t: 0.15, lateral: 12 },
    { kind: 'tireStack', t: 0.535, lateral: 12 },
    { kind: 'tireStack', t: 0.8, lateral: -12 },
    { kind: 'crate', t: 0.76, lateral: -4 },
    { kind: 'barrel', t: 0.88, lateral: 7 },
  ],
  ramps: [],
  arrowSpots: [0.12, 0.31, 0.4, 0.52, 0.73],
};

export const TRACK_LAYOUTS: Record<string, TrackLayout> = {
  [SUNNY_CIRCUIT.id]: SUNNY_CIRCUIT,
  [DUNE_DRIFT.id]: DUNE_DRIFT,
  [FROST_PEAK.id]: FROST_PEAK,
  [NEON_NIGHT.id]: NEON_NIGHT,
};

/** Layout zu einer Strecken-ID; wirft bei unbekannter ID. */
export function getLayout(id: string): TrackLayout {
  const layout = TRACK_LAYOUTS[id];
  if (!layout) throw new Error(`[track] Unbekannte Strecken-ID: ${id}`);
  return layout;
}

/** Halbe Straßenbreite bei t (lineare, zyklische Interpolation des Profils). */
export function widthAt(profile: WidthKey[], t: number): number {
  const u = t - Math.floor(t);
  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % n];
    const tb = i + 1 < n ? b.t : b.t + 1;
    if (u >= a.t && u < tb) {
      const f = (u - a.t) / Math.max(1e-6, tb - a.t);
      // weiche Übergänge
      const s = f * f * (3 - 2 * f);
      return a.halfWidth + (b.halfWidth - a.halfWidth) * s;
    }
  }
  // u liegt vor dem ersten Key → Interpolation vom letzten zum ersten
  const last = profile[n - 1];
  const first = profile[0];
  const span = first.t + 1 - last.t;
  const f = (u + 1 - last.t) / Math.max(1e-6, span);
  const s = f * f * (3 - 2 * f);
  return last.halfWidth + (first.halfWidth - last.halfWidth) * s;
}
