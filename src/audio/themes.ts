/**
 * Music data for the step sequencer: per theme, tempo, chord progression,
 * bass/chord style, melody (16th-note grid) and drum pattern.
 *
 * Melody notation: tokens separated by spaces, 16 per bar.
 *   "C4"  play note     "."  rest     "_"  hold note (tie)
 *   "|"   visual bar separator (ignored)
 * Drum notation: 16 characters per bar, "x" = hit, "o" = open hi-hat, "." = rest.
 */
import { noteToMidi } from './synth';

export type MusicThemeName = 'menu' | 'meadow' | 'desert' | 'snow' | 'night' | 'results';
export type LeadInstrument = 'square' | 'pulse' | 'saw' | 'triangle' | 'bell' | 'brass';
export type BassStyle = 'root8' | 'octave8' | 'octave16' | 'walk' | 'sub';
export type ChordStyle = 'pad' | 'stab' | 'offbeat' | 'arp';

export interface DrumPattern {
  kick: string;
  snare: string;
  hat: string;
}

export interface ThemeDef {
  name: MusicThemeName;
  bpm: number;
  /** Delay fraction for odd 16th notes (0 = straight, 0.2 = light shuffle) */
  swing: number;
  /** Chords per bar (MIDI notes); length = loop length in bars */
  chords: number[][];
  bassStyle: BassStyle;
  bassWave: OscillatorType;
  chordStyle: ChordStyle;
  chordWave: OscillatorType;
  chordFilterHz: number;
  lead: string;
  leadInstrument: LeadInstrument;
  leadGain: number;
  drums: DrumPattern;
  /** Relative volume of the entire theme */
  gain: number;
}

type Quality = 'maj' | 'min' | 'maj7' | 'min7' | 'dom7' | 'sus4';
const QUALITY_INTERVALS: Readonly<Record<Quality, number[]>> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  sus4: [0, 5, 7],
};

/** Chord from root (note name) and quality */
export function chord(root: string, quality: Quality = 'maj'): number[] {
  const base = noteToMidi(root);
  return QUALITY_INTERVALS[quality].map((i) => base + i);
}

const C = chord;

export const THEMES: Readonly<Record<MusicThemeName, ThemeDef>> = {
  // Relaxed and cheerful, light shuffle, offbeat chords
  menu: {
    name: 'menu',
    bpm: 108,
    swing: 0.16,
    chords: [C('C3', 'maj7'), C('A2', 'min7'), C('F3', 'maj7'), C('G3', 'dom7'), C('C3', 'maj7'), C('A2', 'min7'), C('D3', 'min7'), C('G3', 'dom7')],
    bassStyle: 'root8',
    bassWave: 'triangle',
    chordStyle: 'offbeat',
    chordWave: 'sawtooth',
    chordFilterHz: 1400,
    leadInstrument: 'triangle',
    leadGain: 0.2,
    lead: [
      'E4 _ G4 _ A4 _ G4 _ E4 _ _ _ . . C4 D4',
      'E4 _ _ _ D4 _ C4 _ A3 _ _ _ _ _ . .',
      'F4 _ A4 _ C5 _ A4 _ F4 _ _ _ . . D4 E4',
      'F4 _ _ _ E4 _ D4 _ B3 _ _ _ _ _ . .',
      'E4 _ G4 _ A4 _ G4 _ E4 _ _ _ . . G4 A4',
      'C5 _ _ _ B4 _ A4 _ G4 _ _ _ E4 _ . .',
      'F4 _ A4 _ C5 _ D5 _ C5 _ _ _ A4 _ . .',
      'G4 _ _ _ _ _ _ _ . . . . . . . .',
    ].join(' | '),
    drums: {
      kick: 'x.......x.......|x.......x...x...',
      snare: '....x.......x...|....x.......x..x',
      hat: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.o.',
    },
    gain: 0.8,
  },

  // Cheerful major, 150 bpm, bouncy bass
  meadow: {
    name: 'meadow',
    bpm: 150,
    swing: 0,
    chords: [C('C3'), C('G3'), C('A2', 'min'), C('F3'), C('C3'), C('G3'), C('F3'), C('G3', 'dom7')],
    bassStyle: 'octave8',
    bassWave: 'triangle',
    chordStyle: 'stab',
    chordWave: 'square',
    chordFilterHz: 1800,
    leadInstrument: 'pulse',
    leadGain: 0.18,
    lead: [
      'G4 . G4 . E4 . G4 . C5 _ _ _ B4 . G4 .',
      'A4 . A4 . F4 . A4 . D5 _ _ _ C5 . B4 .',
      'C5 . C5 . A4 . C5 . E5 _ _ _ D5 . C5 .',
      'A4 _ F4 _ G4 _ A4 _ G4 _ _ _ E4 . F4 .',
      'G4 . G4 . E4 . G4 . C5 _ _ _ B4 . G4 .',
      'A4 . A4 . F4 . A4 . D5 _ _ _ E5 . D5 .',
      'C5 _ _ . A4 _ _ . F4 _ _ . A4 . C5 .',
      'D5 _ B4 _ G4 _ _ _ C5 _ _ _ _ _ . .',
    ].join(' | '),
    drums: {
      kick: 'x...x...x...x...|x...x...x...x.x.',
      snare: '....x.......x...|....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.',
    },
    gain: 0.85,
  },

  // Oriental-phrygian, sawtooth lead with filter, driving percussion
  desert: {
    name: 'desert',
    bpm: 126,
    swing: 0,
    chords: [C('E3', 'min'), C('F3'), C('E3', 'min'), C('F3'), C('E3', 'min'), C('F3'), C('G3'), C('E3', 'min')],
    bassStyle: 'walk',
    bassWave: 'sawtooth',
    chordStyle: 'pad',
    chordWave: 'sawtooth',
    chordFilterHz: 900,
    leadInstrument: 'saw',
    leadGain: 0.16,
    lead: [
      'E5 _ _ F5 E5 _ D5 _ E5 _ _ _ . . B4 C5',
      'D5 _ C5 _ B4 _ _ _ A4 _ _ _ B4 _ C5 _',
      'B4 _ _ C5 B4 _ A4 _ G4 _ _ _ A4 _ B4 _',
      'E5 _ _ _ F5 _ E5 _ D5 _ _ _ E5 _ _ _',
      'G5 _ F5 _ E5 _ _ _ F5 _ E5 _ D5 _ _ _',
      'E5 _ _ _ D5 _ C5 _ B4 _ _ _ A4 _ G4 _',
      'F4 _ G4 _ A4 _ B4 _ C5 _ D5 _ E5 _ F5 _',
      'E5 _ _ _ _ _ _ _ . . . . B4 . E5 .',
    ].join(' | '),
    drums: {
      kick: 'x..x..x...x..x..|x..x..x...x.x...',
      snare: '....x.......x...|....x.....x.x...',
      hat: 'x.xxx.xxx.xxx.xx|x.xxx.xxx.xxx.xo',
    },
    gain: 0.8,
  },

  // Bright and bell-like, D-major arpeggios
  snow: {
    name: 'snow',
    bpm: 132,
    swing: 0,
    chords: [C('D3'), C('B2', 'min'), C('G3'), C('A3'), C('D3'), C('B2', 'min'), C('G3'), C('A3', 'dom7')],
    bassStyle: 'sub',
    bassWave: 'sine',
    chordStyle: 'arp',
    chordWave: 'triangle',
    chordFilterHz: 3000,
    leadInstrument: 'bell',
    leadGain: 0.22,
    lead: [
      'D5 . F#5 . A5 . D6 . A5 . F#5 . A5 . D5 .',
      'B4 . D5 . F#5 . B5 . F#5 . D5 . F#5 . B4 .',
      'G4 . B4 . D5 . G5 . D5 . B4 . D5 . G4 .',
      'A4 . C#5 . E5 . A5 . E5 . C#5 . E5 . A4 .',
      'F#5 _ _ . E5 . D5 _ _ . A4 . B4 _ _ .',
      'D5 _ _ . C#5 . B4 _ _ . F#4 . G4 _ _ .',
      'B4 _ D5 _ G5 _ _ _ F#5 _ E5 _ D5 _ _ _',
      'E5 _ _ _ C#5 _ _ _ D5 _ _ _ _ _ . .',
    ].join(' | '),
    drums: {
      kick: 'x.......x.......|x.......x.....x.',
      snare: '....x.......x...|....x.......x...',
      hat: '..x...x...x...x.|..x...x...x...xo',
    },
    gain: 0.75,
  },

  // Synthwave: 16th-note octave bass, sawtooth pads, square lead
  night: {
    name: 'night',
    bpm: 116,
    swing: 0,
    chords: [C('A2', 'min'), C('F3'), C('C3'), C('G3'), C('A2', 'min'), C('F3'), C('C3'), C('G3')],
    bassStyle: 'octave16',
    bassWave: 'square',
    chordStyle: 'pad',
    chordWave: 'sawtooth',
    chordFilterHz: 1100,
    leadInstrument: 'square',
    leadGain: 0.15,
    lead: [
      'A4 _ _ _ C5 _ _ _ E5 _ _ _ D5 _ C5 _',
      'A4 _ _ _ _ _ _ _ . . . . G4 _ A4 _',
      'F4 _ _ _ A4 _ _ _ C5 _ _ _ E5 _ D5 _',
      'C5 _ _ _ _ _ _ _ . . . . B4 _ C5 _',
      'E5 _ _ _ D5 _ C5 _ B4 _ _ _ C5 _ D5 _',
      'E5 _ _ _ _ _ _ _ . . . . D5 _ E5 _',
      'G5 _ _ _ F5 _ E5 _ D5 _ _ _ B4 _ C5 _',
      'D5 _ _ _ _ _ _ _ . . . . . . . .',
    ].join(' | '),
    drums: {
      kick: 'x...x...x...x...|x...x...x...x...',
      snare: '....x.......x...|....x.......x..x',
      hat: '..x...x...x...x.|..x...x...x...o.',
    },
    gain: 0.8,
  },

  // Fanfare / victory loop
  results: {
    name: 'results',
    bpm: 140,
    swing: 0,
    chords: [C('C3'), C('F3'), C('G3'), C('C3'), C('C3'), C('F3'), C('G3', 'dom7'), C('C3')],
    bassStyle: 'root8',
    bassWave: 'triangle',
    chordStyle: 'stab',
    chordWave: 'sawtooth',
    chordFilterHz: 2000,
    leadInstrument: 'brass',
    leadGain: 0.2,
    lead: [
      'C5 . C5 . C5 _ _ _ G4 _ _ _ C5 _ _ _',
      'E5 _ _ _ D5 _ C5 _ D5 _ _ _ _ _ . .',
      'G5 _ _ _ E5 _ C5 _ D5 _ E5 _ F5 _ _ _',
      'E5 _ D5 _ C5 _ _ _ G4 _ _ _ _ _ . .',
      'C5 . C5 . C5 _ _ _ G4 _ _ _ C5 _ _ _',
      'E5 _ _ _ D5 _ C5 _ D5 _ _ _ _ _ . .',
      'F5 _ _ _ E5 _ D5 _ G5 _ _ _ F5 _ E5 _',
      'C5 _ _ _ _ _ _ _ _ _ _ _ . . . .',
    ].join(' | '),
    drums: {
      kick: 'x...x...x...x...|x...x...x...x.x.',
      snare: '....x.......x...|....x.......xxxx',
      hat: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.o.',
    },
    gain: 0.8,
  },
};
