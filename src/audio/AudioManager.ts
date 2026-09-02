/**
 * AudioManager – komplette prozedurale Klanglandschaft (WebAudio, keine Samples).
 * Motor, SFX über den Event-Bus, Step-Sequencer-Musik, Busse und Kompressor.
 */
import { events } from '../core/events';
import { EngineSound, type EnginePlayerState } from './engine';
import { MusicPlayer } from './music';
import { SfxPlayer } from './sfx';
import { resetNoiseCache } from './synth';
import type { MusicThemeName } from './themes';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Referenzabstand: darunter volle Lautstärke, darüber 1/d-Abfall */
const REF_DISTANCE = 14;
/** Ab hier ist nichts mehr zu hören */
const MAX_DISTANCE = 140;
/** Motor verstummt, wenn so lange kein update() kam (Menüs, Pause) */
const ENGINE_IDLE_TIMEOUT_MS = 350;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private engine: EngineSound | null = null;
  private music: MusicPlayer | null = null;
  private sfx: SfxPlayer | null = null;

  private muted = false;
  private volumes = { master: 0.8, music: 0.5, sfx: 0.9 };
  private pendingTheme: MusicThemeName | null = null;
  private finalLap = false;
  private listener: Vec3Like = { x: 0, y: 0, z: 0 };
  private playerKartId: string | null = null;
  private lastEngineUpdate = 0;
  private engineActive = false;
  private watchdog = 0;
  private readonly unsubscribe: Array<() => void> = [];
  private disposed = false;

  constructor() {
    this.subscribeEvents();
    this.watchdog = window.setInterval(() => this.checkEngineIdle(), 100);
  }

  // -------------------------------------------------------------- Lebenszyklus

  /**
   * AudioContext erzeugen bzw. fortsetzen. Muss aus einer Nutzergeste heraus
   * gerufen werden; mehrfache Aufrufe sind unproblematisch.
   */
  async init(): Promise<void> {
    if (this.disposed) return;
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.2;
      compressor.connect(ctx.destination);

      this.master = ctx.createGain();
      this.master.connect(compressor);
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.applyVolumes();

      this.engine = new EngineSound(ctx, this.sfxBus);
      this.engine.start();
      this.engine.setActive(false);
      this.music = new MusicPlayer(ctx, this.musicBus);
      this.music.setFinalLap(this.finalLap);
      this.sfx = new SfxPlayer(ctx, this.sfxBus);

      if (this.pendingTheme) this.music.play(this.pendingTheme);
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ohne Nutzergeste bleibt der Kontext pausiert – nächster Aufruf versucht es erneut.
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearInterval(this.watchdog);
    for (const off of this.unsubscribe) off();
    this.music?.dispose();
    this.engine?.dispose();
    this.music = null;
    this.engine = null;
    this.sfx = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      resetNoiseCache();
      void ctx.close();
    }
  }

  // -------------------------------------------------------------- Motor

  /** Jeden Frame während des Rennens aufrufen. */
  update(dt: number, player: EnginePlayerState): void {
    if (!this.engine) return;
    this.lastEngineUpdate = performance.now();
    if (!this.engineActive) {
      this.engineActive = true;
      this.engine.setActive(true);
    }
    this.engine.update(dt, player);
  }

  /** Motor explizit an-/ausschalten (z. B. bei Pause). */
  setEngineActive(active: boolean): void {
    this.engineActive = active;
    this.engine?.setActive(active);
    if (active) this.lastEngineUpdate = performance.now();
  }

  private checkEngineIdle(): void {
    if (!this.engineActive || !this.engine) return;
    if (performance.now() - this.lastEngineUpdate > ENGINE_IDLE_TIMEOUT_MS) {
      this.engineActive = false;
      this.engine.setActive(false);
    }
  }

  // -------------------------------------------------------------- Musik

  setMusic(theme: MusicThemeName | null): void {
    this.pendingTheme = theme;
    this.music?.play(theme);
  }

  /** Letzte Runde: Musik schneller und höher */
  setFinalLap(on: boolean): void {
    this.finalLap = on;
    this.music?.setFinalLap(on);
  }

  // -------------------------------------------------------------- Lautstärke

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setVolume(master: number, music: number, sfx: number): void {
    this.volumes = { master: clamp01(master), music: clamp01(music), sfx: clamp01(sfx) };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, t, 0.03);
    this.musicBus.gain.setTargetAtTime(this.volumes.music, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, t, 0.03);
  }

  // -------------------------------------------------------------- Räumlichkeit

  /** Hörerposition (Spielerkart / Kamera) für Abstandsdämpfung */
  setListenerPosition(pos: Vec3Like): void {
    this.listener.x = pos.x;
    this.listener.y = pos.y;
    this.listener.z = pos.z;
  }

  /** Kart-ID des Spielers – dessen Ereignisse sind immer voll hörbar. */
  setPlayerKartId(id: string | null): void {
    this.playerKartId = id;
  }

  /** Lautstärkefaktor 0..1 für ein Ereignis (einfaches 1/d-Modell). */
  private volumeFor(kartId?: string | null, position?: Vec3Like | null): number {
    if (kartId && this.playerKartId && kartId === this.playerKartId) return 1;
    if (position) {
      const dx = position.x - this.listener.x;
      const dy = position.y - this.listener.y;
      const dz = position.z - this.listener.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= MAX_DISTANCE) return 0;
      return Math.min(1, REF_DISTANCE / Math.max(d, REF_DISTANCE));
    }
    // Ohne Position: fremde Karts gedämpft, unbekannter Spieler voll
    return kartId && this.playerKartId ? 0.5 : 1;
  }

  // -------------------------------------------------------------- Events

  private subscribeEvents(): void {
    const on = this.unsubscribe;
    on.push(
      events.on('race:countdown', ({ value }) => this.sfx?.countdown(value)),
      events.on('kart:driftTier', ({ kartId, tier }) => {
        const v = this.volumeFor(kartId);
        if (v > 0.6) this.sfx?.driftTier(tier, v);
      }),
      events.on('kart:boost', ({ kartId, power }) => {
        const v = this.volumeFor(kartId);
        if (v > 0.05) this.sfx?.boost(power, v);
      }),
      events.on('kart:hit', ({ kartId, kind, position }) => {
        const v = this.volumeFor(kartId, position);
        if (v > 0.05) this.sfx?.hit(kind, v);
      }),
      events.on('kart:collide', ({ kartId, impulse, position }) => {
        const v = this.volumeFor(kartId, position);
        if (v > 0.05 && impulse > 0.5) this.sfx?.collide(impulse, v);
      }),
      events.on('kart:land', ({ kartId, impact }) => {
        const v = this.volumeFor(kartId);
        if (v > 0.6 && impact > 1) this.sfx?.land(impact, v);
      }),
      events.on('item:pickup', ({ kartId, position }) => {
        const v = this.volumeFor(kartId, position);
        if (v > 0.05) this.sfx?.pickup(v);
      }),
      events.on('item:rollEnd', ({ kartId }) => {
        const v = this.volumeFor(kartId);
        if (v > 0.6) this.sfx?.rollEnd(v);
      }),
      events.on('item:use', ({ kartId, item, position }) => {
        const v = this.volumeFor(kartId, position);
        if (v > 0.05) this.sfx?.itemUse(item, v);
      }),
      events.on('item:explode', ({ position }) => {
        const v = this.volumeFor(null, position);
        if (v > 0.05) this.sfx?.explosion(v);
      }),
      events.on('item:shellBounce', ({ position }) => {
        const v = this.volumeFor(null, position);
        if (v > 0.05) this.sfx?.shellBounce(v);
      }),
      events.on('race:lap', ({ isPlayer, lap }) => {
        if (!isPlayer) return;
        this.sfx?.lap(this.finalLap || lap >= 3);
      }),
      events.on('race:finish', ({ isPlayer }) => {
        if (isPlayer) this.sfx?.finish();
      }),
      events.on('ui:select', () => this.sfx?.uiSelect()),
      events.on('ui:confirm', () => this.sfx?.uiConfirm()),
      events.on('ui:back', () => this.sfx?.uiBack()),
    );
  }
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
