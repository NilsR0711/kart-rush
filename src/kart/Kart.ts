/**
 * Kart – Arcade-Fahrphysik im Stil von Mario Kart 8.
 *
 * Zentrale Ideen:
 * - Der Motor arbeitet auf einem Skalar `state.speed` (Fahrtrichtung, vorzeichenbehaftet).
 * - Die Weltgeschwindigkeit `state.velocity` (x/z) wird jeden Substep weich zur
 *   Fahrtrichtung × speed gedreht ("Grip"). Im Drift ist der Grip geringer → Seitenrutschen.
 * - Vertikal: Das Kart folgt der Bodenhöhe; bei Kanten/Kuppen wird es luftgetragen (Gravitation).
 * - Alles läuft in festen Substeps (≤ 1/120 s), Frame-dt wird auf 1/30 s geclampt.
 * - Konvention: rotationY = 0 → Vorwärts ist -Z (Three.js-Standard), forward = (-sin yaw, 0, -cos yaw).
 */
import * as THREE from 'three';
import { PHYSICS } from '../core/constants';
import { events } from '../core/events';
import type {
  CharacterDef, HitKind, IKart, ItemType, KartInput, KartState, KartVisualState,
  ObstacleCollider, StartSlot, SurfaceType, Track, TrackQuery,
} from '../core/types';
import { EMPTY_INPUT } from '../core/types';
import {
  KART_TUNING as T, clamp, clamp01, damp, deriveStats, easeOutCubic, easeOutQuad,
  finite, fract01, lerp, sign, smoothstep, wrapAngle,
} from './KartPhysics';
import type { DerivedStats } from './KartPhysics';

type BoostSource = 'drift' | 'mushroom' | 'pad' | 'star' | 'start';

// Scratch-Vektoren (modulweit, allokationsfrei im Frame)
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _identityNormal = new THREE.Vector3(0, 1, 0);

export class Kart implements IKart {
  readonly id: string;
  readonly state: KartState;
  readonly group = new THREE.Group();

  /**
   * Läuft die Rennzeit? Der Orchestrator kann sie während des Countdowns
   * anhalten (false) und bei GO starten (true).
   */
  timerRunning = true;

  private readonly stats: DerivedStats;
  private readonly input: KartInput = { ...EMPTY_INPUT };

  /** Fahrtrichtung als Winkel um Y (rad) */
  private yaw = 0;
  /** Vertikale Geschwindigkeit, während das Kart am Boden ist (aus der Bodenneigung) */
  private slopeVy = 0;
  /** Geglättete Bodennormale für die Ausrichtung */
  private readonly smoothNormal = new THREE.Vector3(0, 1, 0);

  // Drift / Hop
  private prevDriftHeld = false;
  private hopActive = false;
  private hopVel = 0;
  private hopHeight = 0;
  private hopSteer = 0;
  private driftTime = 0;

  // Treffer / Schutz
  private stunDuration = 1;
  private spawnProtectTimer = 0;
  private respawnTimer = 0;

  // Fortschritt
  private prevT = 0;
  private netCrossings = 0;
  private maxNetCrossings = 0;
  private lapStartTime = 0;
  private safeT = 0;
  private lastSafeT = -1;
  private wrongWayTimer = 0;

  // Oberfläche
  private onBoostPad = false;
  private wallEventCooldown = 0;

  // Visuals
  private prevSpeed = 0;
  private accelSmooth = 0;
  private landPitch = 0;
  private bumpLean = 0;
  private explodeLift = 0;

  constructor(id: string, character: CharacterDef, isPlayer: boolean) {
    this.id = id;
    this.state = Kart.createKartState(id, character, isPlayer);
    this.stats = deriveStats(character.stats);
    this.group.name = `kart-${id}`;
    this.syncGroup();
  }

  /** Erzeugt einen frischen, vollständigen KartState. */
  static createKartState(id: string, character: CharacterDef, isPlayer: boolean): KartState {
    const visual: KartVisualState = {
      lean: 0, pitch: 0, steerAngle: 0, wheelSpin: 0, hopHeight: 0,
      spinAngle: 0, flipAngle: 0, squash: 1, scale: 1,
    };
    return {
      id,
      isPlayer,
      character,
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      velocity: new THREE.Vector3(),
      speed: 0,
      steer: 0,
      forward: new THREE.Vector3(0, 0, -1),
      isGrounded: true,
      surface: 'road',
      isDrifting: false,
      driftDirection: 0,
      driftCharge: 0,
      driftTier: 0,
      boostTimer: 0,
      boostPower: 1,
      lap: 1,
      checkpointIndex: 0,
      trackT: 0,
      totalProgress: 0,
      racePosition: 1,
      wrongWay: false,
      item: null,
      itemCount: 0,
      itemRolling: false,
      stunTimer: 0,
      stunKind: null,
      invincibleTimer: 0,
      shrinkTimer: 0,
      finished: false,
      finishTime: 0,
      raceTime: 0,
      lapTimes: [],
      visual,
    };
  }

  // ===========================================================================
  // IKart – Steuerung & Effekte
  // ===========================================================================

  setInput(input: KartInput): void {
    this.input.throttle = clamp(finite(input.throttle, 0), -1, 1);
    this.input.steer = clamp(finite(input.steer, 0), -1, 1);
    this.input.drift = input.drift;
    this.input.useItem = input.useItem;
    this.input.itemBackward = input.itemBackward;
    this.input.lookBack = input.lookBack;
  }

  applyHit(kind: HitKind, sourceId: string | null = null): void {
    void sourceId;
    const s = this.state;
    if (s.stunTimer > 0 || s.invincibleTimer > 0 || this.spawnProtectTimer > 0) return;

    switch (kind) {
      case 'spin': this.stunDuration = PHYSICS.STUN_SPIN; break;
      case 'flip': this.stunDuration = PHYSICS.STUN_FLIP; break;
      case 'squash': this.stunDuration = PHYSICS.STUN_SQUASH; break;
      case 'explode': this.stunDuration = PHYSICS.STUN_EXPLODE; break;
    }
    s.stunTimer = this.stunDuration;
    s.stunKind = kind;
    this.endDrift(false);
    this.hopActive = false;
    s.boostTimer = 0;
    s.speed *= kind === 'squash' ? 0.3 : 0.35;
    if (kind === 'explode') this.explodeLift = PHYSICS.HOP_VELOCITY * 1.6;
    else if (kind === 'flip') this.explodeLift = PHYSICS.HOP_VELOCITY * 0.8;
    this.clearItem();
    events.emit('kart:hit', { kartId: this.id, kind, position: s.position.clone() });
  }

  applyBoost(power: number, duration: number, source: BoostSource): void {
    const s = this.state;
    if (!(power > 1) || !(duration > 0)) return;
    // Stärkerer Boost gewinnt, längerer Timer bleibt
    s.boostPower = Math.max(s.boostPower, power);
    s.boostTimer = Math.max(s.boostTimer, duration);
    // Sofortiger Schub (MK-typischer "Kick"), Rest kommt über die Beschleunigung
    if (s.stunTimer <= 0) {
      const boostedMax = this.stats.maxSpeed * power;
      s.speed = Math.max(s.speed, lerp(Math.max(0, s.speed), boostedMax, 0.6));
    }
    events.emit('kart:boost', { kartId: this.id, power, duration, source });
  }

  setInvincible(duration: number): void {
    const s = this.state;
    s.invincibleTimer = Math.max(s.invincibleTimer, duration);
    // Stern heilt Blitz und Stun
    s.shrinkTimer = 0;
    if (s.stunTimer > 0) {
      s.stunTimer = 0;
      s.stunKind = null;
    }
  }

  setShrunk(duration: number): void {
    const s = this.state;
    if (s.invincibleTimer > 0) return; // Stern schützt
    s.shrinkTimer = Math.max(s.shrinkTimer, duration);
  }

  startItemRoll(): void {
    const s = this.state;
    if (s.item !== null || s.itemRolling) return;
    s.itemRolling = true;
  }

  giveItem(item: ItemType, count = 1): void {
    const s = this.state;
    s.item = item;
    s.itemCount = Math.max(1, Math.floor(count));
    s.itemRolling = false;
  }

  clearItem(): void {
    const s = this.state;
    s.item = null;
    s.itemCount = 0;
    s.itemRolling = false;
  }

  /** Eine Item-Ladung verbrauchen (Triple-Pilz etc.); bei 0 wird das Item entfernt. */
  consumeItemCharge(): void {
    const s = this.state;
    if (s.item === null) return;
    s.itemCount -= 1;
    if (s.itemCount <= 0) this.clearItem();
  }

  /** Kann das Kart aktuell getroffen werden? (Kein Stern, kein Respawn-Schutz, kein laufender Stun) */
  get isVulnerable(): boolean {
    const s = this.state;
    return s.stunTimer <= 0 && s.invincibleTimer <= 0 && this.spawnProtectTimer <= 0;
  }

  /** Höchstgeschwindigkeit dieses Charakters auf Straße ohne Boost (m/s) */
  get baseMaxSpeed(): number {
    return this.stats.maxSpeed;
  }

  /** Masse für Stoßberechnungen */
  get mass(): number {
    return this.stats.mass;
  }

  reset(slot: StartSlot, lap = 1): void {
    const s = this.state;
    s.position.copy(slot.position);
    s.velocity.set(0, 0, 0);
    s.speed = 0;
    s.steer = 0;
    // Strecken-Konvention: forward = (sin rotY, 0, cos rotY); Kart-Konvention: forward = (-sin yaw, 0, -cos yaw)
    this.yaw = wrapAngle(slot.rotationY + Math.PI);
    this.updateForward();
    s.isGrounded = true;
    s.surface = 'road';
    this.smoothNormal.set(0, 1, 0);
    this.slopeVy = 0;

    this.endDrift(false);
    this.prevDriftHeld = false;
    this.hopActive = false;
    this.hopVel = 0;
    this.hopHeight = 0;
    this.hopSteer = 0;
    s.boostTimer = 0;
    s.boostPower = 1;

    s.lap = Math.max(1, Math.floor(lap));
    this.netCrossings = s.lap - 1;
    this.maxNetCrossings = this.netCrossings;
    s.checkpointIndex = 0;
    s.trackT = 0;
    this.prevT = 0;
    s.totalProgress = this.netCrossings;
    s.racePosition = 1;
    s.wrongWay = false;
    this.wrongWayTimer = 0;
    this.safeT = 0;
    this.lastSafeT = -1;

    this.clearItem();
    s.stunTimer = 0;
    s.stunKind = null;
    s.invincibleTimer = 0;
    s.shrinkTimer = 0;
    this.spawnProtectTimer = 0;
    this.respawnTimer = 0;

    s.finished = false;
    s.finishTime = 0;
    s.raceTime = 0;
    s.lapTimes.length = 0;
    this.lapStartTime = 0;

    this.onBoostPad = false;
    this.wallEventCooldown = 0;
    this.prevSpeed = 0;
    this.accelSmooth = 0;
    this.landPitch = 0;
    this.bumpLean = 0;
    this.explodeLift = 0;

    const v = s.visual;
    v.lean = 0; v.pitch = 0; v.steerAngle = 0; v.wheelSpin = 0; v.hopHeight = 0;
    v.spinAngle = 0; v.flipAngle = 0; v.squash = 1; v.scale = 1;

    this.input.throttle = 0;
    this.input.steer = 0;
    this.input.drift = false;
    this.syncGroup();
  }

  respawn(track: Track): void {
    const s = this.state;
    const sample = track.sample(this.safeT);
    s.position.copy(sample.position).addScaledVector(sample.normal, 0.3);
    s.velocity.set(0, 0, 0);
    s.speed = 0;
    s.steer = 0;
    this.yaw = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    this.updateForward();
    s.isGrounded = true;
    this.smoothNormal.copy(sample.normal);
    this.slopeVy = 0;

    this.endDrift(false);
    this.hopActive = false;
    this.hopHeight = 0;
    s.boostTimer = 0;
    s.boostPower = 1;
    s.stunTimer = 0;
    s.stunKind = null;
    this.respawnTimer = T.RESPAWN_LOCK;
    this.spawnProtectTimer = T.RESPAWN_PROTECT;
    this.explodeLift = 0;

    s.trackT = this.safeT;
    this.prevT = this.safeT;
    s.totalProgress = this.netCrossings + this.safeT;
    this.wrongWayTimer = 0;
    if (s.wrongWay) {
      s.wrongWay = false;
      events.emit('kart:wrongWay', { kartId: this.id, wrongWay: false });
    }
    if (s.surface !== 'road') {
      s.surface = 'road';
      events.emit('kart:surface', { kartId: this.id, surface: 'road' });
    }
    this.syncGroup();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
  }

  // ===========================================================================
  // Update
  // ===========================================================================

  update(dt: number, track: Track, others: IKart[]): void {
    if (!(dt > 0)) return;
    if (dt > T.MAX_DT) dt = T.MAX_DT;
    const s = this.state;
    if (this.timerRunning) s.raceTime += dt;

    const steps = Math.max(1, Math.ceil(dt / T.SUB_DT));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, track, others);

    this.updateVisuals(dt);
    this.syncGroup();
    this.prevDriftHeld = this.input.drift;
  }

  private step(h: number, track: Track, others: IKart[]): void {
    const s = this.state;
    this.tickTimers(h);

    const locked = s.stunTimer > 0 || this.respawnTimer > 0;
    const throttle = locked ? 0 : this.input.throttle;
    const steerIn = locked ? 0 : this.input.steer;
    const driftHeld = !locked && this.input.drift;
    s.steer = damp(s.steer, steerIn, 22, h);

    // --- Abgrund: unter VOID_Y sofort zurücksetzen --------------------------
    if (s.position.y < PHYSICS.VOID_Y) {
      this.respawn(track);
      return;
    }

    // --- Oberfläche & Vertikale --------------------------------------------
    const surf = track.surfaceAt(s.position);
    const surfType: SurfaceType = surf.type;
    const groundH = surfType === 'void' ? Number.NEGATIVE_INFINITY : finite(surf.height, s.position.y);
    this.updateVertical(h, groundH, surf.normal);

    if (s.isGrounded && surfType !== s.surface) {
      s.surface = surfType;
      events.emit('kart:surface', { kartId: this.id, surface: surfType });
    }

    // Boost-Pad: einmal pro Überfahren
    if (s.isGrounded && surfType === 'boost') {
      if (!this.onBoostPad) {
        this.onBoostPad = true;
        this.applyBoost(PHYSICS.PAD_BOOST_POWER, PHYSICS.PAD_BOOST_DURATION, 'pad');
      }
    } else {
      this.onBoostPad = false;
    }

    // --- Drift / Hop --------------------------------------------------------
    this.updateDrift(h, driftHeld, steerIn, locked);

    // --- Lenkung → Yaw ------------------------------------------------------
    const maxBase = this.stats.maxSpeed;
    const absSpeed = Math.abs(s.speed);
    const speedRatio = absSpeed / maxBase;
    let yawRate: number;
    if (s.isDrifting) {
      // Lenken im Drift ändert nur die Enge: zur Driftrichtung = eng, dagegen = weit
      const tight = T.DRIFT_BASE + T.DRIFT_RANGE * s.steer * s.driftDirection;
      yawRate = s.driftDirection * this.stats.driftSteerRate * tight * smoothstep(0, 0.3, speedRatio);
    } else {
      let f = PHYSICS.STEER_LOW_SPEED_FACTOR + (1 - PHYSICS.STEER_LOW_SPEED_FACTOR) * smoothstep(0, 0.3, speedRatio);
      f *= 1 - 0.3 * clamp01((speedRatio - 0.55) / 0.6); // bei Vollgas etwas ruhiger
      yawRate = s.steer * this.stats.steerRate * f * (s.speed < -0.5 ? -1 : 1);
      if (absSpeed < 0.3) yawRate = 0;
    }
    if (!s.isGrounded) yawRate *= T.AIR_STEER_FACTOR;
    if (s.stunTimer > 0) yawRate = 0;
    this.yaw = wrapAngle(this.yaw - yawRate * h);
    this.updateForward();

    // --- Längsdynamik -------------------------------------------------------
    const isStar = s.invincibleTimer > 0;
    const boosted = s.boostTimer > 0 || s.boostPower > 1.02;
    const offroad = s.isGrounded && surfType === 'offroad' && !boosted && !isStar;
    let maxSpeed = maxBase * s.boostPower;
    if (isStar) maxSpeed *= PHYSICS.STAR_SPEED_FACTOR;
    if (s.shrinkTimer > 0) maxSpeed *= PHYSICS.SHRINK_SPEED_FACTOR;
    if (offroad) maxSpeed *= this.stats.offroadFactor;

    const friction = offroad ? PHYSICS.OFFROAD_FRICTION : PHYSICS.ROAD_FRICTION;
    let speed = s.speed;
    if (s.stunTimer > 0) {
      speed = damp(speed, 0, 5, h);
    } else if (s.isGrounded) {
      if (throttle > 0.05) {
        if (speed < maxSpeed) {
          // Beschleunigungskurve: unten kräftig, oben weicher
          const curve = lerp(1.25, 0.55, clamp01(speed / maxSpeed));
          const boostAccel = boosted ? 2.2 : 1;
          speed = Math.min(maxSpeed, speed + this.stats.accel * throttle * curve * boostAccel * h);
        } else {
          // Über Max (Boost-Auslauf, Off-Road): sanft abbauen
          speed = damp(speed, maxSpeed, offroad ? 4 : 2.2, h);
        }
      } else if (throttle < -0.05) {
        if (speed > 0.3) {
          speed = Math.max(0, speed - PHYSICS.BRAKE_DECEL * -throttle * h);
        } else {
          speed = Math.max(-PHYSICS.REVERSE_MAX_SPEED, speed - this.stats.accel * 0.6 * -throttle * h);
        }
      } else {
        const decel = friction + T.DRAG * Math.abs(speed);
        speed -= sign(speed) * Math.min(Math.abs(speed), decel * h);
      }
    } else {
      // In der Luft nur leichter Luftwiderstand
      speed -= sign(speed) * Math.min(Math.abs(speed), 0.4 * h);
    }
    s.speed = finite(speed, 0);

    // --- Grip: Geschwindigkeit zur Fahrtrichtung drehen ---------------------
    let grip: number;
    if (!s.isGrounded) grip = T.GRIP_AIR;
    else if (s.stunTimer > 0) grip = T.GRIP_STUN;
    else if (s.isDrifting) grip = this.stats.driftGrip;
    else if (offroad) grip = T.GRIP_OFFROAD;
    else grip = this.stats.grip;
    const k = 1 - Math.exp(-grip * h);
    const tx = s.forward.x * s.speed;
    const tz = s.forward.z * s.speed;
    s.velocity.x += (tx - s.velocity.x) * k;
    s.velocity.z += (tz - s.velocity.z) * k;

    // --- Integration --------------------------------------------------------
    s.position.x += s.velocity.x * h;
    s.position.z += s.velocity.z * h;

    // --- Kollisionen --------------------------------------------------------
    const q = track.closestPoint(s.position);
    this.resolveWalls(q, surfType, h);
    this.resolveObstacles(track.obstacles);
    this.resolveKarts(others, h);

    // --- Fortschritt --------------------------------------------------------
    this.updateProgress(q, track, h);

    // NaN-Schutz (letzte Verteidigungslinie)
    if (!Number.isFinite(s.position.x) || !Number.isFinite(s.position.y) || !Number.isFinite(s.position.z)) {
      this.respawn(track);
    }
  }

  private tickTimers(h: number): void {
    const s = this.state;
    if (s.stunTimer > 0) {
      s.stunTimer -= h;
      if (s.stunTimer <= 0) { s.stunTimer = 0; s.stunKind = null; }
    }
    if (s.invincibleTimer > 0) s.invincibleTimer = Math.max(0, s.invincibleTimer - h);
    if (s.shrinkTimer > 0) s.shrinkTimer = Math.max(0, s.shrinkTimer - h);
    if (this.spawnProtectTimer > 0) this.spawnProtectTimer = Math.max(0, this.spawnProtectTimer - h);
    if (this.respawnTimer > 0) this.respawnTimer = Math.max(0, this.respawnTimer - h);
    if (this.wallEventCooldown > 0) this.wallEventCooldown = Math.max(0, this.wallEventCooldown - h);
    if (s.boostTimer > 0) {
      s.boostTimer = Math.max(0, s.boostTimer - h);
    } else if (s.boostPower > 1) {
      // Sanftes Auslaufen des Boosts
      s.boostPower = damp(s.boostPower, 1, 4, h);
      if (s.boostPower < 1.005) s.boostPower = 1;
    }
  }

  private updateForward(): void {
    this.state.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  // ---------------------------------------------------------------------------
  // Vertikal / Boden
  // ---------------------------------------------------------------------------

  private updateVertical(h: number, groundH: number, normal: THREE.Vector3): void {
    const s = this.state;
    const p = s.position;
    if (s.isGrounded) {
      const hSpeed = Math.hypot(s.velocity.x, s.velocity.z);
      const stepDown = Math.max(0.35, hSpeed * h * 1.2);
      if (!Number.isFinite(groundH) || p.y > groundH + stepDown) {
        // Kante / Kuppe: abheben mit der bisherigen Steigungs-Geschwindigkeit
        s.isGrounded = false;
        s.velocity.y = clamp(this.slopeVy, -2, 14);
        this.slopeVy = 0;
        p.y += s.velocity.y * h;
      } else {
        const targetVy = (groundH - p.y) / h;
        this.slopeVy = clamp(targetVy, -40, 40);
        p.y = groundH;
        s.velocity.y = this.slopeVy;
      }
    } else {
      s.velocity.y -= PHYSICS.GRAVITY * h;
      p.y += s.velocity.y * h;
      if (Number.isFinite(groundH) && p.y <= groundH) {
        const impact = Math.max(0, -s.velocity.y);
        p.y = groundH;
        s.velocity.y = 0;
        this.slopeVy = 0;
        s.isGrounded = true;
        this.landPitch += clamp(impact * 0.012, 0, 0.18);
        if (impact > T.LAND_EVENT_MIN_IMPACT) {
          events.emit('kart:land', { kartId: this.id, impact });
        }
        // Drift-Landung: Drift-Charge läuft weiter, Hop ist beendet
      }
    }
    // Normale glätten
    const target = s.isGrounded && normal && normal.lengthSq() > 0.5 ? normal : _identityNormal;
    const kn = 1 - Math.exp(-(s.isGrounded ? 12 : 4) * h);
    this.smoothNormal.lerp(target, kn);
    if (this.smoothNormal.lengthSq() < 1e-6) this.smoothNormal.set(0, 1, 0);
    this.smoothNormal.normalize();
  }

  // ---------------------------------------------------------------------------
  // Drift
  // ---------------------------------------------------------------------------

  private updateDrift(h: number, driftHeld: boolean, steerIn: number, locked: boolean): void {
    const s = this.state;
    const driftPressed = driftHeld && !this.prevDriftHeld && !this.hopActive;

    // Hop starten (rein visuell, das Kart bleibt physikalisch am Boden)
    if (driftPressed && s.isGrounded && !s.isDrifting && s.speed >= PHYSICS.DRIFT_MIN_SPEED * 0.6) {
      this.hopActive = true;
      this.hopVel = PHYSICS.HOP_VELOCITY;
      this.hopSteer = Math.abs(steerIn) > 0.25 ? sign(steerIn) : 0;
      // Verhindert Doppel-Hop im selben Frame über mehrere Substeps
      this.prevDriftHeld = true;
    }

    if (this.hopActive) {
      if (Math.abs(steerIn) > 0.25) this.hopSteer = sign(steerIn);
      this.hopVel -= PHYSICS.GRAVITY * h;
      this.hopHeight += this.hopVel * h;
      if (this.hopHeight <= 0) {
        this.hopHeight = 0;
        this.hopVel = 0;
        this.hopActive = false;
        // Landung: bei gehaltener Drifttaste + Lenkrichtung → Drift
        if (driftHeld && this.hopSteer !== 0 && s.speed >= PHYSICS.DRIFT_MIN_SPEED && !locked) {
          this.startDrift(this.hopSteer);
        }
      }
    }

    if (s.isDrifting) {
      if (!driftHeld) {
        this.endDrift(true);
      } else if (locked || s.speed < PHYSICS.DRIFT_MIN_SPEED * 0.6) {
        this.endDrift(false);
      } else if (s.isGrounded) {
        this.driftTime += h * this.stats.driftChargeRate;
        const tiers = PHYSICS.DRIFT_TIER_TIME;
        let tier = 0;
        for (let i = 0; i < tiers.length; i++) if (this.driftTime >= tiers[i]) tier = i + 1;
        if (tier !== s.driftTier) {
          s.driftTier = tier;
          events.emit('kart:driftTier', { kartId: this.id, tier });
        }
        // Ladezustand innerhalb der aktuellen Stufe
        const from = tier === 0 ? 0 : tiers[tier - 1];
        const to = tier < tiers.length ? tiers[tier] : tiers[tiers.length - 1] + 1;
        s.driftCharge = tier >= tiers.length ? 1 : clamp01((this.driftTime - from) / (to - from));
      }
    }
  }

  private startDrift(direction: number): void {
    const s = this.state;
    s.isDrifting = true;
    s.driftDirection = direction;
    s.driftTier = 0;
    s.driftCharge = 0;
    this.driftTime = 0;
    events.emit('kart:driftStart', { kartId: this.id, direction });
  }

  /** Drift beenden. `release` = freiwilliges Loslassen → Mini-Turbo entsprechend der Stufe. */
  private endDrift(release: boolean): void {
    const s = this.state;
    if (!s.isDrifting) return;
    const tier = s.driftTier;
    s.isDrifting = false;
    s.driftDirection = 0;
    s.driftTier = 0;
    s.driftCharge = 0;
    this.driftTime = 0;
    if (release && tier > 0) {
      const idx = Math.min(tier, PHYSICS.DRIFT_BOOST_POWER.length) - 1;
      this.applyBoost(PHYSICS.DRIFT_BOOST_POWER[idx], PHYSICS.DRIFT_BOOST_DURATION[idx], 'drift');
    }
  }

  // ---------------------------------------------------------------------------
  // Kollisionen
  // ---------------------------------------------------------------------------

  /** Unsichtbare Bande an der Streckenkante (plus Wand-Oberflächen). */
  private resolveWalls(q: TrackQuery, surfType: SurfaceType, h: number): void {
    void h;
    const s = this.state;
    const smp = q.sample;
    const hw = finite(smp.halfWidth, 6);
    const lateral = finite(q.lateral, 0);
    let limit = hw + T.WALL_MARGIN;
    if (surfType === 'wall' && Math.abs(lateral) > hw) limit = Math.min(limit, Math.max(hw, Math.abs(lateral) - 0.6));
    if (Math.abs(lateral) <= limit) return;

    const side = sign(lateral);
    // Rechts-Vektor horizontal normalisieren
    _right.set(smp.right.x, 0, smp.right.z);
    if (_right.lengthSq() < 1e-6) return;
    _right.normalize();
    // Normale zeigt zur Streckenmitte
    _n.copy(_right).multiplyScalar(-side);

    // Position auf die Bande setzen
    s.position.x = smp.position.x + _right.x * side * limit;
    s.position.z = smp.position.z + _right.z * side * limit;

    const vn = s.velocity.x * _n.x + s.velocity.z * _n.z;
    if (vn < 0) {
      const impact = -vn;
      const hSpeed = Math.max(0.01, Math.hypot(s.velocity.x, s.velocity.z));
      const frac = clamp01(impact / hSpeed);
      s.velocity.x -= (1 + PHYSICS.WALL_BOUNCE) * vn * _n.x;
      s.velocity.z -= (1 + PHYSICS.WALL_BOUNCE) * vn * _n.z;
      s.speed *= 1 - PHYSICS.WALL_SPEED_LOSS * frac;
      // Kart etwas von der Wand weg drehen (rechte Wand → nach links = yaw+)
      this.yaw = wrapAngle(this.yaw + side * T.WALL_YAW_KICK * frac);
      this.updateForward();
      this.bumpLean += -side * T.LEAN_BUMP * frac;
      if (impact > T.WALL_EVENT_MIN_IMPACT && this.wallEventCooldown <= 0) {
        this.wallEventCooldown = T.WALL_EVENT_COOLDOWN;
        events.emit('kart:collide', { kartId: this.id, otherId: null, impulse: impact, position: s.position.clone() });
      }
    }
  }

  private resolveObstacles(obstacles: ObstacleCollider[]): void {
    const s = this.state;
    const R = PHYSICS.KART_RADIUS * s.visual.scale;
    const p = s.position;
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      const c = ob.position;
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      let nx = 0;
      let nz = 0;
      let pen = 0;

      if (ob.kind === 'sphere') {
        const r = ob.radius ?? 1;
        if (p.y > c.y + r + 0.3 || p.y < c.y - r - 2) continue;
        const minD = r + R;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        if (d < 1e-4) { nx = -s.forward.x; nz = -s.forward.z; } else { nx = dx / d; nz = dz / d; }
        pen = minD - d;
      } else {
        const hs = ob.halfSize;
        if (!hs) continue;
        if (p.y > c.y + hs.y + 0.3 || p.y < c.y - hs.y - 2) continue;
        const reach = Math.hypot(hs.x, hs.z) + R;
        if (dx * dx + dz * dz > reach * reach) continue;
        const rot = ob.rotationY ?? 0;
        const cs = Math.cos(rot);
        const sn = Math.sin(rot);
        // In Box-Lokalkoordinaten (Rotation um -rot)
        const lx = dx * cs - dz * sn;
        const lz = dx * sn + dz * cs;
        const cx = clamp(lx, -hs.x, hs.x);
        const cz = clamp(lz, -hs.z, hs.z);
        let lnx: number;
        let lnz: number;
        if (cx === lx && cz === lz) {
          // Innerhalb der Box: entlang der geringsten Durchdringung raus
          const ox = hs.x - Math.abs(lx);
          const oz = hs.z - Math.abs(lz);
          if (ox < oz) { lnx = sign(lx) || 1; lnz = 0; pen = ox + R; } else { lnx = 0; lnz = sign(lz) || 1; pen = oz + R; }
        } else {
          const ex = lx - cx;
          const ez = lz - cz;
          const d = Math.hypot(ex, ez);
          if (d >= R) continue;
          lnx = ex / d;
          lnz = ez / d;
          pen = R - d;
        }
        // Zurück in Weltkoordinaten (Rotation um +rot)
        nx = lnx * cs + lnz * sn;
        nz = -lnx * sn + lnz * cs;
      }

      p.x += nx * pen;
      p.z += nz * pen;
      const vn = s.velocity.x * nx + s.velocity.z * nz;
      if (vn < 0) {
        const impact = -vn;
        const hSpeed = Math.max(0.01, Math.hypot(s.velocity.x, s.velocity.z));
        const frac = clamp01(impact / hSpeed);
        s.velocity.x -= (1 + T.OBSTACLE_BOUNCE) * vn * nx;
        s.velocity.z -= (1 + T.OBSTACLE_BOUNCE) * vn * nz;
        s.speed *= 1 - PHYSICS.WALL_SPEED_LOSS * frac;
        // Von der Kollisionsnormale weg drehen
        const side = sign(nx * s.forward.z - nz * s.forward.x); // >0: Hindernis rechts
        this.yaw = wrapAngle(this.yaw + side * T.WALL_YAW_KICK * frac * 0.6);
        this.updateForward();
        this.bumpLean += -side * T.LEAN_BUMP * frac;
        if (impact > T.WALL_EVENT_MIN_IMPACT && this.wallEventCooldown <= 0) {
          this.wallEventCooldown = T.WALL_EVENT_COOLDOWN;
          events.emit('kart:collide', { kartId: this.id, otherId: null, impulse: impact, position: p.clone() });
        }
      }
    }
  }

  private resolveKarts(others: IKart[], h: number): void {
    void h;
    const s = this.state;
    const p = s.position;
    const myR = PHYSICS.KART_RADIUS * s.visual.scale;
    const mA = this.stats.mass;

    for (let i = 0; i < others.length; i++) {
      const other = others[i];
      if (other === this || other.id === this.id) continue;
      const o = other.state;
      const op = o.position;
      const dy = p.y - op.y;
      if (dy > 1.8 || dy < -1.8) continue;
      const minD = myR + PHYSICS.KART_RADIUS * o.visual.scale;
      let dx = p.x - op.x;
      let dz = p.z - op.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD) continue;

      let d = Math.sqrt(d2);
      if (d < 1e-4) {
        // Exakt übereinander: seitlich trennen
        dx = -s.forward.z; dz = s.forward.x; d = 1;
      }
      const nx = dx / d;
      const nz = dz / d;
      const pen = minD - d;
      const mB = other instanceof Kart ? other.mass : PHYSICS.KART_MASS * (0.7 + clamp01(o.character.stats.weight) * 0.8);
      const total = mA + mB;

      // Positionskorrektur nach Masse
      p.x += nx * pen * (mB / total);
      p.z += nz * pen * (mB / total);
      op.x -= nx * pen * (mA / total);
      op.z -= nz * pen * (mA / total);

      const rvx = s.velocity.x - o.velocity.x;
      const rvz = s.velocity.z - o.velocity.z;
      const vn = rvx * nx + rvz * nz;
      if (vn < 0) {
        const impact = -vn;
        let j = -(1 + T.KART_RESTITUTION) * vn / (1 / mA + 1 / mB);
        // Mindest-Rückmeldung, damit auch sanfte Berührungen spürbar sind
        j = Math.max(j, T.KART_MIN_SEPARATION * (mA * mB) / total);
        s.velocity.x += nx * j / mA;
        s.velocity.z += nz * j / mA;
        o.velocity.x -= nx * j / mB;
        o.velocity.z -= nz * j / mB;

        // Geschwindigkeitsverlust je nach Frontalität
        const myH = Math.max(0.01, Math.hypot(s.velocity.x, s.velocity.z));
        const otherH = Math.max(0.01, Math.hypot(o.velocity.x, o.velocity.z));
        s.speed *= 1 - 0.25 * clamp01(impact / myH) * (mB / total);
        o.speed *= 1 - 0.25 * clamp01(impact / otherH) * (mA / total);

        // Sichtbare Rückmeldung: Neigung vom Stoß weg
        const side = sign(nx * s.forward.z - nz * s.forward.x);
        this.bumpLean += side * T.LEAN_BUMP * clamp01(impact / 8);
        if (other instanceof Kart) other.bumpLean -= side * T.LEAN_BUMP * clamp01(impact / 8);

        events.emit('kart:collide', { kartId: this.id, otherId: other.id, impulse: impact, position: p.clone() });

        // Stern: Kontakt bringt das andere Kart ins Trudeln
        const meStar = s.invincibleTimer > 0;
        const otherStar = o.invincibleTimer > 0;
        if (meStar && !otherStar) other.applyHit('spin', this.id);
        else if (otherStar && !meStar) this.applyHit('spin', other.id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Fortschritt
  // ---------------------------------------------------------------------------

  private updateProgress(q: TrackQuery, track: Track, h: number): void {
    const s = this.state;
    const t = fract01(finite(q.t, this.prevT));
    const cps = track.checkpoints;
    const n = cps.length;

    // Verpackungssichere Bewegung entlang t
    let d = t - this.prevT;
    if (d > 0.5) d -= 1;
    else if (d < -0.5) d += 1;

    if (n > 0 && d !== 0) {
      if (d > 0) {
        // Nächsten Checkpoint (vorwärts) prüfen
        const next = (s.checkpointIndex + 1) % n;
        const cp = fract01(cps[next]);
        let fwdDist = fract01(cp - this.prevT);
        if (fwdDist === 0) fwdDist = 1;
        if (fwdDist <= d) {
          if (next === 0) this.crossFinishForward();
          s.checkpointIndex = next;
        }
      } else {
        // Aktuellen Checkpoint rückwärts überqueren
        const cp = fract01(cps[s.checkpointIndex]);
        const backDist = fract01(this.prevT - cp);
        if (backDist <= -d) {
          if (s.checkpointIndex === 0) {
            this.netCrossings -= 1;
            s.lap = Math.max(1, 1 + this.netCrossings);
          }
          s.checkpointIndex = (s.checkpointIndex - 1 + n) % n;
        }
      }
    }

    this.prevT = t;
    s.trackT = t;
    s.totalProgress = this.netCrossings + t;

    // Falsche Richtung: Bewegung gegen die Tangente über längere Zeit
    const tg = q.sample.tangent;
    const along = s.velocity.x * tg.x + s.velocity.z * tg.z;
    if (along < -1.5) this.wrongWayTimer += h;
    else if (along > 1.5) this.wrongWayTimer = Math.max(0, this.wrongWayTimer - h * 3);
    const wrong = this.wrongWayTimer >= T.WRONG_WAY_DELAY;
    if (wrong !== s.wrongWay) {
      s.wrongWay = wrong;
      events.emit('kart:wrongWay', { kartId: this.id, wrongWay: wrong });
    }

    // Sicheren Respawn-Punkt merken (auf der Straße, richtige Richtung, am Boden)
    if (s.isGrounded && !s.wrongWay && (s.surface === 'road' || s.surface === 'boost')
      && Math.abs(q.lateral) <= q.sample.halfWidth && s.stunTimer <= 0) {
      const dt = fract01(t - this.lastSafeT);
      if (this.lastSafeT < 0 || (dt >= T.SAFE_T_INTERVAL && dt < 0.5)) {
        this.safeT = t;
        this.lastSafeT = t;
      }
    }
  }

  private crossFinishForward(): void {
    const s = this.state;
    this.netCrossings += 1;
    s.lap = Math.max(1, 1 + this.netCrossings);
    if (this.netCrossings > this.maxNetCrossings) {
      this.maxNetCrossings = this.netCrossings;
      s.lapTimes.push(s.raceTime - this.lapStartTime);
      this.lapStartTime = s.raceTime;
    }
  }

  // ---------------------------------------------------------------------------
  // Visuals & Transform
  // ---------------------------------------------------------------------------

  private updateVisuals(dt: number): void {
    const s = this.state;
    const v = s.visual;
    const speedRatio = clamp01(Math.abs(s.speed) / this.stats.maxSpeed);

    // Neigung: Lenken (nach außen) + Drift (stärker) + Stoß-Impulse
    let leanTarget = -s.steer * T.LEAN_STEER * speedRatio;
    if (s.isDrifting) leanTarget += -s.driftDirection * T.LEAN_DRIFT * (0.7 + 0.3 * s.steer * s.driftDirection);
    this.bumpLean = damp(this.bumpLean, 0, 7, dt);
    v.lean = damp(v.lean, leanTarget + this.bumpLean, 9, dt);

    // Nicken: Beschleunigung (Nase hoch = negativ) / Bremsen (Nase runter = positiv) + Landung
    const accel = (s.speed - this.prevSpeed) / dt;
    this.prevSpeed = s.speed;
    this.accelSmooth = damp(this.accelSmooth, clamp(accel, -40, 40), 6, dt);
    this.landPitch = damp(this.landPitch, 0, 6, dt);
    const pitchTarget = clamp(-this.accelSmooth * 0.008, -0.16, 0.16) + this.landPitch + (s.isGrounded ? 0 : -clamp(s.velocity.y * 0.02, -0.25, 0.25));
    v.pitch = damp(v.pitch, pitchTarget, 8, dt);

    // Lenkeinschlag
    const steerTarget = s.isDrifting ? s.driftDirection * 0.35 + s.steer * 0.2 : s.steer * 0.42;
    v.steerAngle = damp(v.steerAngle, steerTarget, 14, dt);

    // Radrotation
    v.wheelSpin += (s.speed / T.WHEEL_RADIUS) * dt;
    if (v.wheelSpin > Math.PI * 2000 || v.wheelSpin < -Math.PI * 2000) v.wheelSpin = v.wheelSpin % (Math.PI * 2);

    // Hop (visuell, aus updateDrift) + Explosions-/Flip-Lift als eigener visueller Sprung
    if (this.explodeLift !== 0 && !this.hopActive) {
      this.hopHeight += this.explodeLift * dt;
      this.explodeLift -= PHYSICS.GRAVITY * dt;
      if (this.hopHeight <= 0) { this.hopHeight = 0; this.explodeLift = 0; }
    }
    v.hopHeight = Math.max(0, this.hopHeight);

    // Treffer-Animationen
    if (s.stunTimer > 0 && s.stunKind) {
      const pr = clamp01(1 - s.stunTimer / this.stunDuration);
      switch (s.stunKind) {
        case 'spin':
          v.spinAngle = Math.PI * 4 * easeOutCubic(pr);
          v.flipAngle = 0;
          v.squash = damp(v.squash, 1, 10, dt);
          break;
        case 'flip':
        case 'explode':
          v.flipAngle = Math.PI * 2 * easeOutQuad(pr);
          v.spinAngle = s.stunKind === 'explode' ? Math.PI * 2 * easeOutQuad(pr) : 0;
          v.squash = damp(v.squash, 1, 10, dt);
          break;
        case 'squash': {
          v.spinAngle = 0;
          v.flipAngle = 0;
          let target: number;
          if (pr < 0.1) target = lerp(1, 0.3, pr / 0.1);
          else if (pr < 0.65) target = 0.3;
          else target = lerp(0.3, 1, easeOutQuad((pr - 0.65) / 0.35));
          v.squash = damp(v.squash, target, pr < 0.1 ? 40 : 8, dt);
          break;
        }
      }
    } else {
      v.spinAngle = 0;
      v.flipAngle = 0;
      v.squash = damp(v.squash, 1, 10, dt);
    }

    // Blitz-Schrumpfen
    const scaleTarget = s.shrinkTimer > 0 ? 0.55 : 1;
    v.scale = damp(v.scale, scaleTarget, 8, dt);
  }

  /** Group-Transform aus Position, Vorwärtsrichtung und geglätteter Bodennormale. */
  private syncGroup(): void {
    const s = this.state;
    _up.copy(this.smoothNormal);
    // Vorwärts auf die Bodenebene projizieren
    _fwd.copy(s.forward).addScaledVector(_up, -s.forward.dot(_up));
    if (_fwd.lengthSq() < 1e-6) _fwd.copy(s.forward);
    _fwd.normalize();
    // Lokale Achsen: z = -forward, x = up × z
    _c.copy(_fwd).multiplyScalar(-1);
    _a.crossVectors(_up, _c).normalize();
    _b.crossVectors(_c, _a).normalize();
    _mat.makeBasis(_a, _b, _c);
    _quat.setFromRotationMatrix(_mat);
    if (!Number.isFinite(_quat.x) || !Number.isFinite(_quat.w)) _quat.identity();

    s.quaternion.copy(_quat);
    this.group.position.copy(s.position);
    this.group.quaternion.copy(_quat);
  }
}
