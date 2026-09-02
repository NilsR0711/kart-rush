/**
 * Gemeinsame Verträge (Contracts) zwischen allen Subsystemen.
 * Diese Datei ist die "Single Source of Truth" für Schnittstellen.
 * Änderungen hier nur mit Bedacht – alle Module hängen davon ab.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Charaktere & Karts
// ---------------------------------------------------------------------------

export interface CharacterStats {
  /** 0..1 – maximale Geschwindigkeit */
  speed: number;
  /** 0..1 – Beschleunigung */
  accel: number;
  /** 0..1 – Lenkverhalten / Drift-Fähigkeit */
  handling: number;
  /** 0..1 – Masse (Stoßverhalten, Off-Road-Toleranz) */
  weight: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  /** Hauptfarbe (Kart-Karosserie) */
  color: number;
  /** Akzentfarbe (Details, Helm, Mütze) */
  accent: number;
  /** Hautfarbe / Körperfarbe der Figur */
  skin: number;
  /** Kurze Beschreibung für den Auswahl-Bildschirm */
  tagline: string;
  stats: CharacterStats;
}

export type SurfaceType = 'road' | 'offroad' | 'boost' | 'wall' | 'void';

export type ItemType =
  | 'banana'
  | 'greenShell'
  | 'redShell'
  | 'mushroom'
  | 'tripleMushroom'
  | 'star'
  | 'lightning'
  | 'bobomb';

export type HitKind = 'spin' | 'flip' | 'squash' | 'explode';

export interface KartInput {
  /** -1..1 (rückwärts .. vorwärts) */
  throttle: number;
  /** -1..1 (links .. rechts) */
  steer: number;
  /** Drift/Hop-Taste gehalten */
  drift: boolean;
  /** Item-Einsatz (Flanke: nur true im Frame des Drückens) */
  useItem: boolean;
  /** Item nach hinten werfen (mit useItem kombiniert) */
  itemBackward: boolean;
  /** Rückblick-Kamera */
  lookBack: boolean;
}

export const EMPTY_INPUT: Readonly<KartInput> = Object.freeze({
  throttle: 0,
  steer: 0,
  drift: false,
  useItem: false,
  itemBackward: false,
  lookBack: false,
});

export interface KartState {
  id: string;
  isPlayer: boolean;
  character: CharacterDef;

  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  /** Vorzeichenbehaftete Geschwindigkeit in Fahrtrichtung (m/s) */
  speed: number;
  /** Aktueller Lenkwinkel -1..1 */
  steer: number;
  /** Vorwärts-Richtung (Weltkoordinaten, normalisiert) */
  forward: THREE.Vector3;

  isGrounded: boolean;
  surface: SurfaceType;

  isDrifting: boolean;
  /** -1 links, 1 rechts, 0 kein Drift */
  driftDirection: number;
  /** 0..1 Ladezustand des Mini-Turbos innerhalb der aktuellen Stufe */
  driftCharge: number;
  /** 0 = keine, 1 = blau, 2 = orange, 3 = lila */
  driftTier: number;
  /** Verbleibende Boost-Dauer in Sekunden (0 = kein Boost) */
  boostTimer: number;
  /** Boost-Stärke-Multiplikator (1 = keiner) */
  boostPower: number;

  /** Aktuelle Runde (1-basiert) */
  lap: number;
  /** Index des zuletzt passierten Checkpoints */
  checkpointIndex: number;
  /** Streckenfortschritt 0..1 entlang der Mittellinie */
  trackT: number;
  /** Gesamt-Fortschritt = (lap - 1) + trackT, für Positionsberechnung */
  totalProgress: number;
  /** Rennposition 1-basiert */
  racePosition: number;
  /** Fährt in die falsche Richtung */
  wrongWay: boolean;

  item: ItemType | null;
  /** Anzahl verbleibender Item-Ladungen (z. B. Triple-Pilz) */
  itemCount: number;
  /** Item-Roulette läuft noch */
  itemRolling: boolean;

  stunTimer: number;
  stunKind: HitKind | null;
  invincibleTimer: number;
  shrinkTimer: number;

  finished: boolean;
  finishTime: number;
  /** Rennzeit in Sekunden seit Start */
  raceTime: number;
  lapTimes: number[];

  /** Sekundär-Animation, von der Physik befüllt, von VFX gelesen */
  visual: KartVisualState;
}

export interface KartVisualState {
  /** Seitliche Neigung der Karosserie in Radiant (positiv = nach rechts) */
  lean: number;
  /** Nick-Winkel (Beschleunigen/Bremsen) in Radiant */
  pitch: number;
  /** Lenkwinkel der Vorderräder in Radiant */
  steerAngle: number;
  /** Akkumulierte Radrotation in Radiant */
  wheelSpin: number;
  /** Höhe des Hops über dem Boden (nur visuell) */
  hopHeight: number;
  /** Drehwinkel um Y bei Spin-Treffer (Radiant, 0 wenn nicht getroffen) */
  spinAngle: number;
  /** Überschlag-Winkel um X bei Flip-Treffer */
  flipAngle: number;
  /** Vertikale Skalierung 0..1 (Squash) */
  squash: number;
  /** Gesamtskalierung (Shrink durch Blitz) */
  scale: number;
}

/**
 * Öffentliche Kart-Schnittstelle – wird von Items, KI, VFX, UI genutzt.
 * Die konkrete Implementierung liegt in src/kart/Kart.ts.
 */
export interface IKart {
  readonly id: string;
  readonly state: KartState;
  /** Wird von der Physik positioniert (position + quaternion). Das Kart-Modell wird als Kind angehängt. */
  readonly group: THREE.Group;
  setInput(input: KartInput): void;
  update(dt: number, track: Track, others: IKart[]): void;
  applyHit(kind: HitKind, sourceId?: string | null): void;
  applyBoost(power: number, duration: number, source: 'drift' | 'mushroom' | 'pad' | 'star' | 'start'): void;
  setInvincible(duration: number): void;
  setShrunk(duration: number): void;
  /** Startet die Item-Roulette (state.itemRolling = true); ItemSystem ruft danach giveItem(). */
  startItemRoll(): void;
  giveItem(item: ItemType, count?: number): void;
  clearItem(): void;
  /** Kart auf Start-Slot setzen und Zustand zurücksetzen */
  reset(slot: StartSlot, lap?: number): void;
  respawn(track: Track): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Strecke
// ---------------------------------------------------------------------------

export type TrackTheme = 'meadow' | 'desert' | 'snow' | 'night';

export interface TrackDef {
  id: string;
  name: string;
  theme: TrackTheme;
  laps: number;
  /** Kurzbeschreibung für die Auswahl */
  description: string;
}

export interface TrackSample {
  position: THREE.Vector3;
  /** Fahrtrichtung entlang der Strecke (normalisiert) */
  tangent: THREE.Vector3;
  /** Oberflächen-Normale (meist +Y) */
  normal: THREE.Vector3;
  /** Rechts-Vektor (tangent × normal) */
  right: THREE.Vector3;
  /** Halbe Straßenbreite an dieser Stelle */
  halfWidth: number;
  /** Parameter 0..1 */
  t: number;
}

export interface TrackQuery {
  /** Parameter 0..1 des nächstgelegenen Punkts */
  t: number;
  /** Abstand zur Mittellinie (horizontal) */
  distance: number;
  /** Vorzeichenbehafteter seitlicher Versatz (negativ = links) */
  lateral: number;
  sample: TrackSample;
}

export interface SurfaceInfo {
  /** Bodenhöhe (Y) an der Position */
  height: number;
  type: SurfaceType;
  normal: THREE.Vector3;
}

export interface StartSlot {
  position: THREE.Vector3;
  rotationY: number;
}

export interface BoostPad {
  position: THREE.Vector3;
  direction: THREE.Vector3;
  halfSize: THREE.Vector2;
}

export interface ObstacleCollider {
  kind: 'sphere' | 'box';
  position: THREE.Vector3;
  radius?: number;
  halfSize?: THREE.Vector3;
  rotationY?: number;
}

export interface MinimapData {
  /** Mittellinie als normalisierte 2D-Punkte (0..1, x/z) */
  points: THREE.Vector2[];
  /** Weltkoordinaten-Grenzen (minX, minZ, maxX, maxZ) */
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** Welt-XZ → Minimap-Koordinaten 0..1 */
  toMinimap(worldX: number, worldZ: number): THREE.Vector2;
}

export interface Track {
  def: TrackDef;
  /** Wird der Szene hinzugefügt (Straße, Umgebung, Deko) */
  group: THREE.Group;
  /** Mittellinie */
  curve: THREE.CatmullRomCurve3;
  /** Gesamtlänge in Metern */
  length: number;

  sample(t: number): TrackSample;
  closestPoint(position: THREE.Vector3): TrackQuery;
  surfaceAt(position: THREE.Vector3): SurfaceInfo;

  startSlots: StartSlot[];
  /** Checkpoint-t-Werte (aufsteigend, erster = Ziellinie bei ~0) */
  checkpoints: number[];
  itemBoxSpawns: THREE.Vector3[];
  boostPads: BoostPad[];
  obstacles: ObstacleCollider[];
  minimap: MinimapData;

  /** Für animierte Deko (Wasser, Fahnen, Publikum) */
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Spielzustand
// ---------------------------------------------------------------------------

export type GamePhase =
  | 'boot'
  | 'menu'
  | 'characterSelect'
  | 'trackSelect'
  | 'loading'
  | 'countdown'
  | 'racing'
  | 'paused'
  | 'finished';

export interface RaceResult {
  kartId: string;
  character: CharacterDef;
  position: number;
  finishTime: number;
  bestLap: number;
  isPlayer: boolean;
}

export interface HudData {
  speedKmh: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalKarts: number;
  raceTime: number;
  currentLapTime: number;
  bestLapTime: number;
  item: ItemType | null;
  itemCount: number;
  itemRolling: boolean;
  driftTier: number;
  boostActive: boolean;
  wrongWay: boolean;
  /** Minimap-Marker: 0..1 Koordinaten je Kart */
  minimapKarts: Array<{ x: number; y: number; color: number; isPlayer: boolean }>;
}

// ---------------------------------------------------------------------------
// Events (typisiert) – siehe core/events.ts
// ---------------------------------------------------------------------------

export interface GameEvents {
  'phase:change': { phase: GamePhase };
  'race:countdown': { value: number }; // 3,2,1,0 (0 = GO)
  'race:start': Record<string, never>;
  'race:lap': { kartId: string; lap: number; lapTime: number; isPlayer: boolean };
  'race:finish': { kartId: string; position: number; time: number; isPlayer: boolean };
  'race:allFinished': { results: RaceResult[] };
  'kart:hit': { kartId: string; kind: HitKind; position: THREE.Vector3 };
  'kart:driftStart': { kartId: string; direction: number };
  'kart:driftTier': { kartId: string; tier: number };
  'kart:boost': { kartId: string; power: number; duration: number; source: 'drift' | 'mushroom' | 'pad' | 'star' | 'start' };
  'kart:collide': { kartId: string; otherId: string | null; impulse: number; position: THREE.Vector3 };
  'kart:land': { kartId: string; impact: number };
  'kart:surface': { kartId: string; surface: SurfaceType };
  'kart:wrongWay': { kartId: string; wrongWay: boolean };
  'item:pickup': { kartId: string; position: THREE.Vector3 };
  'item:rollEnd': { kartId: string; item: ItemType };
  'item:use': { kartId: string; item: ItemType; position: THREE.Vector3 };
  'item:explode': { position: THREE.Vector3; radius: number };
  'item:shellBounce': { position: THREE.Vector3 };
  'ui:select': Record<string, never>;
  'ui:confirm': Record<string, never>;
  'ui:back': Record<string, never>;
}

export type GameEventName = keyof GameEvents;
