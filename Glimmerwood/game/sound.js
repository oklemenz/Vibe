// Glimmerwood — complete audio: synthesized SFX, generative music, ambience beds.
// Pure Web Audio API. No files, no imports. Safe without an AudioContext (no-ops).

const NOOP_API = {
  unlock() {}, play() {}, music() {}, setVolume() {}, setMuted() {}, ambience() {},
  get muted() { return false; },
};

// ---------- small helpers ----------
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (...n) => {
  let h = 2166136261 >>> 0;
  for (const x of n) { h ^= (x | 0) + 0x9e3779b9; h = Math.imul(h, 16777619) >>> 0; }
  return h;
};

// ---------- music definitions ----------
// Title theme (original): 8 bars of 8 eighth-notes; [step, semitone offset from key root (D4), length in 8ths].
const THEME = [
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
const TO_MAJOR = { 3: 4, 8: 9, 10: 11 };
const majorize = (o) => { const pc = ((o % 12) + 12) % 12; return o + ((TO_MAJOR[pc] ?? pc) - pc); };

const PENT_MIN = [0, 3, 5, 7, 10];
const PENT_MAJ = [0, 2, 4, 7, 9];

// root: MIDI of key root used for pads (≈ octave 3). Chords are semitone offsets from root.
const TRACKS = {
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
const PHRASE = 8;

export function createSound() {
  const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
  if (!AC) return NOOP_API;

  let ctx = null;
  let master, comp, sfxBus, musicBus, ambBus, revIn, noiseBuf;
  let volume = 0.8, muted = false;
  let desiredMusic = null, desiredAmb = null;
  let players = [];        // active music players (one + fading ones)
  let amb = null, ambOld = [];
  let timer = null;
  let orbIdx = 0, orbLast = -10;
  let failed = false;
  // voice limiting state: name -> sorted end times; [maxVoices, minGapSec, voiceLenSec]
  const voices = {}, lastPlay = {};
  let totalVoices = [];
  const LIMITS = {
    _: [4, 0.03, 0.6],
    orb: [6, 0.035, 0.6], step: [2, 0.06, 0.08], hit: [4, 0.03, 0.12], land: [2, 0.05, 0.15],
    menu: [2, 0.03, 0.06], spit: [4, 0.04, 0.15], splash: [2, 0.08, 0.5],
    die: [1, 0.5, 1.6], seed: [1, 0.3, 1.6], ability: [1, 0.3, 1.6], door: [2, 0.2, 1.5], bossRoar: [1, 0.5, 1.2],
    lifecell: [2, 0.2, 1.4], save: [1, 0.3, 1.4],
  };

  // ---------- graph ----------
  function build() {
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    try {
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.005; comp.release.value = 0.2;
    } catch (e) { /* ignore */ }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5 * volume;
    master.connect(comp); comp.connect(ctx.destination);

    // reverb send bus
    const conv = ctx.createConvolver();
    conv.buffer = makeIR(2.6);
    revIn = ctx.createGain(); revIn.gain.value = 1;
    const revOut = ctx.createGain(); revOut.gain.value = 0.55;
    revIn.connect(conv); conv.connect(revOut); revOut.connect(master);

    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.6; musicBus.connect(master);
    const mSend = ctx.createGain(); mSend.gain.value = 0.5; musicBus.connect(mSend); mSend.connect(revIn);
    ambBus = ctx.createGain(); ambBus.gain.value = 0.4; ambBus.connect(master);
    const aSend = ctx.createGain(); aSend.gain.value = 0.3; ambBus.connect(aSend); aSend.connect(revIn);

    const sr = ctx.sampleRate || 44100;
    noiseBuf = ctx.createBuffer(1, Math.floor(sr * 2), sr);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    timer = setInterval(tick, 100);
  }

  function makeIR(sec) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.floor(sr * sec);
    const buf = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        const decay = Math.pow(1 - x, 3.2) * Math.exp(-x * 2.5);
        // darken the tail progressively (one-pole lowpass with closing coefficient)
        const k = 0.75 - 0.6 * x;
        lp = lp + k * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * decay * (i < sr * 0.012 ? i / (sr * 0.012) : 1);
      }
    }
    return buf;
  }

  // ---------- voice primitives ----------
  function cleanup(src, nodes) {
    src.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } };
  }
  // envelope: 0 -> v (attack a) -> exp decay to silence at t+dur
  function env(param, t, a, dur, v) {
    v = Math.max(0.0002, v); // exp ramp needs a positive start
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(v, t + a);
    param.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.01));
  }
  // generic oscillator tone
  function tone(dest, t, o) {
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    const f = Math.max(1, o.f);
    osc.frequency.setValueAtTime(f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + (o.ft || o.dur));
    if (o.detune) osc.detune.setValueAtTime(o.detune, t);
    const g = ctx.createGain();
    env(g.gain, t, o.a ?? 0.005, o.dur, o.v ?? 0.3);
    const nodes = [osc, g];
    let head = osc;
    if (o.lp) {
      const fl = ctx.createBiquadFilter();
      fl.type = 'lowpass'; fl.frequency.setValueAtTime(o.lp, t); fl.Q.value = o.q ?? 0.7;
      if (o.lp2) fl.frequency.exponentialRampToValueAtTime(o.lp2, t + o.dur);
      head.connect(fl); head = fl; nodes.push(fl);
    }
    head.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + o.dur + 0.05);
    cleanup(osc, nodes);
    return osc;
  }
  // filtered noise burst
  function noise(dest, t, o) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true; // long bursts (wind/door/die) + random offset would run off the 2 s buffer and click
    if (o.rate) src.playbackRate.setValueAtTime(o.rate, t);
    const fl = ctx.createBiquadFilter();
    fl.type = o.ft || 'bandpass';
    fl.frequency.setValueAtTime(o.f, t);
    if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t + (o.fdur || o.dur));
    fl.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    env(g.gain, t, o.a ?? 0.003, o.dur, o.v ?? 0.3);
    src.connect(fl); fl.connect(g); g.connect(dest);
    src.start(t, Math.random() * 1.2); src.stop(t + o.dur + 0.05);
    cleanup(src, [src, fl, g]);
    return src;
  }
  // FM bell: sine carrier, sine modulator with decaying index
  function bell(dest, t, f, o = {}) {
    const dur = o.dur ?? 2.2, v = o.v ?? 0.2, ratio = o.ratio ?? 3.5, idx = o.idx ?? 1.6;
    const car = ctx.createOscillator(); car.type = 'sine'; car.frequency.setValueAtTime(f, t);
    const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.setValueAtTime(f * ratio, t);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * idx, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, f * 0.02), t + Math.min(dur, 0.6));
    const g = ctx.createGain();
    env(g.gain, t, o.a ?? 0.004, dur, v);
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(dest);
    car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
    cleanup(car, [car, mod, mg, g]);
  }
  function pluck(dest, t, f, o = {}) {
    const dur = o.dur ?? 0.7;
    tone(dest, t, { type: o.type || 'triangle', f, dur, v: o.v ?? 0.1, a: 0.003, lp: Math.min(8000, f * 6), lp2: Math.max(200, f * 1.2) });
  }
  function pad(dest, t, notes, dur, cfg) {
    const a = Math.min(1.6, dur * 0.35), rel = 1.2;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 0.8;
    const c = cfg.padCut;
    fl.frequency.setValueAtTime(c * 0.6, t);
    fl.frequency.linearRampToValueAtTime(c, t + dur * 0.5);
    fl.frequency.linearRampToValueAtTime(c * 0.7, t + dur + rel);
    const g = ctx.createGain();
    const v = cfg.padVol;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.setValueAtTime(v, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + rel);
    fl.connect(g); g.connect(dest);
    const nodes = [fl, g];
    let last = null;
    const choir = cfg.padType === 'choir';
    for (const m of notes) {
      const f = mtof(m);
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = choir ? 'triangle' : cfg.padType;
        o.frequency.setValueAtTime(choir ? f * (det < 0 ? 1 : 2) : f, t);
        o.detune.setValueAtTime(det, t);
        o.connect(fl);
        o.start(t); o.stop(t + dur + rel + 0.05);
        nodes.push(o); last = o;
      }
    }
    if (choir) { // a vowel-ish formant to make triangles sing
      const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 800; bp.Q.value = 2; bp.gain.value = 6;
      fl.disconnect(); fl.connect(bp); bp.connect(g); nodes.push(bp);
    }
    if (last) cleanup(last, nodes);
  }
  function kick(dest, t, v = 0.5) {
    tone(dest, t, { f: 120, f2: 40, ft: 0.12, dur: 0.25, v, a: 0.002 });
  }
  function hat(dest, t, v = 0.04) {
    noise(dest, t, { ft: 'highpass', f: 7000, q: 0.7, dur: 0.05, v });
  }

  // ---------- output routing per SFX ----------
  function outNode(pan, gain, rev) {
    const g = ctx.createGain(); g.gain.value = gain;
    let p = null;
    if (ctx.createStereoPanner) {
      p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
      g.connect(p); p.connect(sfxBus);
    } else g.connect(sfxBus);
    let s = null;
    if (rev > 0) { s = ctx.createGain(); s.gain.value = rev; g.connect(s); s.connect(revIn); }
    // disconnect routing nodes once everything has rung out
    setTimeout(() => { for (const n of [g, p, s]) if (n) { try { n.disconnect(); } catch (e) { /* */ } } }, 4500);
    return g;
  }

  const PENT_ORB = [0, 2, 4, 7, 9, 12, 14, 16];

  // each SFX: (out, t, p) — p = pitch multiplier. [fn, reverbSend]
  const SFX = {
    jump: [(o, t, p) => {
      tone(o, t, { type: 'triangle', f: 280 * p, f2: 620 * p, dur: 0.16, v: 0.3 });
      noise(o, t, { f: 1800 * p, f2: 3500 * p, q: 1.2, dur: 0.12, v: 0.08 });
    }, 0.1],
    doublejump: [(o, t, p) => {
      noise(o, t, { ft: 'highpass', f: 2500, f2: 6000, q: 0.8, dur: 0.25, v: 0.1, a: 0.02 });
      [84, 88, 91, 96].forEach((m, i) => bell(o, t + i * 0.035, mtof(m) * p, { dur: 0.5, v: 0.07, ratio: 2, idx: 0.8 }));
    }, 0.4],
    land: [(o, t, p) => {
      noise(o, t, { ft: 'lowpass', f: 700 * p, f2: 120, q: 0.8, dur: 0.14, v: 0.22 });
      tone(o, t, { f: 120 * p, f2: 50, dur: 0.12, v: 0.2 });
    }, 0],
    step: [(o, t, p) => {
      noise(o, t, { f: (900 + Math.random() * 500) * p, q: 1.5, dur: 0.05, v: 0.06 });
    }, 0],
    walljump: [(o, t, p) => {
      noise(o, t, { f: 1200 * p, f2: 400, q: 2, dur: 0.08, v: 0.15 });
      tone(o, t + 0.01, { type: 'triangle', f: 380 * p, f2: 900 * p, dur: 0.15, v: 0.15 });
    }, 0.15],
    dash: [(o, t, p) => {
      noise(o, t, { f: 400 * p, f2: 3200 * p, fdur: 0.18, q: 1.6, dur: 0.32, v: 0.3, a: 0.03 });
      tone(o, t, { type: 'sine', f: 180 * p, f2: 90, dur: 0.25, v: 0.12, a: 0.01 });
      bell(o, t + 0.02, 1760 * p, { dur: 0.35, v: 0.04, ratio: 1.5, idx: 1 });
    }, 0.25],
    attack: [(o, t, p) => {
      noise(o, t, { ft: 'highpass', f: 4000 * p, q: 0.7, dur: 0.12, v: 0.14 });
      tone(o, t, { type: 'sine', f: 900 * p, f2: 2400 * p, ft: 0.06, dur: 0.18, v: 0.1 });
      bell(o, t + 0.01, 2349 * p, { dur: 0.4, v: 0.06, ratio: 2.76, idx: 1.2 });
    }, 0.3],
    hit: [(o, t, p) => {
      tone(o, t, { type: 'square', f: 240 * p, f2: 90 * p, dur: 0.1, v: 0.12, lp: 2000 });
      noise(o, t, { f: 1600 * p, q: 1, dur: 0.07, v: 0.22 });
    }, 0.1],
    enemyDie: [(o, t, p) => {
      noise(o, t, { ft: 'lowpass', f: 4000 * p, f2: 200, q: 1, dur: 0.45, v: 0.3 });
      tone(o, t, { type: 'triangle', f: 700 * p, f2: 90, dur: 0.35, v: 0.15 });
      [79, 86, 91].forEach((m, i) => bell(o, t + 0.05 + i * 0.05, mtof(m + Math.floor(Math.random() * 3) * 2) * p, { dur: 0.6, v: 0.05 }));
    }, 0.35],
    hurt: [(o, t, p) => {
      tone(o, t, { type: 'triangle', f: 200 * p, f2: 85 * p, dur: 0.28, v: 0.25, lp: 900 });
      noise(o, t, { ft: 'lowpass', f: 800, q: 0.7, dur: 0.16, v: 0.25 });
    }, 0.1],
    die: [(o, t, p) => {
      tone(o, t, { type: 'triangle', f: 620 * p, f2: 70 * p, dur: 1.3, v: 0.2, lp: 2000, lp2: 300, a: 0.02 });
      [81, 76, 72, 69, 64].forEach((m, i) => bell(o, t + i * 0.16, mtof(m) * p, { dur: 0.9, v: 0.07, ratio: 2 }));
      noise(o, t, { ft: 'lowpass', f: 1200, f2: 150, q: 0.5, dur: 1.0, v: 0.1, a: 0.1 });
    }, 0.5],
    orb: [(o, t, p) => {
      const now = ctx.currentTime;
      if (now - orbLast > 1.2) orbIdx = 0;
      orbLast = now;
      const m = 84 + PENT_ORB[orbIdx % PENT_ORB.length] + (Math.random() < 0.2 ? 2 : 0);
      orbIdx++;
      bell(o, t, mtof(m) * p, { dur: 0.6, v: 0.09, ratio: 2, idx: 0.9 });
    }, 0.35],
    lifecell: [(o, t, p) => {
      [76, 83, 88, 92].forEach((m, i) => bell(o, t + i * 0.06, mtof(m) * p, { dur: 1.3, v: 0.07, ratio: 3, idx: 1.1 }));
      tone(o, t, { type: 'triangle', f: mtof(64) * p, dur: 1.2, v: 0.08, a: 0.05 });
    }, 0.5],
    seed: [(o, t, p) => {
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 1.5;
      fl.frequency.setValueAtTime(300, t);
      fl.frequency.exponentialRampToValueAtTime(4000, t + 0.8);
      fl.frequency.exponentialRampToValueAtTime(800, t + 1.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      fl.connect(g); g.connect(o);
      const nodes = [fl, g]; let last;
      for (const m of [50, 57, 62, 66, 69]) for (const d of [-9, 9]) {
        const s = ctx.createOscillator(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(mtof(m) * p, t); s.detune.setValueAtTime(d, t);
        s.connect(fl); s.start(t); s.stop(t + 1.55); nodes.push(s); last = s;
      }
      cleanup(last, nodes);
      [74, 78, 81, 86, 90, 93].forEach((m, i) => bell(o, t + 0.15 + i * 0.09, mtof(m) * p, { dur: 1.2, v: 0.06, ratio: 2 }));
    }, 0.6],
    ability: [(o, t, p) => {
      const seq = [62, 66, 69, 74, 78, 81, 86, 90];
      seq.forEach((m, i) => bell(o, t + i * 0.09, mtof(m) * p, { dur: 1.0 - i * 0.04, v: 0.08, ratio: 3, idx: 1.3 }));
      for (const m of [50, 57, 62]) tone(o, t, { type: 'sawtooth', f: mtof(m) * p, dur: 1.5, v: 0.05, a: 0.4, lp: 400, lp2: 3000 });
      noise(o, t + 0.5, { ft: 'highpass', f: 5000, q: 0.5, dur: 1.0, v: 0.05, a: 0.3 });
    }, 0.6],
    save: [(o, t, p) => {
      for (const m of [60, 64, 67, 72]) tone(o, t, { type: 'triangle', f: mtof(m) * p, dur: 1.3, v: 0.07, a: 0.12, lp: 2200 });
      bell(o, t + 0.1, mtof(84) * p, { dur: 1.2, v: 0.05, ratio: 2 });
    }, 0.5],
    heal: [(o, t, p) => {
      tone(o, t, { type: 'sine', f: 440 * p, f2: 880 * p, dur: 0.6, v: 0.1, a: 0.08 });
      [81, 85, 88, 93].forEach((m, i) => bell(o, t + 0.08 + i * 0.07, mtof(m) * p, { dur: 0.7, v: 0.05, ratio: 2 }));
    }, 0.45],
    bramble: [(o, t, p) => {
      for (let i = 0; i < 6; i++) {
        noise(o, t + i * 0.035 + Math.random() * 0.02, { f: (600 + Math.random() * 2500) * p, q: 3, dur: 0.06, v: 0.2 });
      }
      tone(o, t, { type: 'square', f: 140 * p, f2: 60, dur: 0.2, v: 0.08, lp: 1200 });
      noise(o, t, { ft: 'lowpass', f: 1500, f2: 300, dur: 0.35, v: 0.12 });
    }, 0.15],
    crumble: [(o, t, p) => {
      noise(o, t, { ft: 'lowpass', f: 700 * p, f2: 150, q: 0.8, dur: 0.7, v: 0.3, a: 0.02 });
      for (let i = 0; i < 5; i++) noise(o, t + 0.05 + i * 0.09, { f: (300 + Math.random() * 700) * p, q: 2, dur: 0.07, v: 0.15 });
      tone(o, t, { f: 60 * p, f2: 35, dur: 0.6, v: 0.18 });
    }, 0.2],
    splash: [(o, t, p) => {
      noise(o, t, { f: 2200 * p, f2: 400, q: 0.8, dur: 0.45, v: 0.28 });
      noise(o, t, { ft: 'highpass', f: 4000, q: 0.5, dur: 0.2, v: 0.08 });
      for (let i = 0; i < 4; i++) {
        const f = (400 + Math.random() * 500) * p;
        tone(o, t + 0.08 + i * 0.06 + Math.random() * 0.04, { f, f2: f * 2.2, dur: 0.06, v: 0.08 });
      }
    }, 0.3],
    spit: [(o, t, p) => {
      tone(o, t, { type: 'sine', f: 900 * p, f2: 300 * p, dur: 0.12, v: 0.14 });
      noise(o, t, { f: 1200 * p, q: 2, dur: 0.07, v: 0.12 });
    }, 0.1],
    bossHit: [(o, t, p) => {
      tone(o, t, { type: 'square', f: 110 * p, f2: 50 * p, dur: 0.3, v: 0.16, lp: 1200 });
      noise(o, t, { ft: 'lowpass', f: 2500, f2: 300, dur: 0.25, v: 0.25 });
      bell(o, t, 330 * p, { dur: 0.5, v: 0.06, ratio: 1.41, idx: 3 });
    }, 0.3],
    bossRoar: [(o, t, p) => {
      const dur = 1.1;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 4;
      fl.frequency.setValueAtTime(200, t);
      fl.frequency.linearRampToValueAtTime(700, t + 0.3);
      fl.frequency.exponentialRampToValueAtTime(150, t + dur);
      const g = ctx.createGain(); env(g.gain, t, 0.12, dur, 0.28);
      const lfo = ctx.createOscillator(); lfo.frequency.setValueAtTime(23, t);
      const lg = ctx.createGain(); lg.gain.setValueAtTime(9, t);
      lfo.connect(lg);
      fl.connect(g); g.connect(o);
      const nodes = [fl, g, lfo, lg]; let last;
      for (const [f, d] of [[62, 0], [64, 12], [93, -8]]) {
        const s = ctx.createOscillator(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(f * p, t);
        s.frequency.linearRampToValueAtTime(f * 0.75 * p, t + dur);
        s.detune.setValueAtTime(d, t);
        lg.connect(s.frequency);
        s.connect(fl); s.start(t); s.stop(t + dur + 0.05); nodes.push(s); last = s;
      }
      lfo.start(t); lfo.stop(t + dur + 0.05);
      cleanup(last, nodes);
      noise(o, t, { ft: 'lowpass', f: 900, f2: 200, q: 1, dur: 0.9, v: 0.18, a: 0.08 });
    }, 0.35],
    door: [(o, t, p) => {
      tone(o, t, { type: 'sine', f: 48 * p, f2: 38 * p, dur: 1.4, v: 0.3, a: 0.15 });
      tone(o, t, { type: 'triangle', f: 72 * p, f2: 55 * p, dur: 1.3, v: 0.1, a: 0.2, lp: 300 });
      noise(o, t, { ft: 'lowpass', f: 300, q: 1, dur: 1.4, v: 0.25, a: 0.2 });
      noise(o, t + 0.1, { f: 500, f2: 900, q: 6, dur: 1.1, v: 0.06, a: 0.3, rate: 0.5 });
    }, 0.4],
    menu: [(o, t, p) => {
      tone(o, t, { type: 'sine', f: 1800 * p, dur: 0.04, v: 0.08 });
    }, 0.05],
    select: [(o, t, p) => {
      bell(o, t, 880 * p, { dur: 0.3, v: 0.08, ratio: 2, idx: 0.7 });
      bell(o, t + 0.07, 1318.5 * p, { dur: 0.5, v: 0.08, ratio: 2, idx: 0.7 });
    }, 0.3],
    pause: [(o, t, p) => {
      tone(o, t, { type: 'triangle', f: 660 * p, dur: 0.15, v: 0.1 });
      tone(o, t + 0.08, { type: 'triangle', f: 440 * p, dur: 0.25, v: 0.1 });
    }, 0.25],
  };

  // freeze a param at its current value (no click), then let caller ramp from there
  function hold(param, now) {
    if (param.cancelAndHoldAtTime) { try { param.cancelAndHoldAtTime(now); return; } catch (e) { /* fall through */ } }
    const v = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(v, now);
  }

  // ---------- music players ----------
  function makePlayer(name) {
    const cfg = TRACKS[name];
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(cfg.vol, now + 2);
    out.connect(musicBus);
    const themeMap = cfg.theme ? new Map(cfg.theme.map((n) => [n[0], n])) : null;
    return {
      name, cfg, out, themeMap, step: 0, next: now + 0.08, fadeAt: Infinity, killAt: Infinity,
      rng: null, rr: null, mi: 4, stepDur: 60 / cfg.bpm / 2, chord: cfg.prog[0],
    };
  }

  function scheduleStep(P, s, t) {
    const c = P.cfg, out = P.out, sd = P.stepDur;
    const bar = Math.floor(s / 8), st = s % 8;
    const loop = Math.floor(bar / PHRASE);
    if (st === 0 || P.resync || !P.rng) {
      P.rng = mulberry32(hash(c.seed, bar % PHRASE, loop % 2));      // pitch choices: vary every other phrase
      P.rr = mulberry32(hash(c.seed * 7, bar % 4));                  // rhythm: call/response every 4 bars
      // after a skip-forward (hidden tab) re-enter the current chord mid-way so the pad isn't silent for bars
      const resync = P.resync && !(st === 0 && bar % c.chordBars === 0);
      P.resync = false;
      if ((st === 0 && bar % c.chordBars === 0) || resync) {
        const ci = Math.floor(bar / c.chordBars) % c.prog.length;
        P.chord = c.prog[ci];
        const dur = (c.chordBars * 8 - (bar % c.chordBars) * 8 - st) * sd;
        pad(out, t, P.chord.map((o) => c.root + o), dur, c);
        if (c.bassVol) {
          const lo = Math.min(...P.chord);
          const bm = c.root - 12 + (((lo % 12) + 12) % 12);
          tone(out, t, { type: 'triangle', f: mtof(bm), dur: dur * 0.9, v: c.bassVol, a: 0.05, lp: 400 });
        }
      }
    }
    const rng = P.rng, rr = P.rr;
    const r1 = rr(), r2 = rng(), r3 = rng(); // consume fixed count per step for determinism

    // melody
    if (P.themeMap) {
      const n = P.themeMap.get(s % 64);
      if (n) {
        const f = mtof(c.themeRoot + n[1]);
        const dur = Math.max(1.2, n[2] * sd * 2.2);
        bell(out, t, f, { dur, v: c.melVol, ratio: 2, idx: 1.1 });
        // variation: on odd loops add a soft upper-octave shimmer on long notes
        if (loop % 2 === 1 && n[2] >= 3) bell(out, t + sd, f * 2, { dur: 1.2, v: c.melVol * 0.3, ratio: 3, idx: 0.6 });
        // occasional grace note from the scale below on later loops
        if (loop >= 2 && n[2] >= 2 && r2 < 0.25) bell(out, t - sd * 0.25 > ctx.currentTime ? t - sd * 0.25 : t, mtof(c.themeRoot + n[1] + 2), { dur: 0.3, v: c.melVol * 0.35, ratio: 2 });
      }
    } else if (c.scale) {
      let prob = c.density * (st % 2 === 0 ? 1.2 : 0.5) * (st === 0 ? 1.3 : 1);
      if (bar % 4 === 3 && st > 4) prob *= 0.3; // breathe at phrase ends
      if (r1 < prob) {
        const sc = c.scale, n = sc.length;
        const jump = r2 < 0.15 ? (r3 < 0.5 ? -3 : 3) : Math.floor(r3 * 5) - 2;
        P.mi = clamp(P.mi + jump, 0, n * 2 - 1);
        const m = c.melRoot + sc[P.mi % n] + 12 * Math.floor(P.mi / n) - 12;
        const f = mtof(m);
        if (c.melType === 'pluck') pluck(out, t, f, { v: c.melVol, dur: 1.0 });
        else bell(out, t, f, { dur: 2.4, v: c.melVol, ratio: r2 < 0.5 ? 2 : 3.5, idx: 1.2 });
      }
    }

    // arpeggio
    if (c.arp && (c.arp.fromLoop === undefined || loop >= c.arp.fromLoop) && st % c.arp.every === 0) {
      const ch = P.chord.slice().sort((a, b) => a - b);
      const k = c.arp.pat[(st / c.arp.every) % c.arp.pat.length];
      const o = ch[k % ch.length] + 12 * Math.floor(k / ch.length);
      pluck(out, t, mtof(c.root + c.arp.oct + o), { v: c.arp.vol * (st === 0 ? 1.2 : 1), dur: 0.6 });
    }

    // low pulse (thorn)
    if (c.pulse && c.pulse.steps.includes(st)) {
      tone(out, t, { type: 'sawtooth', f: mtof(c.root + Math.min(...P.chord) - 12 + 12), dur: sd * 2, v: c.pulse.vol, lp: 500, lp2: 120 });
    }
    // boss ostinato + drums
    if (c.ostinato) {
      const off = c.ostinato.pat[st] + ((Math.min(...P.chord) % 12) + 12) % 12;
      tone(out, t, { type: 'sawtooth', f: mtof(c.root + off), dur: sd * 0.95, v: c.ostinato.vol, lp: 900, lp2: 150, q: 4 });
    }
    if (c.drums) {
      if (st % 4 === 0) kick(out, t, 0.35);
      if (st === 6 && bar % 2 === 1) kick(out, t, 0.2);
      if (st % 2 === 1) hat(out, t, 0.025);
      if (st === 4) noise(out, t, { f: 1800, q: 0.8, dur: 0.12, v: 0.05 });
    }
    if (c.heartbeat && (st === 0 || st === 1)) {
      tone(out, t, { f: st === 0 ? 70 : 60, f2: 40, dur: 0.22, v: st === 0 ? 0.2 : 0.13, lp: 200 });
    }
    if (c.drip && r1 > 0.93 && st % 2 === 1) {
      const f = 1400 + r3 * 1400;
      tone(out, t, { f, f2: f * 1.8, ft: 0.04, dur: 0.09, v: 0.035 });
    }
  }

  // ---------- ambience ----------
  const AMB = {
    forest: { ft: 'bandpass', f: 1100, q: 0.5, v: 0.12, lfo: 0.07, depth: 400, evt: [3, 7] },
    cave: { ft: 'lowpass', f: 220, q: 0.9, v: 0.35, lfo: 0.05, depth: 60, evt: [1.5, 5] },
    water: { ft: 'bandpass', f: 800, q: 0.8, v: 0.18, lfo: 0.3, depth: 300, evt: [0.4, 1.6] },
    wind: { ft: 'bandpass', f: 500, q: 2.5, v: 0.22, lfo: 0.09, depth: 320, evt: [4, 9] },
  };
  function startAmb(kind) {
    const a = AMB[kind];
    const now = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = a.ft; fl.frequency.setValueAtTime(a.f, now); fl.Q.value = a.q;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.setValueAtTime(a.lfo, now);
    const lg = ctx.createGain(); lg.gain.setValueAtTime(a.depth, now);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(a.v, now + 1.5);
    lfo.connect(lg); lg.connect(fl.frequency);
    src.connect(fl); fl.connect(g); g.connect(ambBus);
    src.start(now); lfo.start(now);
    return { kind, a, src, lfo, g, nodes: [src, fl, lfo, lg, g], nextEvt: now + 1 + Math.random() * 2 };
  }
  function stopAmb(A) {
    const now = ctx.currentTime;
    hold(A.g.gain, now);
    A.g.gain.linearRampToValueAtTime(0, now + 1.5);
    try { A.src.stop(now + 1.6); A.lfo.stop(now + 1.6); } catch (e) { /* */ }
    A.src.onended = () => { for (const n of A.nodes) { try { n.disconnect(); } catch (e) { /* */ } } };
  }
  function ambEvent(A, t) {
    const k = A.kind, R = Math.random;
    if (k === 'forest') { // distant bird: two or three quick chirps
      const base = 2200 + R() * 1500, n = 2 + Math.floor(R() * 2), pan = R() * 1.6 - 0.8;
      const o = ambOut(pan);
      for (let i = 0; i < n; i++) tone(o, t + i * 0.11, { f: base, f2: base * (1.3 + R() * 0.3), ft: 0.06, dur: 0.08, v: 0.04 });
    } else if (k === 'cave' || k === 'water') { // drip / bubble
      const f = k === 'cave' ? 1000 + R() * 1200 : 300 + R() * 400;
      tone(ambOut(R() * 1.6 - 0.8), t, { f, f2: f * (k === 'cave' ? 2 : 2.6), ft: 0.05, dur: 0.08, v: k === 'cave' ? 0.08 : 0.05 });
    } else if (k === 'wind') { // gust swell
      noise(ambOut(R() * 1.2 - 0.6), t, { f: 400 + R() * 300, f2: 900 + R() * 400, q: 1.5, dur: 2.5, v: 0.12, a: 1.0 });
    }
  }
  function ambOut(pan) {
    const g = ctx.createGain(); g.gain.value = 1;
    let p = null;
    if (ctx.createStereoPanner) { p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(ambBus); }
    else g.connect(ambBus);
    setTimeout(() => { try { g.disconnect(); if (p) p.disconnect(); } catch (e) { /* */ } }, 4000);
    return g;
  }

  // ---------- scheduler ----------
  function tick() {
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // hidden tabs throttle setInterval to ~1 Hz: look further ahead so music keeps flowing
      const hidden = typeof document !== 'undefined' && document.hidden;
      const ahead = now + (hidden ? 1.5 : 0.3);
      for (const P of players) {
        if (P.next < now - 0.05) { // throttled/stalled: skip forward instead of piling past notes up
          const skip = Math.ceil((now - P.next) / P.stepDur);
          P.step += skip; P.next += skip * P.stepDur;
          P.resync = true;
        }
        let guard = 64;
        while (P.next < ahead && P.next < P.fadeAt && guard-- > 0) {
          const s = P.step, t = Math.max(P.next, now);
          P.step++; P.next += P.stepDur; // advance first so a throwing step can't wedge the player
          try { scheduleStep(P, s, t); } catch (e) { /* skip this step */ }
        }
      }
      players = players.filter((P) => {
        if (now >= P.killAt) { try { P.out.disconnect(); } catch (e) { /* */ } return false; }
        return true;
      });
      if (amb && now >= amb.nextEvt) {
        ambEvent(amb, now + 0.05);
        amb.nextEvt = now + amb.a.evt[0] + Math.random() * (amb.a.evt[1] - amb.a.evt[0]);
      }
    } catch (e) { /* never let audio break the game */ }
  }

  function applyMusic() {
    const cur = players.find((P) => P.fadeAt === Infinity);
    const name = desiredMusic;
    if (cur && cur.name === name) return;
    const now = ctx.currentTime;
    if (cur) {
      hold(cur.out.gain, now);
      cur.out.gain.linearRampToValueAtTime(0, now + 2);
      cur.fadeAt = now + 2;        // stop scheduling new notes after the fade
      cur.killAt = now + 6;        // disconnect after the reverb/bell tails
    }
    if (!name || !TRACKS[name]) return;
    // rapid A->B->A: revive A if it is still fading out (no restart, no extra player)
    const back = players.find((P) => P.name === name && P.fadeAt > now);
    if (back) {
      hold(back.out.gain, now);
      back.out.gain.linearRampToValueAtTime(back.cfg.vol, now + 1.5);
      back.fadeAt = Infinity; back.killAt = Infinity;
      players = players.filter((P) => P !== back); players.push(back);
    } else {
      players.push(makePlayer(name));
    }
    // cap simultaneous fading players: rapid switching must not stack up schedulers
    const fading = players.filter((P) => P.fadeAt !== Infinity && P.killAt > now + 0.5);
    for (let i = 0; i < fading.length - 2; i++) {
      const P = fading[i];
      hold(P.out.gain, now);
      P.out.gain.linearRampToValueAtTime(0, now + 0.15);
      P.fadeAt = Math.min(P.fadeAt, now); P.killAt = now + 0.5;
    }
    tick();
  }
  function applyAmb() {
    if ((amb ? amb.kind : null) === desiredAmb) return;
    if (amb) stopAmb(amb);
    amb = desiredAmb && AMB[desiredAmb] ? startAmb(desiredAmb) : null;
  }
  function applyMaster() {
    if (!ctx) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(muted ? 0 : 0.5 * volume, now, 0.05);
  }

  // ---------- public API ----------
  return {
    unlock() {
      if (failed) return;
      try {
        if (!ctx) {
          build();
          // iOS: play a silent buffer inside the gesture
          const b = ctx.createBufferSource(); b.buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
          b.connect(ctx.destination); b.start(0); b.stop(ctx.currentTime + 0.02);
          b.onended = () => { try { b.disconnect(); } catch (e) { /* */ } };
          applyMusic(); applyAmb();
        }
        if (ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume) { // 'suspended' or Safari 'interrupted'
          const p = ctx.resume();
          if (p && p.catch) p.catch(() => {});
        }
      } catch (e) {
        failed = true;
        if (timer) clearInterval(timer);
        try { if (ctx && ctx.close) ctx.close(); } catch (e2) { /* */ }
        ctx = null;
      }
    },
    play(name, opts = {}) {
      if (!ctx || failed) return;
      const def = SFX[name];
      if (!def) return;
      // don't queue SFX into a suspended clock (they'd all fire at once on resume)
      if (ctx.state && ctx.state !== 'running') return;
      try {
        opts = opts || {};
        const fin = (v) => typeof v === 'number' && Number.isFinite(v);
        const pitch = fin(opts.pitch) && opts.pitch > 0 ? clamp(opts.pitch, 0.25, 4) : 1;
        const gain = opts.gain === undefined || !fin(opts.gain) ? 1 : clamp(opts.gain, 0, 1);
        const pan = fin(opts.pan) ? clamp(opts.pan, -1, 1) : 0;
        if (gain <= 0) return;
        const now = ctx.currentTime;
        // voice limiting: per-name max concurrent voices + min retrigger gap, plus a global cap
        const lim = LIMITS[name] || LIMITS._;
        let vs = voices[name];
        if (!vs) vs = voices[name] = [];
        while (vs.length && vs[0] <= now) vs.shift();
        totalVoices = totalVoices.filter((e) => e > now);
        if (vs.length >= lim[0] || totalVoices.length >= 40) return;
        if (now - (lastPlay[name] ?? -1) < lim[1]) return;
        lastPlay[name] = now;
        const end = now + lim[2];
        vs.push(end); totalVoices.push(end);
        const o = outNode(pan, gain, def[1]);
        def[0](o, now + 0.005, pitch);
      } catch (e) { /* ignore */ }
    },
    music(track) {
      const name = track && TRACKS[track] ? track : null;
      if (name === desiredMusic) return;
      desiredMusic = name;
      if (ctx && !failed) { try { applyMusic(); } catch (e) { /* */ } }
    },
    ambience(kind) {
      const k = kind && AMB[kind] ? kind : null;
      if (k === desiredAmb) return;
      desiredAmb = k;
      if (ctx && !failed) { try { applyAmb(); } catch (e) { /* */ } }
    },
    setVolume(v) { volume = clamp(+v || 0, 0, 1); try { applyMaster(); } catch (e) { /* */ } },
    setMuted(m) { muted = !!m; try { applyMaster(); } catch (e) { /* */ } },
    get muted() { return muted; },
  };
}

export const SOUND_NAMES = [
  'jump', 'doublejump', 'land', 'step', 'walljump', 'dash', 'attack', 'hit', 'enemyDie', 'hurt', 'die', 'orb',
  'lifecell', 'seed', 'ability', 'save', 'heal', 'bramble', 'crumble', 'splash', 'spit', 'bossHit', 'bossRoar',
  'door', 'menu', 'select', 'pause',
];
export const MUSIC_TRACKS = ['title', 'cave', 'glade', 'thorn', 'canopy', 'shaft', 'grotto', 'shrine', 'heart', 'boss', 'ending'];
