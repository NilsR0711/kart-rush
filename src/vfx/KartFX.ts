/**
 * KartFX – connects kart state and events to the particle presets.
 *
 *  - `KartFxEmitter`: per kart; reads `kart.state` every frame (drift, boost,
 *    surface, star, stun) and emits continuous effects, and also
 *    reacts to kart-related events.
 *  - `GlobalFxListener`: once per ParticleSystem; reacts to world events
 *    (explosion, shell bounce, lightning, race finish).
 */
import * as THREE from 'three';
import type { IKart } from '../core/types';
import { events } from '../core/events';
import type { KartModel } from './KartModelFactory';
import type { ParticleSystem } from './ParticleSystem';
import * as P from './presets';

const _wheelL = new THREE.Vector3();
const _wheelR = new THREE.Vector3();
const _exhaust = new THREE.Vector3();
const _head = new THREE.Vector3();
const _back = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _smear = new THREE.Vector3();
const _emitPos = new THREE.Vector3();

/** Drift sparks per second per tier (both wheels combined) */
const SPARK_RATES = [16, 60, 100, 150];
/** Above this remaining invincibility duration it counts as a star */
const STAR_THRESHOLD = 2.5;

/** Rate-based emission counter (no allocation) */
class RateAccumulator {
  private acc = 0;
  /** Returns the number of particles to emit this frame */
  step(rate: number, dt: number): number {
    this.acc += rate * dt;
    const n = Math.floor(this.acc);
    this.acc -= n;
    return n;
  }
  reset(): void {
    this.acc = 0;
  }
}

export class KartFxEmitter {
  readonly kart: IKart;
  private readonly model: KartModel;
  private readonly ps: ParticleSystem;

  private readonly sparks = new RateAccumulator();
  private readonly smoke = new RateAccumulator();
  private readonly dust = new RateAccumulator();
  private readonly flames = new RateAccumulator();
  private readonly lines = new RateAccumulator();
  private readonly glitter = new RateAccumulator();
  private readonly stars = new RateAccumulator();
  private starAngle = 0;
  private starFlag = false;
  private wheelToggle = false;

  private readonly unsubscribers: Array<() => void> = [];

  constructor(ps: ParticleSystem, kart: IKart, model: KartModel) {
    this.ps = ps;
    this.kart = kart;
    this.model = model;
    const id = kart.id;

    this.unsubscribers.push(
      events.on('kart:hit', (e) => {
        if (e.kartId !== id) return;
        switch (e.kind) {
          case 'spin':
            this.headPosition(_head);
            for (let i = 0; i < 6; i++) P.emitHitStar(ps, _head, (i / 6) * Math.PI * 2);
            break;
          case 'flip':
            P.emitCollisionSparks(ps, e.position, 10);
            break;
          case 'squash':
            P.emitSquashPuff(ps, e.position);
            break;
          case 'explode':
            P.emitExplosion(ps, e.position, 3);
            break;
        }
      }),
      events.on('kart:boost', (e) => {
        if (e.kartId !== id) return;
        this.backDir(_back);
        for (const ex of model.exhausts) {
          ex.getWorldPosition(_exhaust);
          P.emitBoostBurst(ps, _exhaust, _back, e.power);
        }
      }),
      events.on('kart:land', (e) => {
        if (e.kartId !== id) return;
        _pos.copy(kart.state.position);
        P.emitLandingDust(ps, _pos, e.impact, kart.state.surface === 'offroad' ? 0xb5a482 : 0xd0d0d0);
      }),
      events.on('kart:collide', (e) => {
        if (e.kartId !== id) return;
        if (e.impulse > 2) P.emitCollisionSparks(ps, e.position, e.impulse);
      }),
      events.on('item:pickup', (e) => {
        if (e.kartId !== id) return;
        P.emitItemBoxBurst(ps, e.position);
      }),
      events.on('item:use', (e) => {
        if (e.kartId === id && e.item === 'star') this.starFlag = true;
      }),
    );
  }

  update(dt: number, _elapsed: number): void {
    const s = this.kart.state;
    const model = this.model;
    if (s.position.y < -15) return;
    this.backDir(_back);
    const speed = Math.abs(s.speed);
    // Distance the kart travels this frame – emissions are spread across it (avoids a "string of beads" effect)
    _smear.copy(s.velocity).multiplyScalar(dt);

    // --- Drift: sparks + smoke/dust at the rear wheels ----------------------
    const drifting = s.isDrifting && s.isGrounded && speed > 4;
    if (drifting) {
      this.contactPoint(model.wheels.rl, _wheelL);
      this.contactPoint(model.wheels.rr, _wheelR);
      const tier = THREE.MathUtils.clamp(s.driftTier, 0, 3);
      const n = this.sparks.step(SPARK_RATES[tier], dt);
      for (let i = 0; i < n; i++) {
        this.wheelToggle = !this.wheelToggle;
        _emitPos.copy(this.wheelToggle ? _wheelL : _wheelR).addScaledVector(_smear, -i / n);
        P.emitDriftSparks(this.ps, _emitPos, _back, tier, 1);
      }
      if (s.surface === 'road' || s.surface === 'boost') {
        const m = this.smoke.step(16, dt);
        for (let i = 0; i < m; i++) {
          this.wheelToggle = !this.wheelToggle;
          _emitPos.copy(this.wheelToggle ? _wheelL : _wheelR).addScaledVector(_smear, -i / m);
          P.emitTireSmoke(this.ps, _emitPos, _back, 1);
        }
      }
    } else {
      this.sparks.reset();
      this.smoke.reset();
    }

    // --- Off-road dust ----------------------------------------------------
    if (s.surface === 'offroad' && s.isGrounded && speed > 3) {
      this.contactPoint(model.wheels.rl, _wheelL);
      this.contactPoint(model.wheels.rr, _wheelR);
      const rate = 10 + Math.min(30, speed * 0.9);
      const n = this.dust.step(rate, dt);
      for (let i = 0; i < n; i++) {
        this.wheelToggle = !this.wheelToggle;
        _emitPos.copy(this.wheelToggle ? _wheelL : _wheelR).addScaledVector(_smear, -i / n);
        P.emitDust(this.ps, _emitPos, _back, 1);
      }
    } else {
      this.dust.reset();
    }

    // --- Boost: flames + speed lines --------------------------------
    if (s.boostTimer > 0) {
      const n = this.flames.step(170, dt);
      for (let i = 0; i < n; i++) {
        const ex = model.exhausts[i % model.exhausts.length];
        ex.getWorldPosition(_exhaust);
        _exhaust.addScaledVector(_smear, -Math.floor(i / 2) / Math.max(1, n / 2));
        P.emitBoostFlame(this.ps, _exhaust, _back, s.boostPower, 1);
      }
      if (s.isPlayer) {
        const m = this.lines.step(45, dt);
        if (m > 0) P.emitSpeedLines(this.ps, s.position, s.forward, speed, m);
      }
    } else {
      this.flames.reset();
      this.lines.reset();
    }

    // --- Star glitter ------------------------------------------------------
    if (s.invincibleTimer <= 0) this.starFlag = false;
    else if (s.invincibleTimer > STAR_THRESHOLD) this.starFlag = true;
    if (this.starFlag && s.invincibleTimer > 0) {
      const n = this.glitter.step(34, dt);
      if (n > 0) P.emitStarGlitter(this.ps, s.position, _back, n);
    } else {
      this.glitter.reset();
    }

    // --- Spin hit: circling stars around the head ---------------------------
    if (s.stunTimer > 0 && s.stunKind === 'spin') {
      this.starAngle += dt * 9;
      const n = this.stars.step(16, dt);
      if (n > 0) {
        this.headPosition(_head);
        for (let i = 0; i < n; i++) P.emitHitStar(this.ps, _head, this.starAngle + i * 0.4);
      }
    } else {
      this.stars.reset();
    }
  }

  /** World position of the head */
  headPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.model.head.getWorldPosition(out);
  }

  /** Horizontal backward direction */
  private backDir(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.kart.state.forward).setY(0);
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    return out.normalize().negate();
  }

  /** Ground contact point of a wheel (world space) */
  private contactPoint(wheel: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    wheel.getWorldPosition(out);
    out.y -= 0.26;
    return out;
  }

  dispose(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }
}

/** World events that are not tied to a single kart */
export class GlobalFxListener {
  private readonly unsubscribers: Array<() => void> = [];

  constructor(ps: ParticleSystem) {
    this.unsubscribers.push(
      events.on('item:explode', (e) => P.emitExplosion(ps, e.position, e.radius)),
      events.on('item:shellBounce', (e) => P.emitShellBounce(ps, e.position)),
      events.on('item:use', (e) => {
        if (e.item !== 'lightning') return;
        // Lightning strikes all other registered karts
        for (const em of ps.attachedKarts) {
          if (em.kart.id === e.kartId) continue;
          _pos.copy(em.kart.state.position);
          P.emitLightningStrike(ps, _pos);
        }
      }),
      events.on('race:finish', (e) => {
        if (!e.isPlayer) return;
        const em = ps.attachedKarts.find((k) => k.kart.id === e.kartId);
        if (!em) return;
        _pos.copy(em.kart.state.position);
        P.emitConfetti(ps, _pos);
      }),
    );
  }

  dispose(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }
}
