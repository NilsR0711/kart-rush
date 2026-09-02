/**
 * Zentrale Spielsteuerung: Renderer, Szene, Game-Loop und Phasen-Maschine.
 * Verbindet alle Subsysteme (Strecke, Karts, Items, KI, UI, Audio, VFX).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CharacterDef, GamePhase, HudData, IKart, RaceResult, Track, TrackDef } from './types';
import { EMPTY_INPUT } from './types';
import { events } from './events';
import { CAMERA, CHARACTERS, RACE, TRACKS } from './constants';
import { InputManager } from './input';
import { Kart } from '@/kart/Kart';
import { RaceTracker, getAutopilotInput } from '@/kart/RaceTracker';
import { buildTrack, createTrackLighting, createSky } from '@/track';
import { ItemSystem } from '@/items';
import { AIDriver } from '@/ai';
import { UIManager } from '@/ui';
import { AudioManager } from '@/audio';
import { buildKartModel, KartVisuals, ParticleSystem, CameraRig, PostFX } from '@/vfx';
import type { KartModel } from '@/vfx';

interface RaceSession {
  track: Track;
  lighting: ReturnType<typeof createTrackLighting>;
  sky: THREE.Mesh;
  karts: Kart[];
  player: Kart;
  visuals: KartVisuals[];
  models: KartModel[];
  ai: AIDriver[];
  items: ItemSystem;
  tracker: RaceTracker;
  countdown: number;
  elapsed: number;
  finishCameraTimer: number;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cameraRig: CameraRig;
  private readonly postFX: PostFX;
  private readonly particles: ParticleSystem;
  private readonly input: InputManager;
  private readonly ui: UIManager;
  private readonly audio = new AudioManager();
  private readonly clock = new THREE.Clock();

  private phase: GamePhase = 'boot';
  private session: RaceSession | null = null;
  private selectedCharacter: CharacterDef = CHARACTERS[0];
  private selectedTrack: TrackDef = TRACKS[0];
  private pauseRequested = false;
  private results: RaceResult[] | null = null;
  private lastPlayerBoostSource = false;
  private hudData: HudData = {
    speedKmh: 0, lap: 1, totalLaps: RACE.DEFAULT_LAPS, position: 1, totalKarts: RACE.KART_COUNT,
    raceTime: 0, currentLapTime: 0, bestLapTime: 0, item: null, itemCount: 0, itemRolling: false,
    driftTier: 0, boostActive: false, wrongWay: false, minimapKarts: [],
  };

  constructor(private readonly root: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    root.appendChild(this.renderer.domElement);

    // Neutrales Umgebungslicht für Lack/Chrom-Reflexionen
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.postFX = new PostFX(this.renderer, this.scene, this.cameraRig.camera);
    this.particles = new ParticleSystem(this.scene);
    this.particles.setViewport(window.innerHeight, this.renderer.getPixelRatio());
    this.input = new InputManager();
    this.ui = new UIManager(root);

    window.addEventListener('resize', this.onResize);
    this.input.onPause(() => {
      if (this.phase === 'racing') this.pauseRequested = true;
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyM') this.audio.toggleMute();
    });
    events.on('race:allFinished', ({ results }) => {
      this.results = results;
    });
    events.on('race:lap', ({ isPlayer, lap }) => {
      if (isPlayer && lap === this.selectedTrack.laps) this.audio.setFinalLap(true);
    });
  }

  /** Startet den Hauptablauf: Menü → Auswahl → Rennen → Ergebnis → Menü … */
  async start(): Promise<void> {
    this.scheduleFrame();
    for (;;) {
      this.setPhase('menu');
      this.audio.setMusic('menu');
      await this.ui.showTitle();
      await this.audio.init();
      this.audio.setMusic('menu');

      this.setPhase('characterSelect');
      this.selectedCharacter = await this.ui.showCharacterSelect(CHARACTERS);
      this.setPhase('trackSelect');
      this.selectedTrack = await this.ui.showTrackSelect(TRACKS);

      let again = true;
      while (again) {
        const outcome = await this.runRace();
        again = outcome === 'again';
      }
    }
  }

  private setPhase(phase: GamePhase): void {
    this.phase = phase;
    events.emit('phase:change', { phase });
  }

  // ---------------------------------------------------------------------------
  // Rennen
  // ---------------------------------------------------------------------------

  private async runRace(): Promise<'again' | 'menu'> {
    this.setPhase('loading');
    this.ui.showLoading(`Loading ${this.selectedTrack.name} …`);
    await this.nextFrame();
    this.createSession();
    await this.nextFrame();
    this.ui.hideLoading();

    // Countdown
    this.setPhase('countdown');
    this.audio.setFinalLap(false);
    this.audio.setMusic(this.selectedTrack.theme);
    this.cameraRig.setMode('intro');
    this.ui.showHud();
    const session = this.session!;
    session.countdown = RACE.COUNTDOWN_SECONDS + 1.2;
    session.karts.forEach((k) => (k.timerRunning = false));
    this.audio.setPlayerKartId(session.player.id);
    let lastShown = -1;
    let playerGasAt = -1;
    while (session.countdown > 0) {
      await this.nextFrame();
      const dt = this.lastDt;
      session.countdown -= dt;
      const shown = Math.ceil(session.countdown);
      if (shown <= RACE.COUNTDOWN_SECONDS && shown !== lastShown) {
        lastShown = shown;
        this.ui.showCountdown(shown);
        events.emit('race:countdown', { value: shown });
      }
      const input = this.input.getInput();
      if (input.throttle > 0.5 && playerGasAt < 0) playerGasAt = session.countdown;
      else if (input.throttle <= 0.5) playerGasAt = -1;
      session.player.setInput(EMPTY_INPUT);
      session.ai.forEach((ai) => ai.kart.setInput(ai.getStartInput(session.countdown)));
    }
    this.ui.showCountdown(0);
    events.emit('race:countdown', { value: 0 });
    this.setPhase('racing');
    this.cameraRig.setMode('chase');
    session.karts.forEach((k) => (k.timerRunning = true));
    events.emit('race:start', {});

    // Startboost: früh genug, aber nicht zu früh Gas gegeben
    if (playerGasAt > 0 && playerGasAt <= RACE.START_BOOST_WINDOW) {
      session.player.applyBoost(RACE.START_BOOST_POWER, RACE.START_BOOST_DURATION, 'start');
    } else if (playerGasAt > RACE.START_BOOST_WINDOW) {
      session.player.applyHit('spin');
    }
    for (const ai of session.ai) {
      const at = ai.startGasAt;
      if (at > 0 && at <= RACE.START_BOOST_WINDOW) ai.kart.applyBoost(RACE.START_BOOST_POWER, RACE.START_BOOST_DURATION, 'start');
    }

    // Rennen läuft
    this.results = null;
    for (;;) {
      await this.nextFrame();
      if (this.pauseRequested) {
        this.pauseRequested = false;
        this.setPhase('paused');
        const choice = await this.ui.showPause();
        if (choice === 'restart') {
          this.destroySession();
          return 'again';
        }
        if (choice === 'quit') {
          this.destroySession();
          return 'menu';
        }
        this.setPhase('racing');
      }
      if (this.results) break;
    }

    this.setPhase('finished');
    this.cameraRig.setMode('finish');
    this.audio.setMusic('results');
    this.ui.hideHud();
    const choice = await this.ui.showResults(this.results, session.player.id);
    this.destroySession();
    return choice;
  }

  private createSession(): void {
    const track = buildTrack(this.selectedTrack, this.renderer);
    const lighting = createTrackLighting(this.selectedTrack.theme);
    const sky = createSky(this.selectedTrack.theme);
    this.scene.add(track.group, lighting.group, sky);
    this.scene.fog = lighting.fog;
    this.scene.background = lighting.background;

    // Fahrerfeld: Spieler + KI mit den übrigen Charakteren
    const others = CHARACTERS.filter((c) => c.id !== this.selectedCharacter.id);
    const roster: CharacterDef[] = [this.selectedCharacter, ...others].slice(0, RACE.KART_COUNT);
    const karts: Kart[] = [];
    const models: KartModel[] = [];
    const visuals: KartVisuals[] = [];
    const ai: AIDriver[] = [];
    roster.forEach((character, i) => {
      const isPlayer = i === 0;
      const kart = new Kart(`kart-${character.id}`, character, isPlayer);
      // Spieler startet in der Mitte des Feldes, KI verteilt sich um ihn herum
      const slotIndex = isPlayer ? Math.min(3, track.startSlots.length - 1) : i <= 3 ? i - 1 : i;
      kart.reset(track.startSlots[slotIndex % track.startSlots.length], 1);
      const model = buildKartModel(character);
      const visual = new KartVisuals(kart, model);
      this.particles.attachKart(kart, model);
      this.scene.add(kart.group);
      karts.push(kart);
      models.push(model);
      visuals.push(visual);
      if (!isPlayer) {
        const difficulty = i % 3 === 0 ? 'hard' : i % 3 === 1 ? 'medium' : 'easy';
        ai.push(new AIDriver(kart, track, difficulty, i * 7919));
      }
    });

    const items = new ItemSystem(track, karts);
    this.scene.add(items.group);
    const tracker = new RaceTracker(karts, track, this.selectedTrack.laps);
    const player = karts[0];

    this.cameraRig.setTarget(player);
    this.cameraRig.setGroundQuery((pos) => track.surfaceAt(pos).height);
    this.ui.setMinimapTrack(track.minimap.points);
    this.hudData.totalLaps = this.selectedTrack.laps;
    this.hudData.totalKarts = karts.length;

    this.session = { track, lighting, sky, karts, player, visuals, models, ai, items, tracker, countdown: 0, elapsed: 0, finishCameraTimer: 0 };
  }

  private destroySession(): void {
    const s = this.session;
    if (!s) return;
    this.scene.remove(s.track.group, s.lighting.group, s.sky, s.items.group);
    s.karts.forEach((k) => this.scene.remove(k.group));
    s.visuals.forEach((v) => v.dispose());
    s.models.forEach((m) => m.dispose());
    s.items.dispose();
    s.track.dispose();
    s.karts.forEach((k) => this.particles.detachKart(k));
    this.particles.clear();
    this.scene.fog = null;
    this.scene.background = null;
    this.session = null;
    this.results = null;
  }

  // ---------------------------------------------------------------------------
  // Frame-Loop
  // ---------------------------------------------------------------------------

  private lastDt = 1 / 60;
  private frameWaiters: Array<() => void> = [];

  /**
   * Nächsten Frame planen: normalerweise per requestAnimationFrame; wenn der Tab
   * unsichtbar ist (rAF pausiert), per setTimeout, damit Ablauf-Logik nicht hängt.
   */
  private scheduleFrame(): void {
    if (typeof document !== 'undefined' && document.hidden) {
      window.setTimeout(this.frame, 1000 / 30);
    } else {
      requestAnimationFrame(this.frame);
    }
  }

  /** Promise, das mit dem nächsten Game-Frame aufgelöst wird. */
  private nextFrame(): Promise<void> {
    return new Promise((resolve) => this.frameWaiters.push(resolve));
  }

  private readonly frame = (): void => {
    this.scheduleFrame();
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    this.lastDt = dt;
    if (this.frameWaiters.length) {
      const waiters = this.frameWaiters;
      this.frameWaiters = [];
      waiters.forEach((w) => w());
    }
    this.input.update();
    const s = this.session;

    if (s) {
      s.elapsed += dt;
      const simulate = this.phase === 'racing' || this.phase === 'finished' || this.phase === 'countdown';
      if (simulate) {
        if (this.phase === 'racing') {
          if (s.player.state.finished) {
            s.player.setInput(getAutopilotInput(s.player, s.track));
          } else {
            const input = this.input.getInput();
            if (input.useItem && s.player.state.item && !s.player.state.itemRolling) {
              s.items.useItem(s.player, input.itemBackward);
            }
            s.player.setInput(input);
          }
          for (const ai of s.ai) {
            ai.update(dt, s.karts, s.items);
            const st = ai.kart.state;
            if (ai.lastInput.useItem && st.item && !st.itemRolling) s.items.useItem(ai.kart, ai.lastInput.itemBackward);
          }
        } else if (this.phase === 'finished') {
          s.karts.forEach((k) => k.setInput(getAutopilotInput(k, s.track)));
        }
        const kartsAsIKart: IKart[] = s.karts;
        s.karts.forEach((k) => k.update(dt, s.track, kartsAsIKart));
        if (this.phase !== 'countdown') {
          s.items.update(dt, s.elapsed);
          s.tracker.update(dt);
        }
      }
      s.track.update(dt, s.elapsed);
      s.lighting.updateShadowTarget(s.player.state.position);
      s.visuals.forEach((v) => v.update(dt, s.elapsed));
      this.updateHud(s);
      this.audio.setListenerPosition(s.player.state.position);
      const ps = s.player.state;
      this.audio.update(dt, {
        speed: Math.abs(ps.speed), maxSpeed: s.player.baseMaxSpeed * Math.max(1, ps.boostPower), boostActive: ps.boostTimer > 0,
        isDrifting: ps.isDrifting, driftTier: ps.driftTier, surface: ps.surface, isGrounded: ps.isGrounded,
      });
      this.cameraRig.update(dt, this.input.getInput().lookBack && this.phase === 'racing');
      this.postFX.setBoost(Math.max(this.cameraRig.boostIntensity, ps.boostTimer > 0 ? 0.5 : 0));
    } else {
      this.cameraRig.update(dt, false);
    }

    this.particles.update(dt, this.cameraRig.camera);
    this.postFX.render(dt);
  };

  private updateHud(s: RaceSession): void {
    const p = s.player.state;
    const h = this.hudData;
    h.speedKmh = Math.abs(p.speed) * 3.6 * 1.6; // Anzeige-Skalierung für gefühlte Geschwindigkeit
    h.lap = Math.min(p.lap, h.totalLaps);
    h.position = p.racePosition;
    h.raceTime = p.raceTime;
    const lapStart = p.lapTimes.reduce((a, b) => a + b, 0);
    h.currentLapTime = Math.max(0, p.raceTime - lapStart);
    h.bestLapTime = p.lapTimes.length ? Math.min(...p.lapTimes) : 0;
    h.item = p.item;
    h.itemCount = p.itemCount;
    h.itemRolling = p.itemRolling;
    h.driftTier = p.isDrifting ? p.driftTier : 0;
    h.boostActive = p.boostTimer > 0;
    h.wrongWay = p.wrongWay;
    h.minimapKarts.length = 0;
    for (const k of s.karts) {
      const m = s.track.minimap.toMinimap(k.state.position.x, k.state.position.z);
      h.minimapKarts.push({ x: m.x, y: m.y, color: k.state.character.color, isPlayer: k.state.isPlayer });
    }
    if (this.phase === 'racing' || this.phase === 'countdown') this.ui.updateHud(h);
  }

  private readonly onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.cameraRig.resize(w / h);
    this.postFX.resize(w, h);
    this.particles.setViewport(h, this.renderer.getPixelRatio());
  };
}

