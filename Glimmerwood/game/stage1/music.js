// Glimmerwood stage 1 music: the game's THEME motif (shared by every stage) and the stage-1 tracks.
// Pure data, no imports. Field reference: game/core/sound.js (makePlayer / scheduleStep).

// ---------- music definitions ----------
// Title theme (original): 8 bars of 8 eighth-notes; [step, semitone offset from key root (D4), length in 8ths].
export const THEME = [
  [0, 7, 2], [2, 12, 2], [4, 14, 1], [5, 15, 1], [6, 14, 2],
  [8, 12, 6], [14, 10, 1], [15, 7, 1],
  [16, 10, 2], [18, 15, 2], [20, 17, 1], [21, 19, 1], [22, 17, 2],
  [24, 14, 4], [28, 12, 2], [30, 10, 2],
  [32, 7, 2], [34, 12, 2], [36, 14, 1], [37, 15, 1], [38, 19, 2],
  [40, 20, 3], [43, 19, 1], [44, 17, 2], [46, 15, 2],
  [48, 17, 2], [50, 15, 1], [51, 14, 1], [52, 12, 2], [54, 11, 2],
  [56, 14, 3], [59, 12, 1], [60, 11, 4],
];
// map aeolian -> ionian pitch classes (F->F#, Bb->B, C->C#)
export const TO_MAJOR = { 3: 4, 8: 9, 10: 11 };
export const majorize = (o) => { const pc = ((o % 12) + 12) % 12; return o + ((TO_MAJOR[pc] ?? pc) - pc); };

export const PENT_MIN = [0, 3, 5, 7, 10];
export const PENT_MAJ = [0, 2, 4, 7, 9];

// root: MIDI of key root used for pads (≈ octave 3). Chords are semitone offsets from root.
export const TRACKS1 = {
  title: {
    key: 'D aeolian', bpm: 76, root: 50, seed: 11, vol: 0.9,
    prog: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5], [0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]],
    chordBars: 1, padType: 'sawtooth', padCut: 900, padVol: 0.05,
    theme: THEME, themeRoot: 62, melVol: 0.16, melType: 'bell',
    arp: { every: 1, vol: 0.045, oct: 12, pat: [0, 1, 2, 1, 3, 2, 1, 2], fromLoop: 1 },
    bassVol: 0.09,
  },
  ending: {
    key: 'D major', bpm: 70, root: 50, seed: 99, vol: 0.9,
    prog: [[0, 4, 7], [5, 9, 12], [-3, 0, 4], [-5, -1, 2], [0, 4, 7], [5, 9, 12], [2, 5, 9], [-5, -1, 2]],
    chordBars: 1, padType: 'triangle', padCut: 1600, padVol: 0.07,
    theme: THEME.map(([s, o, l]) => [s, majorize(o), l]), themeRoot: 62, melVol: 0.16, melType: 'bell',
    arp: { every: 1, vol: 0.05, oct: 12, pat: [0, 1, 2, 3, 2, 1, 2, 1], fromLoop: 0 },
    bassVol: 0.1,
  },
  cave: {
    key: 'A aeolian (minor pentatonic melody)', bpm: 60, root: 45, seed: 23, vol: 0.85,
    prog: [[0, 7, 15], [-4, 3, 12], [-2, 5, 14], [0, 7, 15]],
    chordBars: 2, padType: 'triangle', padCut: 600, padVol: 0.08,
    scale: PENT_MIN, melRoot: 69, density: 0.16, melVol: 0.12, melType: 'bell', bassVol: 0.08,
    drip: true,
  },
  glade: {
    key: 'G major pentatonic', bpm: 84, root: 43, seed: 37, vol: 0.85,
    prog: [[0, 4, 7, 14], [-3, 4, 9, 12], [-7, 0, 4, 9], [2, 7, 11, 14]],
    chordBars: 2, padType: 'sawtooth', padCut: 1100, padVol: 0.04,
    scale: PENT_MAJ, melRoot: 67, density: 0.3, melVol: 0.13, melType: 'bell',
    arp: { every: 1, vol: 0.05, oct: 12, pat: [0, 2, 1, 3, 2, 1, 3, 2] }, bassVol: 0.09,
  },
  thorn: {
    key: 'E phrygian', bpm: 70, root: 40, seed: 41, vol: 0.85,
    prog: [[0, 7, 12, 15], [1, 8, 13], [0, 7, 15], [-2, 5, 10, 13]],
    chordBars: 2, padType: 'sawtooth', padCut: 650, padVol: 0.05,
    scale: [0, 1, 3, 7, 8], melRoot: 64, density: 0.18, melVol: 0.11, melType: 'pluck',
    pulse: { vol: 0.05, steps: [0, 3, 6] }, bassVol: 0.1,
  },
  canopy: {
    key: 'C lydian', bpm: 92, root: 48, seed: 53, vol: 0.8,
    prog: [[0, 4, 7, 11], [2, 6, 9, 14], [-1, 4, 7, 11], [2, 6, 9, 12]],
    chordBars: 2, padType: 'triangle', padCut: 2000, padVol: 0.06,
    scale: [0, 2, 4, 6, 7, 11], melRoot: 72, density: 0.26, melVol: 0.1, melType: 'bell',
    arp: { every: 1, vol: 0.045, oct: 24, pat: [0, 1, 2, 3, 2, 1, 0, 2] }, bassVol: 0.07,
  },
  shaft: {
    key: 'F# dorian', bpm: 66, root: 42, seed: 67, vol: 0.85,
    prog: [[0, 7, 15, 21], [5, 9, 12, 16], [-2, 5, 14], [0, 7, 15]],
    chordBars: 2, padType: 'sawtooth', padCut: 800, padVol: 0.045,
    scale: [0, 2, 3, 7, 9], melRoot: 66, density: 0.14, melVol: 0.12, melType: 'bell',
    arp: { every: 2, vol: 0.05, oct: 12, pat: [0, 1, 2, 3] }, bassVol: 0.08,
  },
  grotto: {
    key: 'Eb major pentatonic', bpm: 64, root: 51, seed: 79, vol: 0.85,
    prog: [[0, 4, 7, 14], [-3, 0, 4, 11], [-7, -3, 0, 7], [-5, 2, 5, 9]],
    chordBars: 2, padType: 'triangle', padCut: 1200, padVol: 0.065,
    scale: PENT_MAJ, melRoot: 75, density: 0.2, melVol: 0.1, melType: 'pluck',
    arp: { every: 1, vol: 0.035, oct: 12, pat: [0, 2, 3, 1, 2, 3, 1, 0] }, bassVol: 0.08, drip: true,
  },
  shrine: {
    key: 'D dorian', bpm: 56, root: 50, seed: 83, vol: 0.85,
    prog: [[0, 7, 15], [5, 9, 14], [-2, 5, 10, 14], [0, 7, 14]],
    chordBars: 2, padType: 'choir', padCut: 1400, padVol: 0.06,
    scale: [0, 2, 3, 7, 9], melRoot: 74, density: 0.12, melVol: 0.13, melType: 'bell', bassVol: 0.07,
  },
  heart: {
    key: 'C# aeolian', bpm: 72, root: 49, seed: 97, vol: 0.85,
    prog: [[0, 3, 7], [-4, 3, 8], [-7, 0, 3], [-5, -1, 2]],
    chordBars: 2, padType: 'sawtooth', padCut: 700, padVol: 0.05,
    scale: [0, 2, 3, 7, 8], melRoot: 73, density: 0.15, melVol: 0.11, melType: 'bell',
    heartbeat: true, bassVol: 0.06,
  },
  boss: {
    key: 'D phrygian', bpm: 136, root: 38, seed: 113, vol: 0.85,
    prog: [[0, 7, 12, 15], [1, 8, 13], [0, 7, 15], [-2, 5, 10, 13]],
    chordBars: 2, padType: 'sawtooth', padCut: 1000, padVol: 0.035,
    scale: [0, 1, 3, 5, 7, 8], melRoot: 74, density: 0.22, melVol: 0.09, melType: 'pluck',
    ostinato: { vol: 0.09, pat: [0, 0, 12, 0, 0, 1, 0, 3] }, drums: true, bassVol: 0,
  },
};
