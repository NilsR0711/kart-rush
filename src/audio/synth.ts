/**
 * Kleine Synthese-Bausteine für WebAudio: Rausch-Puffer, Hüllkurven, Töne.
 * Alles prozedural – es werden keine Samples geladen.
 */

/** MIDI-Notennummer → Frequenz in Hz */
export const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

const NOTE_OFFSETS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Notenname wie "C4", "F#3", "Bb2" → MIDI-Nummer */
export function noteToMidi(name: string): number {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!match) throw new Error(`Ungültiger Notenname: ${name}`);
  const [, letter, accidental, octave] = match;
  const offset = NOTE_OFFSETS[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
  return (Number(octave) + 1) * 12 + offset;
}

let noiseCache: WeakMap<BaseAudioContext, AudioBuffer> = new WeakMap();

/** Zwei Sekunden weißes Rauschen – wird je AudioContext gecacht. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(ctx);
  if (buf) return buf;
  const length = Math.floor(ctx.sampleRate * 2);
  buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buf);
  return buf;
}

/** Cache verwerfen (z. B. nach dispose eines Kontexts) */
export function resetNoiseCache(): void {
  noiseCache = new WeakMap();
}

export interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

/**
 * ADSR-Hüllkurve auf einen GainParam anwenden.
 * Gibt die Endzeit (nach Release) zurück, damit Quellen sauber gestoppt werden können.
 */
export function applyEnvelope(param: AudioParam, start: number, duration: number, peak: number, env: Envelope): number {
  const a = Math.max(0.001, env.attack);
  const d = Math.max(0.001, env.decay);
  const r = Math.max(0.005, env.release);
  const sustainLevel = Math.max(0.0001, peak * env.sustain);
  param.cancelScheduledValues(start);
  param.setValueAtTime(0.0001, start);
  param.linearRampToValueAtTime(peak, start + a);
  param.exponentialRampToValueAtTime(sustainLevel, start + a + d);
  const releaseStart = Math.max(start + a + d, start + duration);
  param.setValueAtTime(sustainLevel, releaseStart);
  param.exponentialRampToValueAtTime(0.0001, releaseStart + r);
  return releaseStart + r;
}

export interface ToneOptions {
  type?: OscillatorType;
  frequency: number;
  /** Ziel-Frequenz für Glide (optional) */
  glideTo?: number;
  duration: number;
  gain: number;
  envelope?: Partial<Envelope>;
  detune?: number;
  /** Optionaler Tiefpass in Hz */
  lowpass?: number;
}

const DEFAULT_ENV: Envelope = { attack: 0.005, decay: 0.08, sustain: 0.6, release: 0.08 };

/**
 * Einfacher Oszillator-Ton mit Hüllkurve, direkt an `destination` gehängt.
 */
export function playTone(ctx: BaseAudioContext, destination: AudioNode, start: number, opts: ToneOptions): void {
  const osc = ctx.createOscillator();
  osc.type = opts.type ?? 'square';
  osc.frequency.setValueAtTime(opts.frequency, start);
  if (opts.glideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.glideTo), start + opts.duration);
  if (opts.detune) osc.detune.value = opts.detune;

  const gain = ctx.createGain();
  const env = { ...DEFAULT_ENV, ...opts.envelope };
  const end = applyEnvelope(gain.gain, start, opts.duration, opts.gain, env);

  let tail: AudioNode = osc;
  if (opts.lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opts.lowpass;
    filter.Q.value = 0.7;
    tail.connect(filter);
    tail = filter;
  }
  tail.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(end + 0.02);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
}

export interface NoiseOptions {
  duration: number;
  gain: number;
  filterType?: BiquadFilterType;
  frequency?: number;
  /** Frequenz-Sweep-Ziel (optional) */
  sweepTo?: number;
  q?: number;
  envelope?: Partial<Envelope>;
  playbackRate?: number;
}

/**
 * Gefiltertes Rauschen mit Hüllkurve (Snare, Whoosh, Explosion, Reifen).
 */
export function playNoise(ctx: BaseAudioContext, destination: AudioNode, start: number, opts: NoiseOptions): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  src.playbackRate.value = opts.playbackRate ?? 1;

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'bandpass';
  filter.frequency.setValueAtTime(opts.frequency ?? 1000, start);
  if (opts.sweepTo !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, opts.sweepTo), start + opts.duration);
  filter.Q.value = opts.q ?? 1;

  const gain = ctx.createGain();
  const env = { ...DEFAULT_ENV, ...opts.envelope };
  const end = applyEnvelope(gain.gain, start, opts.duration, opts.gain, env);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(start);
  src.stop(end + 0.02);
  src.onended = () => {
    src.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
}

/** Leichte Zufallsvariation (±percent) für natürlichere Wiederholungen */
export const vary = (value: number, percent: number): number => value * (1 + (Math.random() * 2 - 1) * percent);
