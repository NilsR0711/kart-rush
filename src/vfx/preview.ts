/**
 * VFX-Showcase (vfx-preview.html) – eigenständige Szene ohne Abhängigkeit zu
 * Physik/Track: alle 8 Kart-Modelle auf einem Drehteller, ein Mock-Kart fährt
 * im Kreis mit gefaktem Visual-State (Drift, Boost, Sprung, Off-Road) und alle
 * 3 Sekunden wird ein Spiel-Event ausgelöst.
 *
 * Tasten: 1 Chase · 2 Intro · 3 Finish · T Drehteller-Ansicht · L Rückblick (halten)
 *         Q Qualität wechseln · Leertaste Event sofort auslösen
 * URL:    ?view=turntable  startet in der Drehteller-Ansicht
 */
import * as THREE from 'three';
import type { CharacterDef, HitKind, IKart, ItemType, KartInput, KartState, StartSlot, Track } from '../core/types';
import { CHARACTERS, PHYSICS } from '../core/constants';
import { events } from '../core/events';
import { buildKartModel } from './KartModelFactory';
import { KartVisuals } from './KartVisuals';
import { ParticleSystem } from './ParticleSystem';
import { CameraRig } from './CameraRig';
import { PostFX, type PostFXQuality } from './PostFX';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ---------------------------------------------------------------------------
// Mock-Kart
// ---------------------------------------------------------------------------

function createState(character: CharacterDef, id: string, isPlayer: boolean): KartState {
  return {
    id,
    isPlayer,
    character,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    velocity: new THREE.Vector3(),
    speed: 0,
    steer: 0,
    forward: new THREE.Vector3(0, 0, 1),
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
    visual: { lean: 0, pitch: 0, steerAngle: 0, wheelSpin: 0, hopHeight: 0, spinAngle: 0, flipAngle: 0, squash: 1, scale: 1 },
  };
}

/** Fährt im Kreis und spielt eine feste Choreografie aus Drift/Boost/Sprung ab */
class MockKart implements IKart {
  readonly id: string;
  readonly state: KartState;
  readonly group = new THREE.Group();

  private angle = 0;
  private readonly radius = 17;
  private time = 0;
  private jumpTimer = -1;
  private stunProgress = 0;
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(character: CharacterDef) {
    this.id = 'player';
    this.state = createState(character, this.id, true);
  }

  /** Choreografie-Update (ersetzt die Physik) */
  tick(dt: number): void {
    const s = this.state;
    const v = s.visual;
    this.time += dt;
    const cycle = this.time % 9;

    // Drift-Phase 1.5..5.5 s, Boost bei 5.5 s, Tier steigt mit der Zeit
    const drifting = cycle > 1.5 && cycle < 5.5;
    if (drifting && !s.isDrifting) events.emit('kart:driftStart', { kartId: this.id, direction: -1 });
    if (!drifting && s.isDrifting) {
      s.boostTimer = PHYSICS.DRIFT_BOOST_DURATION[2];
      s.boostPower = PHYSICS.DRIFT_BOOST_POWER[2];
      events.emit('kart:boost', { kartId: this.id, power: s.boostPower, duration: s.boostTimer, source: 'drift' });
    }
    s.isDrifting = drifting;
    s.driftDirection = drifting ? -1 : 0;
    const driftTime = cycle - 1.5;
    s.driftTier = drifting ? (driftTime > 3.2 ? 3 : driftTime > 2.0 ? 2 : driftTime > 0.9 ? 1 : 0) : 0;
    s.driftCharge = drifting ? (driftTime % 1) : 0;

    // Sprung alle 9 s bei cycle ≈ 7
    if (cycle > 7 && cycle < 7.05 && this.jumpTimer < 0) this.jumpTimer = 0;
    let airHeight = 0;
    if (this.jumpTimer >= 0) {
      this.jumpTimer += dt;
      const t = this.jumpTimer / 1.1;
      airHeight = Math.max(0, 4 * 2.2 * t * (1 - t));
      if (t >= 1) {
        this.jumpTimer = -1;
        events.emit('kart:land', { kartId: this.id, impact: 14 });
      }
    }
    s.isGrounded = airHeight <= 0.01;

    // Geschwindigkeit
    const base = 24;
    const boostMul = s.boostTimer > 0 ? s.boostPower : 1;
    const stunMul = s.stunTimer > 0 ? 0.3 : 1;
    s.speed = base * boostMul * stunMul * (s.surface === 'offroad' ? 0.65 : 1);
    if (s.boostTimer > 0) s.boostTimer = Math.max(0, s.boostTimer - dt);

    // Kreisbahn (gegen den Uhrzeigersinn → Linkskurve)
    const omega = s.speed / this.radius;
    this.angle += omega * dt;
    const a = this.angle;
    s.position.set(Math.cos(a) * this.radius, airHeight, -Math.sin(a) * this.radius);
    // Tangente
    s.forward.set(-Math.sin(a), 0, -Math.cos(a)).normalize();
    // Beim Drift zeigt die Nase weiter nach innen als die Bewegungsrichtung
    const slip = drifting ? 0.45 : 0;
    const yaw = Math.atan2(s.forward.x, s.forward.z) + slip;
    s.quaternion.setFromAxisAngle(this.yAxis, yaw);
    s.forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    s.velocity.set(-Math.sin(a), 0, -Math.cos(a)).multiplyScalar(s.speed);
    s.steer = drifting ? -0.9 : -0.35;
    // Off-Road-Sektor
    const sector = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const newSurface = sector > 3.6 && sector < 4.6 ? 'offroad' : 'road';
    if (newSurface !== s.surface) {
      s.surface = newSurface;
      events.emit('kart:surface', { kartId: this.id, surface: newSurface });
    }

    // Stun-Animationen
    if (s.stunTimer > 0) {
      s.stunTimer = Math.max(0, s.stunTimer - dt);
      this.stunProgress += dt;
      const dur = s.stunKind === 'spin' ? PHYSICS.STUN_SPIN : s.stunKind === 'flip' ? PHYSICS.STUN_FLIP : s.stunKind === 'squash' ? PHYSICS.STUN_SQUASH : PHYSICS.STUN_EXPLODE;
      const p = Math.min(1, this.stunProgress / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      v.spinAngle = s.stunKind === 'spin' || s.stunKind === 'explode' ? ease * Math.PI * 4 : 0;
      v.flipAngle = s.stunKind === 'flip' ? ease * Math.PI * 2 : 0;
      v.squash = s.stunKind === 'squash' ? 0.35 + 0.65 * p : 1;
      if (s.stunKind === 'explode') s.position.y += Math.sin(p * Math.PI) * 2.5;
      if (s.stunTimer === 0) {
        s.stunKind = null;
        v.spinAngle = 0;
        v.flipAngle = 0;
        v.squash = 1;
      }
    }
    if (s.invincibleTimer > 0) s.invincibleTimer = Math.max(0, s.invincibleTimer - dt);
    if (s.shrinkTimer > 0) {
      s.shrinkTimer = Math.max(0, s.shrinkTimer - dt);
      v.scale += (0.55 - v.scale) * Math.min(1, dt * 8);
    } else {
      v.scale += (1 - v.scale) * Math.min(1, dt * 6);
    }

    // Visual-State
    const targetLean = (drifting ? -0.14 : -0.05) + (s.boostTimer > 0 ? 0 : 0);
    v.lean += (targetLean - v.lean) * Math.min(1, dt * 6);
    v.pitch += ((s.boostTimer > 0 ? -0.06 : 0) - v.pitch) * Math.min(1, dt * 5);
    v.steerAngle = s.steer * 0.45;
    v.wheelSpin += (s.speed / 0.3) * dt;
    const hop = drifting && driftTime < 0.35 ? Math.sin((driftTime / 0.35) * Math.PI) * 0.5 : 0;
    v.hopHeight = hop;

    this.group.position.copy(s.position);
    this.group.quaternion.copy(s.quaternion);
    s.raceTime += dt;
  }

  // --- IKart (im Showcase nicht benötigt) ----------------------------------
  setInput(_input: KartInput): void {}
  update(_dt: number, _track: Track, _others: IKart[]): void {}
  applyHit(kind: HitKind): void {
    const s = this.state;
    s.stunKind = kind;
    s.stunTimer = kind === 'spin' ? PHYSICS.STUN_SPIN : kind === 'flip' ? PHYSICS.STUN_FLIP : kind === 'squash' ? PHYSICS.STUN_SQUASH : PHYSICS.STUN_EXPLODE;
    this.stunProgress = 0;
    events.emit('kart:hit', { kartId: this.id, kind, position: s.position.clone() });
  }
  applyBoost(power: number, duration: number, source: 'drift' | 'mushroom' | 'pad' | 'star' | 'start'): void {
    this.state.boostTimer = duration;
    this.state.boostPower = power;
    events.emit('kart:boost', { kartId: this.id, power, duration, source });
  }
  setInvincible(duration: number): void {
    this.state.invincibleTimer = duration;
  }
  setShrunk(duration: number): void {
    this.state.shrinkTimer = duration;
  }
  startItemRoll(): void {}
  giveItem(_item: ItemType): void {}
  clearItem(): void {}
  reset(_slot: StartSlot): void {}
  respawn(_track: Track): void {}
  dispose(): void {}
}

// ---------------------------------------------------------------------------
// Szene
// ---------------------------------------------------------------------------

function groundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7cb342';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#8bc34a';
  for (let i = 0; i < 400; i++) {
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 6, 2 + Math.random() * 3);
  }
  ctx.fillStyle = 'rgba(60,110,40,0.5)';
  for (let i = 0; i < 200; i++) {
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function roadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4a4d55';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    const g = 60 + Math.random() * 40;
    ctx.fillStyle = `rgb(${g},${g},${g + 6})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const app = document.getElementById('app')!;
const hud = document.getElementById('hud')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
scene.fog = new THREE.Fog(0x9fdcff, 60, 220);
// Environment-Map für Reflexionen (Chrom, Lack)
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;
pmrem.dispose();

// Licht
const hemi = new THREE.HemisphereLight(0xcfe9ff, 0x5a7a3a, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
sun.position.set(30, 45, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -45;
sun.shadow.camera.right = 45;
sun.shadow.camera.top = 45;
sun.shadow.camera.bottom = -45;
sun.shadow.camera.near = 5;
sun.shadow.camera.far = 140;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.02;
scene.add(sun);

// Boden + Straßenring
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const road = new THREE.Mesh(new THREE.RingGeometry(12.5, 21.5, 96, 1, 0, Math.PI * 2), new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.95 }));
road.rotation.x = -Math.PI / 2;
road.position.y = 0.01;
road.receiveShadow = true;
scene.add(road);
// Off-Road-Sektor (Sand) über der Straße
const sand = new THREE.Mesh(new THREE.RingGeometry(12.5, 21.5, 24, 1, -4.6, 1.0), new THREE.MeshStandardMaterial({ color: 0xc9b380, roughness: 1 }));
sand.rotation.x = -Math.PI / 2;
sand.position.y = 0.02;
sand.receiveShadow = true;
scene.add(sand);
// Randstreifen rot/weiß
const curbMat = [new THREE.MeshStandardMaterial({ color: 0xe53935 }), new THREE.MeshStandardMaterial({ color: 0xfafafa })];
for (const r of [12.2, 21.8]) {
  for (let i = 0; i < 48; i++) {
    const seg = new THREE.Mesh(new THREE.RingGeometry(r - 0.3, r + 0.3, 4, 1, (i / 48) * Math.PI * 2, (Math.PI * 2) / 48), curbMat[i % 2]);
    seg.rotation.x = -Math.PI / 2;
    seg.position.y = 0.015;
    seg.receiveShadow = true;
    scene.add(seg);
  }
}

// Drehteller mit allen 8 Karts
const turntable = new THREE.Group();
turntable.position.set(0, 0, 0);
scene.add(turntable);
const pedestalMat = new THREE.MeshStandardMaterial({ color: 0xb0bec5, roughness: 0.7, metalness: 0.05 });
const showcaseModels = CHARACTERS.map((ch, i) => {
  const model = buildKartModel(ch);
  const holder = new THREE.Group();
  const ang = (i / CHARACTERS.length) * Math.PI * 2;
  const r = 6.5;
  holder.position.set(Math.cos(ang) * r, 0.3, Math.sin(ang) * r);
  holder.rotation.y = -ang + Math.PI / 2;
  holder.add(model.root);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.3, 24), pedestalMat);
  pedestal.position.y = -0.15;
  pedestal.receiveShadow = true;
  pedestal.castShadow = true;
  holder.add(pedestal);
  turntable.add(holder);
  // Beispiel-Pose: Vorderräder leicht eingeschlagen
  model.steerPivots.l.rotation.y = 0.2;
  model.steerPivots.r.rotation.y = 0.2;
  model.steeringWheel.rotation.y = 0.5;
  return model;
});
const plate = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.3, 0.25, 48), new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.7 }));
plate.position.y = 0.12;
plate.receiveShadow = true;
turntable.add(plate);

// Mock-Kart + VFX
const player = new MockKart(CHARACTERS[0]);
scene.add(player.group);
const playerModel = buildKartModel(player.state.character);
const visuals = new KartVisuals(player, playerModel);
const particles = new ParticleSystem(scene, 4000);
particles.attachKart(player, playerModel);

const rig = new CameraRig(window.innerWidth / window.innerHeight);
rig.setTarget(player);
rig.setGroundQuery(() => 0);
const postfx = new PostFX(renderer, scene, rig.camera);

// Freie Kamera für den Drehteller
const freeCam = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
const viewParam = new URLSearchParams(location.search).get('view');
let view: 'chase' | 'turntable' | 'closeup' = viewParam === 'turntable' ? 'turntable' : viewParam === 'closeup' ? 'closeup' : 'chase';
/** Nahaufnahme: Index des Drehteller-Karts (URL ?kart=N) */
const closeupIndex = Math.min(CHARACTERS.length - 1, Math.max(0, Number(new URLSearchParams(location.search).get('kart') ?? 0)));
let lookBack = false;
const qualities: PostFXQuality[] = ['high', 'medium', 'low'];
let qualityIdx = 0;

// ---------------------------------------------------------------------------
// Events alle 3 s
// ---------------------------------------------------------------------------

const eventScript: Array<{ name: string; fire: () => void }> = [
  { name: 'kart:hit spin', fire: () => player.applyHit('spin') },
  { name: 'item:pickup', fire: () => events.emit('item:pickup', { kartId: player.id, position: player.state.position.clone().add(new THREE.Vector3(0, 1.2, 0)) }) },
  { name: 'kart:collide', fire: () => events.emit('kart:collide', { kartId: player.id, otherId: null, impulse: 12, position: player.state.position.clone().add(new THREE.Vector3(0, 0.5, 0)) }) },
  { name: 'item:explode', fire: () => events.emit('item:explode', { position: player.state.position.clone().addScaledVector(player.state.forward, -6), radius: 7 }) },
  { name: 'kart:hit flip', fire: () => player.applyHit('flip') },
  { name: 'item:shellBounce', fire: () => events.emit('item:shellBounce', { position: player.state.position.clone().addScaledVector(player.state.forward, 4) }) },
  { name: 'star', fire: () => { player.setInvincible(PHYSICS.STAR_DURATION); events.emit('item:use', { kartId: player.id, item: 'star', position: player.state.position.clone() }); } },
  { name: 'kart:hit squash', fire: () => player.applyHit('squash') },
  { name: 'mushroom boost', fire: () => player.applyBoost(PHYSICS.MUSHROOM_BOOST_POWER, PHYSICS.MUSHROOM_BOOST_DURATION, 'mushroom') },
  { name: 'lightning (ai uses)', fire: () => { events.emit('item:use', { kartId: 'ai-1', item: 'lightning', position: new THREE.Vector3() }); player.setShrunk(PHYSICS.LIGHTNING_SHRINK_DURATION); } },
  { name: 'kart:hit explode', fire: () => player.applyHit('explode') },
  { name: 'race:finish', fire: () => events.emit('race:finish', { kartId: player.id, position: 1, time: 95.3, isPlayer: true }) },
  { name: 'respawn-blink', fire: () => player.setInvincible(1.5) },
];
/** URL ?first=<Event-Name-Präfix> startet die Event-Reihe bei diesem Event */
const firstParam = new URLSearchParams(location.search).get('first');
let eventIdx = Math.max(0, firstParam ? eventScript.findIndex((e) => e.name.startsWith(firstParam)) : 0);
let eventTimer = 2;
let lastEvent = '–';
function fireNext(): void {
  const ev = eventScript[eventIdx % eventScript.length];
  eventIdx++;
  lastEvent = ev.name;
  ev.fire();
}

window.addEventListener('keydown', (e) => {
  switch (e.key) {
    case '1': view = 'chase'; rig.setMode('chase'); break;
    case '2': view = 'chase'; rig.setMode('intro'); break;
    case '3': view = 'chase'; rig.setMode('finish'); break;
    case 't': case 'T': view = view === 'turntable' ? 'chase' : 'turntable'; break;
    case 'c': case 'C': view = view === 'closeup' ? 'chase' : 'closeup'; break;
    case 'l': case 'L': lookBack = true; break;
    case 'q': case 'Q': qualityIdx = (qualityIdx + 1) % qualities.length; postfx.setQuality(qualities[qualityIdx]); break;
    case ' ': fireNext(); break;
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'l' || e.key === 'L') lookBack = false;
});

function onResize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  rig.resize(w / h);
  freeCam.aspect = w / h;
  freeCam.updateProjectionMatrix();
  postfx.resize(w, h);
  particles.setViewport(h, renderer.getPixelRatio());
}
window.addEventListener('resize', onResize);
onResize();

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();
let elapsed = 0;
let fpsAcc = 0;
let fpsFrames = 0;
let fps = 0;

/** rAF pausiert in versteckten Tabs – dann per Timer weiterlaufen (Showcase/Screenshots) */
function scheduleFrame(): void {
  if (document.hidden) window.setTimeout(safeFrame, 16);
  else requestAnimationFrame(safeFrame);
}

function frame(): void {
  scheduleFrame();
  tickFrame(Math.min(0.05, clock.getDelta()), true);
}

/** Ein Simulations-Schritt; `render=false` überspringt das Rendern (für Test-Automation) */
function tickFrame(dt: number, render: boolean): void {
  elapsed += dt;

  player.tick(dt);
  if (view !== 'closeup') turntable.rotation.y += dt * 0.25;
  for (const m of showcaseModels) {
    m.wheels.fl.rotation.x += dt * 2;
    m.wheels.fr.rotation.x += dt * 2;
    m.wheels.rl.rotation.x += dt * 2;
    m.wheels.rr.rotation.x += dt * 2;
  }

  eventTimer -= dt;
  if (eventTimer <= 0) {
    eventTimer = 3;
    fireNext();
  }

  visuals.update(dt, elapsed);
  rig.update(dt, lookBack);

  let cam: THREE.PerspectiveCamera;
  if (view === 'turntable') {
    const a = elapsed * 0.15;
    freeCam.position.set(Math.cos(a) * 15, 6.5, Math.sin(a) * 15);
    freeCam.lookAt(0, 1.0, 0);
    cam = freeCam;
  } else if (view === 'closeup') {
    // Kamera kreist eng um ein Drehteller-Kart
    turntable.rotation.y = 0;
    const holder = showcaseModels[closeupIndex].root.parent!;
    const a = elapsed * 0.4 + Math.PI * 0.25;
    freeCam.position.set(holder.position.x + Math.cos(a) * 3.6, 1.9, holder.position.z + Math.sin(a) * 3.6);
    freeCam.lookAt(holder.position.x, 0.9, holder.position.z);
    cam = freeCam;
  } else {
    cam = rig.camera;
  }
  scene.updateMatrixWorld();
  postfx.setCamera(cam);
  particles.update(dt, cam);
  postfx.setBoost(view === 'chase' ? rig.boostIntensity : 0);
  if (!render) return;
  postfx.render(dt);

  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }
  const s = player.state;
  hud.textContent =
    `Kart Rush – VFX Preview\n` +
    `FPS ${fps}   Partikel ${particles.aliveCount}   Qualität ${qualities[qualityIdx]}\n` +
    `Kamera ${view === 'turntable' ? 'Drehteller' : view === 'closeup' ? 'Nahaufnahme' : rig.currentMode}   Speed ${s.speed.toFixed(0)} m/s\n` +
    `Drift ${s.isDrifting ? `Tier ${s.driftTier}` : '–'}   Boost ${s.boostTimer > 0 ? s.boostTimer.toFixed(1) + 's' : '–'}   Surface ${s.surface}\n` +
    `Stun ${s.stunKind ?? '–'}   Stern ${s.invincibleTimer > 0 ? s.invincibleTimer.toFixed(1) + 's' : '–'}\n` +
    `Letztes Event: ${lastEvent}   (nächstes in ${eventTimer.toFixed(1)}s)\n` +
    `[1] Chase [2] Intro [3] Finish [T] Drehteller [C] Nahaufnahme [L] Rückblick [Q] Qualität [Space] Event`;
}

/** Test-Hook: Simulation um `seconds` vorspulen (ohne Rendern), dann einmal rendern */
declare global {
  interface Window {
    __vfxAdvance?: (seconds: number) => void;
  }
}
window.__vfxAdvance = (seconds: number): void => {
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < steps - 1; i++) tickFrame(1 / 60, false);
  tickFrame(1 / 60, true);
  clock.getDelta();
};

function safeFrame(): void {
  try {
    frame();
  } catch (err) {
    console.error('[VFX Preview] Fehler im Frame:', err);
    hud.textContent = `FEHLER: ${err instanceof Error ? err.stack ?? err.message : String(err)}`;
  }
}
scheduleFrame();
