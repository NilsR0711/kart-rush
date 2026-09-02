/**
 * KartVisuals – überträgt den von der Physik befüllten `KartVisualState`
 * jeden Frame auf das Kart-Modell (Neigung, Hop, Spin, Räder, Fahrer, Stern,
 * Treffer-Blinken) und verwaltet den weichen Schatten-Blob am Boden.
 *
 * Es werden keine Objekte pro Frame allokiert – alle Vektoren/Quaternionen
 * liegen als Scratch-Instanzen auf Modulebene.
 */
import * as THREE from 'three';
import type { IKart } from '../core/types';
import { events } from '../core/events';
import type { KartModel } from './KartModelFactory';

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Ab dieser Restdauer der Unverwundbarkeit gilt sie als Stern (Respawn-Schutz ist kürzer) */
const STAR_THRESHOLD = 2.5;

let shadowTexture: THREE.CanvasTexture | null = null;

/** Radiale, weiche Schatten-Textur (einmalig) */
function getShadowTexture(): THREE.CanvasTexture {
  if (shadowTexture) return shadowTexture;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  shadowTexture = new THREE.CanvasTexture(c);
  return shadowTexture;
}

export class KartVisuals {
  private readonly kart: IKart;
  private readonly model: KartModel;
  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;

  // Gedämpfte Sekundärwerte
  private driverLean = 0;
  private driverYaw = 0;
  private headTilt = 0;
  private wheelTurn = 0;

  private hitFlashTimer = 0;
  private starFlag = false;
  private lastInvincible = 0;

  private readonly unsubscribers: Array<() => void> = [];

  constructor(kart: IKart, model: KartModel) {
    this.kart = kart;
    this.model = model;
    kart.group.add(model.root);

    // Schatten-Blob
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 1,
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.2), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.shadow.renderOrder = -1;
    this.shadow.name = 'shadow-blob';
    kart.group.add(this.shadow);

    // Treffer-Blinken
    this.unsubscribers.push(
      events.on('kart:hit', (e) => {
        if (e.kartId === kart.id) this.hitFlashTimer = 0.7;
      }),
      events.on('item:use', (e) => {
        if (e.kartId === kart.id && e.item === 'star') this.starFlag = true;
      }),
    );
  }

  update(dt: number, elapsed: number): void {
    const s = this.kart.state;
    const vis = s.visual;
    const m = this.model;
    const k = 1 - Math.exp(-dt * 10);

    // --- Fahrtrichtungs-Konvention der Physik erkennen ------------------
    // Lokale Vorwärtsrichtung des Kart-Groups: forward in den Objektraum drehen.
    _q.copy(s.quaternion).invert();
    _v.copy(s.forward).applyQuaternion(_q);
    m.root.rotation.y = _v.z < 0 ? Math.PI : 0;

    // --- Root: Hop, Spin, Flip, Squash, Scale -----------------------------
    m.root.rotation.y += vis.spinAngle;
    m.root.rotation.x = vis.flipAngle;
    m.root.position.y = vis.hopHeight;
    const squash = Math.max(0.05, vis.squash);
    const sx = vis.scale * (1 + (1 - squash) * 0.35);
    m.root.scale.set(sx, vis.scale * squash, sx);

    // --- Body: Lean / Pitch + Boost-Vibration ------------------------------
    let lean = -vis.lean;
    let pitch = vis.pitch;
    let shakeX = 0;
    let shakeY = 0;
    if (s.boostTimer > 0) {
      const f = elapsed * 60;
      const amp = Math.min(1, s.boostPower - 0.9) * 0.012;
      shakeX = Math.sin(f * 1.7) * amp;
      shakeY = Math.sin(f * 2.3 + 1.3) * amp;
      lean += Math.sin(f * 1.1) * 0.01;
      pitch += Math.sin(f * 1.4 + 0.7) * 0.008;
    }
    m.body.rotation.set(pitch, 0, lean);
    m.body.position.set(shakeX, shakeY, 0);

    // --- Räder -------------------------------------------------------------
    m.wheels.fl.rotation.x = vis.wheelSpin;
    m.wheels.fr.rotation.x = vis.wheelSpin;
    m.wheels.rl.rotation.x = vis.wheelSpin;
    m.wheels.rr.rotation.x = vis.wheelSpin;
    this.wheelTurn += (vis.steerAngle - this.wheelTurn) * (1 - Math.exp(-dt * 18));
    m.steerPivots.l.rotation.y = -this.wheelTurn;
    m.steerPivots.r.rotation.y = -this.wheelTurn;
    m.steeringWheel.rotation.y = -this.wheelTurn * 2.2;

    // --- Fahrer: lehnt sich in Kurven / Drifts ------------------------------
    const driftLean = s.isDrifting ? s.driftDirection * 0.35 : 0;
    const targetLean = -(s.steer * 0.22 + driftLean);
    const targetYaw = -(s.steer * 0.35 + (s.isDrifting ? s.driftDirection * 0.6 : 0));
    this.driverLean += (targetLean - this.driverLean) * k;
    this.driverYaw += (targetYaw - this.driverYaw) * k;
    this.headTilt += (targetLean * 0.8 - this.headTilt) * k;
    m.driver.rotation.z = this.driverLean;
    m.driver.rotation.y = this.driverYaw * 0.4;
    m.head.rotation.z = this.headTilt;
    m.head.rotation.y = this.driverYaw;
    // Leichtes Nicken bei Beschleunigung
    m.head.rotation.x = -vis.pitch * 0.6;
    // Kopf wackelt bei Spin-Treffer
    if (s.stunTimer > 0 && s.stunKind === 'spin') {
      m.head.rotation.z += Math.sin(elapsed * 25) * 0.25;
    }

    // --- Stern / Unverwundbarkeit / Treffer-Blinken -------------------------
    if (s.invincibleTimer <= 0) {
      this.starFlag = false;
    } else if (s.invincibleTimer > STAR_THRESHOLD || (s.invincibleTimer > this.lastInvincible && s.invincibleTimer > STAR_THRESHOLD * 0.8)) {
      this.starFlag = true;
    }
    this.lastInvincible = s.invincibleTimer;
    const star = this.starFlag && s.invincibleTimer > 0;
    m.setStar(star);

    let flash = 0;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (Math.sin(elapsed * 40) > 0) flash = 0.35 * Math.min(1, this.hitFlashTimer * 3);
    }
    if (!star && s.invincibleTimer > 0) {
      // Respawn-Schutz: schnelles weißes Blinken
      flash = Math.max(flash, Math.sin(elapsed * 30) > 0 ? 0.3 : 0);
    }
    m.setColorFlash(flash);

    // --- Schatten-Blob -----------------------------------------------------
    const h = Math.max(0, vis.hopHeight);
    const fade = 1 / (1 + h * 0.9);
    this.shadow.position.y = 0.03;
    const sh = vis.scale * (0.85 + 0.15 * fade);
    this.shadow.scale.set(sh, sh, 1);
    this.shadowMat.opacity = fade * (s.isGrounded ? 1 : 0.7);
    this.shadow.visible = s.position.y > -15;
  }

  dispose(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
    this.shadow.geometry.dispose();
    this.shadowMat.dispose();
    this.shadow.removeFromParent();
    this.model.root.removeFromParent();
  }
}
