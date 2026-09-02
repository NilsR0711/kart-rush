/**
 * Physics helper functions and derived driving values for karts.
 * Contains no state logic – only pure functions and tuning values
 * that go beyond the central PHYSICS constants.
 */
import { PHYSICS } from '../core/constants';
import type { CharacterStats } from '../core/types';

/** Fine tuning not covered in core/constants.ts (kart-internal only). */
export const KART_TUNING = {
  /** Physics substep (s) – small steps keep wall/kart collisions stable */
  SUB_DT: 1 / 120,
  /** Maximum frame dt (s), larger values are clamped (tab switch, stutter) */
  MAX_DT: 1 / 30,
  /** Additional buffer behind the road edge up to the invisible wall (m) */
  WALL_MARGIN: 3.0,
  /** How strongly the wall additionally turns the kart away from itself (rad per full head-on collision) */
  WALL_YAW_KICK: 0.25,
  /** Minimum impact (m/s) for a kart:collide event against the wall */
  WALL_EVENT_MIN_IMPACT: 1.5,
  /** Minimum gap between two wall events (s) */
  WALL_EVENT_COOLDOWN: 0.15,
  /** Drag: additional deceleration proportional to speed (1/s) */
  DRAG: 0.12,
  /** Grip: rate at which velocity is rotated toward heading (1/s) */
  GRIP_ROAD: 9.0,
  GRIP_DRIFT: 3.4,
  GRIP_OFFROAD: 6.0,
  GRIP_AIR: 0.8,
  GRIP_STUN: 2.5,
  /** Steering factor while airborne */
  AIR_STEER_FACTOR: 0.35,
  /** Drift tightness range: 0.55 ± 0.45 depending on steering direction during drift */
  DRIFT_BASE: 0.55,
  DRIFT_RANGE: 0.45,
  /** Restitution on kart-kart collisions */
  KART_RESTITUTION: 0.45,
  /** Minimum separation speed after a kart collision (m/s) */
  KART_MIN_SEPARATION: 1.6,
  /** Restitution on obstacles */
  OBSTACLE_BOUNCE: 0.4,
  /** Duration of control lockout after respawn (s) */
  RESPAWN_LOCK: 1.0,
  /** Invincibility after respawn (s) */
  RESPAWN_PROTECT: 2.0,
  /** Minimum impact (m/s) for kart:land */
  LAND_EVENT_MIN_IMPACT: 3.0,
  /** Seconds facing the wrong way until wrongWay */
  WRONG_WAY_DELAY: 1.0,
  /** Wheel radius for wheelSpin (m) */
  WHEEL_RADIUS: 0.34,
  /** Visual lean */
  LEAN_STEER: 0.10,
  LEAN_DRIFT: 0.24,
  LEAN_BUMP: 0.18,
  /** Minimum progress (t) that must have passed before safeT is updated */
  SAFE_T_INTERVAL: 0.004,
} as const;

/** Physical values derived from character stats. */
export interface DerivedStats {
  /** Top speed on road without boost (m/s) */
  maxSpeed: number;
  /** Acceleration (m/s²) */
  accel: number;
  /** Steering rate at full speed (rad/s) */
  steerRate: number;
  /** Steering rate while drifting (rad/s) */
  driftSteerRate: number;
  /** Grip rate on road (1/s) */
  grip: number;
  /** Grip rate while drifting (1/s) */
  driftGrip: number;
  /** Mass used for collision calculation */
  mass: number;
  /** Off-road factor (heavier karts are more tolerant) */
  offroadFactor: number;
  /** Mini-turbo charge rate (1 = standard) */
  driftChargeRate: number;
}

/** Derives the concrete physics values from the 0..1 stats. */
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

/** Framerate-independent exponential approach (lambda = rate per second). */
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

/** Wraps an angle into the range [-π, π]. */
export function wrapAngle(a: number): number {
  a = a % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Fractional part in [0,1) – also for negative values. */
export function fract01(v: number): number {
  return v - Math.floor(v);
}

/** Sign with 0 → 0 */
export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Protection against NaN/Infinity: returns fallback if v is not finite. */
export function finite(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}
