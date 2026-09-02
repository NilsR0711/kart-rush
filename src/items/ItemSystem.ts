/**
 * ItemSystem – Item-Boxen, Roulette, Item-Einsatz und Projektile
 * (Bananen, grüne/rote Panzer, Bob-ombs) inklusive Kollisionen.
 *
 * Programmiert ausschließlich gegen `IKart` und `Track`.
 * Alle Meshes werden gepoolt; pro Frame werden keine Vektoren alloziert.
 */
import * as THREE from 'three';
import type { IKart, ItemType, Track } from '../core/types';
import { ITEMS, PHYSICS } from '../core/constants';
import { events } from '../core/events';
import { chargesForItem, rollItem } from './itemTable';
import {
  createBananaMesh,
  createBobombMesh,
  createItemBoxMesh,
  createMushroomMesh,
  createShellMesh,
  disposeItemMeshAssets,
  type BobombMesh,
  type ItemBoxMesh,
} from './ItemMeshes';

// ---------------------------------------------------------------------------
// Öffentliche Typen
// ---------------------------------------------------------------------------

/** Typ einer Gefahr auf der Strecke (für die KI-Ausweichlogik). */
export type HazardType = 'banana' | 'greenShell' | 'redShell' | 'bobomb';

/** Momentaufnahme eines aktiven Projektils. Die Vektoren sind Referenzen – nicht verändern! */
export interface HazardInfo {
  type: HazardType;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Kollisionsradius in Metern */
  radius: number;
  /** Kart-ID des Werfers */
  ownerId: string;
  /** Liegt still am Boden (Banane, Bob-omb) */
  stationary: boolean;
}

// ---------------------------------------------------------------------------
// Interne Typen
// ---------------------------------------------------------------------------

type MeshKind = HazardType | 'mushroom';

interface PooledMesh {
  kind: MeshKind;
  object: THREE.Object3D;
  /** Nur bei Bob-ombs: Zugriff auf das blinkende Material. */
  bobomb: BobombMesh | null;
}

interface Projectile {
  active: boolean;
  kind: HazardType;
  mesh: PooledMesh | null;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  ownerId: string;
  age: number;
  lifetime: number;
  /** Verbleibende Wandabpraller (grüner Panzer) */
  bounces: number;
  /** In der Luft (ballistisch) – Banane/Bob-omb nach dem Wurf */
  airborne: boolean;
  /** Zündschnur (Bob-omb) */
  fuse: number;
  /** Zielkart (roter Panzer) */
  target: IKart | null;
  /** Streckenrichtung (roter Panzer): 1 = vorwärts, -1 = rückwärts */
  dirSign: 1 | -1;
  /** Zufällige Ablage-Rotation (Banane) */
  restYaw: number;
  hazard: HazardInfo;
}

type BoxPhase = 'idle' | 'popping' | 'gone' | 'spawning';

interface ItemBox {
  basePosition: THREE.Vector3;
  mesh: ItemBoxMesh;
  phase: BoxPhase;
  /** Restzeit der aktuellen Phase */
  timer: number;
  /** Phasenversatz für die Schwebe-Animation */
  bobPhase: number;
}

interface HeldDisplay {
  kind: MeshKind;
  meshes: PooledMesh[];
  /** Weltposition des gehaltenen Objekts (für das Blocken roter Panzer) */
  position: THREE.Vector3;
}

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** Sekunden, bis ein Projektil seinen eigenen Werfer treffen kann */
const OWNER_IMMUNITY = 0.6;
/** Vertikale Toleranz für Kart-Treffer (fliegende Bananen treffen nicht) */
const HIT_VERTICAL_TOLERANCE = 2.2;
/** Schwebehöhe der Item-Boxen über dem Boden */
const BOX_HOVER = 1.2;
const BOX_POP_TIME = 0.28;
const BOX_SPAWN_TIME = 0.45;
/** Wurfweite der Banane / Bob-omb nach vorn (Meter) */
const THROW_RANGE = 18;
const RED_SHELL_LOOKAHEAD = 12;
const RED_SHELL_HOMING_DISTANCE = 30;
const RED_SHELL_TURN_RATE = 3.2;
const RED_SHELL_HOMING_TURN_RATE = 6.5;
const GROUND_FOLLOW_RATE = 16;
const HELD_BLOCK_RADIUS = 0.75;
const MAX_PROJECTILES = 64;

// Wiederverwendete Hilfsvektoren (keine Allokationen pro Frame)
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function meshKindForItem(item: ItemType): MeshKind | null {
  switch (item) {
    case 'banana':
    case 'greenShell':
    case 'redShell':
    case 'bobomb':
      return item;
    case 'mushroom':
    case 'tripleMushroom':
      return 'mushroom';
    default:
      return null;
  }
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function wrap01(t: number): number {
  return t - Math.floor(t);
}

/** Horizontaler Abstand (XZ) zweier Punkte */
function horizontalDistance(a: THREE.Vector3, b: THREE.Vector3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

// ---------------------------------------------------------------------------
// ItemSystem
// ---------------------------------------------------------------------------

export class ItemSystem {
  /** Der Szene hinzufügen – enthält Boxen, Projektile und gehaltene Items. */
  readonly group = new THREE.Group();

  private readonly track: Track;
  private readonly karts: IKart[];
  private readonly random: () => number;

  private readonly boxes: ItemBox[] = [];
  private readonly pools = new Map<MeshKind, PooledMesh[]>();
  private readonly projectiles: Projectile[] = [];
  /** Laufende Roulettes: Kart-ID → Restzeit */
  private readonly rolls = new Map<string, number>();
  private readonly held = new Map<string, HeldDisplay>();
  private readonly hazards: HazardInfo[] = [];
  private elapsed = 0;

  /**
   * @param track  Strecke (für Boxen-Positionen, Bodenhöhe, Wände)
   * @param karts  Alle Karts des Rennens (Referenz, wird nicht kopiert)
   * @param random Zufallsquelle 0..1 für die Roulette (Standard: Math.random)
   */
  constructor(track: Track, karts: IKart[], random: () => number = Math.random) {
    this.track = track;
    this.karts = karts;
    this.random = random;
    this.group.name = 'ItemSystem';
    this.createBoxes();
  }

  // -------------------------------------------------------------------------
  // Öffentliche API
  // -------------------------------------------------------------------------

  /** Aktive Gefahren (Bananen, Panzer, Bob-ombs). Array wird intern wiederverwendet – nur lesen. */
  getHazards(): readonly HazardInfo[] {
    return this.hazards;
  }

  update(dt: number, elapsed: number): void {
    this.elapsed = elapsed;
    this.updateBoxes(dt);
    this.updateRoulettes(dt);
    this.updateHeldItems();
    this.updateProjectiles(dt);
    this.rebuildHazards();
  }

  /**
   * Setzt das aktuell gehaltene Item eines Karts ein.
   * @param backward true = nach hinten werfen / fallen lassen
   */
  useItem(kart: IKart, backward: boolean): void {
    const state = kart.state;
    const item = state.item;
    if (!item || state.itemRolling || state.finished) return;

    switch (item) {
      case 'banana':
        this.throwOrDrop('banana', kart, backward);
        break;
      case 'bobomb':
        this.throwOrDrop('bobomb', kart, backward);
        break;
      case 'greenShell':
        this.launchGreenShell(kart, backward);
        break;
      case 'redShell':
        this.launchRedShell(kart, backward);
        break;
      case 'mushroom':
      case 'tripleMushroom':
        kart.applyBoost(PHYSICS.MUSHROOM_BOOST_POWER, PHYSICS.MUSHROOM_BOOST_DURATION, 'mushroom');
        break;
      case 'star':
        kart.setInvincible(PHYSICS.STAR_DURATION);
        break;
      case 'lightning':
        this.strikeLightning(kart);
        break;
    }

    this.consumeCharge(kart);
    events.emit('item:use', { kartId: kart.id, item, position: state.position.clone() });
  }

  /** Alles zurücksetzen (Rennneustart): Projektile weg, Boxen sofort da, Roulettes abgebrochen. */
  reset(): void {
    for (const p of this.projectiles) {
      if (p.active) this.destroyProjectile(p);
    }
    this.rolls.clear();
    for (const [, display] of this.held) {
      for (const m of display.meshes) this.releaseMesh(m);
    }
    this.held.clear();
    for (const box of this.boxes) {
      box.phase = 'idle';
      box.timer = 0;
      box.mesh.group.visible = true;
      box.mesh.group.scale.setScalar(1);
    }
    this.hazards.length = 0;
  }

  dispose(): void {
    this.reset();
    for (const list of this.pools.values()) {
      for (const m of list) {
        this.group.remove(m.object);
        if (m.bobomb) {
          m.bobomb.bodyMaterial.dispose();
          const sparkMat = m.bobomb.spark.material;
          if (Array.isArray(sparkMat)) sparkMat.forEach((mat) => mat.dispose());
          else sparkMat.dispose();
        }
      }
    }
    this.pools.clear();
    for (const box of this.boxes) this.group.remove(box.mesh.group);
    this.boxes.length = 0;
    this.projectiles.length = 0;
    this.group.clear();
    disposeItemMeshAssets();
  }

  // -------------------------------------------------------------------------
  // Item-Boxen
  // -------------------------------------------------------------------------

  private createBoxes(): void {
    for (let i = 0; i < this.track.itemBoxSpawns.length; i++) {
      const spawn = this.track.itemBoxSpawns[i];
      const surface = this.track.surfaceAt(spawn);
      const basePosition = new THREE.Vector3(spawn.x, surface.height + BOX_HOVER, spawn.z);
      const mesh = createItemBoxMesh();
      mesh.group.position.copy(basePosition);
      this.group.add(mesh.group);
      this.boxes.push({ basePosition, mesh, phase: 'idle', timer: 0, bobPhase: i * 1.37 });
    }
  }

  private updateBoxes(dt: number): void {
    const t = this.elapsed;
    // Gemeinsames Material: langsamer Regenbogen-Farbverlauf
    if (this.boxes.length > 0) {
      const mat = this.boxes[0].mesh.material;
      mat.color.setHSL(wrap01(t * 0.12), 0.55, 0.68);
    }

    for (const box of this.boxes) {
      const g = box.mesh.group;
      // Schweben & Rotation
      g.position.y = box.basePosition.y + Math.sin(t * 2.1 + box.bobPhase) * 0.14;
      box.mesh.cube.rotation.y += dt * 0.9;
      box.mesh.cube.rotation.x = Math.sin(t * 1.3 + box.bobPhase) * 0.35;
      box.mesh.cube.rotation.z = Math.cos(t * 1.1 + box.bobPhase) * 0.25;

      switch (box.phase) {
        case 'idle':
          this.checkBoxPickup(box);
          break;
        case 'popping': {
          box.timer -= dt;
          const progress = 1 - Math.max(0, box.timer) / BOX_POP_TIME;
          // kurz aufblähen, dann auf null
          const s = progress < 0.35 ? 1 + progress * 1.2 : Math.max(0, 1.42 * (1 - (progress - 0.35) / 0.65));
          g.scale.setScalar(s);
          if (box.timer <= 0) {
            box.phase = 'gone';
            box.timer = ITEMS.BOX_RESPAWN_TIME;
            g.visible = false;
          }
          break;
        }
        case 'gone':
          box.timer -= dt;
          if (box.timer <= 0) {
            box.phase = 'spawning';
            box.timer = BOX_SPAWN_TIME;
            g.visible = true;
            g.scale.setScalar(0.001);
          }
          break;
        case 'spawning': {
          box.timer -= dt;
          const progress = 1 - Math.max(0, box.timer) / BOX_SPAWN_TIME;
          g.scale.setScalar(Math.max(0.001, easeOutBack(progress)));
          if (box.timer <= 0) {
            box.phase = 'idle';
            g.scale.setScalar(1);
          }
          break;
        }
      }
    }
  }

  private checkBoxPickup(box: ItemBox): void {
    const r2 = ITEMS.BOX_RADIUS * ITEMS.BOX_RADIUS;
    for (const kart of this.karts) {
      const s = kart.state;
      if (s.item || s.itemRolling || s.finished || this.rolls.has(kart.id)) continue;
      const dx = s.position.x - box.basePosition.x;
      const dz = s.position.z - box.basePosition.z;
      const dy = s.position.y - box.basePosition.y;
      if (dx * dx + dz * dz > r2 || Math.abs(dy) > 3) continue;

      box.phase = 'popping';
      box.timer = BOX_POP_TIME;
      kart.startItemRoll();
      this.rolls.set(kart.id, ITEMS.ROULETTE_TIME);
      events.emit('item:pickup', { kartId: kart.id, position: box.basePosition.clone() });
      return;
    }
  }

  // -------------------------------------------------------------------------
  // Roulette
  // -------------------------------------------------------------------------

  private updateRoulettes(dt: number): void {
    if (this.rolls.size === 0) return;
    for (const [kartId, remaining] of this.rolls) {
      const next = remaining - dt;
      if (next > 0) {
        this.rolls.set(kartId, next);
        continue;
      }
      this.rolls.delete(kartId);
      const kart = this.findKart(kartId);
      if (!kart) continue;
      const item = rollItem(kart.state.racePosition, this.karts.length, this.random);
      kart.giveItem(item, chargesForItem(item));
      events.emit('item:rollEnd', { kartId, item });
    }
  }

  private findKart(id: string): IKart | null {
    for (const k of this.karts) if (k.id === id) return k;
    return null;
  }

  private consumeCharge(kart: IKart): void {
    if (kart.state.itemCount > 1) kart.state.itemCount -= 1;
    else kart.clearItem();
  }

  // -------------------------------------------------------------------------
  // Gehaltene Items (Follower hinter/um das Kart)
  // -------------------------------------------------------------------------

  private updateHeldItems(): void {
    for (const kart of this.karts) {
      const s = kart.state;
      const wanted = s.item && !s.itemRolling && !s.finished ? meshKindForItem(s.item) : null;
      const wantedCount = wanted === 'mushroom' ? Math.max(1, s.itemCount) : wanted ? 1 : 0;

      let display = this.held.get(kart.id);
      if (!wanted || !display || display.kind !== wanted) {
        if (display) {
          for (const m of display.meshes) this.releaseMesh(m);
          this.held.delete(kart.id);
          display = undefined;
        }
        if (!wanted) continue;
        display = { kind: wanted, meshes: [], position: new THREE.Vector3() };
        this.held.set(kart.id, display);
      }
      while (display.meshes.length > wantedCount) {
        const m = display.meshes.pop();
        if (m) this.releaseMesh(m);
      }
      while (display.meshes.length < wantedCount) {
        const m = this.acquireMesh(wanted);
        m.object.scale.setScalar(wanted === 'mushroom' ? 0.7 : 0.85);
        display.meshes.push(m);
      }

      this.positionHeld(kart, display);
    }

    // Karts, die nicht mehr existieren (z. B. nach Austausch der Kart-Liste)
    for (const [id, display] of this.held) {
      if (!this.findKart(id)) {
        for (const m of display.meshes) this.releaseMesh(m);
        this.held.delete(id);
      }
    }
  }

  private positionHeld(kart: IKart, display: HeldDisplay): void {
    const s = kart.state;
    if (display.kind === 'mushroom') {
      // Pilze kreisen um das Kart
      const n = display.meshes.length;
      for (let i = 0; i < n; i++) {
        const angle = this.elapsed * 2.6 + (i * Math.PI * 2) / n;
        const m = display.meshes[i];
        m.object.position.set(
          s.position.x + Math.cos(angle) * 1.9,
          s.position.y + 0.9 + Math.sin(this.elapsed * 4 + i) * 0.12,
          s.position.z + Math.sin(angle) * 1.9,
        );
        m.object.rotation.set(0, -angle, 0);
      }
      display.position.copy(s.position);
      return;
    }

    // Banane / Panzer / Bob-omb hängen hinter dem Kart
    _a.copy(s.position).addScaledVector(s.forward, -1.75);
    _a.y += 0.35 + Math.sin(this.elapsed * 5) * 0.05;
    display.position.copy(_a);
    const m = display.meshes[0];
    m.object.position.copy(_a);
    m.object.quaternion.copy(s.quaternion);
  }

  // -------------------------------------------------------------------------
  // Item-Einsatz
  // -------------------------------------------------------------------------

  private throwOrDrop(kind: 'banana' | 'bobomb', kart: IKart, backward: boolean): void {
    const s = kart.state;
    const p = this.spawnProjectile(kind, kart.id);
    if (!p) return;

    if (backward) {
      // hinter dem Kart fallen lassen, leicht nach hinten kickend
      p.position.copy(s.position).addScaledVector(s.forward, -(PHYSICS.KART_RADIUS + 1.2));
      p.position.y += 0.4;
      p.velocity.copy(s.forward).multiplyScalar(-2).setY(1.5);
    } else {
      // ballistischer Bogen nach vorn: 45° ergibt Reichweite v²/g
      const v0 = Math.sqrt(THROW_RANGE * PHYSICS.GRAVITY);
      const horizontal = v0 * Math.SQRT1_2 + Math.max(0, s.speed) * 0.6;
      p.position.copy(s.position).addScaledVector(s.forward, PHYSICS.KART_RADIUS + 0.8);
      p.position.y += 1.0;
      p.velocity.copy(s.forward).multiplyScalar(horizontal).setY(v0 * Math.SQRT1_2);
    }
    p.airborne = true;
    p.lifetime = kind === 'banana' ? ITEMS.BANANA_LIFETIME : ITEMS.BOBOMB_FUSE + 6;
    p.fuse = ITEMS.BOBOMB_FUSE;
    p.restYaw = this.random() * Math.PI * 2;
    this.syncMesh(p);
  }

  private launchGreenShell(kart: IKart, backward: boolean): void {
    const s = kart.state;
    const p = this.spawnProjectile('greenShell', kart.id);
    if (!p) return;
    const dir = backward ? -1 : 1;
    p.position.copy(s.position).addScaledVector(s.forward, dir * (PHYSICS.KART_RADIUS + ITEMS.PROJECTILE_RADIUS + 0.4));
    p.velocity.copy(s.forward).setY(0).normalize().multiplyScalar(dir * ITEMS.SHELL_SPEED);
    if (!backward) p.velocity.addScaledVector(s.forward, Math.max(0, s.speed) * 0.25);
    p.bounces = ITEMS.GREEN_SHELL_BOUNCES;
    p.lifetime = ITEMS.SHELL_LIFETIME;
    p.position.y = this.track.surfaceAt(p.position).height;
    this.syncMesh(p);
  }

  private launchRedShell(kart: IKart, backward: boolean): void {
    const s = kart.state;
    const p = this.spawnProjectile('redShell', kart.id);
    if (!p) return;
    const dir: 1 | -1 = backward ? -1 : 1;
    p.dirSign = dir;
    p.target = this.findRedShellTarget(kart, backward);
    p.position.copy(s.position).addScaledVector(s.forward, dir * (PHYSICS.KART_RADIUS + ITEMS.PROJECTILE_RADIUS + 0.4));
    p.velocity.copy(s.forward).setY(0).normalize().multiplyScalar(dir * ITEMS.RED_SHELL_SPEED);
    p.lifetime = ITEMS.SHELL_LIFETIME;
    p.position.y = this.track.surfaceAt(p.position).height;
    this.syncMesh(p);
  }

  /** Nächstes Kart vor (bzw. hinter) dem Werfer nach Gesamtfortschritt. */
  private findRedShellTarget(thrower: IKart, backward: boolean): IKart | null {
    const own = thrower.state.totalProgress;
    let best: IKart | null = null;
    let bestDelta = Infinity;
    for (const k of this.karts) {
      if (k === thrower || k.state.finished) continue;
      const delta = backward ? own - k.state.totalProgress : k.state.totalProgress - own;
      if (delta > 0 && delta < bestDelta) {
        bestDelta = delta;
        best = k;
      }
    }
    return best;
  }

  private strikeLightning(user: IKart): void {
    for (const k of this.karts) {
      if (k === user || k.state.finished) continue;
      if (k.state.invincibleTimer > 0) continue;
      k.applyHit('spin', user.id);
      k.setShrunk(PHYSICS.LIGHTNING_SHRINK_DURATION);
    }
  }

  // -------------------------------------------------------------------------
  // Projektile
  // -------------------------------------------------------------------------

  private spawnProjectile(kind: HazardType, ownerId: string): Projectile | null {
    let p = this.projectiles.find((q) => !q.active);
    if (!p) {
      if (this.projectiles.length >= MAX_PROJECTILES) return null;
      const position = new THREE.Vector3();
      const velocity = new THREE.Vector3();
      p = {
        active: false,
        kind,
        mesh: null,
        position,
        velocity,
        ownerId,
        age: 0,
        lifetime: 0,
        bounces: 0,
        airborne: false,
        fuse: 0,
        target: null,
        dirSign: 1,
        restYaw: 0,
        hazard: { type: kind, position, velocity, radius: ITEMS.PROJECTILE_RADIUS, ownerId, stationary: false },
      };
      this.projectiles.push(p);
    }
    p.active = true;
    p.kind = kind;
    p.ownerId = ownerId;
    p.age = 0;
    p.lifetime = 0;
    p.bounces = 0;
    p.airborne = false;
    p.fuse = 0;
    p.target = null;
    p.dirSign = 1;
    p.restYaw = 0;
    p.velocity.set(0, 0, 0);
    p.hazard.type = kind;
    p.hazard.ownerId = ownerId;
    p.hazard.stationary = false;
    p.mesh = this.acquireMesh(kind);
    p.mesh.object.scale.setScalar(1);
    p.mesh.object.rotation.set(0, 0, 0);
    if (p.mesh.bobomb) p.mesh.bobomb.bodyMaterial.emissiveIntensity = 0;
    return p;
  }

  private destroyProjectile(p: Projectile): void {
    if (!p.active) return;
    p.active = false;
    p.target = null;
    if (p.mesh) {
      this.releaseMesh(p.mesh);
      p.mesh = null;
    }
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.age += dt;

      switch (p.kind) {
        case 'banana':
        case 'bobomb':
          this.updateGroundItem(p, dt);
          break;
        case 'greenShell':
          this.updateGreenShell(p, dt);
          break;
        case 'redShell':
          this.updateRedShell(p, dt);
          break;
      }
      if (!p.active) continue;

      if (p.age >= p.lifetime) {
        if (p.kind === 'bobomb') this.explode(p);
        else this.destroyProjectile(p);
        continue;
      }

      this.collideWithKarts(p);
      if (p.active) this.syncMesh(p);
    }
    this.collideProjectiles();
  }

  /** Banane / Bob-omb: ballistischer Flug, dann liegen bleiben. */
  private updateGroundItem(p: Projectile, dt: number): void {
    if (p.kind === 'bobomb') {
      p.fuse -= dt;
      if (p.fuse <= 0) {
        this.explode(p);
        return;
      }
    }
    const surface = this.track.surfaceAt(p.position);
    if (p.airborne) {
      p.velocity.y -= PHYSICS.GRAVITY * dt;
      p.position.addScaledVector(p.velocity, dt);
      if (p.position.y < PHYSICS.VOID_Y) {
        this.destroyProjectile(p);
        return;
      }
      if (p.position.y <= surface.height && p.velocity.y <= 0) {
        if (surface.type === 'void' || surface.type === 'wall') {
          this.destroyProjectile(p);
          return;
        }
        p.position.y = surface.height;
        p.velocity.set(0, 0, 0);
        p.airborne = false;
        p.hazard.stationary = true;
      }
    } else {
      // Liegend: Bodenhöhe weich nachführen (bewegte Plattformen o. ä.)
      p.position.y += (surface.height - p.position.y) * Math.min(1, dt * GROUND_FOLLOW_RATE);
      if (surface.type === 'void') this.destroyProjectile(p);
    }
  }

  /** Grüner Panzer: gerade Linie, prallt an Streckenwänden und Hindernissen ab. */
  private updateGreenShell(p: Projectile, dt: number): void {
    p.position.addScaledVector(p.velocity, dt);

    const q = this.track.closestPoint(p.position);
    const limit = q.sample.halfWidth - ITEMS.PROJECTILE_RADIUS * 0.5;
    if (Math.abs(q.lateral) > limit) {
      const right = q.sample.right;
      const lateralVel = p.velocity.dot(right);
      // Nur spiegeln, wenn die Geschwindigkeit nach außen zeigt
      if ((q.lateral > 0 && lateralVel > 0) || (q.lateral < 0 && lateralVel < 0)) {
        p.velocity.addScaledVector(right, -2 * lateralVel);
        this.registerBounce(p);
        if (!p.active) return;
      }
      // zurück in die Fahrbahn schieben
      const overshoot = q.lateral - Math.sign(q.lateral) * limit;
      p.position.addScaledVector(right, -overshoot);
    }

    this.bounceOffObstacles(p);
    if (!p.active) return;

    const surface = this.track.surfaceAt(p.position);
    if (surface.type === 'void') {
      this.destroyProjectile(p);
      return;
    }
    if (surface.type === 'wall') {
      // Innere Mauer (nicht durch halfWidth erfasst): komplett umkehren
      p.velocity.multiplyScalar(-1);
      this.registerBounce(p);
      if (!p.active) return;
    }
    this.followGround(p, surface.height, dt);
  }

  private registerBounce(p: Projectile): void {
    p.bounces -= 1;
    events.emit('item:shellBounce', { position: p.position.clone() });
    if (p.bounces < 0) this.destroyProjectile(p);
  }

  /** Hindernisse aus `track.obstacles` als Kugeln behandeln (Boxen ≈ umschließende Kugel). */
  private bounceOffObstacles(p: Projectile): void {
    for (const ob of this.track.obstacles) {
      const r = ob.kind === 'sphere' ? (ob.radius ?? 1) : ob.halfSize ? Math.max(ob.halfSize.x, ob.halfSize.z) : 1;
      const dist = horizontalDistance(p.position, ob.position);
      const minDist = r + ITEMS.PROJECTILE_RADIUS;
      if (dist >= minDist || dist < 1e-4) continue;
      _a.set(p.position.x - ob.position.x, 0, p.position.z - ob.position.z).divideScalar(dist);
      const vn = p.velocity.dot(_a);
      if (vn < 0) {
        p.velocity.addScaledVector(_a, -2 * vn);
        this.registerBounce(p);
        if (!p.active) return;
      }
      p.position.addScaledVector(_a, minDist - dist);
    }
  }

  /** Roter Panzer: folgt der Mittellinie, lenkt nahe am Ziel direkt darauf zu. */
  private updateRedShell(p: Projectile, dt: number): void {
    const speed = ITEMS.RED_SHELL_SPEED;
    const target = p.target;
    let turnRate = RED_SHELL_TURN_RATE;

    // Zielrichtung bestimmen (_b)
    let homing = false;
    if (target && !target.state.finished) {
      const dist = horizontalDistance(p.position, target.state.position);
      if (dist < RED_SHELL_HOMING_DISTANCE) {
        _b.set(target.state.position.x - p.position.x, 0, target.state.position.z - p.position.z);
        if (_b.lengthSq() > 1e-6) {
          _b.normalize();
          homing = true;
          turnRate = RED_SHELL_HOMING_TURN_RATE;
        }
      }
    }
    if (!homing) {
      const q = this.track.closestPoint(p.position);
      const tAhead = wrap01(q.t + (p.dirSign * RED_SHELL_LOOKAHEAD) / Math.max(1, this.track.length));
      const ahead = this.track.sample(tAhead);
      _b.set(ahead.position.x - p.position.x, 0, ahead.position.z - p.position.z);
      if (_b.lengthSq() < 1e-6) _b.copy(q.sample.tangent).multiplyScalar(p.dirSign);
      _b.normalize();
    }

    // Aktuelle Richtung (_a) begrenzt zur Zielrichtung drehen
    _a.copy(p.velocity).setY(0);
    if (_a.lengthSq() < 1e-6) _a.copy(_b);
    _a.normalize();
    const angle = Math.atan2(_a.x * _b.z - _a.z * _b.x, _a.dot(_b));
    const maxTurn = turnRate * dt;
    const turn = THREE.MathUtils.clamp(angle, -maxTurn, maxTurn);
    // Rotation um Y: positiver "angle" = Rechtsdrehung (Uhrzeigersinn von oben)
    _a.applyAxisAngle(_up, -turn);
    p.velocity.copy(_a).multiplyScalar(speed);
    p.position.addScaledVector(p.velocity, dt);

    // Auf der Fahrbahn halten
    const q2 = this.track.closestPoint(p.position);
    const limit = q2.sample.halfWidth - ITEMS.PROJECTILE_RADIUS * 0.5;
    if (Math.abs(q2.lateral) > limit) {
      const overshoot = q2.lateral - Math.sign(q2.lateral) * limit;
      p.position.addScaledVector(q2.sample.right, -overshoot);
    }

    const surface = this.track.surfaceAt(p.position);
    if (surface.type === 'void' || surface.type === 'wall') {
      this.destroyProjectile(p);
      return;
    }
    this.followGround(p, surface.height, dt);
  }

  private followGround(p: Projectile, height: number, dt: number): void {
    p.position.y += (height - p.position.y) * Math.min(1, dt * GROUND_FOLLOW_RATE);
  }

  // -------------------------------------------------------------------------
  // Kollisionen
  // -------------------------------------------------------------------------

  private collideWithKarts(p: Projectile): void {
    const hitRadius = ITEMS.PROJECTILE_RADIUS + PHYSICS.KART_RADIUS;
    const isShell = p.kind === 'greenShell' || p.kind === 'redShell';

    for (const kart of this.karts) {
      const s = kart.state;
      if (s.finished) continue;
      if (kart.id === p.ownerId && p.age < OWNER_IMMUNITY) continue;

      // Gehaltenes Item blockt Panzer, die von hinten kommen
      if (isShell) {
        const display = this.held.get(kart.id);
        if (display && display.kind !== 'mushroom') {
          const fromBehind = p.velocity.dot(s.forward) > 0;
          if (fromBehind && horizontalDistance(p.position, display.position) < ITEMS.PROJECTILE_RADIUS + HELD_BLOCK_RADIUS) {
            this.consumeCharge(kart);
            this.destroyProjectile(p);
            return;
          }
        }
      }

      if (horizontalDistance(p.position, s.position) > hitRadius) continue;
      if (Math.abs(p.position.y - s.position.y) > HIT_VERTICAL_TOLERANCE) continue;

      // Treffer
      if (p.kind === 'bobomb') {
        this.explode(p);
        return;
      }
      if (s.invincibleTimer > 0 || s.stunTimer > 0) {
        // Unverwundbare / bereits getroffene Karts zerstören das Projektil
        this.destroyProjectile(p);
        return;
      }
      kart.applyHit('spin', p.ownerId);
      this.destroyProjectile(p);
      return;
    }
  }

  /** Panzer räumen Bananen, andere Panzer und Bob-ombs ab. */
  private collideProjectiles(): void {
    const minDist = ITEMS.PROJECTILE_RADIUS * 2;
    const n = this.projectiles.length;
    for (let i = 0; i < n; i++) {
      const a = this.projectiles[i];
      if (!a.active) continue;
      for (let j = i + 1; j < n; j++) {
        const b = this.projectiles[j];
        if (!b.active) continue;
        const aShell = a.kind === 'greenShell' || a.kind === 'redShell';
        const bShell = b.kind === 'greenShell' || b.kind === 'redShell';
        if (!aShell && !bShell) continue;
        if (horizontalDistance(a.position, b.position) > minDist) continue;
        if (Math.abs(a.position.y - b.position.y) > HIT_VERTICAL_TOLERANCE) continue;
        this.smash(a);
        this.smash(b);
        if (!a.active) break;
      }
    }
  }

  private smash(p: Projectile): void {
    if (!p.active) return;
    if (p.kind === 'bobomb') this.explode(p);
    else this.destroyProjectile(p);
  }

  private explode(p: Projectile): void {
    if (!p.active) return;
    const center = _c.copy(p.position);
    const ownerId = p.ownerId;
    this.destroyProjectile(p);

    const radius = ITEMS.BOBOMB_RADIUS;
    for (const kart of this.karts) {
      const s = kart.state;
      if (s.finished || s.invincibleTimer > 0) continue;
      if (horizontalDistance(center, s.position) > radius + PHYSICS.KART_RADIUS) continue;
      if (Math.abs(center.y - s.position.y) > radius) continue;
      kart.applyHit('explode', ownerId);
    }
    // Kettenreaktion: andere Projektile im Radius
    for (const other of this.projectiles) {
      if (!other.active) continue;
      if (horizontalDistance(center, other.position) > radius) continue;
      this.smash(other);
    }
    events.emit('item:explode', { position: center.clone(), radius });
  }

  // -------------------------------------------------------------------------
  // Mesh-Synchronisation & Pooling
  // -------------------------------------------------------------------------

  private syncMesh(p: Projectile): void {
    const m = p.mesh;
    if (!m) return;
    const obj = m.object;
    obj.position.copy(p.position);

    switch (p.kind) {
      case 'greenShell':
      case 'redShell': {
        obj.rotation.y += 0.35;
        break;
      }
      case 'banana': {
        if (p.airborne) {
          obj.rotation.x += 0.28;
          obj.rotation.y += 0.11;
        } else {
          obj.rotation.set(0, p.restYaw, 0);
        }
        break;
      }
      case 'bobomb': {
        if (p.airborne) {
          obj.rotation.x += 0.2;
        } else {
          obj.rotation.set(0, p.restYaw, 0);
          // leichtes Wackeln beim Liegen
          obj.rotation.z = Math.sin(this.elapsed * 18) * 0.08;
        }
        if (m.bobomb) {
          // Blinken: umso schneller, je kürzer die Zündschnur
          const urgency = 1 - THREE.MathUtils.clamp(p.fuse / ITEMS.BOBOMB_FUSE, 0, 1);
          const freq = 4 + urgency * 18;
          const blink = Math.sin(this.elapsed * freq) > 0 ? 1 : 0;
          m.bobomb.bodyMaterial.emissiveIntensity = blink * (0.4 + urgency * 1.4);
          const sparkMat = m.bobomb.spark.material;
          if (!Array.isArray(sparkMat) && sparkMat instanceof THREE.MeshStandardMaterial) {
            sparkMat.emissiveIntensity = 1.8 + Math.random() * 1.8;
          }
        }
        break;
      }
    }
  }

  private acquireMesh(kind: MeshKind): PooledMesh {
    let list = this.pools.get(kind);
    if (!list) {
      list = [];
      this.pools.set(kind, list);
    }
    for (const m of list) {
      if (!m.object.visible) {
        m.object.visible = true;
        return m;
      }
    }
    const m = this.createPooledMesh(kind);
    list.push(m);
    this.group.add(m.object);
    return m;
  }

  private releaseMesh(m: PooledMesh): void {
    m.object.visible = false;
  }

  private createPooledMesh(kind: MeshKind): PooledMesh {
    switch (kind) {
      case 'banana':
        return { kind, object: createBananaMesh(), bobomb: null };
      case 'greenShell':
        return { kind, object: createShellMesh(0x2ecc40), bobomb: null };
      case 'redShell':
        return { kind, object: createShellMesh(0xe53935), bobomb: null };
      case 'mushroom':
        return { kind, object: createMushroomMesh(), bobomb: null };
      case 'bobomb': {
        const bobomb = createBobombMesh();
        return { kind, object: bobomb.group, bobomb };
      }
    }
  }

  private rebuildHazards(): void {
    this.hazards.length = 0;
    for (const p of this.projectiles) {
      if (p.active) this.hazards.push(p.hazard);
    }
  }
}
