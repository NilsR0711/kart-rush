/**
 * Prozeduraler Motorsound: verstimmte Oszillatoren + gefiltertes Rauschen,
 * simulierte Gänge, Vibrato, Boost-Pitch, Reifenquietschen beim Drift,
 * Rumpeln auf Off-Road.
 */
import { noiseBuffer } from './synth';

export interface EnginePlayerState {
  speed: number;
  maxSpeed: number;
  boostActive: boolean;
  isDrifting: boolean;
  driftTier: number;
  surface: string;
  isGrounded: boolean;
}

/** Gangwechsel-Schwellen (Anteil der Höchstgeschwindigkeit) */
const GEARS = [0, 0.2, 0.42, 0.66, 1.01];
const BASE_HZ = 48;
const RANGE_HZ = 125;
const SMOOTH = 0.03;

export class EngineSound {
  private readonly output: GainNode;
  private readonly engineGain: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly oscSaw: OscillatorNode;
  private readonly oscSquare: OscillatorNode;
  private readonly oscSub: OscillatorNode;
  private readonly exhaustFilter: BiquadFilterNode;
  private readonly exhaustGain: GainNode;
  private readonly lfo: OscillatorNode;
  private readonly lfoGain: GainNode;
  private readonly skidFilter: BiquadFilterNode;
  private readonly skidGain: GainNode;
  private readonly rumbleGain: GainNode;
  private readonly noiseSources: AudioBufferSourceNode[] = [];

  private rpm = 0.15;
  private boostBlend = 0;
  private running = false;
  private active = true;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode,
  ) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);

    // --- Motor-Kern -----------------------------------------------------
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 400;
    this.filter.Q.value = 1.2;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.2;
    this.filter.connect(this.engineGain);
    this.engineGain.connect(this.output);

    this.oscSaw = ctx.createOscillator();
    this.oscSaw.type = 'sawtooth';
    this.oscSquare = ctx.createOscillator();
    this.oscSquare.type = 'square';
    this.oscSquare.detune.value = 7;
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';

    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.5;
    const squareGain = ctx.createGain();
    squareGain.gain.value = 0.25;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    this.oscSaw.connect(sawGain).connect(this.filter);
    this.oscSquare.connect(squareGain).connect(this.filter);
    this.oscSub.connect(subGain).connect(this.filter);

    // Vibrato: LFO auf Detune aller Oszillatoren
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfo.frequency.value = 7;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 9;
    this.lfo.connect(this.lfoGain);
    this.lfoGain.connect(this.oscSaw.detune);
    this.lfoGain.connect(this.oscSquare.detune);

    // Auspuff-Rauschen
    this.exhaustFilter = ctx.createBiquadFilter();
    this.exhaustFilter.type = 'bandpass';
    this.exhaustFilter.frequency.value = 300;
    this.exhaustFilter.Q.value = 1.5;
    this.exhaustGain = ctx.createGain();
    this.exhaustGain.gain.value = 0.12;
    this.exhaustFilter.connect(this.exhaustGain).connect(this.filter);

    // --- Reifenquietschen ------------------------------------------------
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 900;
    this.skidFilter.Q.value = 6;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidFilter.connect(this.skidGain).connect(this.output);

    // --- Off-Road-Rumpeln ----------------------------------------------
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 140;
    rumbleFilter.Q.value = 0.8;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    rumbleFilter.connect(this.rumbleGain).connect(this.output);

    for (const target of [this.exhaustFilter, this.skidFilter, rumbleFilter]) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      src.loop = true;
      src.connect(target);
      this.noiseSources.push(src);
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const t = this.ctx.currentTime;
    this.oscSaw.start(t);
    this.oscSquare.start(t);
    this.oscSub.start(t);
    this.lfo.start(t);
    for (const src of this.noiseSources) src.start(t);
    this.output.gain.setTargetAtTime(this.active ? 1 : 0, t, 0.3);
  }

  /** Motor hörbar (Rennen) oder stumm (Menü/Pause) – weich geblendet. */
  setActive(active: boolean): void {
    this.active = active;
    this.output.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, active ? 0.25 : 0.12);
  }

  /** Wird jeden Frame gerufen. */
  update(dt: number, s: EnginePlayerState): void {
    if (!this.running || !this.active) return;
    const t = this.ctx.currentTime;
    const norm = s.maxSpeed > 0 ? Math.min(1.4, Math.max(0, Math.abs(s.speed) / s.maxSpeed)) : 0;

    // Gang bestimmen und Drehzahl innerhalb des Gangs berechnen
    let gear = 0;
    while (gear < GEARS.length - 2 && norm >= GEARS[gear + 1]) gear++;
    const lo = GEARS[gear];
    const hi = GEARS[gear + 1];
    let targetRpm = 0.15 + 0.85 * Math.min(1, (norm - lo) / (hi - lo));
    if (norm > 1) targetRpm = 1 + (norm - 1) * 0.6;
    if (!s.isGrounded) targetRpm += 0.18; // Motor dreht frei in der Luft

    // Beim Hochschalten fällt die Drehzahl schnell, beim Beschleunigen steigt sie träger
    const rate = targetRpm < this.rpm ? 14 : 6;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, rate * dt);

    // Boost-Anteil weich einblenden
    const boostTarget = s.boostActive ? 1 : 0;
    this.boostBlend += (boostTarget - this.boostBlend) * Math.min(1, 8 * dt);

    const pitch = 1 + this.boostBlend * 0.32;
    const hz = (BASE_HZ + this.rpm * RANGE_HZ) * pitch;
    this.oscSaw.frequency.setTargetAtTime(hz, t, SMOOTH);
    this.oscSquare.frequency.setTargetAtTime(hz * 0.5, t, SMOOTH);
    this.oscSub.frequency.setTargetAtTime(hz * 0.5, t, SMOOTH);
    this.filter.frequency.setTargetAtTime(280 + this.rpm * 1900 + this.boostBlend * 900, t, SMOOTH);
    this.exhaustFilter.frequency.setTargetAtTime(200 + this.rpm * 900, t, SMOOTH);
    this.lfo.frequency.setTargetAtTime(5 + this.rpm * 6, t, SMOOTH);

    const load = s.isGrounded ? 1 : 0.8;
    this.engineGain.gain.setTargetAtTime((0.16 + norm * 0.16 + this.boostBlend * 0.08) * load, t, 0.05);

    // Reifenquietschen beim Drift (nur am Boden, nur bei Tempo)
    const skidOn = s.isDrifting && s.isGrounded && norm > 0.25;
    const skidLevel = skidOn ? 0.09 + Math.min(3, s.driftTier) * 0.03 : 0;
    this.skidGain.gain.setTargetAtTime(skidLevel, t, 0.06);
    this.skidFilter.frequency.setTargetAtTime(850 + Math.min(3, s.driftTier) * 260 + norm * 200, t, 0.08);

    // Rumpeln abseits der Strecke
    const rumbleOn = s.surface === 'offroad' && s.isGrounded && norm > 0.08;
    this.rumbleGain.gain.setTargetAtTime(rumbleOn ? 0.25 + norm * 0.2 : 0, t, 0.08);
  }

  dispose(): void {
    const t = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.05);
    const stopAt = t + 0.3;
    if (this.running) {
      this.oscSaw.stop(stopAt);
      this.oscSquare.stop(stopAt);
      this.oscSub.stop(stopAt);
      this.lfo.stop(stopAt);
      for (const src of this.noiseSources) src.stop(stopAt);
    }
    window.setTimeout(() => this.output.disconnect(), 400);
  }
}
