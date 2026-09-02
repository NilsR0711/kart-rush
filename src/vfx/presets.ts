/**
 * Emitter-Presets – fertige Partikel-Rezepte für alle Spielsituationen.
 *
 * Alle Funktionen schreiben in EIN wiederverwendetes `EmitConfig`-Objekt und
 * in Scratch-Vektoren, sodass beim Emittieren keine Allokationen entstehen.
 * Positionen/Richtungen werden per Wert kopiert, Aufrufer dürfen also ihre
 * eigenen Scratch-Vektoren übergeben.
 */
import * as THREE from 'three';
import { DRIFT_TIER_COLORS } from '../core/constants';
import type { EmitConfig, ParticleSystem } from './ParticleSystem';

const _pos = new THREE.Vector3();
const _vel = new THREE.Vector3();

/** Regenbogen-Palette für Item-Box, Stern und Konfetti */
export const RAINBOW: readonly number[] = [0xff5252, 0xffab40, 0xffff00, 0x69f0ae, 0x40c4ff, 0x7c4dff, 0xff4081];
const CONFETTI: readonly number[] = [0xff1744, 0xff9100, 0xffea00, 0x00e676, 0x00b0ff, 0xd500f9, 0xffffff];
const SPARK_TIER0 = 0xc8c8c8;

/** Gemeinsames Config-Objekt – wird vor jedem Preset zurückgesetzt */
const cfg: EmitConfig = { position: _pos };

function reset(): EmitConfig {
  cfg.position = _pos;
  cfg.count = 1;
  cfg.spread = 0;
  cfg.velocity = _vel.set(0, 0, 0);
  cfg.velocitySpread = 0;
  cfg.speedJitter = 0;
  cfg.life = 1;
  cfg.lifeJitter = 0;
  cfg.sizeStart = 0.3;
  cfg.sizeEnd = 0.3;
  cfg.sizeJitter = 0;
  cfg.color = 0xffffff;
  cfg.colorEnd = undefined;
  cfg.alphaStart = 1;
  cfg.alphaEnd = 0;
  cfg.gravity = 0;
  cfg.drag = 0;
  cfg.blending = 'normal';
  cfg.texture = 'soft';
  cfg.spin = 0;
  cfg.randomRotation = false;
  cfg.stretch = false;
  return cfg;
}

// ---------------------------------------------------------------------------
// Drift / Reifen
// ---------------------------------------------------------------------------

/** Drift-Funken an einem Hinterrad. Tier 0 = kleine graue Funken. */
export function emitDriftSparks(ps: ParticleSystem, wheelPos: THREE.Vector3, backDir: THREE.Vector3, tier: number, count = 1): void {
  const c = reset();
  const t = THREE.MathUtils.clamp(tier, 0, 3);
  _pos.copy(wheelPos);
  _vel.copy(backDir).multiplyScalar(5 + t * 2.5);
  _vel.y += 2.2 + t * 0.6;
  c.count = count;
  c.spread = 0.12;
  c.velocitySpread = 2.2 + t * 0.5;
  c.speedJitter = 0.4;
  c.life = 0.28 + t * 0.05;
  c.lifeJitter = 0.12;
  c.sizeStart = t === 0 ? 0.16 : 0.3 + t * 0.08;
  c.sizeEnd = 0.06;
  c.sizeJitter = 0.3;
  c.color = t === 0 ? SPARK_TIER0 : DRIFT_TIER_COLORS[t];
  c.colorEnd = t === 0 ? 0x808080 : 0xffffff;
  c.gravity = 16;
  c.drag = 1.2;
  c.blending = 'additive';
  c.texture = 'spark';
  c.stretch = true;
  ps.emit(c);
  // Heller Kern
  if (t > 0) {
    c.count = Math.max(1, Math.floor(count / 2));
    c.sizeStart = 0.16;
    c.sizeEnd = 0.02;
    c.color = 0xffffff;
    c.colorEnd = DRIFT_TIER_COLORS[t];
    c.life = 0.18;
    ps.emit(c);
  }
}

/** Weißer Reifenrauch (Drift auf Straße) */
export function emitTireSmoke(ps: ParticleSystem, wheelPos: THREE.Vector3, backDir: THREE.Vector3, count = 1): void {
  const c = reset();
  _pos.copy(wheelPos);
  _vel.copy(backDir).multiplyScalar(1.5);
  _vel.y += 1.2;
  c.count = count;
  c.spread = 0.15;
  c.velocitySpread = 0.8;
  c.life = 0.7;
  c.lifeJitter = 0.25;
  c.sizeStart = 0.45;
  c.sizeEnd = 1.5;
  c.sizeJitter = 0.3;
  c.color = 0xf7f7f7;
  c.colorEnd = 0xe0e0e0;
  c.alphaStart = 0.42;
  c.alphaEnd = 0;
  c.drag = 1.8;
  c.texture = 'smoke';
  c.spin = 1.6;
  c.randomRotation = true;
  ps.emit(c);
}

/** Staub / Dreck (Off-Road) */
export function emitDust(ps: ParticleSystem, wheelPos: THREE.Vector3, backDir: THREE.Vector3, count = 1, color = 0xa89a7a): void {
  const c = reset();
  _pos.copy(wheelPos);
  _vel.copy(backDir).multiplyScalar(2.5);
  _vel.y += 1.6;
  c.count = count;
  c.spread = 0.2;
  c.velocitySpread = 1.4;
  c.life = 0.9;
  c.lifeJitter = 0.3;
  c.sizeStart = 0.5;
  c.sizeEnd = 1.9;
  c.sizeJitter = 0.3;
  c.color = color;
  c.colorEnd = 0x8a7d63;
  c.alphaStart = 0.55;
  c.alphaEnd = 0;
  c.gravity = 1.5;
  c.drag = 1.5;
  c.texture = 'smoke';
  c.spin = 1.2;
  c.randomRotation = true;
  ps.emit(c);
  // Kleine Dreckbrocken
  c.count = Math.max(1, Math.round(count * 0.6));
  c.sizeStart = 0.08;
  c.sizeEnd = 0.05;
  c.color = 0x6d5c3f;
  c.colorEnd = 0x6d5c3f;
  c.alphaStart = 1;
  c.alphaEnd = 1;
  c.life = 0.5;
  c.gravity = 14;
  c.velocitySpread = 3;
  c.texture = 'square';
  c.spin = 8;
  ps.emit(c);
}

// ---------------------------------------------------------------------------
// Boost
// ---------------------------------------------------------------------------

/** Boost-Flamme aus einem Auspuff (orange → blau, additiv) */
export function emitBoostFlame(ps: ParticleSystem, exhaustPos: THREE.Vector3, backDir: THREE.Vector3, power: number, count = 2): void {
  const c = reset();
  const p = THREE.MathUtils.clamp(power, 0.5, 2);
  _pos.copy(exhaustPos);
  _vel.copy(backDir).multiplyScalar(9 * p);
  c.count = count;
  c.spread = 0.06;
  c.velocitySpread = 0.7;
  c.speedJitter = 0.3;
  c.life = 0.13 * p;
  c.lifeJitter = 0.04;
  c.sizeStart = 0.5 * p;
  c.sizeEnd = 0.12;
  c.sizeJitter = 0.25;
  c.color = [0xff6d00, 0xff9100, 0xffab00];
  c.colorEnd = 0xbf360c;
  c.alphaStart = 1;
  c.alphaEnd = 0;
  c.drag = 3;
  c.blending = 'additive';
  c.texture = 'soft';
  ps.emit(c);
  // Heißer, blau-weißer Kern direkt am Auspuff
  c.count = 1;
  c.sizeStart = 0.26 * p;
  c.sizeEnd = 0.05;
  c.color = 0xe3f2fd;
  c.colorEnd = 0x29b6f6;
  c.life = 0.08;
  _vel.multiplyScalar(0.5);
  ps.emit(c);
}

/** Boost-Start: kräftiger Flammenstoß + Ring */
export function emitBoostBurst(ps: ParticleSystem, exhaustPos: THREE.Vector3, backDir: THREE.Vector3, power: number): void {
  emitBoostFlame(ps, exhaustPos, backDir, power * 1.4, 14);
  const c = reset();
  _pos.copy(exhaustPos);
  _vel.copy(backDir).multiplyScalar(3);
  c.count = 1;
  c.life = 0.28;
  c.sizeStart = 0.3;
  c.sizeEnd = 1.6;
  c.color = 0xffd180;
  c.colorEnd = 0x40c4ff;
  c.alphaStart = 0.9;
  c.blending = 'additive';
  c.texture = 'ring';
  ps.emit(c);
  // Funken
  c.count = 10;
  c.life = 0.4;
  c.lifeJitter = 0.15;
  c.sizeStart = 0.2;
  c.sizeEnd = 0.03;
  c.color = 0xffe57f;
  c.colorEnd = 0xff6d00;
  c.velocitySpread = 5;
  c.gravity = 12;
  c.texture = 'spark';
  c.stretch = true;
  ps.emit(c);
}

/** Geschwindigkeitslinien: Streaks, die um das Kart herum nach hinten rasen */
export function emitSpeedLines(ps: ParticleSystem, kartPos: THREE.Vector3, forward: THREE.Vector3, speed: number, count = 2): void {
  const c = reset();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 1.8 + Math.random() * 2.5;
    // Ring um die Fahrtachse (näherungsweise horizontal/vertikal)
    _pos.copy(kartPos).addScaledVector(forward, 7 + Math.random() * 6);
    _pos.x += Math.cos(a) * r * (1 - Math.abs(forward.x) * 0.5);
    _pos.z += Math.sin(a) * r * (1 - Math.abs(forward.z) * 0.5);
    _pos.y += 0.8 + Math.sin(a * 2) * r * 0.6 + 0.5;
    _vel.copy(forward).multiplyScalar(-(speed + 18));
    c.count = 1;
    c.life = 0.32;
    c.lifeJitter = 0.1;
    c.sizeStart = 0.42;
    c.sizeEnd = 0.1;
    c.color = 0xffffff;
    c.colorEnd = 0x9be7ff;
    c.alphaStart = 0.55;
    c.alphaEnd = 0;
    c.blending = 'additive';
    c.texture = 'spark';
    c.stretch = true;
    ps.emit(c);
  }
}

// ---------------------------------------------------------------------------
// Treffer / Explosionen
// ---------------------------------------------------------------------------

/** Gelber Stern, der um den Kopf kreist (Spin-Treffer) – pro Aufruf ein Stern */
export function emitHitStar(ps: ParticleSystem, headPos: THREE.Vector3, angle: number): void {
  const c = reset();
  const r = 0.55;
  _pos.set(headPos.x + Math.cos(angle) * r, headPos.y + 0.12 + Math.sin(angle * 2) * 0.05, headPos.z + Math.sin(angle) * r);
  _vel.set(-Math.sin(angle) * 3.2, 0, Math.cos(angle) * 3.2);
  c.count = 1;
  c.life = 0.32;
  c.sizeStart = 0.34;
  c.sizeEnd = 0.26;
  c.color = 0xffeb3b;
  c.colorEnd = 0xffc107;
  c.alphaStart = 1;
  c.alphaEnd = 0.2;
  c.texture = 'star';
  c.spin = 4;
  c.randomRotation = true;
  ps.emit(c);
}

/** Explosion: Feuerball + Rauch + Funken + Druckwelle */
export function emitExplosion(ps: ParticleSystem, pos: THREE.Vector3, radius = 4): void {
  const r = THREE.MathUtils.clamp(radius, 1.5, 12) / 4;
  const c = reset();
  // Feuerball
  _pos.copy(pos);
  _pos.y += 0.5 * r;
  _vel.set(0, 2.5 * r, 0);
  c.count = Math.round(26 * r);
  c.spread = 0.5 * r;
  c.velocitySpread = 5 * r;
  c.life = 0.45;
  c.lifeJitter = 0.18;
  c.sizeStart = 0.9 * r;
  c.sizeEnd = 1.8 * r;
  c.sizeJitter = 0.3;
  c.color = [0xfff176, 0xffb300, 0xff6d00, 0xff3d00];
  c.colorEnd = 0x5d1a00;
  c.alphaStart = 0.8;
  c.drag = 2.5;
  c.blending = 'additive';
  c.texture = 'soft';
  ps.emit(c);
  // Druckwelle
  c.count = 1;
  c.spread = 0;
  c.velocitySpread = 0;
  _vel.set(0, 0, 0);
  c.life = 0.4;
  c.lifeJitter = 0;
  c.sizeStart = 0.8 * r;
  c.sizeEnd = 5 * r;
  c.color = 0xffe082;
  c.colorEnd = 0xff8a65;
  c.alphaStart = 0.6;
  c.drag = 0;
  c.texture = 'ring';
  ps.emit(c);
  // Funken
  c.count = Math.round(36 * r);
  c.spread = 0.3 * r;
  _vel.set(0, 6 * r, 0);
  c.velocitySpread = 11 * r;
  c.speedJitter = 0.5;
  c.life = 0.7;
  c.lifeJitter = 0.3;
  c.sizeStart = 0.28;
  c.sizeEnd = 0.04;
  c.color = 0xffe57f;
  c.colorEnd = 0xff3d00;
  c.alphaStart = 1;
  c.gravity = 18;
  c.drag = 1;
  c.texture = 'spark';
  c.stretch = true;
  ps.emit(c);
  // Rauch (normal)
  c.count = Math.round(18 * r);
  c.spread = 0.6 * r;
  _vel.set(0, 3 * r, 0);
  c.velocitySpread = 3 * r;
  c.speedJitter = 0.3;
  c.life = 1.4;
  c.lifeJitter = 0.4;
  c.sizeStart = 1.0 * r;
  c.sizeEnd = 3.2 * r;
  c.sizeJitter = 0.3;
  c.color = 0x5a5a5a;
  c.colorEnd = 0x1f1f1f;
  c.alphaStart = 0.75;
  c.alphaEnd = 0;
  c.gravity = -1.5;
  c.drag = 2;
  c.blending = 'normal';
  c.texture = 'smoke';
  c.spin = 1.2;
  c.randomRotation = true;
  c.stretch = false;
  ps.emit(c);
}

/** Kollisions-Funken (Wand / anderes Kart) */
export function emitCollisionSparks(ps: ParticleSystem, pos: THREE.Vector3, impulse: number): void {
  const c = reset();
  const n = THREE.MathUtils.clamp(Math.round(impulse * 1.5), 4, 28);
  _pos.copy(pos);
  _vel.set(0, 3, 0);
  c.count = n;
  c.spread = 0.25;
  c.velocitySpread = 4 + Math.min(6, impulse * 0.3);
  c.speedJitter = 0.4;
  c.life = 0.4;
  c.lifeJitter = 0.15;
  c.sizeStart = 0.22;
  c.sizeEnd = 0.03;
  c.color = 0xfff59d;
  c.colorEnd = 0xff8f00;
  c.gravity = 16;
  c.drag = 1;
  c.blending = 'additive';
  c.texture = 'spark';
  c.stretch = true;
  ps.emit(c);
  c.count = 1;
  c.velocitySpread = 0;
  c.spread = 0;
  _vel.set(0, 0, 0);
  c.life = 0.15;
  c.sizeStart = 0.6;
  c.sizeEnd = 1.4;
  c.color = 0xffffff;
  c.colorEnd = 0xffcc80;
  c.alphaStart = 0.7;
  c.gravity = 0;
  c.texture = 'soft';
  c.stretch = false;
  ps.emit(c);
}

/** Landungs-Staubring */
export function emitLandingDust(ps: ParticleSystem, pos: THREE.Vector3, impact: number, color = 0xcfc4a8): void {
  const s = THREE.MathUtils.clamp(impact / 12, 0.4, 1.6);
  const c = reset();
  _pos.copy(pos);
  _pos.y += 0.08;
  c.count = 1;
  c.life = 0.45;
  c.sizeStart = 0.8 * s;
  c.sizeEnd = 4.2 * s;
  c.color = color;
  c.alphaStart = 0.55;
  c.texture = 'ring';
  ps.emit(c);
  c.count = Math.round(10 * s);
  c.spread = 0.6;
  _vel.set(0, 1.2, 0);
  c.velocitySpread = 3.5 * s;
  c.life = 0.7;
  c.lifeJitter = 0.2;
  c.sizeStart = 0.5;
  c.sizeEnd = 1.6 * s;
  c.sizeJitter = 0.3;
  c.color = color;
  c.colorEnd = 0x9e9483;
  c.alphaStart = 0.5;
  c.gravity = 3;
  c.drag = 2.5;
  c.texture = 'smoke';
  c.spin = 1.5;
  c.randomRotation = true;
  ps.emit(c);
}

/** Squash-Treffer: flacher Staubstoß */
export function emitSquashPuff(ps: ParticleSystem, pos: THREE.Vector3): void {
  emitLandingDust(ps, pos, 14, 0xd7d7d7);
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

/** Item-Box: Regenbogen-Splitter + Funkeln */
export function emitItemBoxBurst(ps: ParticleSystem, pos: THREE.Vector3): void {
  const c = reset();
  _pos.copy(pos);
  _vel.set(0, 3, 0);
  c.count = 28;
  c.spread = 0.5;
  c.velocitySpread = 5;
  c.speedJitter = 0.4;
  c.life = 0.75;
  c.lifeJitter = 0.25;
  c.sizeStart = 0.3;
  c.sizeEnd = 0.1;
  c.sizeJitter = 0.4;
  c.color = RAINBOW;
  c.alphaStart = 1;
  c.alphaEnd = 0;
  c.gravity = 12;
  c.drag = 0.8;
  c.blending = 'additive';
  c.texture = 'shard';
  c.spin = 9;
  c.randomRotation = true;
  ps.emit(c);
  c.count = 10;
  c.spread = 0.8;
  _vel.set(0, 1.5, 0);
  c.velocitySpread = 1.2;
  c.life = 0.5;
  c.sizeStart = 0.45;
  c.sizeEnd = 0.05;
  c.color = 0xffffff;
  c.gravity = 0;
  c.texture = 'twinkle';
  c.spin = 3;
  ps.emit(c);
  c.count = 1;
  c.spread = 0;
  c.velocitySpread = 0;
  _vel.set(0, 0, 0);
  c.life = 0.3;
  c.sizeStart = 1.0;
  c.sizeEnd = 3.0;
  c.color = 0xffffff;
  c.alphaStart = 0.8;
  c.texture = 'ring';
  c.spin = 0;
  ps.emit(c);
}

/** Panzer-Abprall */
export function emitShellBounce(ps: ParticleSystem, pos: THREE.Vector3): void {
  emitCollisionSparks(ps, pos, 8);
  const c = reset();
  _pos.copy(pos);
  c.count = 1;
  c.life = 0.25;
  c.sizeStart = 0.4;
  c.sizeEnd = 1.8;
  c.color = 0xb2ff59;
  c.alphaStart = 0.7;
  c.blending = 'additive';
  c.texture = 'ring';
  ps.emit(c);
}

/** Blitzeinschlag auf einem Kart */
export function emitLightningStrike(ps: ParticleSystem, pos: THREE.Vector3): void {
  const c = reset();
  // Heller Blitz-Flash
  _pos.copy(pos);
  _pos.y += 1.0;
  c.count = 1;
  c.life = 0.22;
  c.sizeStart = 3.5;
  c.sizeEnd = 0.5;
  c.color = 0xffffff;
  c.colorEnd = 0x82b1ff;
  c.alphaStart = 1;
  c.blending = 'additive';
  c.texture = 'soft';
  ps.emit(c);
  // Blitz-Säule (Streaks nach unten)
  c.count = 14;
  c.spread = 0.3;
  _pos.y += 3.5;
  _vel.set(0, -22, 0);
  c.velocitySpread = 2.5;
  c.life = 0.18;
  c.lifeJitter = 0.08;
  c.sizeStart = 0.9;
  c.sizeEnd = 0.2;
  c.color = 0xffffff;
  c.colorEnd = 0x448aff;
  c.texture = 'spark';
  c.stretch = true;
  ps.emit(c);
  // Funken + Funkeln
  _pos.copy(pos);
  _pos.y += 0.6;
  _vel.set(0, 5, 0);
  c.count = 26;
  c.spread = 0.6;
  c.velocitySpread = 7;
  c.speedJitter = 0.5;
  c.life = 0.5;
  c.lifeJitter = 0.2;
  c.sizeStart = 0.24;
  c.sizeEnd = 0.03;
  c.color = 0xe3f2fd;
  c.colorEnd = 0x2979ff;
  c.gravity = 14;
  c.drag = 1;
  ps.emit(c);
  c.count = 8;
  c.velocitySpread = 2;
  c.life = 0.45;
  c.sizeStart = 0.6;
  c.sizeEnd = 0.05;
  c.color = 0xffffff;
  c.gravity = 0;
  c.texture = 'twinkle';
  c.stretch = false;
  c.spin = 4;
  ps.emit(c);
}

/** Stern-Glitzer-Spur */
export function emitStarGlitter(ps: ParticleSystem, pos: THREE.Vector3, backDir: THREE.Vector3, count = 2): void {
  const c = reset();
  _pos.copy(pos);
  _pos.y += 0.6;
  _vel.copy(backDir).multiplyScalar(1.5);
  _vel.y += 1.5;
  c.count = count;
  c.spread = 0.9;
  c.velocitySpread = 1.2;
  c.life = 0.55;
  c.lifeJitter = 0.2;
  c.sizeStart = 0.34;
  c.sizeEnd = 0.02;
  c.sizeJitter = 0.4;
  c.color = RAINBOW;
  c.alphaStart = 1;
  c.gravity = -1;
  c.blending = 'additive';
  c.texture = Math.random() < 0.5 ? 'star' : 'twinkle';
  c.spin = 3;
  c.randomRotation = true;
  ps.emit(c);
}

// ---------------------------------------------------------------------------
// Zieleinlauf
// ---------------------------------------------------------------------------

/** Konfetti-Regen */
export function emitConfetti(ps: ParticleSystem, pos: THREE.Vector3, count = 140): void {
  const c = reset();
  _pos.copy(pos);
  _pos.y += 1.5;
  _vel.set(0, 10, 0);
  c.count = count;
  c.spread = 1.2;
  c.velocitySpread = 6;
  c.speedJitter = 0.5;
  c.life = 2.6;
  c.lifeJitter = 0.8;
  c.sizeStart = 0.2;
  c.sizeEnd = 0.18;
  c.sizeJitter = 0.3;
  c.color = CONFETTI;
  c.alphaStart = 1;
  c.alphaEnd = 0.85;
  c.gravity = 7;
  c.drag = 1.6;
  c.texture = 'square';
  c.spin = 7;
  c.randomRotation = true;
  ps.emit(c);
  c.count = Math.round(count / 4);
  c.life = 1.2;
  c.sizeStart = 0.5;
  c.sizeEnd = 0.05;
  c.color = 0xffffff;
  c.alphaEnd = 0;
  c.gravity = 0;
  c.blending = 'additive';
  c.texture = 'twinkle';
  ps.emit(c);
}
