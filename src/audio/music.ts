/**
 * Step-Sequencer (16tel-Raster) mit Lookahead-Scheduling auf `AudioContext.currentTime`.
 * Spielt Bass, Lead, Akkorde und Drums je Thema; wechselt Themen mit Crossfade.
 */
import { midiToHz, noteToMidi, playNoise, playTone } from './synth';
import { THEMES, type LeadInstrument, type MusicThemeName, type ThemeDef } from './themes';

const STEPS_PER_BAR = 16;
const LOOKAHEAD_SEC = 0.16;
const TICK_MS = 25;
const CROSSFADE_SEC = 0.9;

interface Note {
  step: number;
  midi: number;
  /** Länge in 16teln */
  length: number;
}

/** Melodie-String → Noten mit Länge (Bindungen "_" verlängern die vorige Note). */
function parseMelody(pattern: string): Note[] {
  const tokens = pattern.split(/\s+/).filter((t) => t.length > 0 && t !== '|');
  const notes: Note[] = [];
  let step = 0;
  for (const token of tokens) {
    if (token === '_') {
      const last = notes[notes.length - 1];
      if (last && last.step + last.length === step) last.length++;
    } else if (token !== '.') {
      notes.push({ step, midi: noteToMidi(token), length: 1 });
    }
    step++;
  }
  return notes;
}

/** Drum-String ("x..o|x...") → Array je Schritt: 0 = nichts, 1 = Schlag, 2 = offen/Akzent */
function parseDrum(pattern: string): number[] {
  return pattern
    .replace(/\|/g, '')
    .split('')
    .map((c) => (c === 'x' ? 1 : c === 'o' ? 2 : 0));
}

/** Bass-Linie für einen Takt aus dem Akkord erzeugen */
function bassForBar(theme: ThemeDef, chordNotes: number[]): Note[] {
  const root = chordNotes[0] - 12;
  const third = chordNotes[1] - 12;
  const fifth = chordNotes[2] - 12;
  switch (theme.bassStyle) {
    case 'root8':
      return [
        { step: 0, midi: root, length: 2 },
        { step: 3, midi: root, length: 1 },
        { step: 4, midi: fifth, length: 2 },
        { step: 6, midi: root, length: 2 },
        { step: 8, midi: root, length: 2 },
        { step: 11, midi: root, length: 1 },
        { step: 12, midi: fifth, length: 2 },
        { step: 14, midi: third, length: 2 },
      ];
    case 'octave8':
      return Array.from({ length: 8 }, (_, i) => ({ step: i * 2, midi: i % 2 === 0 ? root : root + 12, length: 1 }));
    case 'octave16':
      return Array.from({ length: 16 }, (_, i) => ({ step: i, midi: i % 2 === 0 ? root : root + 12, length: 1 }));
    case 'walk':
      return [
        { step: 0, midi: root, length: 3 },
        { step: 3, midi: root, length: 1 },
        { step: 4, midi: fifth, length: 2 },
        { step: 6, midi: root + 12, length: 2 },
        { step: 8, midi: root, length: 2 },
        { step: 10, midi: third, length: 2 },
        { step: 12, midi: fifth, length: 2 },
        { step: 14, midi: fifth - 1, length: 2 },
      ];
    case 'sub':
      return [
        { step: 0, midi: root, length: 8 },
        { step: 8, midi: root, length: 6 },
        { step: 14, midi: fifth, length: 2 },
      ];
  }
}

/** Akkord-Anschläge für einen Takt */
function chordsForBar(theme: ThemeDef, chordNotes: number[]): Note[] {
  switch (theme.chordStyle) {
    case 'pad':
      return chordNotes.map((midi) => ({ step: 0, midi, length: STEPS_PER_BAR }));
    case 'stab':
      return [2, 6, 10, 14].flatMap((step) => chordNotes.map((midi) => ({ step, midi, length: 1 })));
    case 'offbeat':
      return [4, 12].flatMap((step) => chordNotes.map((midi) => ({ step, midi, length: 2 })));
    case 'arp':
      return Array.from({ length: STEPS_PER_BAR }, (_, i) => ({ step: i, midi: chordNotes[i % chordNotes.length] + 12, length: 1 }));
  }
}

/** Ein laufendes Thema mit eigenem Gain (für Crossfades) */
class Voice {
  readonly gain: GainNode;
  private step = 0;
  private nextTime: number;
  private readonly loopSteps: number;
  private readonly lead = new Map<number, Note[]>();
  private readonly bass = new Map<number, Note[]>();
  private readonly chords = new Map<number, Note[]>();
  private readonly kick: number[];
  private readonly snare: number[];
  private readonly hat: number[];
  private stopped = false;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode,
    readonly theme: ThemeDef,
    startTime: number,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(destination);
    this.nextTime = startTime;
    this.loopSteps = theme.chords.length * STEPS_PER_BAR;

    const push = (map: Map<number, Note[]>, note: Note): void => {
      const list = map.get(note.step);
      if (list) list.push(note);
      else map.set(note.step, [note]);
    };
    for (const note of parseMelody(theme.lead)) push(this.lead, { ...note, step: note.step % this.loopSteps });
    theme.chords.forEach((chordNotes, bar) => {
      for (const n of bassForBar(theme, chordNotes)) push(this.bass, { ...n, step: bar * STEPS_PER_BAR + n.step });
      for (const n of chordsForBar(theme, chordNotes)) push(this.chords, { ...n, step: bar * STEPS_PER_BAR + n.step });
    });
    this.kick = parseDrum(theme.drums.kick);
    this.snare = parseDrum(theme.drums.snare);
    this.hat = parseDrum(theme.drums.hat);
  }

  /** Plant alle Schritte bis `until` (Sekunden AudioContext-Zeit). */
  schedule(until: number, rate: number, transpose: number): void {
    if (this.stopped) return;
    const stepDur = 60 / this.theme.bpm / 4 / rate;
    while (this.nextTime < until) {
      const swingOffset = this.step % 2 === 1 ? stepDur * this.theme.swing : 0;
      this.playStep(this.step, this.nextTime + swingOffset, stepDur, transpose);
      this.step = (this.step + 1) % this.loopSteps;
      this.nextTime += stepDur;
    }
  }

  private playStep(step: number, time: number, stepDur: number, transpose: number): void {
    const out = this.gain;
    const ctx = this.ctx;
    const t = this.theme;

    for (const n of this.lead.get(step) ?? []) {
      this.playLead(t.leadInstrument, midiToHz(n.midi + transpose), time, n.length * stepDur, t.leadGain);
    }
    for (const n of this.bass.get(step) ?? []) {
      playTone(ctx, out, time, {
        type: t.bassWave,
        frequency: midiToHz(n.midi + transpose),
        duration: n.length * stepDur * 0.9,
        gain: t.bassWave === 'sine' ? 0.4 : 0.22,
        lowpass: t.bassWave === 'sawtooth' ? 700 : 900,
        envelope: { attack: 0.005, decay: 0.08, sustain: 0.75, release: 0.06 },
      });
    }
    for (const n of this.chords.get(step) ?? []) {
      const pad = t.chordStyle === 'pad';
      playTone(ctx, out, time, {
        type: t.chordWave,
        frequency: midiToHz(n.midi + transpose),
        duration: n.length * stepDur * (pad ? 0.95 : 0.6),
        gain: pad ? 0.045 : t.chordStyle === 'arp' ? 0.07 : 0.06,
        lowpass: t.chordFilterHz,
        detune: (n.midi % 3) * 4 - 4,
        envelope: pad ? { attack: 0.12, decay: 0.3, sustain: 0.8, release: 0.45 } : { attack: 0.004, decay: 0.06, sustain: 0.5, release: 0.08 },
      });
    }

    const drumStep = step % this.kick.length;
    if (this.kick[drumStep]) this.playKick(time);
    if (this.snare[step % this.snare.length]) this.playSnare(time);
    const hat = this.hat[step % this.hat.length];
    if (hat) this.playHat(time, hat === 2);
  }

  private playLead(instrument: LeadInstrument, hz: number, time: number, duration: number, gain: number): void {
    const ctx = this.ctx;
    const out = this.gain;
    switch (instrument) {
      case 'square':
        playTone(ctx, out, time, { type: 'square', frequency: hz, duration: duration * 0.85, gain, lowpass: 2800, envelope: { attack: 0.005, decay: 0.05, sustain: 0.7, release: 0.06 } });
        break;
      case 'pulse':
        playTone(ctx, out, time, { type: 'square', frequency: hz, duration: duration * 0.8, gain: gain * 0.7, lowpass: 3200, envelope: { attack: 0.004, decay: 0.05, sustain: 0.7, release: 0.05 } });
        playTone(ctx, out, time, { type: 'square', frequency: hz, duration: duration * 0.8, gain: gain * 0.45, detune: 9, lowpass: 3200, envelope: { attack: 0.004, decay: 0.05, sustain: 0.7, release: 0.05 } });
        break;
      case 'saw':
        playTone(ctx, out, time, { type: 'sawtooth', frequency: hz, duration: duration * 0.9, gain: gain * 0.8, lowpass: 2200, envelope: { attack: 0.02, decay: 0.1, sustain: 0.7, release: 0.1 } });
        playTone(ctx, out, time, { type: 'sawtooth', frequency: hz, duration: duration * 0.9, gain: gain * 0.4, detune: -7, lowpass: 2200, envelope: { attack: 0.02, decay: 0.1, sustain: 0.7, release: 0.1 } });
        break;
      case 'triangle':
        playTone(ctx, out, time, { type: 'triangle', frequency: hz, duration: duration * 0.9, gain: gain * 1.3, envelope: { attack: 0.01, decay: 0.08, sustain: 0.7, release: 0.1 } });
        playTone(ctx, out, time, { type: 'sine', frequency: hz * 2, duration: duration * 0.9, gain: gain * 0.25, envelope: { attack: 0.01, decay: 0.08, sustain: 0.6, release: 0.1 } });
        break;
      case 'bell':
        playTone(ctx, out, time, { type: 'sine', frequency: hz, duration: 0.05, gain: gain * 1.2, envelope: { attack: 0.002, decay: 0.4, sustain: 0.001, release: 0.3 } });
        playTone(ctx, out, time, { type: 'sine', frequency: hz * 2.76, duration: 0.03, gain: gain * 0.5, envelope: { attack: 0.002, decay: 0.18, sustain: 0.001, release: 0.1 } });
        playTone(ctx, out, time, { type: 'sine', frequency: hz * 5.4, duration: 0.02, gain: gain * 0.18, envelope: { attack: 0.001, decay: 0.08, sustain: 0.001, release: 0.05 } });
        break;
      case 'brass':
        playTone(ctx, out, time, { type: 'sawtooth', frequency: hz, duration: duration * 0.9, gain: gain * 0.7, lowpass: 2600, envelope: { attack: 0.03, decay: 0.1, sustain: 0.8, release: 0.08 } });
        playTone(ctx, out, time, { type: 'square', frequency: hz, duration: duration * 0.9, gain: gain * 0.35, detune: 5, lowpass: 2000, envelope: { attack: 0.03, decay: 0.1, sustain: 0.8, release: 0.08 } });
        playTone(ctx, out, time, { type: 'triangle', frequency: hz / 2, duration: duration * 0.9, gain: gain * 0.4, envelope: { attack: 0.03, decay: 0.1, sustain: 0.8, release: 0.08 } });
        break;
    }
  }

  private playKick(time: number): void {
    playTone(this.ctx, this.gain, time, { type: 'sine', frequency: 160, glideTo: 42, duration: 0.14, gain: 0.7, envelope: { attack: 0.002, decay: 0.08, sustain: 0.5, release: 0.12 } });
    playNoise(this.ctx, this.gain, time, { filterType: 'lowpass', frequency: 900, duration: 0.02, gain: 0.25, envelope: { attack: 0.001, decay: 0.01, sustain: 0.5, release: 0.02 } });
  }

  private playSnare(time: number): void {
    playNoise(this.ctx, this.gain, time, { filterType: 'bandpass', frequency: 1900, q: 0.8, duration: 0.09, gain: 0.32, envelope: { attack: 0.001, decay: 0.05, sustain: 0.4, release: 0.08 } });
    playTone(this.ctx, this.gain, time, { type: 'triangle', frequency: 200, glideTo: 150, duration: 0.07, gain: 0.25, envelope: { attack: 0.001, decay: 0.04, sustain: 0.3, release: 0.05 } });
  }

  private playHat(time: number, open: boolean): void {
    playNoise(this.ctx, this.gain, time, { filterType: 'highpass', frequency: 8000, duration: open ? 0.16 : 0.03, gain: open ? 0.14 : 0.1, envelope: { attack: 0.001, decay: 0.02, sustain: 0.5, release: open ? 0.12 : 0.03 } });
  }

  fadeIn(): void {
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(this.gain.gain.value, t);
    this.gain.gain.linearRampToValueAtTime(this.theme.gain, t + CROSSFADE_SEC);
  }

  /** Blendet aus und stoppt danach das Scheduling. */
  fadeOut(): void {
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(this.gain.gain.value, t);
    this.gain.gain.linearRampToValueAtTime(0, t + CROSSFADE_SEC);
    this.stopped = true;
    window.setTimeout(() => this.gain.disconnect(), (CROSSFADE_SEC + 0.5) * 1000);
  }

  stopNow(): void {
    this.stopped = true;
    this.gain.disconnect();
  }
}

export class MusicPlayer {
  private current: Voice | null = null;
  private fading: Voice[] = [];
  private timer = 0;
  private rate = 1;
  private transpose = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly bus: AudioNode,
  ) {
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  get currentTheme(): MusicThemeName | null {
    return this.current?.theme.name ?? null;
  }

  /** Thema wechseln (null = Stille) – mit Crossfade. */
  play(name: MusicThemeName | null): void {
    if (this.current?.theme.name === name) return;
    if (this.current) {
      this.current.fadeOut();
      this.fading.push(this.current);
      const old = this.current;
      window.setTimeout(() => {
        this.fading = this.fading.filter((v) => v !== old);
      }, (CROSSFADE_SEC + 0.6) * 1000);
      this.current = null;
    }
    if (!name) return;
    const voice = new Voice(this.ctx, this.bus, THEMES[name], this.ctx.currentTime + 0.05);
    voice.fadeIn();
    this.current = voice;
  }

  /** Letzte Runde: +8 % Tempo, zwei Halbtöne höher */
  setFinalLap(on: boolean): void {
    this.rate = on ? 1.08 : 1;
    this.transpose = on ? 2 : 0;
  }

  private tick(): void {
    const until = this.ctx.currentTime + LOOKAHEAD_SEC;
    this.current?.schedule(until, this.rate, this.transpose);
    for (const v of this.fading) v.schedule(until, this.rate, this.transpose);
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.current?.stopNow();
    for (const v of this.fading) v.stopNow();
    this.current = null;
    this.fading = [];
  }
}
