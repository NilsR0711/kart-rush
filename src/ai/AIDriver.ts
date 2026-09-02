/**
 * AIDriver – AI driver for a kart. Computes only `KartInput`
 * (no cheat speed): racing line with lookahead, cutting corners, drifting,
 * avoiding hazards/karts, item usage, rubber-banding and
 * stuck detection. Personality deterministic via seed.
 */
import * as THREE from 'three';
import type { IKart, KartInput, Track } from '../core/types';
import { EMPTY_INPUT } from '../core/types';
import { PHYSICS, RACE } from '../core/constants';
import type { ItemSystem } from '../items/ItemSystem';
import { mulberry32, SmoothNoise } from './random';

export type AIDifficulty = 'easy' | 'medium' | 'hard';

/** Difficulty parameters */
interface DifficultyProfile {
  /** Maximum throttle (0..1) */
  throttleMax: number;
  /** P gain of steering */
  steerGain: number;
  /** Lookahead time (s) at low / high speed */
  lookaheadMin: number;
  lookaheadMax: number;
  /** Probability of drifting in a suitable corner */
  driftProbability: number;
  /** Reaction delay for items (s) min/max */
  reactionMin: number;
  reactionMax: number;
  /** Strength of rubber-banding (throttle reduction when far ahead of the player) */
  rubberStrength: number;
  /** Amplitude of line noise (fraction of half-width) */
  lineNoise: number;
  /** Allowed lateral acceleration (m/s²) – determines corner braking */
  lateralAccel: number;
}

const PROFILES: Record<AIDifficulty, DifficultyProfile> = {
  easy: {
    throttleMax: 0.9,
    steerGain: 2.2,
    lookaheadMin: 0.75,
    lookaheadMax: 1.25,
    driftProbability: 0.45,
    reactionMin: 1.1,
    reactionMax: 2.0,
    rubberStrength: 0.15,
    lineNoise: 0.4,
    lateralAccel: 11,
  },
  medium: {
    throttleMax: 0.97,
    steerGain: 2.8,
    lookaheadMin: 0.65,
    lookaheadMax: 1.15,
    driftProbability: 0.8,
    reactionMin: 0.6,
    reactionMax: 1.2,
    rubberStrength: 0.1,
    lineNoise: 0.28,
    lateralAccel: 14,
  },
  hard: {
    throttleMax: 1.0,
    steerGain: 3.2,
    lookaheadMin: 0.6,
    lookaheadMax: 1.1,
    driftProbability: 1.0,
    reactionMin: 0.3,
    reactionMax: 0.6,
    rubberStrength: 0.05,
    lineNoise: 0.18,
    lateralAccel: 17,
  },
};

// Tuning
/** Curvature (rad/m) above which a drift is initiated (≈ corner radius 40 m) */
const DRIFT_CURVATURE = 0.025;
/** Abort drift when the kart turns in significantly more sharply than the line requires (rad) */
const DRIFT_OVERROTATE_ANGLE = 0.4;
/** Maximum sagitta of the lookahead point (fraction of half-width) – keeps the line on the road in tight corners */
const LOOKAHEAD_SAGITTA = 0.5;
/** Maximum drift duration (after which a mini-turbo is triggered) */
const DRIFT_MAX_TIME = PHYSICS.DRIFT_TIER_TIME[2] + 0.3;
const DRIFT_COOLDOWN = 0.45;
/** Longer pause after an aborted (over-rotated) drift */
const DRIFT_ABORT_COOLDOWN = 1.3;
/** Visibility range for hazards / obstacles */
const HAZARD_LOOK_DISTANCE = 25;
const HAZARD_SIDE_DISTANCE = 3.2;
const KART_LOOK_DISTANCE = 12;
const KART_SIDE_DISTANCE = 1.7;
const STUCK_TIME = 1.5;
const REVERSE_TIME = 1.0;
/** Distance (m) to the player above which rubber-banding kicks in */
const RUBBER_DEADZONE = 40;
const RUBBER_RANGE = 140;
/** Road-edge safety margin for the target line */
const EDGE_MARGIN = 2.2;
/** Integral gain of steering on lateral error (against steady-state offset) */
const STEER_INTEGRAL_GAIN = 0.03;
const STEER_INTEGRAL_LIMIT = 0.2;

// Reused vectors
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _rel = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Signed angle around Y from `from` to `to` (positive = clockwise). */
function signedAngleRight(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(from.x * to.z - from.z * to.x, from.x * to.x + from.z * to.z);
}

function wrap01(t: number): number {
  return t - Math.floor(t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class AIDriver {
  readonly kart: IKart;
  readonly difficulty: AIDifficulty;

  private readonly track: Track;
  private readonly profile: DifficultyProfile;
  private readonly random: () => number;
  private readonly noise: SmoothNoise;
  private readonly input: KartInput = { ...EMPTY_INPUT };

  // Personality (seed-dependent, constant)
  private readonly lateralBias: number;
  private readonly noiseSpeed: number;
  private readonly aggression: number;
  private readonly startPressTime: number;
  private readonly itemHoldTime: number;

  // Runtime state
  private time = 0;
  private smoothedLateral = 0;
  private prevSteer = 0;
  private steerIntegral = 0;
  private driftHold = false;
  private driftDir = 0;
  private driftTimer = 0;
  private driftCooldown = 0;
  private stuckTimer = 0;
  private reverseTimer = 0;
  /** Obstacles in track coordinates (road-adjacent only), computed once at build time */
  private readonly obstacleInfo: Array<{ t: number; lateral: number; radius: number }> = [];
  private reactionTimer = 0;
  private lastItem: string | null = null;
  private itemHeldFor = 0;
  private itemCooldown = 0;
  private player: IKart | null = null;

  constructor(kart: IKart, track: Track, difficulty: AIDifficulty, seed: number) {
    this.kart = kart;
    this.track = track;
    this.difficulty = difficulty;
    this.profile = PROFILES[difficulty];
    this.random = mulberry32(seed);
    this.noise = new SmoothNoise(this.random);

    this.lateralBias = (this.random() - 0.5) * 0.8;
    this.noiseSpeed = 0.05 + this.random() * 0.06;
    this.aggression = 0.4 + this.random() * 0.6;
    this.itemHoldTime = 4 + this.random() * 6;

    // Start boost: hard almost always hits the window, easy often presses too early
    const window = RACE.START_BOOST_WINDOW;
    switch (difficulty) {
      case 'hard':
        this.startPressTime = lerp(window * 0.35, window * 0.9, this.random());
        break;
      case 'medium':
        this.startPressTime = lerp(window * 0.2, window * 1.5, this.random());
        break;
      default:
        this.startPressTime = lerp(window * 0.1, window * 2.4, this.random());
    }

    // Cache road-adjacent obstacles in track coordinates (robust avoidance even in corners)
    for (const ob of track.obstacles) {
      const q = track.closestPoint(ob.position);
      const r = ob.kind === 'sphere' ? (ob.radius ?? 1) : ob.halfSize ? Math.hypot(ob.halfSize.x, ob.halfSize.z) : 1;
      if (Math.abs(q.lateral) - r > q.sample.halfWidth + 2) continue;
      this.obstacleInfo.push({ t: q.t, lateral: q.lateral, radius: r });
    }
}

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Reset for a race restart (personality is retained). */
  reset(): void {
    this.time = 0;
    this.smoothedLateral = 0;
    this.prevSteer = 0;
    this.steerIntegral = 0;
    this.driftHold = false;
    this.driftDir = 0;
    this.driftTimer = 0;
    this.driftCooldown = 0;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.reactionTimer = 0;
    this.lastItem = null;
    this.itemHeldFor = 0;
    this.itemCooldown = 0;
    this.clearInput();
  }

  /**
   * Input during the countdown: throttle from a personal point in time
   * before the start (start boost window).
   * @param secondsToGo Seconds until "GO"
   */
  /** Last computed input (read-only) – for the orchestrator (item usage). */
  get lastInput(): Readonly<KartInput> {
    return this.input;
  }

  /** Seconds before "GO" at which this driver starts throttling (start boost window). */
  get startGasAt(): number {
    return this.startPressTime;
  }

  getStartInput(secondsToGo: number): KartInput {
    this.clearInput();
    this.input.throttle = secondsToGo <= this.startPressTime ? 1 : 0;
    return this.input;
  }

  /** Computes the input for this frame and passes it to the kart. */
  update(dt: number, karts: IKart[], itemSystem: ItemSystem): void {
    this.time += dt;
    const s = this.kart.state;

    if (s.stunTimer > 0) {
      this.clearInput();
      this.driftHold = false;
      this.stuckTimer = 0;
      this.steerIntegral = 0;
      this.kart.setInput(this.input);
      return;
    }

    if (!this.player || !this.player.state.isPlayer) {
      this.player = karts.find((k) => k.state.isPlayer) ?? null;
    }

    this.clearInput();
    this.driftCooldown = Math.max(0, this.driftCooldown - dt);
    this.itemCooldown = Math.max(0, this.itemCooldown - dt);

    // --- Track geometry around the kart -----------------------------------
    const len = Math.max(1, this.track.length);
    const here = this.track.sample(s.trackT);
    const speed = Math.max(s.speed, 4);
    const speedNorm = THREE.MathUtils.clamp(speed / (PHYSICS.BASE_MAX_SPEED + PHYSICS.SPEED_STAT_BONUS), 0, 1);
    const lookTime = lerp(this.profile.lookaheadMin, this.profile.lookaheadMax, speedNorm);
    let lookDist = THREE.MathUtils.clamp(speed * lookTime, 7, 42);
    if (s.wrongWay) lookDist = 30;

    // Curvature ahead of the kart (rad/m, positive = right turn) from two nearby samples
    const near = this.track.sample(wrap01(s.trackT + 5 / len));
    const mid = this.track.sample(wrap01(s.trackT + 14 / len));
    const curvHere = signedAngleRight(here.tangent, near.tangent) / 5;
    const curvNear = signedAngleRight(near.tangent, mid.tangent) / 9;

    // Shorten lookahead in tight corners so the chord stays on the road:
    // sagitta s = L² / (8R)  →  L = sqrt(8 · R · s)
    const curvForLook = Math.max(Math.abs(curvHere), Math.abs(curvNear));
    if (curvForLook > 1e-4) {
      const maxChord = Math.sqrt((8 * LOOKAHEAD_SAGITTA * here.halfWidth) / curvForLook);
      lookDist = Math.max(7, Math.min(lookDist, maxChord));
    }

    const ahead = this.track.sample(wrap01(s.trackT + lookDist / len));
    const ahead2 = this.track.sample(wrap01(s.trackT + (lookDist + 8) / len));
    const far = this.track.sample(wrap01(s.trackT + (lookDist + 22) / len));
    const curvAhead = signedAngleRight(ahead.tangent, ahead2.tangent) / 8;
    const curvFar = signedAngleRight(ahead.tangent, far.tangent) / 22;

    // Current lateral offset relative to the centerline
    _rel.subVectors(s.position, here.position);
    const lateralNow = _rel.dot(here.right);

    // --- Target lateral: personal line + apex + avoidance --------------
    const halfWidth = ahead.halfWidth;
    let desiredLateral = (this.lateralBias + this.noise.sample(this.time * this.noiseSpeed) * this.profile.lineNoise) * halfWidth * 0.5;

    // Cut corners on the inside: inside = direction of the turn
    const apexAmount = THREE.MathUtils.clamp(Math.abs(curvAhead) / 0.05, 0, 1);
    desiredLateral += Math.sign(curvAhead) * apexAmount * halfWidth * 0.45;

    // Off-road: steer toward the center
    if (s.surface === 'offroad') desiredLateral *= 0.3;
    desiredLateral = THREE.MathUtils.clamp(desiredLateral, -(halfWidth - EDGE_MARGIN), halfWidth - EDGE_MARGIN);

    // Avoid hazards, obstacles and karts (shifts the line as needed)
    desiredLateral = this.avoidance(karts, itemSystem, lateralNow, desiredLateral, halfWidth);
    // Damping against jitter
    this.smoothedLateral += (desiredLateral - this.smoothedLateral) * Math.min(1, dt * 3);

    // --- Steering -----------------------------------------------------------
    _target.copy(ahead.position).addScaledVector(ahead.right, this.smoothedLateral);
    _dir.subVectors(_target, s.position).setY(0);
    if (_dir.lengthSq() < 1e-6) _dir.copy(s.forward);
    _dir.normalize();
    const angle = signedAngleRight(s.forward, _dir);
    const targetDist = Math.max(3, Math.hypot(_target.x - s.position.x, _target.z - s.position.z));
    // Pure pursuit: required path curvature κ = 2·sin(α)/L, yaw rate = v·κ,
    // full steering ≈ STEER_RATE (or DRIFT_STEER_RATE) rad/s.
    const steerRate = s.isDrifting ? PHYSICS.DRIFT_STEER_RATE : PHYSICS.STEER_RATE;
    const pursuit = (2 * Math.max(Math.abs(s.speed), 8) * Math.sin(angle)) / (targetDist * steerRate);
    // At low speed, additionally apply proportional steering on the angle (starting off, turning around)
    const lowSpeed = 1 - THREE.MathUtils.clamp(Math.abs(s.speed) / 10, 0, 1);
    // Integral term on lateral error (against steady-state offset, with anti-windup)
    const lateralError = this.smoothedLateral - lateralNow;
    this.steerIntegral = s.isDrifting
      ? 0
      : THREE.MathUtils.clamp(this.steerIntegral + lateralError * dt * STEER_INTEGRAL_GAIN, -STEER_INTEGRAL_LIMIT, STEER_INTEGRAL_LIMIT);
    let steer = THREE.MathUtils.clamp(
      pursuit * (0.85 + this.profile.steerGain * 0.08) + angle * lowSpeed * this.profile.steerGain + this.steerIntegral,
      -1,
      1,
    );

    // --- Throttle & corner braking ----------------------------------------------
    let throttle = this.profile.throttleMax * this.rubberBanding();
    const cornerCurv = Math.max(Math.abs(curvNear), Math.abs(curvFar) * 0.7);
    if (cornerCurv > 1e-4) {
      const cornerSpeed = Math.sqrt(this.profile.lateralAccel / cornerCurv);
      if (s.speed > cornerSpeed * 1.15 && !s.isDrifting) throttle = Math.min(throttle, 0.25);
      else if (s.speed > cornerSpeed * 1.0 && !s.isDrifting) throttle = Math.min(throttle, 0.6);
    }
    if (Math.abs(angle) > 1.2) throttle = Math.min(throttle, 0.5);
    if (s.surface === 'offroad') throttle = Math.max(throttle, 0.9);
    if (s.finished) throttle = 0.45;

    // --- Drift -------------------------------------------------------------
    steer = this.updateDrift(dt, s.speed, s.isDrifting, curvNear, curvAhead, steer, angle, lateralNow);

    // --- Stuck detection ---------------------------------------------------
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      throttle = -1;
      // Steer backward toward the road center (steering is mirrored while reversing)
      steer = Math.abs(lateralNow) > halfWidth * 0.5 ? Math.sign(lateralNow) : -Math.sign(angle || 1);
      this.driftHold = false;
      this.steerIntegral = 0;
    } else {
      if (throttle > 0.5 && Math.abs(s.speed) < 2.5 && s.isGrounded) this.stuckTimer += dt;
      else this.stuckTimer = 0;
      if (this.stuckTimer > STUCK_TIME) {
        this.stuckTimer = 0;
        this.reverseTimer = REVERSE_TIME;
      }
    }

    // Steering damping
    this.prevSteer += (steer - this.prevSteer) * Math.min(1, dt * 14);
    if (Math.abs(this.prevSteer) < 0.02) this.prevSteer = 0;

    this.input.throttle = throttle;
    this.input.steer = this.prevSteer;
    this.input.drift = this.driftHold;

    // --- Items -------------------------------------------------------------
    this.updateItems(dt, karts, curvAhead);

    this.kart.setInput(this.input);
  }

  // -------------------------------------------------------------------------
  // Subsystems
  // -------------------------------------------------------------------------

  private clearInput(): void {
    this.input.throttle = 0;
    this.input.steer = 0;
    this.input.drift = false;
    this.input.useItem = false;
    this.input.itemBackward = false;
    this.input.lookBack = false;
  }

  /**
   * Drift logic. Returns the possibly adjusted steering.
   * Initiate in longer corners, hold until the corner ends, then release
   * (mini-turbo). Drift direction = corner direction.
   */
  private updateDrift(
    dt: number,
    speed: number,
    isDrifting: boolean,
    curvNear: number,
    curvAhead: number,
    steer: number,
    angle: number,
    lateralNow: number,
  ): number {
    if (this.driftHold) {
      this.driftTimer += dt;
      const curveEnded = Math.sign(curvAhead) !== this.driftDir && Math.abs(curvNear) < DRIFT_CURVATURE * 0.4;
      const tooSlow = speed < PHYSICS.DRIFT_MIN_SPEED * 0.8;
      const timeUp = this.driftTimer > DRIFT_MAX_TIME;
      const wrongWay = Math.sign(curvNear) === -this.driftDir && Math.abs(curvNear) > DRIFT_CURVATURE * 0.6;
      const notStarted = this.driftTimer > 0.5 && !isDrifting;
      // Kart is turning in more sharply than the line requires → release drift (mini-turbo), regain the line
      const overRotated = this.driftTimer > 0.15 && angle * this.driftDir < -DRIFT_OVERROTATE_ANGLE;
      if (curveEnded || tooSlow || timeUp || wrongWay || notStarted || overRotated) {
        this.driftHold = false;
        this.driftCooldown = overRotated ? DRIFT_ABORT_COOLDOWN : DRIFT_COOLDOWN;
        return steer;
      }
      // Hold steering in the drift direction, but allow fine correction (wider/tighter)
      const minHold = 0.15;
      if (this.driftDir > 0) return Math.max(steer, minHold);
      return Math.min(steer, -minHold);
    }

    if (this.driftCooldown > 0 || isDrifting) return steer;
    const sustained = Math.abs(curvNear) > DRIFT_CURVATURE && Math.sign(curvNear) === Math.sign(curvAhead);
    // Only initiate if there is still room toward the inside of the corner (drift pulls inward)
    const roomInside = lateralNow * Math.sign(curvNear) < 1.0;
    if (sustained && roomInside && speed > PHYSICS.DRIFT_MIN_SPEED + 3 && this.random() < this.profile.driftProbability) {
      this.driftHold = true;
      this.driftDir = Math.sign(curvNear);
      this.driftTimer = 0;
      // Steer clearly into the corner direction on the hop, so the physics picks up the direction
      return this.driftDir * Math.max(Math.abs(steer), 0.6);
    }
    return steer;
  }

  /**
   * Avoidance: hazards, obstacles and karts ahead are considered in
   * track coordinates (lateral offset). If the desired line falls within
   * an object's blocked zone, it is shifted to the free side.
   * Works in absolute terms (not relative to kart position) and is therefore stable.
   * @returns corrected target lateral
   */
  private avoidance(karts: IKart[], itemSystem: ItemSystem, lateralNow: number, desired: number, halfWidth: number): number {
    const s = this.kart.state;
    _right.crossVectors(s.forward, _up).normalize();
    const limit = halfWidth - EDGE_MARGIN;
    let result = desired;

    const consider = (position: THREE.Vector3, radius: number, lookDist: number, sideDist: number): void => {
      _rel.subVectors(position, s.position);
      const aheadDist = _rel.dot(s.forward);
      if (aheadDist < -0.5 || aheadDist > lookDist) return;
      const objLateral = lateralNow + _rel.dot(_right);
      // Blocked zone grows with proximity
      const proximity = THREE.MathUtils.clamp(1.2 - aheadDist / lookDist, 0.4, 1);
      const reach = (sideDist + radius) * proximity;
      if (Math.abs(result - objLateral) >= reach) return;
      const left = objLateral - reach;
      const rightSide = objLateral + reach;
      // Avoid on the side the kart is already on – otherwise toward the road center
      const preferRight = lateralNow > objLateral || (lateralNow === objLateral && objLateral < 0);
      const primary = preferRight ? rightSide : left;
      const secondary = preferRight ? left : rightSide;
      result = Math.abs(primary) <= limit ? primary : THREE.MathUtils.clamp(secondary, -limit, limit);
    };

    for (const h of itemSystem.getHazards()) {
      if (h.ownerId === this.kart.id && !h.stationary) continue;
      // Shells flying away from us are not a hazard
      if (!h.stationary && h.velocity.dot(s.forward) > 5) continue;
      consider(h.position, h.radius, HAZARD_LOOK_DISTANCE, HAZARD_SIDE_DISTANCE);
    }
    // Static obstacles in track coordinates (also works in tight corners)
    const trackLen = Math.max(1, this.track.length);
    for (const ob of this.obstacleInfo) {
      let d = ob.t - s.trackT;
      if (d < -0.5) d += 1;
      else if (d > 0.5) d -= 1;
      const aheadDist = d * trackLen;
      if (aheadDist < -2 || aheadDist > HAZARD_LOOK_DISTANCE) continue;
      const proximity = THREE.MathUtils.clamp(1.2 - aheadDist / HAZARD_LOOK_DISTANCE, 0.4, 1);
      const reach = (HAZARD_SIDE_DISTANCE + ob.radius) * proximity;
      if (Math.abs(result - ob.lateral) >= reach) continue;
      const left = ob.lateral - reach;
      const rightSide = ob.lateral + reach;
      const preferRight = lateralNow > ob.lateral;
      const primary = preferRight ? rightSide : left;
      const secondary = preferRight ? left : rightSide;
      result = Math.abs(primary) <= limit ? primary : THREE.MathUtils.clamp(secondary, -limit, limit);
    }
    if (s.invincibleTimer <= 0) {
      for (const other of karts) {
        if (other === this.kart) continue;
        // Only slower/equally fast karts directly ahead (overtaking)
        if (other.state.speed > s.speed + 4) continue;
        consider(other.state.position, PHYSICS.KART_RADIUS, KART_LOOK_DISTANCE, KART_SIDE_DISTANCE);
      }
    }
    return result;
  }

  /**
   * Rubber-banding purely through throttle: far ahead of the player → more cautious,
   * far behind the player → full aggression.
   */
  private rubberBanding(): number {
    const player = this.player;
    if (!player || player === this.kart) return 1;
    const len = Math.max(1, this.track.length);
    const gap = (this.kart.state.totalProgress - player.state.totalProgress) * len;
    if (gap > RUBBER_DEADZONE) {
      const t = THREE.MathUtils.clamp((gap - RUBBER_DEADZONE) / RUBBER_RANGE, 0, 1);
      // 0.85..0.95 depending on difficulty, weighted by distance
      const floor = 1 - this.profile.rubberStrength;
      return lerp(1, floor, t);
    }
    if (gap < -RUBBER_DEADZONE) return 1;
    return lerp(1, 1 - this.profile.rubberStrength * 0.3, 1 - this.aggression);
  }

  /** Item usage with reaction delay and situational logic. */
  private updateItems(dt: number, karts: IKart[], curvAhead: number): void {
    const s = this.kart.state;
    const item = s.item;

    if (item !== this.lastItem) {
      this.lastItem = item;
      this.itemHeldFor = 0;
      this.reactionTimer = item ? lerp(this.profile.reactionMin, this.profile.reactionMax, this.random()) : 0;
    }
    if (!item || s.itemRolling || s.finished) return;
    this.itemHeldFor += dt;
    this.reactionTimer -= dt;
    if (this.reactionTimer > 0 || this.itemCooldown > 0) return;

    const aheadKart = this.nearestKart(karts, true);
    const behindKart = this.nearestKart(karts, false);
    const aheadDist = aheadKart ? this.distanceAlongTrack(aheadKart) : Infinity;
    const behindDist = behindKart ? this.distanceAlongTrack(behindKart) : Infinity;
    const holdExpired = this.itemHeldFor > this.itemHoldTime;
    const straight = Math.abs(curvAhead) < 0.012;

    let use = false;
    let backward = false;

    switch (item) {
      case 'greenShell': {
        if (aheadKart && aheadDist < 40 && this.isInLine(aheadKart, 2.5)) use = true;
        else if (behindKart && behindDist < 15 && this.isInLine(behindKart, 2.5)) {
          use = true;
          backward = true;
        } else if (holdExpired) use = true;
        break;
      }
      case 'redShell': {
        if (aheadKart && aheadDist < 40) use = true;
        else if (behindKart && behindDist < 20 && !aheadKart) {
          use = true;
          backward = true;
        } else if (holdExpired) {
          use = true;
          backward = !aheadKart;
        }
        break;
      }
      case 'banana': {
        if (behindKart && behindDist < 10) {
          use = true;
          backward = true;
        } else if (holdExpired) {
          use = true;
          backward = this.random() < 0.7;
        }
        break;
      }
      case 'mushroom':
      case 'tripleMushroom': {
        if (straight || s.surface === 'offroad' || holdExpired) {
          use = true;
          this.itemCooldown = 0.5;
        }
        break;
      }
      case 'star':
      case 'lightning':
        use = true;
        break;
      case 'bobomb': {
        if (aheadKart && aheadDist < 30) use = true;
        else if (behindKart && behindDist < 8) {
          use = true;
          backward = true;
        } else if (holdExpired) use = true;
        break;
      }
    }

    if (use) {
      this.input.useItem = true;
      this.input.itemBackward = backward;
      this.itemCooldown = Math.max(this.itemCooldown, 0.3);
    }
  }

  /** Nearest kart ahead (ahead=true) or behind our own, by track progress. */
  private nearestKart(karts: IKart[], ahead: boolean): IKart | null {
    const own = this.kart.state.totalProgress;
    let best: IKart | null = null;
    let bestDelta = Infinity;
    for (const k of karts) {
      if (k === this.kart || k.state.finished) continue;
      const delta = ahead ? k.state.totalProgress - own : own - k.state.totalProgress;
      if (delta > 0 && delta < bestDelta) {
        bestDelta = delta;
        best = k;
      }
    }
    return best;
  }

  private distanceAlongTrack(other: IKart): number {
    return Math.abs(other.state.totalProgress - this.kart.state.totalProgress) * Math.max(1, this.track.length);
  }

  /** Is the other kart roughly in our direction of travel (lateral distance < tolerance)? */
  private isInLine(other: IKart, tolerance: number): boolean {
    const s = this.kart.state;
    _right.crossVectors(s.forward, _up).normalize();
    _rel.subVectors(other.state.position, s.position);
    return Math.abs(_rel.dot(_right)) < tolerance;
  }
}
