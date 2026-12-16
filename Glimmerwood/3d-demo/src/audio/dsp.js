// @ts-check
// DSP helpers for the procedural score: seeded rng, noise, a generated reverb impulse, Karplus-Strong plucks.
// Everything here works on any BaseAudioContext (AudioContext or OfflineAudioContext).

/** mulberry32: a small seeded PRNG. @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} m midi note */
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** A looping noise buffer. kind 'white' | 'pink' | 'brown'. @param {BaseAudioContext} ac */
export function noiseBuffer(ac, sec, seed, kind = 'white') {
  const sr = ac.sampleRate, n = Math.floor(sr * sec), r = rng(seed);
  const buf = ac.createBuffer(1, n, sr), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else if (kind === 'brown') {
      br = (br + 0.02 * w) / 1.02; d[i] = br * 3.5;
    } else d[i] = w;
  }
  // crossfade the loop seam
  const f = Math.min(2048, n >> 3);
  for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
  return buf;
}

/** A stereo hall impulse: pre-delay, sparse early reflections, a dense tail that darkens as it decays. */
export function impulse(ac, sec = 3.4, seed = 7) {
  const sr = ac.sampleRate, n = Math.floor(sr * sec), r = rng(seed);
  const buf = ac.createBuffer(2, n, sr);
  const pre = Math.floor(sr * 0.018);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, k = t / (sec - 0.018);
      const decay = Math.pow(1 - k, 2.2) * Math.exp(-t * 1.6);
      const a = 0.15 + 0.8 * k;                      // one-pole coefficient grows: high frequencies die first
      lp += (r() * 2 - 1 - lp) * (1 - a);
      const fadeIn = Math.min(1, t / 0.06);
      d[i] = lp * decay * (0.35 + 0.65 * fadeIn) * 0.6;
    }
    for (let e = 0; e < 14; e++) {                   // early reflections
      const at = pre + Math.floor(sr * (0.007 + r() * 0.08));
      d[at] += (r() * 2 - 1) * 0.5 * (1 - e / 14);
    }
  }
  return buf;
}

/**
 * Karplus-Strong plucked string (two detuned strings, pluck-position comb, soft excitation).
 * @param {BaseAudioContext} ac @param {number} freq @param {{dur?:number, t60?:number, bright?:number, seed?:number, pos?:number}} o
 */
export function ksBuffer(ac, freq, o = {}) {
  const sr = ac.sampleRate, dur = o.dur ?? 3, n = Math.floor(sr * dur);
  const buf = ac.createBuffer(1, n, sr), out = buf.getChannelData(0);
  const r = rng(o.seed ?? Math.floor(freq * 13));
  const bright = o.bright ?? 0.5, t60 = o.t60 ?? 2.4, pos = o.pos ?? 0.14;
  for (const det of [-1.4, 1.6]) {
    const f = freq * Math.pow(2, det / 1200);
    const D = sr / f - 0.5;                          // the 2-tap average adds half a sample of delay
    const L = Math.ceil(D) + 4;
    const ring = new Float32Array(L);
    const g = Math.pow(10, -3 / (t60 * f));          // per-period loss for the wanted T60
    const P = Math.max(1, Math.floor(D));
    // excitation: lowpassed noise burst, one period long, with a pluck-position comb
    const ex = new Float32Array(P);
    let lp = 0;
    const a = 0.25 + 0.7 * (1 - bright);
    for (let i = 0; i < P; i++) { lp += (r() * 2 - 1 - lp) * (1 - a); ex[i] = lp; }
    const pp = Math.max(1, Math.floor(P * pos));
    let w = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const x = i < P ? ex[i] - (i >= pp ? ex[i - pp] : 0) : 0;
      const rp = w - D;                              // fractional read position
      const i0 = Math.floor(rp), fr = rp - i0;
      const y0 = ring[((i0 % L) + L) % L], y1 = ring[(((i0 + 1) % L) + L) % L];
      const del = y0 + (y1 - y0) * fr;
      const y = x + g * 0.5 * (del + prev);
      prev = del;
      ring[w % L] = y;
      w++;
      out[i] += y * 0.5;
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const norm = peak > 0 ? 0.6 / peak : 1, fade = Math.floor(sr * 0.25);
  for (let i = 0; i < n; i++) out[i] *= norm * (i > n - fade ? (n - i) / fade : 1);
  return buf;
}

/** Simple attack / exponential-decay envelope on an AudioParam. */
export function adsr(param, t, peak, a, d, sus = 0, rel = 0, hold = 0) {
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  if (sus > 0) {
    param.setTargetAtTime(peak * sus, t + a, d / 3);
    param.setValueAtTime(peak * sus, t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + Math.max(0.02, rel));
  } else {
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
}
