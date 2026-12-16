// Glimmerwood stage 2 music ("The Drowned Reach"): one track per biome, the Lurelight fight and the descent interlude.
// Pure data. Every track quotes the game's THEME (game/stage1/music.js): the interlude plays it whole, the biome tracks
// play its opening two bars as a recurring `motif` in their own mode, so the stages stay one piece of music.
//
// Fields beyond stage 1's (all optional, read by game/core/sound.js scheduleStep):
//   motif:  { notes:[[step, offset, len8ths]], root, every (bars), at (bar), vol, type:'bell'|'glass'|'pluck', wave? }
//           plays `notes` from bar `at` of every `every`-bar cycle; the generative melody rests meanwhile
//   melType 'glass': glassy FM plucks (high ratio, low index)
//   drone:  { vol, type, lp, oct? }   sustained root under each chord
//   bubble: { vol }                   low marsh bubbles on random even steps
//   bells:  { vol, every (bars), ratio, idx }  a tolled bell on the chord's root, echoed twice
//   wind:   { vol }                   a band-passed gust swelling across each chord
//   sub:    { vol, steps:[st], oct? } deep sine pulses on the chord root, an octave under `root` (+oct)
//   glint:  { vol, p, root, scale }   rare high glassy glints on odd steps
//   drums:  { kick:[st], snare:[st], hat:'odd'|'all', fill? }  (true = stage 1's fixed pattern; no `hat` = no hats)

import { THEME, PENT_MIN } from '../stage1/music.js';

// pitch-class remap of THEME's D-aeolian offsets into another mode
const remap = (tbl) => (o) => { const pc = ((o % 12) + 12) % 12; return o + ((tbl[pc] ?? pc) - pc); };
const AEOLIAN = (o) => o;
const DORIAN = remap({ 8: 9 });
const PHRYGIAN = remap({ 2: 1 });
const MIXOLYDIAN = remap({ 3: 4, 8: 9, 11: 10 });
// the first `bars` bars of THEME in a mode
const head = (bars, mode = AEOLIAN) => THEME.filter(([s]) => s < bars * 8).map(([s, o, l]) => [s, mode(o), l]);

export const TRACKS2 = {
  // Lanternmire: murky, slow, bubbling; low sawtooth drone, glassy plucks over a dark pad
  mire: {
    key: 'B aeolian', bpm: 58, root: 47, seed: 127, vol: 0.85,
    prog: [[0, 7, 15], [-4, 3, 12], [-7, 0, 7, 15], [-2, 5, 14]],
    chordBars: 2, padType: 'triangle', padCut: 700, padVol: 0.065,
    scale: PENT_MIN, melRoot: 71, density: 0.14, melVol: 0.1, melType: 'glass', bassVol: 0.07,
    drone: { vol: 0.045, type: 'sawtooth', lp: 220 }, bubble: { vol: 0.045 },
    motif: { notes: head(2), root: 71, every: 8, at: 4, vol: 0.1, type: 'glass' },
  },
  // Drowned Temple: solemn dorian, organ-like choir pad with a pedal drone, tolled echoing bells, drips
  temple: {
    key: 'E dorian', bpm: 54, root: 40, seed: 131, vol: 0.85,
    prog: [[0, 7, 15, 19], [5, 9, 12, 17], [-2, 5, 14], [3, 10, 15, 19]],
    chordBars: 2, padType: 'choir', padCut: 1300, padVol: 0.06,
    scale: [0, 2, 3, 7, 9], melRoot: 64, density: 0.1, melVol: 0.12, melType: 'bell', bassVol: 0.07,
    drone: { vol: 0.035, type: 'triangle', lp: 380 }, bells: { vol: 0.07, every: 2, ratio: 2.76, idx: 1.4 }, drip: true,
    motif: { notes: head(2, DORIAN), root: 64, every: 8, at: 2, vol: 0.12, type: 'bell' },
  },
  // Gale Spire: airy open fifths, quick high arpeggio, gusts of wind
  spire: {
    key: 'A mixolydian (open fifths)', bpm: 100, root: 45, seed: 137, vol: 0.8,
    prog: [[0, 7, 14], [-2, 5, 12], [5, 12, 19], [-5, 2, 9]],
    chordBars: 2, padType: 'triangle', padCut: 1800, padVol: 0.05,
    scale: [0, 2, 4, 7, 9, 10], melRoot: 69, density: 0.2, melVol: 0.1, melType: 'bell',
    arp: { every: 1, vol: 0.04, oct: 24, pat: [0, 1, 2, 3, 2, 1, 3, 4] }, bassVol: 0.07,
    wind: { vol: 0.05 },
    motif: { notes: head(2, MIXOLYDIAN), root: 69, every: 8, at: 4, vol: 0.11, type: 'bell' },
  },
  // The Abyssal Maw: almost empty; deep sub pulses, a sine pad, rare eerie glints, the motif far off
  abyss: {
    key: 'Bb locrian-ish', bpm: 48, root: 46, seed: 139, vol: 0.85,
    prog: [[0, 7, 13], [-1, 6, 12], [0, 6, 15], [-2, 5, 13]],
    chordBars: 2, padType: 'sine', padCut: 500, padVol: 0.06, bassVol: 0,
    sub: { vol: 0.22, steps: [0] }, glint: { vol: 0.045, p: 0.12, root: 82, scale: [0, 1, 3, 6, 8] },
    motif: { notes: head(2, PHRYGIAN), root: 70, every: 16, at: 8, vol: 0.06, type: 'glass' },
  },
  // THE LURELIGHT: faster and darker than 'boss' (C# phrygian); its ostinato is boss's figure turned around,
  // a phrygian-dominant turn closes the progression, and the THEME head returns as a sawtooth call
  boss2: {
    key: 'C# phrygian', bpm: 148, root: 37, seed: 149, vol: 0.85,
    prog: [[0, 7, 12, 15], [1, 8, 13], [-2, 5, 10, 13], [0, 7, 12, 16]],
    chordBars: 2, padType: 'square', padCut: 800, padVol: 0.03,
    scale: [0, 1, 3, 5, 7, 8], melRoot: 73, density: 0.18, melVol: 0.08, melType: 'pluck',
    ostinato: { vol: 0.09, pat: [0, 12, 0, 0, 1, 0, 12, 3] }, bassVol: 0,
    drums: { kick: [0, 3, 4], snare: [4], hat: 'all', fill: true }, sub: { vol: 0.12, steps: [0], oct: 12 },
    motif: { notes: head(2, PHRYGIAN), root: 61, every: 8, at: 4, vol: 0.09, type: 'pluck', wave: 'sawtooth' },
  },
  // the descent (after the Blightmoth): THEME whole, down a minor third in B dorian; the raised sixth gives hope,
  // the minor third and the bubbling underneath keep it uneasy
  stage2: {
    key: 'B dorian', bpm: 68, root: 47, seed: 151, vol: 0.9,
    prog: [[0, 3, 7], [-4, 0, 3], [5, 9, 12], [-2, 2, 5], [0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]],
    chordBars: 1, padType: 'triangle', padCut: 1300, padVol: 0.06,
    theme: THEME.map(([s, o, l]) => [s, DORIAN(o), l]), themeRoot: 59, melVol: 0.15, melType: 'bell',
    arp: { every: 1, vol: 0.04, oct: 12, pat: [0, 1, 2, 1, 3, 2, 1, 2], fromLoop: 1 },
    bassVol: 0.09, bubble: { vol: 0.03 },
  },
};
