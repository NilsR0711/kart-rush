/**
 * Shared contracts between all subsystems.
 * This file is the "single source of truth" for interfaces.
 * Change with care – all modules depend on it.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Characters & Karts
// ---------------------------------------------------------------------------

export interface CharacterStats {
  /** 0..1 – maximum speed */
  speed: number;
  /** 0..1 – acceleration */
  accel: number;
  /** 0..1 – steering behavior / drift capability */
  handling: number;
  /** 0..1 – mass (collision behavior, off-road tolerance) */
  weight: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  /** Main color (kart body) */
  color: number;
  /** Accent color (details, helmet, cap) */
  accent: number;
  /** Skin / body color of the character */
  skin: number;
  /** Short description for the selection screen */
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
  /** -1..1 (backward .. forward) */
  throttle: number;
  /** -1..1 (left .. right) */
  steer: number;
  /** Drift/hop button held */
  drift: boolean;
  /** Item use (edge-triggered: true only on the frame it's pressed) */
  useItem: boolean;
  /** Throw item backward (combined with useItem) */
  itemBackward: boolean;
  /** Rear-view camera */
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
  /** Signed speed in the direction of travel (m/s) */
  speed: number;
  /** Current steering angle -1..1 */
  steer: number;
  /** Forward direction (world coordinates, normalized) */
  forward: THREE.Vector3;

  isGrounded: boolean;
  surface: SurfaceType;

  isDrifting: boolean;
  /** -1 left, 1 right, 0 no drift */
  driftDirection: number;
  /** 0..1 charge state of the mini-turbo within the current tier */
  driftCharge: number;
  /** 0 = none, 1 = blue, 2 = orange, 3 = purple */
  driftTier: number;
  /** Remaining boost duration in seconds (0 = no boost) */
  boostTimer: number;
  /** Boost strength multiplier (1 = none) */
  boostPower: number;

  /** Current lap (1-based) */
  lap: number;
  /** Index of the last checkpoint passed */
  checkpointIndex: number;
  /** Track progress 0..1 along the center line */
  trackT: number;
  /** Total progress = (lap - 1) + trackT, used for position calculation */
  totalProgress: number;
  /** Race position, 1-based */
  racePosition: number;
  /** Driving the wrong way */
  wrongWay: boolean;

  item: ItemType | null;
  /** Number of remaining item charges (e.g. triple mushroom) */
  itemCount: number;
  /** Item roulette is still running */
  itemRolling: boolean;

  stunTimer: number;
  stunKind: HitKind | null;
  invincibleTimer: number;
  shrinkTimer: number;

  finished: boolean;
  finishTime: number;
  /** Race time in seconds since start */
  raceTime: number;
  lapTimes: number[];

  /** Secondary animation, populated by physics, read by VFX */
  visual: KartVisualState;
}

export interface KartVisualState {
  /** Lateral lean of the body in radians (positive = to the right) */
  lean: number;
  /** Pitch angle (accelerating/braking) in radians */
  pitch: number;
  /** Steering angle of the front wheels in radians */
  steerAngle: number;
  /** Accumulated wheel rotation in radians */
  wheelSpin: number;
  /** Height of the hop above the ground (visual only) */
  hopHeight: number;
  /** Rotation angle around Y on spin hit (radians, 0 if not hit) */
  spinAngle: number;
  /** Rollover angle around X on flip hit */
  flipAngle: number;
  /** Vertical scale 0..1 (squash) */
  squash: number;
  /** Overall scale (shrink from lightning) */
  scale: number;
}

/**
 * Public kart interface – used by items, AI, VFX, UI.
 * The concrete implementation lives in src/kart/Kart.ts.
 */
export interface IKart {
  readonly id: string;
  readonly state: KartState;
  /** Positioned by physics (position + quaternion). The kart model is attached as a child. */
  readonly group: THREE.Group;
  setInput(input: KartInput): void;
  update(dt: number, track: Track, others: IKart[]): void;
  applyHit(kind: HitKind, sourceId?: string | null): void;
  applyBoost(power: number, duration: number, source: 'drift' | 'mushroom' | 'pad' | 'star' | 'start'): void;
  setInvincible(duration: number): void;
  setShrunk(duration: number): void;
  /** Starts the item roulette (state.itemRolling = true); ItemSystem then calls giveItem(). */
  startItemRoll(): void;
  giveItem(item: ItemType, count?: number): void;
  clearItem(): void;
  /** Places the kart on a start slot and resets its state */
  reset(slot: StartSlot, lap?: number): void;
  respawn(track: Track): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Track
// ---------------------------------------------------------------------------

export type TrackTheme = 'meadow' | 'desert' | 'snow' | 'night';

export interface TrackDef {
  id: string;
  name: string;
  theme: TrackTheme;
  laps: number;
  /** Short description for selection */
  description: string;
}

export interface TrackSample {
  position: THREE.Vector3;
  /** Direction of travel along the track (normalized) */
  tangent: THREE.Vector3;
  /** Surface normal (mostly +Y) */
  normal: THREE.Vector3;
  /** Right vector (tangent × normal) */
  right: THREE.Vector3;
  /** Half road width at this point */
  halfWidth: number;
  /** Parameter 0..1 */
  t: number;
}

export interface TrackQuery {
  /** Parameter 0..1 of the closest point */
  t: number;
  /** Distance to the center line (horizontal) */
  distance: number;
  /** Signed lateral offset (negative = left) */
  lateral: number;
  sample: TrackSample;
}

export interface SurfaceInfo {
  /** Ground height (Y) at the position */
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
  /** Center line as normalized 2D points (0..1, x/z) */
  points: THREE.Vector2[];
  /** World coordinate bounds (minX, minZ, maxX, maxZ) */
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** World XZ → minimap coordinates 0..1 */
  toMinimap(worldX: number, worldZ: number): THREE.Vector2;
}

export interface Track {
  def: TrackDef;
  /** Added to the scene (road, environment, decoration) */
  group: THREE.Group;
  /** Center line */
  curve: THREE.CatmullRomCurve3;
  /** Total length in meters */
  length: number;

  sample(t: number): TrackSample;
  closestPoint(position: THREE.Vector3): TrackQuery;
  surfaceAt(position: THREE.Vector3): SurfaceInfo;

  startSlots: StartSlot[];
  /** Checkpoint t-values (ascending, first = finish line at ~0) */
  checkpoints: number[];
  itemBoxSpawns: THREE.Vector3[];
  boostPads: BoostPad[];
  obstacles: ObstacleCollider[];
  minimap: MinimapData;

  /** For animated decoration (water, flags, crowd) */
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Game state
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
  /** Minimap markers: 0..1 coordinates per kart */
  minimapKarts: Array<{ x: number; y: number; color: number; isPlayer: boolean }>;
}

// ---------------------------------------------------------------------------
// Events (typed) – see core/events.ts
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
