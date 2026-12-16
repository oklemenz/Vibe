// Glimmerwood stage 3 music ("The Ashen Crown"): one track per biome, the forge escape, the Hollow (two phases) and the
// ascent interlude. Pure data. Every track is built from the game's THEME (game/stage1/music.js):
//   cinder   the THEME head as a smouldering horn call over taiko and crackle (F phrygian)
//   forge    the head in glass over a minor ostinato and anvil/piston percussion (G aeolian)
//   skyroot  the THEME whole in E lydian, a third-below harmony and a horn doubling join on the second pass
//   eclipse  the THEME inverted, slow glass over a choir pad, a void of sub pulses (D, dark dorian/phrygian)
//   escape   the forge ostinato at 168 bpm, the head as a horn call every 4 bars
//   boss3    the THEME backwards (retrograde) in horns against the stage-1 boss ostinato (D phrygian, as 'boss')
//   boss3dark the eclipse phase: the THEME backwards AND inverted in choir, drums thinned to a heartbeat
//   stage3   the ascent: the THEME whole in A dorian, rising arpeggio, high wind
//
// Fields beyond stages 1-2 (optional, read by game/core/sound.js scheduleStep):
//   themeType: 'bell'|'glass'|'pluck'|'brass'|'choir'  voice of the `theme` line (default: melType, then bell)
//   voices:  [{ notes, root, vol, type, len?=64, fromLoop? }]  extra THEME lines (harmony, doublings)
//   motif.type also 'brass' | 'choir'
//   ostinato: { vol, pat, wave?, lp?, lp2?, q?, oct? }
//   taiko:   { vol, steps:[st], f?, roll?, from? }   heavy low drums (first listed step accented)
//   perc:    { vol, anvil?:[st], piston?:[st], hiss?:[st], chain?, from? }   forge machinery as percussion
//   crackle: { vol, p }   ember crackle on random steps
//   drumsFrom: loop index from which `drums` play (8-bar loops)

import { THEME } from '../stage1/music.js';

// ---- THEME transforms ----
const remap = (tbl) => (o) => { const pc = ((o % 12) + 12) % 12; return o + ((tbl[pc] ?? pc) - pc); };
const AEOLIAN = (o) => o;
const DORIAN = remap({ 8: 9 });
const PHRYGIAN = remap({ 2: 1 });
const LYDIAN = remap({ 3: 4, 5: 6, 8: 9, 10: 11 });
const mode = (notes, fn) => notes.map(([s, o, l]) => [s, fn(o), l]);
const head = (bars, fn = AEOLIAN) => mode(THEME.filter(([s]) => s < bars * 8), fn);
// inversion around a pivot offset (12 = the key root an octave up): every rise becomes a fall
const invert = (notes, piv = 12) => notes.map(([s, o, l]) => [s, 2 * piv - o, l]);
// retrograde: the line played backwards in its 64-step cycle
const retro = (notes, len = 64) => notes.map(([s, o, l]) => [len - s - l, o, l]).sort((a, b) => a[0] - b[0]);
// diatonic shift by k scale degrees inside `sc` (pitch classes, ascending)
const diat = (notes, k, sc) => notes.map(([s, o, l]) => {
  const oct = Math.floor(o / 12), pc = o - oct * 12;
  let i = sc.indexOf(pc);
  if (i < 0) i = sc.findIndex((x) => x > pc) - 1;
  const j = i + k, n = sc.length;
  return [s, oct * 12 + sc[((j % n) + n) % n] + 12 * Math.floor(j / n), l];
});

const SKY = mode(THEME, LYDIAN);                    // the THEME in lydian: G -> G#, all raised to major
const LYD = [0, 2, 4, 6, 7, 9, 11];
const INV = invert(THEME);                          // the THEME upside down
const BACK = retro(mode(THEME, PHRYGIAN));          // backwards (phrygian, as the stage-1 boss)
const BACKINV = retro(invert(mode(THEME, PHRYGIAN))); // backwards and upside down

export const TRACKS3 = {
  // Cinderroot Hollows: heavy, slow, smouldering. Taiko on the downbeats, a sawtooth drone, ember crackle,
  // dark plucks; the THEME head rises out of the ash as a low horn call
  cinder: {
    key: 'F phrygian', bpm: 70, root: 41, seed: 163, vol: 0.85,
    prog: [[0, 7, 12, 15], [1, 8, 13], [-2, 5, 10, 14], [0, 7, 13]],
    chordBars: 2, padType: 'sawtooth', padCut: 560, padVol: 0.042,
    scale: [0, 1, 3, 5, 7, 8], melRoot: 65, density: 0.12, melVol: 0.085, melType: 'pluck', bassVol: 0.07,
    drone: { vol: 0.04, type: 'sawtooth', lp: 190 },
    taiko: { vol: 0.24, steps: [0, 3, 6], f: 84, roll: true }, crackle: { vol: 0.035, p: 0.22 },
    motif: { notes: head(2, PHRYGIAN), root: 53, every: 8, at: 4, vol: 0.06, type: 'brass' },
  },
  // The Rootforge: mechanical. Anvils and pistons are the drum kit, chains rattle, a minor square ostinato turns
  // like a gear; the THEME head in glass, as if struck on the machine's bronze
  forge: {
    key: 'G aeolian', bpm: 108, root: 43, seed: 167, vol: 0.82,
    prog: [[0, 3, 7, 12], [-4, 0, 3, 8], [-7, -4, 0, 5], [-5, -2, 2, 7]],
    chordBars: 2, padType: 'square', padCut: 700, padVol: 0.028,
    scale: [0, 2, 3, 7, 8], melRoot: 67, density: 0.08, melVol: 0.08, melType: 'glass', bassVol: 0.075,
    ostinato: { vol: 0.06, pat: [0, 12, 7, 12, 3, 12, 7, 10], wave: 'square', lp: 1500, lp2: 320, q: 2, oct: 12 },
    perc: { vol: 1, anvil: [0, 5], piston: [2, 6], hiss: [7], chain: true },
    sub: { vol: 0.1, steps: [0] },
    motif: { notes: head(2), root: 67, every: 8, at: 4, vol: 0.1, type: 'glass' },
  },
  // Skyroot Crown: the THEME in full glory. E lydian above the clouds at dawn; the first pass is bells over a
  // shimmering arpeggio, from the second pass a third-below harmony, a horn doubling and soaring toms join in
  skyroot: {
    key: 'E lydian', bpm: 88, root: 52, seed: 173, vol: 0.88,
    prog: [[0, 4, 7, 14], [5, 9, 12, 16], [2, 6, 9, 14], [-5, -1, 2, 9], [0, 4, 7, 14], [2, 6, 9, 14], [4, 7, 11, 16], [-5, -1, 2, 7]],
    chordBars: 1, padType: 'triangle', padCut: 2200, padVol: 0.06,
    theme: SKY, themeRoot: 64, melVol: 0.15, melType: 'bell',
    voices: [
      { notes: diat(SKY, -2, LYD), root: 64, vol: 0.07, type: 'glass', fromLoop: 1 },
      { notes: SKY, root: 52, vol: 0.035, type: 'brass', fromLoop: 1 },
    ],
    arp: { every: 1, vol: 0.04, oct: 24, pat: [0, 1, 2, 3, 4, 3, 2, 1] }, bassVol: 0.09,
    wind: { vol: 0.03 }, taiko: { vol: 0.13, steps: [0, 6], f: 110, from: 1 },
  },
  // The Hollow Star: still and vast. The THEME upside down, slow glass bells over a choir and a pedal; the void
  // breathes with sub pulses and rare glints
  eclipse: {
    key: 'D (THEME inverted: dorian with a flat second)', bpm: 46, root: 38, seed: 179, vol: 0.88,
    prog: [[0, 7, 15], [-2, 5, 14], [-4, 3, 12], [1, 8, 13]],
    chordBars: 2, padType: 'choir', padCut: 1100, padVol: 0.065, bassVol: 0,
    theme: INV, themeRoot: 62, melVol: 0.11, themeType: 'glass',
    drone: { vol: 0.035, type: 'sine', lp: 260 }, sub: { vol: 0.16, steps: [0] },
    glint: { vol: 0.03, p: 0.08, root: 86, scale: [0, 1, 3, 7, 8] },
  },
  // THE FORGE WAKES: the forge ostinato driven at 168 bpm, full kit + anvils, the THEME head as an urgent horn
  escape: {
    key: 'G aeolian', bpm: 168, root: 43, seed: 181, vol: 0.85,
    prog: [[0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -2, 2]],
    chordBars: 1, padType: 'square', padCut: 900, padVol: 0.026,
    scale: [0, 2, 3, 7, 8], melRoot: 79, density: 0.06, melVol: 0.05, melType: 'pluck', bassVol: 0,
    ostinato: { vol: 0.085, pat: [0, 12, 7, 12, 3, 12, 7, 10], lp: 1200, lp2: 200, q: 3 },
    drums: { kick: [0, 2, 4, 6], snare: [4], hat: 'all', fill: true },
    perc: { vol: 0.6, anvil: [0], piston: [3, 7] }, sub: { vol: 0.08, steps: [0], oct: 12 },
    motif: { notes: head(2), root: 67, every: 4, at: 2, vol: 0.075, type: 'brass' },
  },
  // THE HOLLOW: Lumen's shadow plays his THEME backwards, in horns, against the stage-1 boss ostinato (same key,
  // same figure: the Blightmoth fight echoes underneath). Taiko for weight
  boss3: {
    key: 'D phrygian', bpm: 140, root: 38, seed: 191, vol: 0.85,
    prog: [[0, 7, 12, 15], [1, 8, 13], [0, 7, 15], [-2, 5, 10, 13]],
    chordBars: 2, padType: 'sawtooth', padCut: 950, padVol: 0.03,
    theme: BACK, themeRoot: 62, melVol: 0.06, themeType: 'brass',
    ostinato: { vol: 0.085, pat: [0, 0, 12, 0, 0, 1, 0, 3] }, bassVol: 0,
    drums: { kick: [0, 3, 4], snare: [4], hat: 'odd', fill: true }, taiko: { vol: 0.1, steps: [0], f: 70 },
  },
  // ECLIPSE (boss phase 2): the lights die. The THEME backwards and inverted in a choir, the ostinato muffled in
  // the dark, drums thinned to a kick + heartbeat (no `hat`: no hats); same key and tempo: a fade, not a cut
  boss3dark: {
    key: 'D phrygian (dark)', bpm: 140, root: 38, seed: 193, vol: 0.8,
    prog: [[0, 7, 12, 15], [1, 8, 13], [0, 7, 15], [-2, 5, 10, 13]],
    chordBars: 2, padType: 'choir', padCut: 800, padVol: 0.035,
    theme: BACKINV, themeRoot: 62, melVol: 0.05, themeType: 'choir',
    ostinato: { vol: 0.08, pat: [0, 0, 12, 0, 0, 1, 0, 3], lp: 480, lp2: 120, q: 2.5 }, bassVol: 0,
    drums: { kick: [4] }, heartbeat: true, sub: { vol: 0.07, steps: [0] },
    glint: { vol: 0.035, p: 0.1, root: 86, scale: [0, 1, 3, 7, 8] },
  },
  // the ascent (after the Lurelight): moonlight pours upward; the THEME whole a fifth above the title, in A dorian,
  // a choir pad and a climbing arpeggio, high wind
  stage3: {
    key: 'A dorian', bpm: 72, root: 45, seed: 197, vol: 0.9,
    prog: [[0, 3, 7], [-4, 0, 3], [5, 9, 12], [-2, 2, 5], [0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]],
    chordBars: 1, padType: 'choir', padCut: 1500, padVol: 0.055,
    theme: mode(THEME, DORIAN), themeRoot: 69, melVol: 0.14, melType: 'bell',
    arp: { every: 1, vol: 0.04, oct: 12, pat: [0, 1, 2, 3, 4, 5, 6, 7], fromLoop: 1 },
    bassVol: 0.08, wind: { vol: 0.03 },
  },
};
