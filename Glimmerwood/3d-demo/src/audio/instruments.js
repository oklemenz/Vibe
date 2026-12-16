// @ts-check
// Orchestral-feeling voices built from oscillators, noise and Karplus-Strong buffers.
// Each takes the engine E ({ ac, ksBuf(midi, bright), noise }) and a start time; all nodes stop themselves.
import { mtof } from './dsp.js';

/** Harp / soft piano pluck from a cached Karplus-Strong buffer. */
export function pluck(E, midi, t, vel, dest, o = {}) {
  t = Math.max(t, E.ac.currentTime);
  const ac = E.ac;
  const src = ac.createBufferSource();
  src.buffer = E.ksBuf(Math.round(midi));
  src.detune.value = (midi - Math.round(midi)) * 100;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.3;
  lp.frequency.setValueAtTime(Math.min(16000, mtof(midi) * (o.tone ?? 2.5 + 11 * (o.bright ?? 0.45))), t);
  const g = ac.createGain();
  g.gain.value = vel;
  src.connect(lp); lp.connect(g);
  let last = g;
  if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = o.pan; g.connect(p); last = p; }
  last.connect(dest);
  src.start(t);
  src.stop(t + Math.min(src.buffer.duration, o.dur ?? 9));
  return src;
}

/** FM bell: inharmonic modulator ratio, decaying index. */
export function bell(E, midi, t, vel, dest, dur = 3.2, o = {}) {
  const ac = E.ac, f = mtof(midi);
  const car = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain();
  car.frequency.value = f; mod.frequency.value = f * (o.ratio ?? 3.5);
  mg.gain.setValueAtTime(f * (o.index ?? 2.2), t);
  mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
  mod.connect(mg); mg.connect(car.frequency);
  const shim = ac.createOscillator(); shim.frequency.value = f * 2.001;   // a pure octave partial for the glassy shimmer
  const sg = ac.createGain(); sg.gain.value = 0.25;
  shim.connect(sg);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  car.connect(g); sg.connect(g);
  let last = g;
  if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = o.pan; g.connect(p); last = p; }
  last.connect(dest);
  for (const n of [car, mod, shim]) { n.start(t); n.stop(t + dur + 0.05); }
}

/** Warm pad note: three detuned saws through an enveloped lowpass. */
export function padNote(E, midi, t, dur, vel, dest, o = {}) {
  const ac = E.ac, f = mtof(midi), a = o.attack ?? 2.4, rel = o.release ?? 3.6;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.6;
  const cut = o.cutoff ?? 1800;
  lp.frequency.setValueAtTime(cut * 0.35, t);
  lp.frequency.linearRampToValueAtTime(cut, t + a * 1.2);
  lp.frequency.setTargetAtTime(cut * 0.6, t + a * 1.2, dur * 0.5);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + a);
  g.gain.setValueAtTime(vel, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
  lp.connect(g); g.connect(dest);
  const dets = o.detune ?? [-11, 0.5, 9];
  for (let i = 0; i < dets.length; i++) {
    const osc = ac.createOscillator();
    osc.type = i === 1 && o.soft ? 'triangle' : 'sawtooth';
    osc.frequency.value = f;
    osc.detune.value = dets[i];
    const og = ac.createGain(); og.gain.value = 1 / dets.length;
    osc.connect(og); og.connect(lp);
    osc.start(t); osc.stop(t + dur + rel + 0.05);
  }
}

/** Bowed string section voice: saw + slow delayed vibrato + body resonance, a long swell. */
export function stringNote(E, midi, t, dur, vel, dest) {
  const ac = E.ac, f = mtof(midi);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
  lp.frequency.setValueAtTime(900, t); lp.frequency.linearRampToValueAtTime(2600, t + dur * 0.55);
  lp.frequency.linearRampToValueAtTime(1100, t + dur);
  const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 1400; body.Q.value = 1.2; body.gain.value = 4;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + dur * 0.5);
  g.gain.linearRampToValueAtTime(vel * 0.6, t + dur * 0.85);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.8);
  const vib = ac.createOscillator(); vib.frequency.value = 4.6 + (midi % 5) * 0.13;
  const vg = ac.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(7, t + dur * 0.4);
  vib.connect(vg);
  for (const det of [-6, 5]) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    vg.connect(o.detune);
    const og = ac.createGain(); og.gain.value = 0.5;
    o.connect(og); og.connect(lp);
    o.start(t); o.stop(t + dur + 1.9);
  }
  lp.connect(body); body.connect(g); g.connect(dest);
  vib.start(t); vib.stop(t + dur + 1.9);
}

const VOWELS = { a: [[700, 1], [1150, 0.5], [2700, 0.25]], o: [[500, 1], [850, 0.45], [2600, 0.15]], e: [[450, 1], [1900, 0.4], [2650, 0.2]] };
/** Choir "aah": two saws + breath through three formant bandpasses. */
export function choirNote(E, midi, t, dur, vel, dest, vowel = 'a') {
  const ac = E.ac, f = mtof(midi);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + Math.min(2.2, dur * 0.4));
  g.gain.setValueAtTime(vel, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 2.8);
  const src = ac.createGain(); src.gain.value = 1;
  const vib = ac.createOscillator(); vib.frequency.value = 5.1 + (midi % 3) * 0.2;
  const vg = ac.createGain(); vg.gain.value = 9; vib.connect(vg);
  const end = t + dur + 2.9;
  for (const det of [-8, 7]) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    vg.connect(o.detune);
    const og = ac.createGain(); og.gain.value = 0.5; o.connect(og); og.connect(src);
    o.start(t); o.stop(end);
  }
  const br = ac.createBufferSource(); br.buffer = E.noise; br.loop = true;
  const bg = ac.createGain(); bg.gain.value = 0.06; br.connect(bg); bg.connect(src);
  br.start(t, (midi * 0.37) % 3); br.stop(end);
  for (const [ff, amp] of VOWELS[vowel]) {
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = 7;
    const fg = ac.createGain(); fg.gain.value = amp * 2.2;
    src.connect(bp); bp.connect(fg); fg.connect(g);
  }
  g.connect(dest);
  vib.start(t); vib.stop(end);
}

/** Round, soft bass: sine + quiet triangle octave. */
export function bassNote(E, midi, t, dur, vel, dest) {
  const ac = E.ac, f = mtof(midi);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.6);
  g.gain.setTargetAtTime(vel * 0.7, t + 0.6, 1.5);
  g.gain.setValueAtTime(vel * 0.7, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.6);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
  const a = ac.createOscillator(); a.frequency.value = f;
  const b = ac.createOscillator(); b.type = 'triangle'; b.frequency.value = f * 2;
  const bg = ac.createGain(); bg.gain.value = 0.18;
  a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); g.connect(dest);
  for (const o of [a, b]) { o.start(t); o.stop(t + dur + 1.7); }
}
