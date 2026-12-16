// Glimmerwood — complete audio: synthesized SFX, generative music, ambience beds.
// Pure Web Audio API. No files; track data from game/stageN/music.js. Safe without an AudioContext (no-ops).

import { TRACKS1 } from '../stage1/music.js';
import { TRACKS2 } from '../stage2/music.js';
import { TRACKS3 } from '../stage3/music.js';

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
// Track data lives per stage (game/stageN/music.js); the engine below plays any of them by name.
const TRACKS = { ...TRACKS1, ...TRACKS2, ...(TRACKS3 || {}) };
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
    key: [1, 0.3, 1], lift: [1, 0.8, 1.2], glide: [1, 0.25, 0.6], slam: [1, 0.2, 0.35], slamland: [1, 0.2, 0.5],
    dive: [1, 0.3, 0.5], bubble: [6, 0.04, 0.12], toad: [3, 0.1, 0.3], eel: [2, 0.15, 0.25], shellclink: [2, 0.06, 0.3],
    bat: [3, 0.1, 0.25], lure: [1, 0.5, 1], boss2Roar: [1, 0.5, 1.5], boss2Hit: [4, 0.03, 0.3], boss2Splash: [2, 0.3, 0.9],
    // stage 3
    tether: [1, 0.12, 0.7], tetherRelease: [1, 0.1, 0.4], phase: [1, 0.15, 0.45], flareCharge: [1, 0.3, 0.6], flare: [3, 0.06, 0.5],
    brazier: [2, 0.15, 1.2], gate: [1, 0.4, 1.6], crusher: [3, 0.08, 0.6], crusherTell: [3, 0.1, 0.45], lava: [3, 0.12, 0.3],
    lavaHiss: [2, 0.1, 0.6], bridge: [2, 0.25, 0.45], imp: [3, 0.1, 0.3], golemSlam: [2, 0.2, 0.8], shockwave: [2, 0.2, 0.9],
    harrier: [2, 0.25, 0.5], mimic: [2, 0.2, 0.9], hollowRoar: [1, 0.6, 1.6], hollowHit: [4, 0.03, 0.35], eclipse: [1, 0.5, 3.6],
    fold: [1, 0.5, 4],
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
  // stage-3 melodic voices (theme lines / `voices` / motif types): len in steps, sd = step duration
  function voice(dest, t, f, type, v, len, sd) {
    if (type === 'pluck') pluck(dest, t, f, { v, dur: Math.max(0.5, len * sd * 1.6) });
    else if (type === 'glass') bell(dest, t, f, { dur: Math.max(1.2, len * sd * 2.4), v, ratio: 4, idx: 0.6 });
    else if (type === 'brass') { // two detuned saws, filter opening on the attack (horn-like)
      const dur = Math.max(0.3, len * sd * 1.1);
      tone(dest, t, { type: 'sawtooth', f, dur, v, a: 0.03, lp: f * 6, lp2: f * 1.4, q: 1.2, detune: -6 });
      tone(dest, t, { type: 'sawtooth', f, dur, v: v * 0.8, a: 0.04, lp: f * 5, lp2: f * 1.3, q: 1.2, detune: 6 });
    } else if (type === 'choir') { // slow-blooming vowel: triangles through a formant peak, linear swell
      const dur = Math.max(0.8, len * sd * 1.3), a = Math.min(0.5, dur * 0.4);
      const fl = ctx.createBiquadFilter(); fl.type = 'peaking'; fl.frequency.value = 900; fl.Q.value = 2; fl.gain.value = 7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a);
      g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
      fl.connect(g); g.connect(dest);
      const nodes = [fl, g]; let last = null;
      for (const [m, d] of [[1, -8], [1, 8], [2, 0]]) {
        const o = ctx.createOscillator(); o.type = 'triangle';
        o.frequency.setValueAtTime(f * m, t); o.detune.setValueAtTime(d, t);
        o.connect(fl); o.start(t); o.stop(t + dur + 0.65); nodes.push(o); last = o;
      }
      cleanup(last, nodes);
    } else if (type === 'sub') tone(dest, t, { f, dur: Math.max(0.4, len * sd), v, a: 0.02 });
    else bell(dest, t, f, { dur: Math.max(1.2, len * sd * 2.2), v, ratio: 2, idx: 1.1 });
  }
  function taikoHit(dest, t, v, f = 92) { // big low drum: pitched body + skin thump
    tone(dest, t, { f, f2: f * 0.45, ft: 0.25, dur: 0.55, v, a: 0.003 });
    noise(dest, t, { ft: 'lowpass', f: 500, f2: 120, q: 1, dur: 0.22, v: v * 0.6 });
  }
  function anvil(dest, t, v, f = 1180) { // struck metal: inharmonic FM + a click
    bell(dest, t, f, { dur: 0.7, v, ratio: 1.41, idx: 3.5 });
    bell(dest, t, f * 1.73, { dur: 0.35, v: v * 0.4, ratio: 2.76, idx: 1.5 });
    noise(dest, t, { f: 4200, q: 2, dur: 0.025, v: v * 1.4 });
  }
  function piston(dest, t, v) { // pneumatic thud with a short exhaust
    tone(dest, t, { f: 75, f2: 42, ft: 0.1, dur: 0.22, v, a: 0.002 });
    noise(dest, t, { ft: 'lowpass', f: 700, f2: 150, q: 1.4, dur: 0.18, v: v * 0.8 });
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
  const srnd = mulberry32(0x9e1d); // seeded variation for the stage-2 recipes
  const s3 = mulberry32(0x3a5c);   // seeded variation for the stage-3 recipes + beds (own stream: stage 1/2 stay identical)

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

    // ---- stage 2 ('door' above is also the key door / gate opening) ----
    key: [(o, t, p) => { // found a key: bright metallic jingle, D major
      [86, 90, 93, 98].forEach((m, i) => bell(o, t + i * 0.05, mtof(m) * p, { dur: 0.9, v: 0.07, ratio: 2.76, idx: 1.2 }));
      noise(o, t, { ft: 'highpass', f: 6000, q: 0.5, dur: 0.25, v: 0.05 });
      tone(o, t, { type: 'triangle', f: mtof(74) * p, dur: 0.7, v: 0.05, a: 0.03 });
    }, 0.45],
    lift: [(o, t, p) => { // lift departs: clunk + chain rattle + a short hum (call on start / stop, not per frame)
      tone(o, t, { f: 90 * p, f2: 45, dur: 0.22, v: 0.22 });
      noise(o, t, { f: 900 * p, q: 2, dur: 0.06, v: 0.15 });
      for (let i = 0; i < 5; i++) noise(o, t + 0.08 + i * 0.11, { f: (1400 + srnd() * 900) * p, q: 6, dur: 0.04, v: 0.06 });
      tone(o, t + 0.05, { type: 'sawtooth', f: 55 * p, dur: 1.1, v: 0.05, a: 0.2, lp: 300 });
      noise(o, t + 0.05, { ft: 'lowpass', f: 250, q: 1, dur: 1.1, v: 0.08, a: 0.25 });
    }, 0.15],
    glide: [(o, t, p) => { // moth wings open: soft whoosh + airy bell
      noise(o, t, { f: 600 * p, f2: 1800 * p, fdur: 0.4, q: 2.5, dur: 0.6, v: 0.12, a: 0.1 });
      noise(o, t + 0.05, { ft: 'highpass', f: 3500, q: 0.6, dur: 0.35, v: 0.03, a: 0.08 });
      bell(o, t + 0.05, mtof(93) * p, { dur: 0.6, v: 0.035, ratio: 2, idx: 0.6 });
    }, 0.4],
    slam: [(o, t, p) => { // plunge starts: falling whistle + rush of air
      tone(o, t, { type: 'triangle', f: 900 * p, f2: 180 * p, dur: 0.3, v: 0.12 });
      noise(o, t, { f: 3000 * p, f2: 500 * p, fdur: 0.28, q: 1.6, dur: 0.34, v: 0.2, a: 0.02 });
    }, 0.15],
    slamland: [(o, t, p) => { // stone-slam impact
      tone(o, t, { f: 150 * p, f2: 35, ft: 0.2, dur: 0.45, v: 0.4, a: 0.002 });
      noise(o, t, { ft: 'lowpass', f: 2500 * p, f2: 150, q: 0.8, dur: 0.5, v: 0.32 });
      for (let i = 0; i < 4; i++) noise(o, t + 0.06 + i * 0.07, { f: (300 + srnd() * 600) * p, q: 2, dur: 0.06, v: 0.1 });
      bell(o, t, 110 * p, { dur: 0.5, v: 0.05, ratio: 1.41, idx: 3 });
    }, 0.3],
    dive: [(o, t, p) => { // sink under: muffled plunge, bubbles rising
      noise(o, t, { ft: 'lowpass', f: 1600 * p, f2: 250, q: 1, dur: 0.45, v: 0.22, a: 0.01 });
      tone(o, t, { f: 260 * p, f2: 90 * p, dur: 0.35, v: 0.12 });
      for (let i = 0; i < 5; i++) {
        const f = (300 + srnd() * 350) * p;
        tone(o, t + 0.1 + i * 0.07, { f, f2: f * 2.5, ft: 0.06, dur: 0.08, v: 0.05 });
      }
    }, 0.3],
    bubble: [(o, t, p) => { // one bubble (Lurelight volleys, swimming)
      const f = (380 + srnd() * 260) * p;
      tone(o, t, { f, f2: f * 2.6, ft: 0.07, dur: 0.1, v: 0.12 });
      noise(o, t, { ft: 'lowpass', f: 700, q: 1, dur: 0.08, v: 0.05 });
    }, 0.25],
    toad: [(o, t, p) => { // Glowtoad croak: two throaty pulses
      for (let i = 0; i < 2; i++) {
        tone(o, t + i * 0.13, { type: 'sawtooth', f: (150 - i * 20) * p, f2: (110 - i * 15) * p, dur: 0.11, v: 0.13, lp: 700, lp2: 300, q: 3 });
        tone(o, t + i * 0.13, { type: 'square', f: (75 - i * 10) * p, dur: 0.1, v: 0.05, lp: 400 });
      }
    }, 0.15],
    eel: [(o, t, p) => { // eel lunge: wet hiss + quick electric zip
      noise(o, t, { f: 1200 * p, f2: 3500 * p, fdur: 0.15, q: 2.5, dur: 0.25, v: 0.15, a: 0.01 });
      tone(o, t, { type: 'sawtooth', f: 220 * p, f2: 660 * p, dur: 0.18, v: 0.06, lp: 2500 });
      tone(o, t + 0.04, { f: 140 * p, f2: 70, dur: 0.2, v: 0.12 });
    }, 0.2],
    shellclink: [(o, t, p) => { // strike glances off a shell
      bell(o, t, 1480 * p, { dur: 0.4, v: 0.1, ratio: 1.41, idx: 3 });
      bell(o, t + 0.012, 2217 * p, { dur: 0.25, v: 0.05, ratio: 2.76, idx: 1.5 });
      noise(o, t, { f: 3500 * p, q: 3, dur: 0.04, v: 0.16 });
      tone(o, t, { type: 'square', f: 300 * p, f2: 180 * p, dur: 0.06, v: 0.05, lp: 1500 });
    }, 0.25],
    bat: [(o, t, p) => { // Gale bat swoop: high chirps over a wing flutter
      for (let i = 0; i < 3; i++) tone(o, t + i * 0.07, { f: (3200 + i * 300) * p, f2: (4800 + i * 300) * p, ft: 0.04, dur: 0.05, v: 0.06 });
      for (let i = 0; i < 4; i++) noise(o, t + i * 0.06, { f: 700 * p, q: 1.5, dur: 0.05, v: 0.11 });
    }, 0.2],
    lure: [(o, t, p) => { // the lure flares (bite tell): eerie glassy swell rising
      tone(o, t, { f: 440 * p, f2: 1320 * p, dur: 0.9, v: 0.08, a: 0.35 });
      tone(o, t, { f: 446 * p, f2: 1340 * p, dur: 0.9, v: 0.06, a: 0.35 });
      [93, 99, 104].forEach((m, i) => bell(o, t + 0.15 + i * 0.12, mtof(m) * p, { dur: 0.9, v: 0.05, ratio: 4.2, idx: 0.7 }));
      noise(o, t, { ft: 'highpass', f: 5000, q: 0.5, dur: 0.8, v: 0.03, a: 0.4 });
    }, 0.5],
    boss2Roar: [(o, t, p) => { // the Lurelight surfaces and bellows: wobbling saws, gurgle beneath
      const dur = 1.4;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 5;
      fl.frequency.setValueAtTime(160, t);
      fl.frequency.linearRampToValueAtTime(620, t + 0.4);
      fl.frequency.exponentialRampToValueAtTime(120, t + dur);
      const g = ctx.createGain(); env(g.gain, t, 0.15, dur, 0.28);
      const lfo = ctx.createOscillator(); lfo.frequency.setValueAtTime(31, t);
      const lg = ctx.createGain(); lg.gain.setValueAtTime(7, t);
      lfo.connect(lg);
      fl.connect(g); g.connect(o);
      const nodes = [fl, g, lfo, lg]; let last;
      for (const [f, d] of [[46, 0], [49, 15], [69, -10]]) {
        const s = ctx.createOscillator(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(f * p, t);
        s.frequency.linearRampToValueAtTime(f * 0.7 * p, t + dur);
        s.detune.setValueAtTime(d, t);
        lg.connect(s.frequency);
        s.connect(fl); s.start(t); s.stop(t + dur + 0.05); nodes.push(s); last = s;
      }
      lfo.start(t); lfo.stop(t + dur + 0.05);
      cleanup(last, nodes);
      noise(o, t, { ft: 'lowpass', f: 700, f2: 160, q: 1, dur: 1.2, v: 0.18, a: 0.1 });
      for (let i = 0; i < 6; i++) {
        const f = (150 + srnd() * 200) * p;
        tone(o, t + 0.2 + i * 0.15, { f, f2: f * 2.2, ft: 0.08, dur: 0.1, v: 0.06 });
      }
    }, 0.4],
    boss2Hit: [(o, t, p) => { // Lurelight takes a hit: thick slap + clangy undertone, wet tail
      tone(o, t, { type: 'square', f: 95 * p, f2: 42 * p, dur: 0.32, v: 0.16, lp: 1000 });
      noise(o, t, { ft: 'lowpass', f: 2200, f2: 250, dur: 0.28, v: 0.25 });
      bell(o, t, 262 * p, { dur: 0.5, v: 0.06, ratio: 1.41, idx: 3 });
      tone(o, t + 0.06, { f: 320 * p, f2: 800 * p, ft: 0.07, dur: 0.1, v: 0.06 });
    }, 0.3],
    boss2Splash: [(o, t, p) => { // the Lurelight breaches / crashes back: big splash + low boom
      tone(o, t, { f: 90 * p, f2: 32, ft: 0.4, dur: 0.7, v: 0.35, a: 0.004 });
      noise(o, t, { f: 1800 * p, f2: 250, q: 0.7, dur: 0.9, v: 0.32 });
      noise(o, t, { ft: 'highpass', f: 3500, q: 0.5, dur: 0.5, v: 0.1 });
      for (let i = 0; i < 8; i++) {
        const f = (300 + srnd() * 500) * p;
        tone(o, t + 0.12 + i * 0.07 + srnd() * 0.04, { f, f2: f * 2.2, dur: 0.07, v: 0.07 });
      }
    }, 0.4],
    // ---- stage 3 ("The Ashen Crown") ----
    tether: [(o, t, p) => { // light-rope attaches: a bright zip up + a ringing spirit bell, a soft hum along the rope
      noise(o, t, { f: 1500 * p, f2: 5200 * p, fdur: 0.1, q: 2, dur: 0.16, v: 0.13, a: 0.005 });
      tone(o, t, { f: 600 * p, f2: 1800 * p, ft: 0.08, dur: 0.14, v: 0.08 });
      bell(o, t + 0.04, mtof(93) * p, { dur: 0.8, v: 0.06, ratio: 3, idx: 0.9 });
      bell(o, t + 0.07, mtof(100) * p, { dur: 0.6, v: 0.03, ratio: 2, idx: 0.6 });
      tone(o, t + 0.05, { type: 'triangle', f: mtof(69) * p, dur: 0.5, v: 0.05, a: 0.06, lp: 1500 });
    }, 0.4],
    tetherRelease: [(o, t, p) => { // let go: the rope snaps back into light
      noise(o, t, { ft: 'highpass', f: 3500 * p, q: 0.7, dur: 0.1, v: 0.09 });
      tone(o, t, { f: 1500 * p, f2: 600 * p, ft: 0.09, dur: 0.12, v: 0.07 });
      bell(o, t + 0.02, mtof(88) * p, { dur: 0.45, v: 0.045, ratio: 2, idx: 0.7 });
    }, 0.3],
    phase: [(o, t, p) => { // shade step: a swallowed whoosh through a membrane, hollow detuned chorus
      noise(o, t, { f: 2600 * p, f2: 500 * p, fdur: 0.28, q: 2.2, dur: 0.34, v: 0.18, a: 0.07 });
      tone(o, t, { f: 330 * p, f2: 160 * p, dur: 0.36, v: 0.08, a: 0.05 });
      tone(o, t, { f: 339 * p, f2: 163 * p, dur: 0.36, v: 0.07, a: 0.05 });
      bell(o, t + 0.03, mtof(77) * p, { dur: 0.6, v: 0.04, ratio: 1.5, idx: 2.2 });
    }, 0.45],
    flareCharge: [(o, t, p) => { // ember gathering (call once when the hold starts): a warm swell rising for ~0.45 s
      tone(o, t, { type: 'sawtooth', f: 110 * p, f2: 330 * p, ft: 0.5, dur: 0.55, v: 0.07, a: 0.4, lp: 300, lp2: 2400 });
      tone(o, t, { f: 220 * p, f2: 660 * p, ft: 0.5, dur: 0.55, v: 0.06, a: 0.4 });
      noise(o, t, { f: 400 * p, f2: 2200 * p, fdur: 0.5, q: 1.4, dur: 0.55, v: 0.08, a: 0.42 });
      for (let i = 0; i < 4; i++) noise(o, t + 0.1 + i * 0.09 + s3() * 0.03, { f: (2500 + s3() * 3000) * p, q: 5, dur: 0.02, v: 0.06 });
    }, 0.2],
    flare: [(o, t, p) => { // the bolt flies: a fiery whoomph, a crackle trail and an ember bell
      noise(o, t, { ft: 'lowpass', f: 3200 * p, f2: 300, q: 1, dur: 0.42, v: 0.24, a: 0.01 });
      tone(o, t, { type: 'triangle', f: 720 * p, f2: 210 * p, dur: 0.3, v: 0.11 });
      bell(o, t + 0.01, mtof(86) * p, { dur: 0.6, v: 0.05, ratio: 2.76, idx: 1.4 });
      for (let i = 0; i < 5; i++) noise(o, t + 0.06 + i * 0.05 + s3() * 0.03, { f: (2000 + s3() * 3500) * p, q: 5, dur: 0.02, v: 0.07 });
    }, 0.3],
    brazier: [(o, t, p) => { // a brazier catches: whoomph of flame + a rising D-major fifth of bells
      noise(o, t, { ft: 'lowpass', f: 300 * p, f2: 2400 * p, fdur: 0.15, q: 1.2, dur: 0.7, v: 0.22, a: 0.03 });
      tone(o, t, { f: 90 * p, f2: 55, dur: 0.5, v: 0.16, a: 0.01 });
      [74, 81, 86].forEach((m, i) => bell(o, t + 0.08 + i * 0.08, mtof(m) * p, { dur: 1.1, v: 0.055, ratio: 2, idx: 1 }));
      for (let i = 0; i < 6; i++) noise(o, t + 0.15 + i * 0.1 + s3() * 0.06, { f: (2000 + s3() * 3000) * p, q: 5, dur: 0.02, v: 0.05 });
    }, 0.45],
    gate: [(o, t, p) => { // the flame gate parts: a roaring fire sweep down, a deep stone release, a chord of light
      noise(o, t, { ft: 'lowpass', f: 2600 * p, f2: 200, q: 1.5, dur: 1.3, v: 0.25, a: 0.06 });
      tone(o, t, { f: 60 * p, f2: 38 * p, dur: 1.2, v: 0.25, a: 0.1 });
      tone(o, t, { type: 'sawtooth', f: 73 * p, f2: 55 * p, dur: 1.1, v: 0.05, a: 0.15, lp: 400 });
      [62, 69, 74, 78].forEach((m, i) => bell(o, t + 0.25 + i * 0.07, mtof(m + 12) * p, { dur: 1.2, v: 0.05, ratio: 2, idx: 1 }));
    }, 0.5],
    crusher: [(o, t, p) => { // the piston slams down: iron on stone, a clang and a hiss of released steam
      tone(o, t, { f: 120 * p, f2: 34, ft: 0.15, dur: 0.45, v: 0.38, a: 0.002 });
      noise(o, t, { ft: 'lowpass', f: 3000 * p, f2: 160, q: 0.9, dur: 0.4, v: 0.3 });
      bell(o, t, 170 * p, { dur: 0.6, v: 0.07, ratio: 1.41, idx: 4 });
      noise(o, t + 0.12, { ft: 'highpass', f: 4000, q: 0.5, dur: 0.35, v: 0.05, a: 0.04 });
    }, 0.25],
    crusherTell: [(o, t, p) => { // it winds up: ratchet clicks over a rising hiss
      for (let i = 0; i < 3; i++) noise(o, t + i * 0.09, { f: (1800 + i * 300) * p, q: 6, dur: 0.03, v: 0.13 });
      noise(o, t, { f: 1200 * p, f2: 4000 * p, fdur: 0.35, q: 1.5, dur: 0.38, v: 0.06, a: 0.25 });
      tone(o, t, { type: 'square', f: 80 * p, f2: 110 * p, dur: 0.35, v: 0.04, a: 0.2, lp: 400 });
    }, 0.15],
    lava: [(o, t, p) => { // a thick lava bloop (rising bubble + pop)
      const f = (70 + s3() * 40) * p;
      tone(o, t, { f, f2: f * 2.6, ft: 0.14, dur: 0.18, v: 0.2, a: 0.01 });
      noise(o, t + 0.12, { ft: 'lowpass', f: 900 * p, f2: 200, q: 1, dur: 0.12, v: 0.12 });
    }, 0.2],
    lavaHiss: [(o, t, p) => { // something touches the lava: a sizzle + spit
      noise(o, t, { ft: 'highpass', f: 3000 * p, q: 0.7, dur: 0.5, v: 0.16, a: 0.01 });
      noise(o, t, { f: 6500 * p, q: 3, dur: 0.3, v: 0.07 });
      for (let i = 0; i < 4; i++) noise(o, t + 0.04 + i * 0.07 + s3() * 0.03, { f: (1500 + s3() * 2500) * p, q: 5, dur: 0.02, v: 0.08 });
      tone(o, t, { f: 140 * p, f2: 60, dur: 0.2, v: 0.08 });
    }, 0.2],
    bridge: [(o, t, p) => { // rope bridge creak: stretched fibre and old wood
      const f = (105 + s3() * 30) * p;
      tone(o, t, { type: 'sawtooth', f, f2: f * 0.82, dur: 0.32, v: 0.04, a: 0.05, lp: 900, lp2: 500, q: 7 });
      tone(o, t + 0.03, { type: 'sawtooth', f: f * 1.51, f2: f * 1.3, dur: 0.25, v: 0.022, a: 0.05, lp: 1400, q: 7 });
      noise(o, t, { f: 520 * p, q: 9, dur: 0.3, v: 0.05, a: 0.06, rate: 0.35 });
    }, 0.1],
    imp: [(o, t, p) => { // Cinderling chitter: quick squeaky fire-sprite chirps + a little crackle
      for (let i = 0; i < 3; i++) { const f = (900 + s3() * 600) * p; tone(o, t + i * 0.06, { type: 'square', f, f2: f * 1.4, ft: 0.03, dur: 0.045, v: 0.035, lp: 3500 }); }
      for (let i = 0; i < 3; i++) noise(o, t + 0.02 + i * 0.05, { f: (2500 + s3() * 2500) * p, q: 5, dur: 0.02, v: 0.05 });
    }, 0.15],
    golemSlam: [(o, t, p) => { // forge golem's fists hit the floor: huge bronze-on-stone boom + rubble
      tone(o, t, { f: 90 * p, f2: 26, ft: 0.3, dur: 0.75, v: 0.45, a: 0.002 });
      noise(o, t, { ft: 'lowpass', f: 2000 * p, f2: 100, q: 0.8, dur: 0.7, v: 0.32 });
      bell(o, t, 95 * p, { dur: 0.9, v: 0.07, ratio: 1.41, idx: 4 });
      bell(o, t, 142 * p, { dur: 0.6, v: 0.04, ratio: 2.76, idx: 2 });
      for (let i = 0; i < 5; i++) noise(o, t + 0.08 + i * 0.07 + s3() * 0.03, { f: (250 + s3() * 600) * p, q: 2, dur: 0.06, v: 0.1 });
    }, 0.35],
    shockwave: [(o, t, p) => { // the ground wave travels: a rolling rumble with a gritty edge
      noise(o, t, { ft: 'lowpass', f: 240 * p, f2: 900 * p, fdur: 0.3, q: 2, dur: 0.8, v: 0.22, a: 0.04 });
      tone(o, t, { type: 'sawtooth', f: 52 * p, f2: 40 * p, dur: 0.8, v: 0.08, a: 0.05, lp: 220 });
      for (let i = 0; i < 6; i++) noise(o, t + i * 0.1, { f: (500 + s3() * 500) * p, q: 3, dur: 0.05, v: 0.06 });
    }, 0.25],
    harrier: [(o, t, p) => { // sky harrier screech (the dive tell)
      tone(o, t, { type: 'sawtooth', f: 1500 * p, f2: 2900 * p, ft: 0.1, dur: 0.42, v: 0.05, a: 0.02, lp: 5000, lp2: 2200, q: 3 });
      tone(o, t + 0.01, { f: 2300 * p, f2: 3500 * p, ft: 0.12, dur: 0.38, v: 0.05, a: 0.02 });
      noise(o, t, { ft: 'highpass', f: 4000 * p, q: 0.6, dur: 0.3, v: 0.05, a: 0.02 });
    }, 0.4],
    mimic: [(o, t, p) => { // the Hollow's echo forms / dissolves: Lumen's bells reversed and minor, swelling in
      [81, 77, 74, 70].forEach((m, i) => bell(o, t + i * 0.08, mtof(m) * p, { dur: 0.7, v: 0.045, ratio: 4.2, idx: 0.7, a: 0.15 }));
      noise(o, t, { f: 900 * p, f2: 300 * p, q: 2, dur: 0.7, v: 0.08, a: 0.35 });
      tone(o, t, { f: 147 * p, f2: 110 * p, dur: 0.8, v: 0.06, a: 0.3 });
    }, 0.55],
    hollowRoar: [(o, t, p) => { // THE HOLLOW: a hoarse shadow-howl with Lumen's own bells falling inside it
      const dur = 1.5;
      const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 3;
      fl.frequency.setValueAtTime(300, t);
      fl.frequency.linearRampToValueAtTime(1100, t + 0.45);
      fl.frequency.exponentialRampToValueAtTime(220, t + dur);
      const g = ctx.createGain(); env(g.gain, t, 0.25, dur, 0.7);
      const lfo = ctx.createOscillator(); lfo.frequency.setValueAtTime(17, t);
      const lg = ctx.createGain(); lg.gain.setValueAtTime(6, t);
      lfo.connect(lg);
      fl.connect(g); g.connect(o);
      const nodes = [fl, g, lfo, lg]; let last;
      for (const [f, d] of [[73, 0], [77.8, 12], [110, -9], [147, 6]]) {
        const s = ctx.createOscillator(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(f * p, t);
        s.frequency.linearRampToValueAtTime(f * 0.68 * p, t + dur);
        s.detune.setValueAtTime(d, t);
        lg.connect(s.frequency);
        s.connect(fl); s.start(t); s.stop(t + dur + 0.05); nodes.push(s); last = s;
      }
      lfo.start(t); lfo.stop(t + dur + 0.05);
      cleanup(last, nodes);
      noise(o, t, { ft: 'lowpass', f: 1000, f2: 180, q: 1, dur: 1.2, v: 0.22, a: 0.15 });
      [81, 76, 72, 69, 64].forEach((m, i) => bell(o, t + 0.3 + i * 0.13, mtof(m - 12) * p, { dur: 0.9, v: 0.035, ratio: 1.5, idx: 2 }));
    }, 0.45],
    hollowHit: [(o, t, p) => { // the Hollow takes a hit: glassy crack + dark thud (its light leaks out)
      tone(o, t, { type: 'square', f: 130 * p, f2: 55 * p, dur: 0.3, v: 0.14, lp: 1100 });
      noise(o, t, { ft: 'lowpass', f: 2600, f2: 280, dur: 0.26, v: 0.22 });
      bell(o, t, 277 * p, { dur: 0.6, v: 0.06, ratio: 1.5, idx: 3 });
      tone(o, t + 0.03, { f: 2400 * p, f2: 1100 * p, ft: 0.15, dur: 0.2, v: 0.04 });
    }, 0.35],
    eclipse: [(o, t, p) => { // the black sun closes: everything sinks into a vast low choir, a final dark thoom
      tone(o, t, { f: 110 * p, f2: 41 * p, ft: 3, dur: 3.3, v: 0.2, a: 0.3 });
      for (const m of [38, 45, 50, 53]) {
        tone(o, t, { type: 'sawtooth', f: mtof(m) * p, f2: mtof(m - 2) * p, ft: 3, dur: 3.2, v: 0.04, a: 1.0, lp: 2200, lp2: 140 });
        tone(o, t, { type: 'triangle', f: mtof(m + 12) * p, dur: 3.0, v: 0.035, a: 1.3 });
      }
      noise(o, t, { ft: 'lowpass', f: 1500, f2: 70, q: 1, dur: 3.2, v: 0.14, a: 0.5 });
      tone(o, t + 1.6, { f: 70 * p, f2: 28, ft: 0.6, dur: 1.4, v: 0.32, a: 0.004 });
      bell(o, t + 1.6, mtof(50) * p, { dur: 1.6, v: 0.05, ratio: 1.41, idx: 3 });
    }, 0.6],
    fold: [(o, t, p) => { // the Hollow folds into Lumen: a reversed swell drawn inward, then the light blooms (D major)
      noise(o, t, { ft: 'highpass', f: 900, f2: 5000, fdur: 1.4, q: 0.6, dur: 1.5, v: 0.12, a: 1.4 });
      tone(o, t, { f: 147 * p, f2: 294 * p, ft: 1.4, dur: 1.5, v: 0.09, a: 1.35 });
      for (const m of [50, 57, 62, 66, 69]) tone(o, t + 1.45, { type: 'triangle', f: mtof(m) * p, dur: 2.2, v: 0.045, a: 0.08, lp: 3000 });
      [74, 78, 81, 86, 90, 93].forEach((m, i) => bell(o, t + 1.45 + i * 0.08, mtof(m) * p, { dur: 1.5, v: 0.055, ratio: 2, idx: 1 }));
      tone(o, t + 1.45, { f: 73 * p, f2: 36, ft: 0.4, dur: 0.9, v: 0.26, a: 0.004 });
    }, 0.6],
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
    // motif (stages 2-3): a THEME fragment placed at bar `at` of an `every`-bar cycle (steps relative to the cycle)
    const mo = cfg.motif;
    const motifMap = mo ? new Map(mo.notes.map((n) => [mo.at * 8 + n[0], n])) : null;
    const motifSpan = mo ? [mo.at * 8, mo.at * 8 + Math.max(...mo.notes.map((n) => n[0] + n[2]))] : null;
    // stage-3 extra lines: [{ notes, root, vol, type, len (cycle steps, default 64), fromLoop? }]
    const voiceMaps = cfg.voices ? cfg.voices.map((v) => ({ v, map: new Map(v.notes.map((n) => [n[0], n])), len: v.len || 64 })) : null;
    return {
      name, cfg, out, themeMap, motifMap, motifSpan, voiceMaps, step: 0, next: now + 0.08, fadeAt: Infinity, killAt: Infinity,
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
        if (c.drone) { // sustained root pedal (any track with `drone`)
          const dm = c.root - 12 + (c.drone.oct || 0);
          tone(out, t, { type: c.drone.type || 'sine', f: mtof(dm), dur: dur + 0.8, v: c.drone.vol, a: Math.min(1.5, dur * 0.4), lp: c.drone.lp || 300 });
          tone(out, t, { type: 'sine', f: mtof(dm + 7), dur: dur + 0.8, v: c.drone.vol * 0.5, a: Math.min(2, dur * 0.5), detune: 4 });
        }
        if (c.wind) { // a gust swelling across the chord (any track with `wind`)
          noise(out, t, { f: 420, f2: 1500, fdur: dur * 0.55, q: 2.2, dur: dur + 0.4, v: c.wind.vol, a: dur * 0.45 });
        }
      }
    }
    const rng = P.rng, rr = P.rr;
    const r1 = rr(), r2 = rng(), r3 = rng(); // consume fixed count per step for determinism

    // stage-2 motif (a THEME quote) — the generative melody rests while it plays
    let motifOn = false;
    if (P.motifMap) {
      const mo = c.motif, ms = s % (mo.every * 8);
      motifOn = ms >= P.motifSpan[0] && ms < P.motifSpan[1];
      const n = P.motifMap.get(ms);
      if (n) {
        const f = mtof(mo.root + n[1]);
        if (mo.type === 'pluck') pluck(out, t, f, { v: mo.vol, dur: Math.max(0.5, n[2] * sd * 1.6), type: mo.wave });
        else if (mo.type === 'brass' || mo.type === 'choir') voice(out, t, f, mo.type, mo.vol, n[2], sd);
        else if (mo.type === 'glass') bell(out, t, f, { dur: Math.max(1.2, n[2] * sd * 2.4), v: mo.vol, ratio: 4, idx: 0.6 });
        else bell(out, t, f, { dur: Math.max(1.2, n[2] * sd * 2.2), v: mo.vol, ratio: 2, idx: 1.1 });
      }
    }

    // melody
    if (P.themeMap) {
      const n = P.themeMap.get(s % 64);
      if (n) {
        const f = mtof(c.themeRoot + n[1]);
        const dur = Math.max(1.2, n[2] * sd * 2.2);
        const tt = c.themeType || c.melType; // the theme's voice; a generative track's melType doubles as the fallback
        if (tt && tt !== 'bell') voice(out, t, f, tt, c.melVol, n[2], sd);
        else bell(out, t, f, { dur, v: c.melVol, ratio: 2, idx: 1.1 });
        // variation: on odd loops add a soft upper-octave shimmer on long notes
        if (loop % 2 === 1 && n[2] >= 3) bell(out, t + sd, f * 2, { dur: 1.2, v: c.melVol * 0.3, ratio: 3, idx: 0.6 });
        // occasional grace note from the scale below on later loops
        if (loop >= 2 && n[2] >= 2 && r2 < 0.25) bell(out, t - sd * 0.25 > ctx.currentTime ? t - sd * 0.25 : t, mtof(c.themeRoot + n[1] + 2), { dur: 0.3, v: c.melVol * 0.35, ratio: 2 });
      }
    } else if (c.scale && !motifOn) {
      let prob = c.density * (st % 2 === 0 ? 1.2 : 0.5) * (st === 0 ? 1.3 : 1);
      if (bar % 4 === 3 && st > 4) prob *= 0.3; // breathe at phrase ends
      if (r1 < prob) {
        const sc = c.scale, n = sc.length;
        const jump = r2 < 0.15 ? (r3 < 0.5 ? -3 : 3) : Math.floor(r3 * 5) - 2;
        P.mi = clamp(P.mi + jump, 0, n * 2 - 1);
        const m = c.melRoot + sc[P.mi % n] + 12 * Math.floor(P.mi / n) - 12;
        const f = mtof(m);
        if (c.melType === 'pluck') pluck(out, t, f, { v: c.melVol, dur: 1.0 });
        else if (c.melType === 'glass') bell(out, t, f, { dur: 1.6, v: c.melVol, ratio: r2 < 0.5 ? 4 : 5, idx: 0.55 });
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
      const os = c.ostinato;
      tone(out, t, { type: os.wave || 'sawtooth', f: mtof(c.root + off + (os.oct || 0)), dur: sd * 0.95, v: os.vol, lp: os.lp || 900, lp2: os.lp2 || 150, q: os.q ?? 4 });
    }
    const drumsOn = c.drumsFrom === undefined || loop >= c.drumsFrom;
    if (drumsOn && c.drums === true) {
      if (st % 4 === 0) kick(out, t, 0.35);
      if (st === 6 && bar % 2 === 1) kick(out, t, 0.2);
      if (st % 2 === 1) hat(out, t, 0.025);
      if (st === 4) noise(out, t, { f: 1800, q: 0.8, dur: 0.12, v: 0.05 });
    } else if (drumsOn && c.drums) { // pattern object (boss2, escape, boss3, boss3dark); no `hat` = no hats
      const d = c.drums;
      if (d.kick && d.kick.includes(st)) kick(out, t, st === 0 ? 0.38 : 0.26);
      if (d.hat === 'all' || (d.hat === 'odd' && st % 2 === 1)) hat(out, t, st % 2 === 1 ? 0.025 : 0.014);
      if (d.snare && d.snare.includes(st)) noise(out, t, { f: 1600, q: 0.8, dur: 0.14, v: 0.055 });
      if (d.fill && bar % 4 === 3 && st >= 5) tone(out, t, { f: 150 - (st - 5) * 25, f2: 60, dur: 0.18, v: 0.16, a: 0.002 });
    }
    if (c.heartbeat && (st === 0 || st === 1)) {
      tone(out, t, { f: st === 0 ? 70 : 60, f2: 40, dur: 0.22, v: st === 0 ? 0.2 : 0.13, lp: 200 });
    }
    if (c.drip && r1 > 0.93 && st % 2 === 1) {
      const f = 1400 + r3 * 1400;
      tone(out, t, { f, f2: f * 1.8, ft: 0.04, dur: 0.09, v: 0.035 });
    }
    // ---- stage-2 layers (use only r1-r3: never draw extra values) ----
    if (c.bubble && r1 > 0.9 && st % 2 === 0) { // marsh bubbles, sometimes a pair
      const f = 180 + r3 * 260;
      tone(out, t, { f, f2: f * 2.4, ft: 0.07, dur: 0.1, v: c.bubble.vol });
      if (r2 < 0.35) tone(out, t + sd * 0.3, { f: f * 1.3, f2: f * 3, ft: 0.05, dur: 0.08, v: c.bubble.vol * 0.7 });
    }
    if (c.bells && st === 0 && bar % c.bells.every === 0) { // tolled bell on the chord root, echoing down the hall
      const lo = Math.min(...P.chord);
      const f = mtof(c.root + 24 + (((lo % 12) + 12) % 12));
      const bo = { dur: 3.2, v: c.bells.vol, ratio: c.bells.ratio ?? 2.76, idx: c.bells.idx ?? 1.4 };
      bell(out, t, f, bo);
      bell(out, t + sd * 3, f, { ...bo, dur: 2.4, v: bo.v * 0.38 });
      bell(out, t + sd * 6, f, { ...bo, dur: 2.0, v: bo.v * 0.15 });
    }
    if (c.sub && c.sub.steps.includes(st)) { // deep pulse
      const pc = ((Math.min(...P.chord) % 12) + 12) % 12;
      const f = mtof(c.root - 12 + pc + (c.sub.oct || 0));
      tone(out, t, { f: f * 1.5, f2: f, ft: 0.08, dur: 1.1, v: c.sub.vol, a: 0.01 });
    }
    if (c.glint && r1 > 1 - c.glint.p && st % 2 === 1) { // eerie high glint
      const g = c.glint, sc = g.scale;
      const m = g.root + sc[Math.floor(r3 * sc.length) % sc.length] + (r2 < 0.4 ? 12 : 0);
      bell(out, t, mtof(m), { dur: 2.6, v: g.vol, ratio: 4.2, idx: 0.7 });
    }
    // ---- stage-3 layers (again only r1-r3) ----
    if (P.voiceMaps) { // extra THEME lines (harmony, doublings, inversions)
      for (const V of P.voiceMaps) {
        if (V.v.fromLoop !== undefined && loop < V.v.fromLoop) continue;
        const n = V.map.get(s % V.len);
        if (n) voice(out, t, mtof(V.v.root + n[1]), V.v.type, V.v.vol, n[2], sd);
      }
    }
    if (c.taiko && (c.taiko.from === undefined || loop >= c.taiko.from)) { // heavy low drums
      const tk = c.taiko, i = tk.steps.indexOf(st);
      if (i >= 0) taikoHit(out, t, tk.vol * (i === 0 ? 1 : 0.6) * (bar % 2 === 1 && i === 0 ? 0.8 : 1), tk.f || 92);
      if (tk.roll && bar % 4 === 3 && st >= 4) taikoHit(out, t, tk.vol * (0.35 + (st - 4) * 0.12), (tk.f || 92) * 1.3);
    }
    if (c.perc && (c.perc.from === undefined || loop >= c.perc.from)) { // forge machinery as percussion
      const pc = c.perc, v = pc.vol;
      if (pc.anvil && pc.anvil.includes(st)) anvil(out, t, (st === 0 ? 0.05 : 0.035) * v, st === 0 ? 1180 : 1580);
      if (pc.piston && pc.piston.includes(st)) piston(out, t, 0.16 * v);
      if (pc.hiss && pc.hiss.includes(st) && bar % 2 === 1) noise(out, t, { ft: 'highpass', f: 5000, q: 0.6, dur: sd * 1.6, v: 0.03 * v, a: sd * 0.6 });
      if (pc.chain && st % 2 === 1 && r1 < 0.3) noise(out, t, { f: 2400 + r3 * 1600, q: 6, dur: 0.03, v: 0.04 * v });
    }
    if (c.crackle && r1 > 1 - c.crackle.p) { // smouldering crackle
      const v = c.crackle.vol, k = 1 + Math.floor(r2 * 3);
      for (let i = 0; i < k; i++) noise(out, t + i * sd * 0.13, { f: 1800 + r3 * 3500 + i * 700, q: 5, dur: 0.018, v });
    }
  }

  // ---------- ambience ----------
  const AMB = {
    forest: { ft: 'bandpass', f: 1100, q: 0.5, v: 0.12, lfo: 0.07, depth: 400, evt: [3, 7] },
    cave: { ft: 'lowpass', f: 220, q: 0.9, v: 0.35, lfo: 0.05, depth: 60, evt: [1.5, 5] },
    water: { ft: 'bandpass', f: 800, q: 0.8, v: 0.18, lfo: 0.3, depth: 300, evt: [0.4, 1.6] },
    wind: { ft: 'bandpass', f: 500, q: 2.5, v: 0.22, lfo: 0.09, depth: 320, evt: [4, 9] },
    // added in stage 2 (deep is also the stage-3 eclipse bed)
    mire: { ft: 'lowpass', f: 300, q: 1.2, v: 0.28, lfo: 0.06, depth: 90, evt: [0.6, 2.2] },
    deep: { ft: 'lowpass', f: 140, q: 1.4, v: 0.4, lfo: 0.03, depth: 40, evt: [4, 10] },
    // stage 3
    fire: { ft: 'lowpass', f: 230, q: 1.1, v: 0.34, lfo: 0.13, depth: 80, evt: [0.12, 0.55] },
    forge: { ft: 'lowpass', f: 170, q: 2.2, v: 0.36, lfo: 0.045, depth: 35, evt: [1.0, 3.2] },
    sky: { ft: 'bandpass', f: 1300, q: 0.8, v: 0.15, lfo: 0.06, depth: 650, evt: [2, 5.5] },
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
    } else if (k === 'mire') { // marsh bubbles: a slow low gloop, sometimes a little string of them
      const o = ambOut(R() * 1.6 - 0.8), n = 1 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) { const f = 140 + R() * 220; tone(o, t + i * 0.09, { f, f2: f * 2.2, ft: 0.08, dur: 0.12, v: 0.06 }); }
    } else if (k === 'fire') { // crackle of embers; now and then a low roar of a far lava vent
      const o = ambOut(s3() * 1.6 - 0.8);
      if (s3() < 0.07) noise(o, t, { ft: 'lowpass', f: 180, f2: 420, fdur: 1, q: 1.5, dur: 2.2, v: 0.18, a: 0.8 });
      else { const n = 1 + Math.floor(s3() * 4); for (let i = 0; i < n; i++) noise(o, t + i * (0.02 + s3() * 0.06), { f: 1500 + s3() * 4500, q: 4, dur: 0.012 + s3() * 0.015, v: 0.06 + s3() * 0.06 }); }
    } else if (k === 'forge') { // distant machinery: clank, piston pair, steam, chain
      const o = ambOut(s3() * 1.4 - 0.7), w = s3();
      if (w < 0.35) { const f = 300 + s3() * 400; tone(o, t, { type: 'square', f, f2: f * 0.97, dur: 0.6, v: 0.02, lp: 900 }); bell(o, t, f * 1.41, { dur: 0.8, v: 0.015, ratio: 1.41, idx: 3 }); }
      else if (w < 0.6) { for (let i = 0; i < 2; i++) { tone(o, t + i * 0.42, { f: 60, f2: 38, dur: 0.25, v: 0.1, a: 0.004 }); noise(o, t + i * 0.42, { ft: 'lowpass', f: 400, f2: 120, dur: 0.2, v: 0.06 }); } }
      else if (w < 0.85) noise(o, t, { ft: 'highpass', f: 3500 + s3() * 2000, q: 0.6, dur: 1.2, v: 0.03, a: 0.15 });
      else for (let i = 0; i < 6; i++) noise(o, t + i * 0.07 + s3() * 0.02, { f: 1800 + s3() * 1500, q: 7, dur: 0.03, v: 0.025 });
    } else if (k === 'sky') { // high wind: birds far below, a raptor's cry, a gust over the cloud sea
      const o = ambOut(s3() * 1.6 - 0.8), w = s3();
      if (w < 0.5) { const base = 2800 + s3() * 1600, n = 2 + Math.floor(s3() * 3); for (let i = 0; i < n; i++) tone(o, t + i * 0.09, { f: base, f2: base * (1.2 + s3() * 0.4), ft: 0.05, dur: 0.07, v: 0.03 }); }
      else if (w < 0.7) tone(o, t, { f: 2600 + s3() * 400, f2: 1700, ft: 0.7, dur: 0.8, v: 0.022, a: 0.06 });
      else noise(o, t, { f: 700 + s3() * 400, f2: 1600 + s3() * 600, q: 1.2, dur: 3, v: 0.1, a: 1.2 });
    } else if (k === 'deep') { // far-off groan of the deep, or a glassy glint
      if (R() < 0.6) tone(ambOut(R() * 1.2 - 0.6), t, { type: 'triangle', f: 70 + R() * 30, f2: 45, dur: 2.5, v: 0.08, a: 0.8, lp: 300 });
      else bell(ambOut(R() * 1.6 - 0.8), t, 2000 + R() * 1500, { dur: 1.8, v: 0.02, ratio: 4.2, idx: 0.6 });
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
      // an alias plays its target's recipe, but limits under its own name: its own LIMITS row (else the target's) and its
      // own voice pool and retrigger gap, so a foe's cue never shares (and loses) a voice to another foe's or Lumen's sound
      const key = SFX[name] ? name : SFX_ALIAS[name];
      const def = key && SFX[key];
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
        const lim = LIMITS[name] || LIMITS[key] || LIMITS._;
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

/** names other modules play that share a recipe: foes and main.js use their own words for some of the stage-3 sounds */
const SFX_ALIAS = /** @type {Record<string, string>} */ ({
  emberLob: 'imp', golem: 'golemSlam', harrierDive: 'harrier', mimicForm: 'mimic', mimicDispel: 'mimic',
  hollowDash: 'phase', hollowBlink: 'phase', hollowFlare: 'flare', hollowSlam: 'slamland', hollowFold: 'fold', flarehit: 'hit',
});
export const SOUND_NAMES = [
  'jump', 'doublejump', 'land', 'step', 'walljump', 'dash', 'attack', 'hit', 'enemyDie', 'hurt', 'die', 'orb',
  'lifecell', 'seed', 'ability', 'save', 'heal', 'bramble', 'crumble', 'splash', 'spit', 'bossHit', 'bossRoar',
  'door', 'menu', 'select', 'pause',
  // stage 2
  'key', 'lift', 'glide', 'slam', 'slamland', 'dive', 'bubble', 'toad', 'eel', 'shellclink', 'bat', 'lure',
  'boss2Roar', 'boss2Hit', 'boss2Splash',
  // stage 3
  'tether', 'tetherRelease', 'phase', 'flareCharge', 'flare', 'brazier', 'gate', 'crusher', 'crusherTell', 'lava',
  'lavaHiss', 'bridge', 'imp', 'golemSlam', 'shockwave', 'harrier', 'mimic', 'hollowRoar', 'hollowHit', 'eclipse', 'fold',
];
export const MUSIC_TRACKS = [
  'title', 'cave', 'glade', 'thorn', 'canopy', 'shaft', 'grotto', 'shrine', 'heart', 'boss', 'ending',
  'mire', 'temple', 'spire', 'abyss', 'boss2', 'stage2',
  'cinder', 'forge', 'skyroot', 'eclipse', 'escape', 'boss3', 'boss3dark', 'stage3',
];
export const AMBIENCES = ['forest', 'cave', 'water', 'wind', 'mire', 'deep', 'fire', 'forge', 'sky'];
