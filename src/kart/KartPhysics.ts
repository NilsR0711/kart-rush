/**
 * Physik-Hilfsfunktionen und abgeleitete Fahrwerte für Karts.
 * Enthält keine Zustandslogik – nur reine Funktionen und Tuning-Werte,
 * die über die zentralen PHYSICS-Konstanten hinausgehen.
 */
import { PHYSICS } from '../core/constants';
import type { CharacterStats } from '../core/types';

/** Feintuning, das nicht in core/constants.ts steht (nur Kart-intern). */
export const KART_TUNING = {
  /** Physik-Substep (s) – kleine Schritte halten Wand-/Kart-Kollisionen stabil */
  SUB_DT: 1 / 120,
  /** Maximales Frame-dt (s), größere Werte werden geclampt (Tab-Wechsel, Ruckler) */
  MAX_DT: 1 / 30,
  /** Zusätzlicher Puffer hinter der Straßenkante bis zur unsichtbaren Bande (m) */
  WALL_MARGIN: 3.0,
  /** Wie stark die Bande das Kart zusätzlich von sich weg dreht (rad pro voller Frontalkollision) */
  WALL_YAW_KICK: 0.25,
  /** Mindest-Aufprall (m/s) für ein kart:collide-Event an der Bande */
  WALL_EVENT_MIN_IMPACT: 1.5,
  /** Mindestabstand zwischen zwei Wand-Events (s) */
  WALL_EVENT_COOLDOWN: 0.15,
  /** Luftwiderstand: zusätzliche Verzögerung proportional zur Geschwindigkeit (1/s) */
  DRAG: 0.12,
  /** Grip: Rate, mit der die Geschwindigkeit zur Fahrtrichtung gedreht wird (1/s) */
  GRIP_ROAD: 9.0,
  GRIP_DRIFT: 3.4,
  GRIP_OFFROAD: 6.0,
  GRIP_AIR: 0.8,
  GRIP_STUN: 2.5,
  /** Lenkfaktor in der Luft */
  AIR_STEER_FACTOR: 0.35,
  /** Bereich der Drift-Enge: 0.55 ± 0.45 je nach Lenkrichtung im Drift */
  DRIFT_BASE: 0.55,
  DRIFT_RANGE: 0.45,
  /** Restitution bei Kart-Kart-Stößen */
  KART_RESTITUTION: 0.45,
  /** Mindest-Trennungsgeschwindigkeit nach Kart-Stoß (m/s) */
  KART_MIN_SEPARATION: 1.6,
  /** Restitution an Hindernissen */
  OBSTACLE_BOUNCE: 0.4,
  /** Dauer der Kontrollsperre nach Respawn (s) */
  RESPAWN_LOCK: 1.0,
  /** Unverwundbarkeit nach Respawn (s) */
  RESPAWN_PROTECT: 2.0,
  /** Mindest-Aufprall (m/s) für kart:land */
  LAND_EVENT_MIN_IMPACT: 3.0,
  /** Sekunden falsche Richtung bis wrongWay */
  WRONG_WAY_DELAY: 1.0,
  /** Radradius für wheelSpin (m) */
  WHEEL_RADIUS: 0.34,
  /** Visuelle Neigung */
  LEAN_STEER: 0.10,
  LEAN_DRIFT: 0.24,
  LEAN_BUMP: 0.18,
  /** Wie viel Fortschritt (t) mindestens vergangen sein muss, damit safeT aktualisiert wird */
  SAFE_T_INTERVAL: 0.004,
} as const;

/** Aus Charakter-Stats abgeleitete, physikalische Kennwerte. */
export interface DerivedStats {
  /** Höchstgeschwindigkeit auf Straße ohne Boost (m/s) */
  maxSpeed: number;
  /** Beschleunigung (m/s²) */
  accel: number;
  /** Lenkrate bei voller Geschwindigkeit (rad/s) */
  steerRate: number;
  /** Lenkrate im Drift (rad/s) */
  driftSteerRate: number;
  /** Grip-Rate auf Straße (1/s) */
  grip: number;
  /** Grip-Rate im Drift (1/s) */
  driftGrip: number;
  /** Masse für Stoßberechnung */
  mass: number;
  /** Off-Road-Faktor (schwere Karts sind toleranter) */
  offroadFactor: number;
  /** Ladegeschwindigkeit des Mini-Turbos (1 = Standard) */
  driftChargeRate: number;
}

/** Leitet aus den 0..1-Stats die konkreten Physikwerte ab. */
export function deriveStats(stats: CharacterStats): DerivedStats {
  const s = clamp01(stats.speed);
  const a = clamp01(stats.accel);
  const h = clamp01(stats.handling);
  const w = clamp01(stats.weight);
  return {
    maxSpeed: PHYSICS.BASE_MAX_SPEED + (s - 0.5) * 2 * PHYSICS.SPEED_STAT_BONUS,
    accel: PHYSICS.BASE_ACCEL + (a - 0.5) * 2 * PHYSICS.ACCEL_STAT_BONUS,
    steerRate: PHYSICS.STEER_RATE * (0.8 + h * 0.4),
    driftSteerRate: PHYSICS.DRIFT_STEER_RATE * (0.85 + h * 0.3),
    grip: KART_TUNING.GRIP_ROAD * (0.85 + h * 0.3),
    driftGrip: KART_TUNING.GRIP_DRIFT * (0.9 + h * 0.2),
    mass: PHYSICS.KART_MASS * (0.7 + w * 0.8),
    offroadFactor: Math.min(1, PHYSICS.OFFROAD_SPEED_FACTOR + w * 0.12),
    driftChargeRate: 0.85 + h * 0.3,
  };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Framerate-unabhängige exponentielle Annäherung (lambda = Rate pro Sekunde). */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export function easeOutQuad(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u;
}

/** Winkel in den Bereich [-π, π] wickeln. */
export function wrapAngle(a: number): number {
  a = a % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Bruchteil in [0,1) – auch für negative Werte. */
export function fract01(v: number): number {
  return v - Math.floor(v);
}

/** Vorzeichen mit 0 → 0 */
export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Schutz vor NaN/Infinity: gibt fallback zurück, wenn v nicht endlich ist. */
export function finite(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}
