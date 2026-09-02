/**
 * CameraRig – chase camera in the style of modern kart racing games.
 *
 * Modes:
 *  - chase:  behind the kart, look direction damped-follows the velocity
 *            vector (while drifting the camera stays on the outside, the kart visibly
 *            slides sideways), dynamic FOV, ground collision, shake, look-back.
 *  - intro:  slow orbit around the kart (countdown), smooth crossfade
 *            into `setMode('chase')`.
 *  - finish: orbit with slight height after crossing the finish line.
 *  - free:   camera is left untouched (externally controllable).
 *
 * No per-frame allocations – all vectors are scratch instances.
 */
import * as THREE from 'three';
import type { IKart } from '../core/types';
import { CAMERA, PHYSICS } from '../core/constants';
import { events } from '../core/events';

export type CameraMode = 'chase' | 'intro' | 'finish' | 'free';

const UP = new THREE.Vector3(0, 1, 0);
const _kartPos = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _right = new THREE.Vector3();
const _shakeOffset = new THREE.Vector3();

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private target: IKart | null = null;
  private mode: CameraMode = 'chase';
  private groundQuery: ((pos: THREE.Vector3) => number) | null = null;

  /** Damped horizontal look direction (heading) */
  private readonly heading = new THREE.Vector3(0, 0, 1);
  /** Damped camera position */
  private readonly position = new THREE.Vector3();
  /** Damped look-at point */
  private readonly lookAt = new THREE.Vector3();
  private initialized = false;

  private fov = CAMERA.FOV;
  private roll = 0;
  private boostAmt = 0;
  private wasLookBack = false;

  /** Transition factor 1 → 0 after switching modes into chase mode */
  private transition = 0;
  private orbitAngle = 0;
  private modeTime = 0;

  private shakeIntensity = 0;
  private shakeDuration = 0;
  private shakeTimer = 0;
  private shakeSeed = 0;

  private readonly unsubscribers: Array<() => void> = [];

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.FOV, aspect, CAMERA.NEAR, CAMERA.FAR);
    this.camera.position.set(0, CAMERA.HEIGHT, -CAMERA.DISTANCE);

    this.unsubscribers.push(
      events.on('kart:hit', (e) => {
        if (this.target && e.kartId === this.target.id) {
          const strength = e.kind === 'explode' ? 1.0 : e.kind === 'squash' ? 0.8 : 0.55;
          this.shake(strength, 0.55);
        }
      }),
      events.on('kart:collide', (e) => {
        if (this.target && e.kartId === this.target.id) {
          const strength = Math.min(1, e.impulse / 15);
          if (strength > 0.08) this.shake(strength * 0.6, 0.3);
        }
      }),
      events.on('kart:land', (e) => {
        if (this.target && e.kartId === this.target.id) {
          const strength = Math.min(0.5, e.impact / 25);
          if (strength > 0.05) this.shake(strength, 0.25);
        }
      }),
    );
  }

  /** Current boost intensity 0..1 – can be passed directly to PostFX.setBoost() */
  get boostIntensity(): number {
    return this.boostAmt;
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  setTarget(kart: IKart): void {
    this.target = kart;
    this.initialized = false;
  }

  /** Ground height query (e.g. `(p) => track.surfaceAt(p).height`) – camera stays above it */
  setGroundQuery(fn: ((pos: THREE.Vector3) => number) | null): void {
    this.groundQuery = fn;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    this.modeTime = 0;
    if (mode === 'chase' && (prev === 'intro' || prev === 'finish')) {
      this.transition = 1;
    }
    if (mode === 'intro') this.orbitAngle = Math.PI * 0.75;
    if (mode === 'finish') this.orbitAngle = 0;
  }

  shake(intensity: number, duration: number): void {
    // A stronger shake overrides, a weaker one can at most extend it
    if (intensity >= this.shakeIntensity * (this.shakeTimer / Math.max(0.001, this.shakeDuration))) {
      this.shakeIntensity = intensity;
      this.shakeDuration = duration;
      this.shakeTimer = duration;
      this.shakeSeed = Math.random() * 100;
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, lookBack: boolean): void {
    const kart = this.target;
    if (!kart) return;
    dt = Math.min(dt, 0.1);
    this.modeTime += dt;
    const s = kart.state;
    _kartPos.copy(s.position);

    // Boost intensity (smooth up, smooth down)
    const boostTarget = s.boostTimer > 0 ? Math.min(1, (s.boostPower - 1) / 0.5 + 0.35) : 0;
    this.boostAmt += (boostTarget - this.boostAmt) * (1 - Math.exp(-dt * (boostTarget > this.boostAmt ? 10 : 3)));

    if (this.mode === 'free') return;

    if (!this.initialized) {
      this.heading.copy(s.forward).setY(0);
      if (this.heading.lengthSq() < 1e-6) this.heading.set(0, 0, 1);
      this.heading.normalize();
      this.position.copy(_kartPos).addScaledVector(this.heading, -CAMERA.DISTANCE).addScaledVector(UP, CAMERA.HEIGHT);
      this.lookAt.copy(_kartPos).addScaledVector(this.heading, CAMERA.LOOK_AHEAD);
      this.initialized = true;
    }

    if (this.mode === 'intro') {
      this.updateOrbit(dt, 6.5, 1.8, 0.35, 0.9);
    } else if (this.mode === 'finish') {
      this.updateOrbit(dt, 8.5, 3.4, 0.28, 1.4);
    } else {
      this.updateChase(dt, lookBack);
    }

    this.applyShake(dt);
    this.camera.updateMatrixWorld();
  }

  // -------------------------------------------------------------------------

  private updateChase(dt: number, lookBack: boolean): void {
    const s = this.target!.state;
    const maxSpeed = PHYSICS.BASE_MAX_SPEED + PHYSICS.SPEED_STAT_BONUS;
    const speedNorm = THREE.MathUtils.clamp(Math.abs(s.speed) / maxSpeed, 0, 1.4);

    // --- Heading: forward blended with velocity direction ----------------
    _velDir.copy(s.velocity).setY(0);
    const velLen = _velDir.length();
    _tmp.copy(s.forward).setY(0).normalize();
    if (velLen > 2) {
      _velDir.divideScalar(velLen);
      // While drifting the camera follows the actual movement more strongly → kart slides sideways
      const velWeight = s.isDrifting ? 0.75 : 0.35;
      _tmp.lerp(_velDir, velWeight).normalize();
    }
    if (s.speed < -1) _tmp.negate();
    // Frame-rate independent damping; sluggish while drifting so the camera stays on the outside
    const headingSmooth = s.isDrifting ? CAMERA.SMOOTHING * 0.45 : CAMERA.SMOOTHING * 0.8;
    const hk = 1 - Math.exp(-dt * headingSmooth);
    this.heading.lerp(_tmp, hk);
    if (this.heading.lengthSq() < 1e-6) this.heading.copy(_tmp);
    this.heading.normalize();

    // --- Look-back: instant cut in front of the kart --------------------------
    if (lookBack) {
      _desired.copy(_kartPos).addScaledVector(this.heading, CAMERA.DISTANCE * 0.85).addScaledVector(UP, CAMERA.HEIGHT * 0.8);
      _look.copy(_kartPos).addScaledVector(this.heading, -CAMERA.LOOK_AHEAD).addScaledVector(UP, 0.8);
      this.clampToGround(_desired);
      this.camera.position.copy(_desired);
      this.camera.up.copy(UP);
      this.camera.lookAt(_look);
      this.camera.fov = CAMERA.FOV;
      this.camera.updateProjectionMatrix();
      this.wasLookBack = true;
      return;
    }
    if (this.wasLookBack) {
      // Back to chase: also a hard cut
      this.wasLookBack = false;
      this.position.copy(_kartPos).addScaledVector(this.heading, -CAMERA.DISTANCE).addScaledVector(UP, CAMERA.HEIGHT);
      this.lookAt.copy(_kartPos).addScaledVector(this.heading, CAMERA.LOOK_AHEAD);
    }

    // --- Desired position -------------------------------------------------------
    const dist = CAMERA.DISTANCE * (1 + speedNorm * 0.12 + this.boostAmt * 0.25);
    const height = CAMERA.HEIGHT * (1 - this.boostAmt * 0.08);
    _desired.copy(_kartPos).addScaledVector(this.heading, -dist).addScaledVector(UP, height);
    // While drifting, offset slightly toward the outside of the curve
    _right.crossVectors(this.heading, UP).normalize();
    if (s.isDrifting) _desired.addScaledVector(_right, -s.driftDirection * 0.9);

    // Transition factor after intro/finish (slower follow → smooth crossfade)
    this.transition = Math.max(0, this.transition - dt * 0.7);
    const smooth = CAMERA.SMOOTHING * THREE.MathUtils.lerp(1, 0.25, this.transition);
    const pk = 1 - Math.exp(-dt * smooth);
    this.position.lerp(_desired, pk);
    // A bit tighter vertically so jumps don't "bounce back"
    this.position.y += (_desired.y - this.position.y) * (1 - Math.exp(-dt * smooth * 0.6));
    this.clampToGround(this.position);

    // --- Look-at ----------------------------------------------------------
    _look.copy(_kartPos).addScaledVector(this.heading, CAMERA.LOOK_AHEAD).addScaledVector(UP, 1.1);
    _look.y += Math.min(2.5, s.visual.hopHeight * 0.3);
    this.lookAt.lerp(_look, 1 - Math.exp(-dt * smooth * 1.5));

    // --- Roll in turns --------------------------------------------------
    const rollTarget = (-s.steer * 0.025 - (s.isDrifting ? s.driftDirection * 0.03 : 0)) * Math.min(1, speedNorm * 1.5);
    this.roll += (rollTarget - this.roll) * (1 - Math.exp(-dt * 4));

    // --- FOV: speed + boost ----------------------------------------
    const fovTarget = CAMERA.FOV + speedNorm * 6 + this.boostAmt * CAMERA.BOOST_FOV_ADD;
    this.fov += (fovTarget - this.fov) * (1 - Math.exp(-dt * 6));

    this.camera.position.copy(this.position);
    // Roll the up vector around the look axis
    _tmp.subVectors(this.lookAt, this.position).normalize();
    this.camera.up.copy(UP).applyAxisAngle(_tmp, this.roll);
    this.camera.lookAt(this.lookAt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateOrbit(dt: number, radius: number, height: number, speed: number, lookHeight: number): void {
    this.orbitAngle += dt * speed;
    // Gentle in/out swaying of the radius
    const breathe = 1 + Math.sin(this.modeTime * 0.7) * 0.06;
    _desired.set(Math.cos(this.orbitAngle) * radius * breathe, height + Math.sin(this.modeTime * 0.5) * 0.4, Math.sin(this.orbitAngle) * radius * breathe).add(_kartPos);
    this.clampToGround(_desired);
    const pk = 1 - Math.exp(-dt * 5);
    this.position.lerp(_desired, pk);
    _look.copy(_kartPos).addScaledVector(UP, lookHeight);
    this.lookAt.lerp(_look, pk);
    this.fov += (CAMERA.FOV - 8 - this.fov) * (1 - Math.exp(-dt * 3));
    // Keep heading aligned with kart forward so the transition into chase mode is correct
    const s = this.target!.state;
    _tmp.copy(s.forward).setY(0).normalize();
    this.heading.lerp(_tmp, pk).normalize();

    this.camera.position.copy(this.position);
    this.camera.up.copy(UP);
    this.camera.lookAt(this.lookAt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  private clampToGround(pos: THREE.Vector3): void {
    if (!this.groundQuery) return;
    const ground = this.groundQuery(pos);
    if (Number.isFinite(ground)) {
      const min = ground + 0.7;
      if (pos.y < min) pos.y = min;
    }
  }

  private applyShake(dt: number): void {
    if (this.shakeTimer <= 0) return;
    this.shakeTimer -= dt;
    const t = Math.max(0, this.shakeTimer / this.shakeDuration);
    const amp = this.shakeIntensity * t * t * 0.35;
    const time = performance.now() * 0.001 + this.shakeSeed;
    _shakeOffset.set(
      Math.sin(time * 47.3) * 0.7 + Math.sin(time * 23.1) * 0.3,
      Math.sin(time * 39.7 + 1.1) * 0.7 + Math.sin(time * 61.3) * 0.3,
      Math.sin(time * 29.9 + 2.3) * 0.4,
    );
    _shakeOffset.applyQuaternion(this.camera.quaternion);
    this.camera.position.addScaledVector(_shakeOffset, amp);
    this.camera.rotation.z += Math.sin(time * 53.1) * amp * 0.08;
  }

  dispose(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
    this.target = null;
  }
}
