/**
 * AIDriver – KI-Fahrer für ein Kart. Berechnet ausschließlich `KartInput`
 * (kein Cheat-Speed): Fahrlinie mit Lookahead, Kurven anschneiden, Driften,
 * Ausweichen vor Gefahren/Karts, Item-Einsatz, Rubber-Banding und
 * Stuck-Erkennung. Persönlichkeit deterministisch über Seed.
 */
import * as THREE from 'three';
import type { IKart, KartInput, Track } from '../core/types';
import { EMPTY_INPUT } from '../core/types';
import { PHYSICS, RACE } from '../core/constants';
import type { ItemSystem } from '../items/ItemSystem';
import { mulberry32, SmoothNoise } from './random';

export type AIDifficulty = 'easy' | 'medium' | 'hard';

/** Schwierigkeits-Parameter */
interface DifficultyProfile {
  /** Maximales Gas (0..1) */
  throttleMax: number;
  /** P-Verstärkung der Lenkung */
  steerGain: number;
  /** Lookahead-Zeit (s) bei niedriger / hoher Geschwindigkeit */
  lookaheadMin: number;
  lookaheadMax: number;
  /** Wahrscheinlichkeit, in einer geeigneten Kurve zu driften */
  driftProbability: number;
  /** Reaktionsverzögerung für Items (s) min/max */
  reactionMin: number;
  reactionMax: number;
  /** Stärke des Rubber-Bandings (Gas-Reduktion, wenn weit vor dem Spieler) */
  rubberStrength: number;
  /** Amplitude des Linien-Rauschens (Anteil der halben Breite) */
  lineNoise: number;
  /** Erlaubte Querbeschleunigung (m/s²) – bestimmt Kurvenbremsen */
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
/** Krümmung (rad/m), ab der ein Drift eingeleitet wird (≈ Kurvenradius 40 m) */
const DRIFT_CURVATURE = 0.025;
/** Drift abbrechen, wenn das Kart deutlich stärker eindreht als die Linie verlangt (rad) */
const DRIFT_OVERROTATE_ANGLE = 0.4;
/** Maximale Sehnenhöhe des Lookahead-Punkts (Anteil der halben Breite) – hält die Linie in engen Kurven auf der Straße */
const LOOKAHEAD_SAGITTA = 0.5;
/** Maximale Driftdauer (danach Mini-Turbo auslösen) */
const DRIFT_MAX_TIME = PHYSICS.DRIFT_TIER_TIME[2] + 0.3;
const DRIFT_COOLDOWN = 0.45;
/** Längere Pause nach einem abgebrochenen (überdrehten) Drift */
const DRIFT_ABORT_COOLDOWN = 1.3;
/** Sichtweite für Gefahren / Hindernisse */
const HAZARD_LOOK_DISTANCE = 25;
const HAZARD_SIDE_DISTANCE = 3.2;
const KART_LOOK_DISTANCE = 12;
const KART_SIDE_DISTANCE = 1.7;
const STUCK_TIME = 1.5;
const REVERSE_TIME = 1.0;
/** Abstand (m) zum Spieler, ab dem Rubber-Banding greift */
const RUBBER_DEADZONE = 40;
const RUBBER_RANGE = 140;
/** Straßenrand-Sicherheitsabstand für die Ziellinie */
const EDGE_MARGIN = 2.2;
/** Integralanteil der Lenkung auf den seitlichen Fehler (gegen stationären Versatz) */
const STEER_INTEGRAL_GAIN = 0.03;
const STEER_INTEGRAL_LIMIT = 0.2;

// Wiederverwendete Vektoren
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _rel = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Vorzeichenbehafteter Winkel um Y von `from` nach `to` (positiv = Rechtsdrehung). */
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

  // Persönlichkeit (seed-abhängig, konstant)
  private readonly lateralBias: number;
  private readonly noiseSpeed: number;
  private readonly aggression: number;
  private readonly startPressTime: number;
  private readonly itemHoldTime: number;

  // Laufzeit-Zustand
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
  /** Hindernisse in Streckenkoordinaten (nur straßennahe), einmal beim Bau berechnet */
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

    // Startboost: hart trifft das Fenster fast immer, leicht drückt oft zu früh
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
  
    // Straßennahe Hindernisse in Streckenkoordinaten cachen (robustes Ausweichen auch in Kurven)
    for (const ob of track.obstacles) {
      const q = track.closestPoint(ob.position);
      const r = ob.kind === 'sphere' ? (ob.radius ?? 1) : ob.halfSize ? Math.hypot(ob.halfSize.x, ob.halfSize.z) : 1;
      if (Math.abs(q.lateral) - r > q.sample.halfWidth + 2) continue;
      this.obstacleInfo.push({ t: q.t, lateral: q.lateral, radius: r });
    }
}

  // -------------------------------------------------------------------------
  // Öffentliche API
  // -------------------------------------------------------------------------

  /** Zurücksetzen für einen Rennneustart (Persönlichkeit bleibt). */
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
   * Eingabe während des Countdowns: Gas ab einem persönlichen Zeitpunkt
   * vor dem Start (Startboost-Fenster).
   * @param secondsToGo Sekunden bis "GO"
   */
  /** Zuletzt berechneter Input (nur lesen) – für den Orchestrator (Item-Einsatz). */
  get lastInput(): Readonly<KartInput> {
    return this.input;
  }

  /** Sekunden vor "GO", ab denen dieser Fahrer Gas gibt (Startboost-Fenster). */
  get startGasAt(): number {
    return this.startPressTime;
  }

  getStartInput(secondsToGo: number): KartInput {
    this.clearInput();
    this.input.throttle = secondsToGo <= this.startPressTime ? 1 : 0;
    return this.input;
  }

  /** Berechnet den Input für diesen Frame und übergibt ihn dem Kart. */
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

    // --- Streckengeometrie um das Kart -----------------------------------
    const len = Math.max(1, this.track.length);
    const here = this.track.sample(s.trackT);
    const speed = Math.max(s.speed, 4);
    const speedNorm = THREE.MathUtils.clamp(speed / (PHYSICS.BASE_MAX_SPEED + PHYSICS.SPEED_STAT_BONUS), 0, 1);
    const lookTime = lerp(this.profile.lookaheadMin, this.profile.lookaheadMax, speedNorm);
    let lookDist = THREE.MathUtils.clamp(speed * lookTime, 7, 42);
    if (s.wrongWay) lookDist = 30;

    // Krümmung vor dem Kart (rad/m, positiv = Rechtskurve) aus zwei nahen Samples
    const near = this.track.sample(wrap01(s.trackT + 5 / len));
    const mid = this.track.sample(wrap01(s.trackT + 14 / len));
    const curvHere = signedAngleRight(here.tangent, near.tangent) / 5;
    const curvNear = signedAngleRight(near.tangent, mid.tangent) / 9;

    // Lookahead in engen Kurven verkürzen, damit die Sehne auf der Straße bleibt:
    // Sehnenhöhe s = L² / (8R)  →  L = sqrt(8 · R · s)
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

    // Aktueller seitlicher Versatz relativ zur Mittellinie
    _rel.subVectors(s.position, here.position);
    const lateralNow = _rel.dot(here.right);

    // --- Ziel-Lateral: persönliche Linie + Apex + Ausweichen --------------
    const halfWidth = ahead.halfWidth;
    let desiredLateral = (this.lateralBias + this.noise.sample(this.time * this.noiseSpeed) * this.profile.lineNoise) * halfWidth * 0.5;

    // Kurven innen anschneiden: Innenseite = Richtung der Drehung
    const apexAmount = THREE.MathUtils.clamp(Math.abs(curvAhead) / 0.05, 0, 1);
    desiredLateral += Math.sign(curvAhead) * apexAmount * halfWidth * 0.45;

    // Off-Road: zur Mitte
    if (s.surface === 'offroad') desiredLateral *= 0.3;
    desiredLateral = THREE.MathUtils.clamp(desiredLateral, -(halfWidth - EDGE_MARGIN), halfWidth - EDGE_MARGIN);

    // Ausweichen vor Gefahren, Hindernissen und Karts (verschiebt die Linie bei Bedarf)
    desiredLateral = this.avoidance(karts, itemSystem, lateralNow, desiredLateral, halfWidth);
    // Dämpfung gegen Zittern
    this.smoothedLateral += (desiredLateral - this.smoothedLateral) * Math.min(1, dt * 3);

    // --- Lenkung -----------------------------------------------------------
    _target.copy(ahead.position).addScaledVector(ahead.right, this.smoothedLateral);
    _dir.subVectors(_target, s.position).setY(0);
    if (_dir.lengthSq() < 1e-6) _dir.copy(s.forward);
    _dir.normalize();
    const angle = signedAngleRight(s.forward, _dir);
    const targetDist = Math.max(3, Math.hypot(_target.x - s.position.x, _target.z - s.position.z));
    // Pure Pursuit: benötigte Bahnkrümmung κ = 2·sin(α)/L, Gierrate = v·κ,
    // volle Lenkung ≈ STEER_RATE (bzw. DRIFT_STEER_RATE) rad/s.
    const steerRate = s.isDrifting ? PHYSICS.DRIFT_STEER_RATE : PHYSICS.STEER_RATE;
    const pursuit = (2 * Math.max(Math.abs(s.speed), 8) * Math.sin(angle)) / (targetDist * steerRate);
    // Bei niedriger Geschwindigkeit zusätzlich proportional auf den Winkel (Anfahren, Wenden)
    const lowSpeed = 1 - THREE.MathUtils.clamp(Math.abs(s.speed) / 10, 0, 1);
    // Integralanteil auf den seitlichen Fehler (gegen stationären Versatz, mit Anti-Windup)
    const lateralError = this.smoothedLateral - lateralNow;
    this.steerIntegral = s.isDrifting
      ? 0
      : THREE.MathUtils.clamp(this.steerIntegral + lateralError * dt * STEER_INTEGRAL_GAIN, -STEER_INTEGRAL_LIMIT, STEER_INTEGRAL_LIMIT);
    let steer = THREE.MathUtils.clamp(
      pursuit * (0.85 + this.profile.steerGain * 0.08) + angle * lowSpeed * this.profile.steerGain + this.steerIntegral,
      -1,
      1,
    );

    // --- Gas & Kurvenbremsen ----------------------------------------------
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

    // --- Stuck-Erkennung ---------------------------------------------------
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      throttle = -1;
      // Rückwärts Richtung Straßenmitte lenken (beim Rückwärtsfahren ist die Lenkung gespiegelt)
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

    // Lenkdämpfung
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
  // Teilsysteme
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
   * Drift-Logik. Liefert die ggf. angepasste Lenkung.
   * Einleiten in längeren Kurven, halten bis die Kurve endet, dann loslassen
   * (Mini-Turbo). Drift-Richtung = Kurvenrichtung.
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
      // Kart dreht stärker ein, als die Linie verlangt → Drift lösen (Mini-Turbo), Linie zurückgewinnen
      const overRotated = this.driftTimer > 0.15 && angle * this.driftDir < -DRIFT_OVERROTATE_ANGLE;
      if (curveEnded || tooSlow || timeUp || wrongWay || notStarted || overRotated) {
        this.driftHold = false;
        this.driftCooldown = overRotated ? DRIFT_ABORT_COOLDOWN : DRIFT_COOLDOWN;
        return steer;
      }
      // Lenkung in Drift-Richtung halten, aber Feinkorrektur (weiter/enger) zulassen
      const minHold = 0.15;
      if (this.driftDir > 0) return Math.max(steer, minHold);
      return Math.min(steer, -minHold);
    }

    if (this.driftCooldown > 0 || isDrifting) return steer;
    const sustained = Math.abs(curvNear) > DRIFT_CURVATURE && Math.sign(curvNear) === Math.sign(curvAhead);
    // Nur einleiten, wenn zur Kurveninnenseite noch Platz ist (Drift zieht nach innen)
    const roomInside = lateralNow * Math.sign(curvNear) < 1.0;
    if (sustained && roomInside && speed > PHYSICS.DRIFT_MIN_SPEED + 3 && this.random() < this.profile.driftProbability) {
      this.driftHold = true;
      this.driftDir = Math.sign(curvNear);
      this.driftTimer = 0;
      // Beim Hop klar in die Kurvenrichtung lenken, damit die Physik die Richtung übernimmt
      return this.driftDir * Math.max(Math.abs(steer), 0.6);
    }
    return steer;
  }

  /**
   * Ausweichen: Gefahren, Hindernisse und Karts voraus werden in
   * Streckenkoordinaten (seitlicher Versatz) betrachtet. Liegt die gewünschte
   * Linie im Sperrbereich eines Objekts, wird sie auf die freie Seite verschoben.
   * Arbeitet absolut (nicht relativ zur Kart-Position) und ist damit stabil.
   * @returns korrigierte Ziel-Lateral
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
      // Sperrbereich wächst mit der Nähe
      const proximity = THREE.MathUtils.clamp(1.2 - aheadDist / lookDist, 0.4, 1);
      const reach = (sideDist + radius) * proximity;
      if (Math.abs(result - objLateral) >= reach) return;
      const left = objLateral - reach;
      const rightSide = objLateral + reach;
      // Auf der Seite ausweichen, auf der das Kart bereits ist – sonst Richtung Straßenmitte
      const preferRight = lateralNow > objLateral || (lateralNow === objLateral && objLateral < 0);
      const primary = preferRight ? rightSide : left;
      const secondary = preferRight ? left : rightSide;
      result = Math.abs(primary) <= limit ? primary : THREE.MathUtils.clamp(secondary, -limit, limit);
    };

    for (const h of itemSystem.getHazards()) {
      if (h.ownerId === this.kart.id && !h.stationary) continue;
      // Panzer, die von uns wegfliegen, sind keine Gefahr
      if (!h.stationary && h.velocity.dot(s.forward) > 5) continue;
      consider(h.position, h.radius, HAZARD_LOOK_DISTANCE, HAZARD_SIDE_DISTANCE);
    }
    // Statische Hindernisse in Streckenkoordinaten (funktioniert auch in engen Kurven)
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
        // Nur langsamere/gleich schnelle Karts direkt voraus (Überholen)
        if (other.state.speed > s.speed + 4) continue;
        consider(other.state.position, PHYSICS.KART_RADIUS, KART_LOOK_DISTANCE, KART_SIDE_DISTANCE);
      }
    }
    return result;
  }

  /**
   * Rubber-Banding rein über Gas: weit vor dem Spieler → vorsichtiger,
   * weit hinter dem Spieler → volle Aggressivität.
   */
  private rubberBanding(): number {
    const player = this.player;
    if (!player || player === this.kart) return 1;
    const len = Math.max(1, this.track.length);
    const gap = (this.kart.state.totalProgress - player.state.totalProgress) * len;
    if (gap > RUBBER_DEADZONE) {
      const t = THREE.MathUtils.clamp((gap - RUBBER_DEADZONE) / RUBBER_RANGE, 0, 1);
      // 0.85..0.95 je nach Schwierigkeit, gewichtet mit Abstand
      const floor = 1 - this.profile.rubberStrength;
      return lerp(1, floor, t);
    }
    if (gap < -RUBBER_DEADZONE) return 1;
    return lerp(1, 1 - this.profile.rubberStrength * 0.3, 1 - this.aggression);
  }

  /** Item-Einsatz mit Reaktionsverzögerung und situativer Logik. */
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

  /** Nächstes Kart vor (ahead=true) bzw. hinter dem eigenen nach Streckenfortschritt. */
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

  /** Liegt das andere Kart ungefähr in unserer Fahrtrichtung (seitlicher Abstand < tolerance)? */
  private isInLine(other: IKart, tolerance: number): boolean {
    const s = this.kart.state;
    _right.crossVectors(s.forward, _up).normalize();
    _rel.subVectors(other.state.position, s.position);
    return Math.abs(_rel.dot(_right)) < tolerance;
  }
}
