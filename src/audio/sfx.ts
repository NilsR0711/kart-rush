/**
 * Soundeffekte – jede Methode erzeugt ihre Nodes on-the-fly und räumt sie auf.
 * `vol` ist der Abstands-/Lautstärkefaktor (0..1), den der AudioManager berechnet.
 */
import type { HitKind, ItemType } from '../core/types';
import { midiToHz, noteToMidi, playNoise, playTone, vary } from './synth';

export class SfxPlayer {
  constructor(
    private readonly ctx: AudioContext,
    private readonly bus: AudioNode,
  ) {}

  private get now(): number {
    return this.ctx.currentTime;
  }

  // ---------------------------------------------------------------- Rennen

  /** 3-2-1 Piepser, 0 = hoher GO-Ton */
  countdown(value: number): void {
    const t = this.now;
    if (value > 0) {
      playTone(this.ctx, this.bus, t, { type: 'square', frequency: 440, duration: 0.14, gain: 0.35, envelope: { decay: 0.05, sustain: 0.8, release: 0.06 } });
      playTone(this.ctx, this.bus, t, { type: 'sine', frequency: 880, duration: 0.14, gain: 0.15 });
      return;
    }
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: 880, duration: 0.55, gain: 0.35, envelope: { decay: 0.1, sustain: 0.7, release: 0.2 } });
    playTone(this.ctx, this.bus, t, { type: 'sawtooth', frequency: 1320, duration: 0.55, gain: 0.12, lowpass: 3000, envelope: { release: 0.2 } });
    playTone(this.ctx, this.bus, t + 0.02, { type: 'sine', frequency: 1760, duration: 0.5, gain: 0.1, envelope: { release: 0.25 } });
  }

  /** Aufsteigender Ton je Drift-Stufe (1..3) */
  driftTier(tier: number, vol = 1): void {
    const t = this.now;
    const base = 520 + Math.max(1, tier) * 240;
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: base, duration: 0.07, gain: 0.22 * vol, envelope: { decay: 0.03, sustain: 0.7, release: 0.04 } });
    playTone(this.ctx, this.bus, t + 0.075, { type: 'square', frequency: base * 1.5, duration: 0.11, gain: 0.24 * vol, envelope: { decay: 0.04, sustain: 0.6, release: 0.08 } });
    if (tier >= 3) {
      playTone(this.ctx, this.bus, t + 0.15, { type: 'sawtooth', frequency: base * 2, duration: 0.16, gain: 0.16 * vol, lowpass: 4000, envelope: { release: 0.12 } });
    }
  }

  /** Whoosh beim Boost */
  boost(power: number, vol = 1): void {
    const t = this.now;
    const strength = Math.min(1.6, Math.max(0.8, power)) / 1.6;
    playNoise(this.ctx, this.bus, t, { filterType: 'bandpass', frequency: 350, sweepTo: 3200, q: 1.2, duration: 0.55, gain: 0.5 * strength * vol, envelope: { attack: 0.04, decay: 0.2, sustain: 0.5, release: 0.25 } });
    playTone(this.ctx, this.bus, t, { type: 'sawtooth', frequency: 180, glideTo: 720, duration: 0.45, gain: 0.14 * strength * vol, lowpass: 1600, envelope: { attack: 0.03, decay: 0.15, sustain: 0.5, release: 0.2 } });
  }

  /** Treffer: Spin/Flip = Wobble, Squash = Plopp, Explode = Explosion */
  hit(kind: HitKind, vol = 1): void {
    const t = this.now;
    switch (kind) {
      case 'spin':
      case 'flip': {
        const notes = kind === 'spin' ? [520, 410, 470, 360, 300] : [600, 460, 540, 400, 470, 330, 260];
        notes.forEach((f, i) => {
          playTone(this.ctx, this.bus, t + i * 0.085, { type: 'square', frequency: f, glideTo: f * 0.85, duration: 0.08, gain: 0.24 * vol, lowpass: 2500, envelope: { decay: 0.03, sustain: 0.7, release: 0.04 } });
        });
        break;
      }
      case 'squash':
        playTone(this.ctx, this.bus, t, { type: 'sine', frequency: 140, glideTo: 35, duration: 0.25, gain: 0.6 * vol, envelope: { decay: 0.1, sustain: 0.5, release: 0.15 } });
        playTone(this.ctx, this.bus, t + 0.05, { type: 'triangle', frequency: 1400, glideTo: 2600, duration: 0.18, gain: 0.14 * vol, envelope: { release: 0.1 } });
        playNoise(this.ctx, this.bus, t, { filterType: 'lowpass', frequency: 600, duration: 0.15, gain: 0.35 * vol, envelope: { decay: 0.05, sustain: 0.4, release: 0.1 } });
        break;
      case 'explode':
        this.explosion(vol);
        break;
    }
  }

  /** Explosion: Rauschen mit Tiefpass-Sweep + Sub-Bass */
  explosion(vol = 1): void {
    const t = this.now;
    playNoise(this.ctx, this.bus, t, { filterType: 'lowpass', frequency: 4000, sweepTo: 90, q: 0.9, duration: 0.7, gain: 0.9 * vol, envelope: { attack: 0.005, decay: 0.25, sustain: 0.45, release: 0.35 } });
    playTone(this.ctx, this.bus, t, { type: 'sine', frequency: 110, glideTo: 28, duration: 0.5, gain: 0.7 * vol, envelope: { decay: 0.15, sustain: 0.6, release: 0.3 } });
    playNoise(this.ctx, this.bus, t + 0.02, { filterType: 'highpass', frequency: 2500, duration: 0.12, gain: 0.3 * vol, envelope: { decay: 0.04, sustain: 0.3, release: 0.08 } });
  }

  /** Kollision – Lautstärke nach Impuls */
  collide(impulse: number, vol = 1): void {
    const t = this.now;
    const strength = Math.min(1, Math.max(0.15, impulse / 12));
    playNoise(this.ctx, this.bus, t, { filterType: 'lowpass', frequency: 500 + strength * 800, duration: 0.09, gain: 0.5 * strength * vol, envelope: { decay: 0.03, sustain: 0.4, release: 0.07 } });
    playTone(this.ctx, this.bus, t, { type: 'sine', frequency: vary(95, 0.1), glideTo: 45, duration: 0.12, gain: 0.45 * strength * vol, envelope: { decay: 0.05, sustain: 0.4, release: 0.08 } });
  }

  /** Landung nach Sprung */
  land(impact: number, vol = 1): void {
    const t = this.now;
    const strength = Math.min(1, Math.max(0.2, impact / 10));
    playTone(this.ctx, this.bus, t, { type: 'sine', frequency: 120, glideTo: 40, duration: 0.14, gain: 0.5 * strength * vol, envelope: { decay: 0.06, sustain: 0.4, release: 0.1 } });
    playNoise(this.ctx, this.bus, t, { filterType: 'lowpass', frequency: 350, duration: 0.1, gain: 0.3 * strength * vol, envelope: { decay: 0.04, sustain: 0.3, release: 0.08 } });
  }

  /** Rundenzähler-Chime; letzte Runde dramatischer */
  lap(finalLap: boolean, vol = 1): void {
    const t = this.now;
    const notes = finalLap ? ['E5', 'G5', 'B5', 'E6'] : ['E5', 'A5'];
    notes.forEach((n, i) => {
      const hz = midiToHz(noteToMidi(n));
      playTone(this.ctx, this.bus, t + i * (finalLap ? 0.13 : 0.16), { type: 'triangle', frequency: hz, duration: finalLap ? 0.45 : 0.3, gain: 0.3 * vol, envelope: { decay: 0.1, sustain: 0.5, release: 0.3 } });
      playTone(this.ctx, this.bus, t + i * (finalLap ? 0.13 : 0.16), { type: 'sine', frequency: hz * 2, duration: 0.25, gain: 0.1 * vol, envelope: { release: 0.2 } });
    });
    if (finalLap) {
      playTone(this.ctx, this.bus, t, { type: 'sawtooth', frequency: midiToHz(noteToMidi('E3')), duration: 0.7, gain: 0.18 * vol, lowpass: 900, envelope: { attack: 0.02, decay: 0.2, sustain: 0.6, release: 0.4 } });
    }
  }

  /** Zielfanfare */
  finish(vol = 1): void {
    const t = this.now;
    const seq: Array<[string, number, number]> = [
      ['C5', 0, 0.12],
      ['C5', 0.15, 0.12],
      ['C5', 0.3, 0.12],
      ['G5', 0.45, 0.5],
      ['E5', 1.0, 0.14],
      ['G5', 1.17, 0.14],
      ['C6', 1.34, 0.9],
    ];
    for (const [note, offset, dur] of seq) {
      const hz = midiToHz(noteToMidi(note));
      playTone(this.ctx, this.bus, t + offset, { type: 'square', frequency: hz, duration: dur, gain: 0.22 * vol, envelope: { decay: 0.05, sustain: 0.7, release: 0.15 } });
      playTone(this.ctx, this.bus, t + offset, { type: 'sawtooth', frequency: hz, duration: dur, gain: 0.12 * vol, lowpass: 3500, detune: 6, envelope: { decay: 0.05, sustain: 0.7, release: 0.15 } });
      playTone(this.ctx, this.bus, t + offset, { type: 'triangle', frequency: hz / 2, duration: dur, gain: 0.15 * vol, envelope: { decay: 0.05, sustain: 0.7, release: 0.15 } });
    }
  }

  // ---------------------------------------------------------------- Items

  /** Glitzer-Arpeggio bei Itembox-Aufnahme */
  pickup(vol = 1): void {
    const t = this.now;
    ['C6', 'E6', 'G6', 'C7', 'E7'].forEach((n, i) => {
      playTone(this.ctx, this.bus, t + i * 0.045, { type: 'sine', frequency: midiToHz(noteToMidi(n)), duration: 0.14, gain: 0.22 * vol, envelope: { attack: 0.003, decay: 0.05, sustain: 0.5, release: 0.15 } });
    });
    playNoise(this.ctx, this.bus, t, { filterType: 'highpass', frequency: 6000, duration: 0.25, gain: 0.08 * vol, envelope: { attack: 0.01, decay: 0.1, sustain: 0.3, release: 0.15 } });
  }

  /** Klick, wenn die Roulette stoppt */
  rollEnd(vol = 1): void {
    const t = this.now;
    playNoise(this.ctx, this.bus, t, { filterType: 'highpass', frequency: 3000, duration: 0.03, gain: 0.3 * vol, envelope: { decay: 0.01, sustain: 0.5, release: 0.02 } });
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: 1200, glideTo: 900, duration: 0.06, gain: 0.2 * vol, envelope: { decay: 0.02, sustain: 0.6, release: 0.04 } });
    playTone(this.ctx, this.bus, t + 0.07, { type: 'triangle', frequency: 1600, duration: 0.12, gain: 0.18 * vol, envelope: { release: 0.1 } });
  }

  /** Item-Einsatz – je Typ ein eigener Klang */
  itemUse(item: ItemType, vol = 1): void {
    const t = this.now;
    switch (item) {
      case 'banana':
      case 'greenShell':
      case 'redShell':
        playNoise(this.ctx, this.bus, t, { filterType: 'bandpass', frequency: 700, sweepTo: 2400, q: 1.5, duration: 0.28, gain: 0.4 * vol, envelope: { attack: 0.02, decay: 0.1, sustain: 0.5, release: 0.12 } });
        playTone(this.ctx, this.bus, t, { type: 'triangle', frequency: 300, glideTo: 620, duration: 0.2, gain: 0.12 * vol, envelope: { release: 0.1 } });
        break;
      case 'mushroom':
      case 'tripleMushroom':
        playTone(this.ctx, this.bus, t, { type: 'triangle', frequency: 260, glideTo: 980, duration: 0.28, gain: 0.35 * vol, envelope: { attack: 0.01, decay: 0.1, sustain: 0.6, release: 0.12 } });
        playTone(this.ctx, this.bus, t, { type: 'sine', frequency: 130, glideTo: 490, duration: 0.28, gain: 0.25 * vol, envelope: { release: 0.12 } });
        this.boost(1.55, vol);
        break;
      case 'star':
        ['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'].forEach((n, i) => {
          playTone(this.ctx, this.bus, t + i * 0.07, { type: 'square', frequency: midiToHz(noteToMidi(n)), duration: 0.12, gain: 0.2 * vol, envelope: { decay: 0.04, sustain: 0.6, release: 0.08 } });
        });
        playTone(this.ctx, this.bus, t + 0.5, { type: 'sawtooth', frequency: midiToHz(noteToMidi('C4')), duration: 0.6, gain: 0.12 * vol, lowpass: 2500, envelope: { attack: 0.05, release: 0.3 } });
        break;
      case 'lightning':
        playNoise(this.ctx, this.bus, t, { filterType: 'highpass', frequency: 4000, duration: 0.08, gain: 0.5 * vol, envelope: { decay: 0.02, sustain: 0.4, release: 0.05 } });
        playNoise(this.ctx, this.bus, t + 0.05, { filterType: 'lowpass', frequency: 3500, sweepTo: 60, q: 0.8, duration: 1.4, gain: 0.8 * vol, envelope: { attack: 0.02, decay: 0.4, sustain: 0.5, release: 0.6 } });
        playTone(this.ctx, this.bus, t, { type: 'sawtooth', frequency: 2400, glideTo: 90, duration: 0.5, gain: 0.15 * vol, lowpass: 3000, envelope: { decay: 0.2, sustain: 0.3, release: 0.3 } });
        break;
      case 'bobomb':
        for (let i = 0; i < 6; i++) {
          playNoise(this.ctx, this.bus, t + i * 0.07, { filterType: 'highpass', frequency: 5000, duration: 0.04, gain: 0.18 * vol, envelope: { decay: 0.01, sustain: 0.6, release: 0.03 } });
        }
        playTone(this.ctx, this.bus, t, { type: 'square', frequency: 900, duration: 0.05, gain: 0.15 * vol, envelope: { release: 0.03 } });
        break;
    }
  }

  /** Panzer prallt an Wand ab */
  shellBounce(vol = 1): void {
    const t = this.now;
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: vary(1500, 0.08), glideTo: 900, duration: 0.05, gain: 0.25 * vol, envelope: { decay: 0.02, sustain: 0.5, release: 0.04 } });
    playNoise(this.ctx, this.bus, t, { filterType: 'highpass', frequency: 2500, duration: 0.04, gain: 0.2 * vol, envelope: { decay: 0.01, sustain: 0.5, release: 0.03 } });
  }

  // ---------------------------------------------------------------- UI

  uiSelect(): void {
    playTone(this.ctx, this.bus, this.now, { type: 'sine', frequency: 920, duration: 0.045, gain: 0.2, envelope: { attack: 0.002, decay: 0.02, sustain: 0.6, release: 0.04 } });
  }

  uiConfirm(): void {
    const t = this.now;
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: 700, duration: 0.07, gain: 0.18, envelope: { decay: 0.03, sustain: 0.7, release: 0.05 } });
    playTone(this.ctx, this.bus, t + 0.08, { type: 'square', frequency: 1050, duration: 0.14, gain: 0.2, envelope: { decay: 0.05, sustain: 0.6, release: 0.1 } });
  }

  uiBack(): void {
    const t = this.now;
    playTone(this.ctx, this.bus, t, { type: 'square', frequency: 620, duration: 0.07, gain: 0.16, envelope: { decay: 0.03, sustain: 0.7, release: 0.05 } });
    playTone(this.ctx, this.bus, t + 0.08, { type: 'square', frequency: 420, duration: 0.12, gain: 0.16, envelope: { decay: 0.05, sustain: 0.6, release: 0.08 } });
  }
}
