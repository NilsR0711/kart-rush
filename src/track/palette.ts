/**
 * Farb- und Stimmungspaletten je Streckenthema.
 * Zentral gepflegt, damit Terrain, Himmel, Licht, Straße und Deko stimmig bleiben.
 */
import type { TrackTheme } from '../core/types';

export interface ThemePalette {
  /** Himmel: Zenit, Horizont, Boden (unter dem Horizont) */
  skyTop: number;
  skyHorizon: number;
  skyBottom: number;
  /** Sonnen-/Mondscheibe */
  sunColor: number;
  /** Sonnenrichtung (wird normalisiert) */
  sunDir: [number, number, number];
  sunIntensity: number;
  /** Scheinbare Größe der Sonnenscheibe (0..1, größer = größer) */
  sunSize: number;
  /** Sterne sichtbar (Nacht) */
  stars: boolean;
  /** Hemisphärenlicht (Himmel/Boden) und Umgebungslicht */
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambient: number;
  ambientIntensity: number;
  /** Nebelfarbe und -distanzen */
  fogColor: number;
  fogNear: number;
  fogFar: number;
  /** Asphalt-Grundton */
  asphalt: number;
  asphaltLight: number;
  laneLine: number;
  edgeLine: number;
  /** Randstein-Farben */
  curbA: number;
  curbB: number;
  /** Banden */
  barrier: number;
  barrierAccent: number;
  barrierEmissive: number;
  /** Terrain-Grundfarben (nah an der Straße / Fläche / Variation / weit entfernt) */
  groundShoulder: number;
  groundA: number;
  groundB: number;
  groundFar: number;
  /** Wasserfarbe (falls Wasserfläche vorhanden) */
  water: number;
  /** Höhen-Amplitude des Terrains (Meter) */
  terrainAmplitude: number;
}

export const PALETTES: Record<TrackTheme, ThemePalette> = {
  meadow: {
    skyTop: 0x3f8fe0,
    skyHorizon: 0xbfe3ff,
    skyBottom: 0x8fbf7a,
    sunColor: 0xfff4d6,
    sunDir: [0.45, 0.8, 0.35],
    sunIntensity: 2.6,
    sunSize: 0.018,
    stars: false,
    hemiSky: 0xbfe3ff,
    hemiGround: 0x5a8a3a,
    hemiIntensity: 0.75,
    ambient: 0xffffff,
    ambientIntensity: 0.25,
    fogColor: 0xcfe8ff,
    fogNear: 220,
    fogFar: 780,
    asphalt: 0x4a4d52,
    asphaltLight: 0x5c6066,
    laneLine: 0xf6d34a,
    edgeLine: 0xf2f2f2,
    curbA: 0xe23b3b,
    curbB: 0xf5f5f5,
    barrier: 0xf0f0f0,
    barrierAccent: 0xd93535,
    barrierEmissive: 0x000000,
    groundShoulder: 0x8f7a4c,
    groundA: 0x5fa83e,
    groundB: 0x8ccc4d,
    groundFar: 0x3f7a35,
    water: 0x3d9bd6,
    terrainAmplitude: 16,
  },
  desert: {
    skyTop: 0x2f7fd8,
    skyHorizon: 0xffd9a0,
    skyBottom: 0xe0b070,
    sunColor: 0xfff0c8,
    sunDir: [-0.35, 0.7, 0.5],
    sunIntensity: 3.0,
    sunSize: 0.022,
    stars: false,
    hemiSky: 0xffe2b8,
    hemiGround: 0xb98b52,
    hemiIntensity: 0.7,
    ambient: 0xfff2dc,
    ambientIntensity: 0.28,
    fogColor: 0xf0d2a0,
    fogNear: 200,
    fogFar: 760,
    asphalt: 0x5a544c,
    asphaltLight: 0x6d675e,
    laneLine: 0xf6e07a,
    edgeLine: 0xf5efe0,
    curbA: 0xd9432f,
    curbB: 0xfdf6e3,
    barrier: 0x2b2b2b,
    barrierAccent: 0xf5f5f5,
    barrierEmissive: 0x000000,
    groundShoulder: 0xc9a066,
    groundA: 0xe2bf7c,
    groundB: 0xf0d497,
    groundFar: 0xc7955a,
    water: 0x2fb2c9,
    terrainAmplitude: 22,
  },
  snow: {
    skyTop: 0x5a86c8,
    skyHorizon: 0xdbe9f7,
    skyBottom: 0xbfd0e0,
    sunColor: 0xfff9ec,
    sunDir: [0.3, 0.55, -0.5],
    sunIntensity: 2.3,
    sunSize: 0.016,
    stars: false,
    hemiSky: 0xd6e6ff,
    hemiGround: 0x8aa0bd,
    hemiIntensity: 0.9,
    ambient: 0xdfe9ff,
    ambientIntensity: 0.3,
    fogColor: 0xd9e6f5,
    fogNear: 160,
    fogFar: 700,
    asphalt: 0x3f454e,
    asphaltLight: 0x525a66,
    laneLine: 0xf2c94c,
    edgeLine: 0xffffff,
    curbA: 0x2f6fd6,
    curbB: 0xf8fbff,
    barrier: 0xe8f1fb,
    barrierAccent: 0x2f6fd6,
    barrierEmissive: 0x000000,
    groundShoulder: 0xd8e2ec,
    groundA: 0xf3f8ff,
    groundB: 0xdfeaf7,
    groundFar: 0xc4d3e6,
    water: 0x5aa7d8,
    terrainAmplitude: 34,
  },
  night: {
    skyTop: 0x05071a,
    skyHorizon: 0x2a1650,
    skyBottom: 0x0a0a14,
    sunColor: 0xdde6ff,
    sunDir: [-0.4, 0.5, 0.6],
    sunIntensity: 0.9,
    sunSize: 0.012,
    stars: true,
    hemiSky: 0x3a2a6a,
    hemiGround: 0x101018,
    hemiIntensity: 0.7,
    ambient: 0x4a4a70,
    ambientIntensity: 0.35,
    fogColor: 0x120a26,
    fogNear: 120,
    fogFar: 560,
    asphalt: 0x23252d,
    asphaltLight: 0x2e313b,
    laneLine: 0x7ef0ff,
    edgeLine: 0xff5ce6,
    curbA: 0xff3d8e,
    curbB: 0x2ef2ff,
    barrier: 0x1a1a24,
    barrierAccent: 0x00e5ff,
    barrierEmissive: 0x00e5ff,
    groundShoulder: 0x2a2a34,
    groundA: 0x1e1e28,
    groundB: 0x262634,
    groundFar: 0x141420,
    water: 0x1a3a6a,
    terrainAmplitude: 5,
  },
};

export function paletteFor(theme: TrackTheme): ThemePalette {
  return PALETTES[theme];
}
