// @ts-check
// Ambience beds: night wind in leaves, the waterfall (x≈40) and the moonpool (x 50-66) placed around the hero,
// crickets, and occasional distant birds (more and brighter after the bloom: the grove's dawn chorus).
import { rng, clamp } from './dsp.js';

/** @param {any} E engine */
export function createAmbience(E) {
  const ac = E.ac, out = E.amb, r = rng(0xa3b1);
  const loop = (buf, off) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, off); return s; };
  const filt = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const gain = (v) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const pan = (v) => { const p = ac.createStereoPanner(); p.pan.value = v; return p; };

  // wind body: pink noise, lowpass that opens with gusts, slow stereo drift
  const windLp = filt('lowpass', 500, 0.5), windG = gain(0), windP = pan(0);
  loop(E.pink, 0.3).connect(windLp); windLp.connect(windG); windG.connect(windP); windP.connect(out);
  // leaves: bright rustle, amplitude follows gusts squared with fast flutter
  const leafHp = filt('highpass', 2200, 0.5), leafBp = filt('bandpass', 5200, 0.6), leafG = gain(0), leafP = pan(0.2);
  loop(E.noise, 1.7).connect(leafHp); leafHp.connect(leafBp); leafBp.connect(leafG); leafG.connect(leafP); leafP.connect(out);
  // waterfall: dense rush + low rumble, positioned
  const fallLp = filt('lowpass', 1700, 0.4), fallHs = filt('highshelf', 3500); fallHs.gain.value = -6;
  const rumble = filt('lowpass', 220, 0.8), rumbleG = gain(0.9);
  const fallG = gain(0), fallP = pan(0);
  const fallSrc = loop(E.pink, 2.1); fallSrc.connect(fallLp); fallLp.connect(fallHs); fallHs.connect(fallG);
  loop(E.brown, 0.9).connect(rumble); rumble.connect(rumbleG); rumbleG.connect(fallG);
  fallG.connect(fallP); fallP.connect(out);
  // pool: soft lapping (bandpassed noise with a wandering centre)
  const poolBp = filt('bandpass', 620, 1.8), poolG = gain(0), poolP = pan(0);
  loop(E.pink, 3.3).connect(poolBp); poolBp.connect(poolG); poolG.connect(poolP); poolP.connect(out);
  const crickets = gain(1); const crHp = filt('highpass', 2500); crickets.connect(crHp); crHp.connect(out);
  const birds = gain(1); birds.connect(E.verbOnly); birds.connect(out);    // distant: mostly wet

  const CRICKETS = [4300, 4750, 5150, 3950, 4520].map((f, i) => ({ f, pan: [-0.8, 0.6, -0.3, 0.85, 0.1][i], next: 0.5 + i * 0.37, period: 0.9 + i * 0.17, g: 0.006 + (i % 3) * 0.002 }));
  const A = { st: { x: 0, y: 0, wind: 0.4, dawn: 0, water: 0, t: 0 }, nextBird: 6, nextDrip: 1 };

  function chirp(c, t) {
    const o = ac.createOscillator(); o.frequency.value = c.f * (1 + (r() - 0.5) * 0.004);
    const am = ac.createGain(); am.gain.value = 0;
    const p = pan(c.pan);
    const pulses = 2 + Math.floor(r() * 3), pw = 0.018, gap = 0.042;
    const g = c.g * (1 - A.st.dawn * 0.6);
    for (let k = 0; k < pulses; k++) {
      const s = t + k * gap;
      am.gain.setValueAtTime(0, s); am.gain.linearRampToValueAtTime(g, s + 0.004);
      am.gain.linearRampToValueAtTime(g * 0.7, s + pw - 0.004); am.gain.linearRampToValueAtTime(0, s + pw);
    }
    o.connect(am); am.connect(p); p.connect(crickets);
    o.start(t); o.stop(t + pulses * gap + 0.02);
  }

  function bird(t) {
    const dawn = A.st.dawn, p = pan((r() - 0.5) * 1.6);
    const g = gain(0.035 + dawn * 0.03); g.connect(p); p.connect(birds);
    const hp = filt('highpass', 1200); hp.connect(g);
    const notes = dawn > 0.5 ? 4 + Math.floor(r() * 5) : 2;
    const base = dawn > 0.5 ? 2600 + r() * 1400 : 1500 + r() * 500;
    for (let k = 0; k < notes; k++) {
      const s = t + k * (dawn > 0.5 ? 0.09 + r() * 0.05 : 0.42);
      const o = ac.createOscillator(), eg = gain(0);
      const f0 = base * (dawn > 0.5 ? 1 + (r() - 0.3) * 0.5 : k ? 0.84 : 1);
      const len = dawn > 0.5 ? 0.07 : 0.28;
      o.frequency.setValueAtTime(f0 * 0.92, s); o.frequency.exponentialRampToValueAtTime(f0 * 1.08, s + len * 0.4);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.86, s + len);
      eg.gain.setValueAtTime(0, s); eg.gain.linearRampToValueAtTime(1, s + len * 0.25); eg.gain.exponentialRampToValueAtTime(0.001, s + len);
      o.connect(eg); eg.connect(hp); o.start(s); o.stop(s + len + 0.02);
    }
  }

  function drip(t, vol, pn) {
    const o = ac.createOscillator(), g = gain(0), p = pan(pn);
    const f = 700 + r() * 900;
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.06);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
    o.connect(g); g.connect(p); p.connect(out); o.start(t); o.stop(t + 0.13);
  }

  return {
    A,
    pump(now, until) {
      for (const c of CRICKETS) {
        if (c.next < now) c.next = now + r() * c.period;
        while (c.next < until) { if (A.st.water < 0.5) chirp(c, c.next); c.next += c.period * (0.75 + r() * 0.5); }
      }
      if (A.nextBird < now) A.nextBird = now + 3 + r() * 8;
      while (A.nextBird < until) { bird(A.nextBird); A.nextBird += A.st.dawn > 0.5 ? 4 + r() * 7 : 11 + r() * 16; }
      const near = A.poolNear || 0;
      if (A.nextDrip < now) A.nextDrip = now + r();
      while (A.nextDrip < until) { if (near > 0.05) drip(A.nextDrip, 0.03 * near, A.poolPan || 0); A.nextDrip += 0.5 + r() * 1.8; }
    },
    /** st: { x, y (hero), wind (0..1 gust), dawn (0..1), water (0..1 submerged), t } */
    control(now, st) {
      A.st = st;
      const tau = 0.25, gust = clamp(st.wind, 0, 1.5);
      windLp.frequency.setTargetAtTime(380 + gust * 900, now, tau);
      windG.gain.setTargetAtTime(0.10 + gust * 0.16, now, tau);
      windP.pan.setTargetAtTime(Math.sin(st.t * 0.07) * 0.5, now, 1);
      const flutter = 0.6 + 0.4 * Math.sin(st.t * 9.7) * Math.sin(st.t * 3.1);
      leafG.gain.setTargetAtTime(0.03 + gust * gust * 0.07 * flutter, now, 0.08);
      leafP.pan.setTargetAtTime(Math.sin(st.t * 0.13 + 1) * 0.6, now, 1);
      // waterfall at x≈40, a little behind the play plane
      const dx = 40 - st.x, fall = 1 / (1 + (dx / 11) ** 2 + ((st.y - 6) / 18) ** 2);
      fallG.gain.setTargetAtTime(0.03 + 0.34 * fall, now, 0.3);
      fallP.pan.setTargetAtTime(clamp(dx / 18, -0.85, 0.85), now, 0.3);
      fallLp.frequency.setTargetAtTime(900 + 1600 * fall, now, 0.3);
      // pool x 50-66
      const pd = st.x < 50 ? 50 - st.x : st.x > 66 ? st.x - 66 : 0, pool = 1 / (1 + (pd / 7) ** 2);
      A.poolNear = pool; A.poolPan = clamp((58 - st.x) / 16, -0.8, 0.8);
      poolG.gain.setTargetAtTime(0.02 + 0.12 * pool, now, 0.4);
      poolP.pan.setTargetAtTime(A.poolPan, now, 0.4);
      poolBp.frequency.setTargetAtTime(480 + 260 * (0.5 + 0.5 * Math.sin(st.t * 0.9) * Math.sin(st.t * 0.37)), now, 0.2);
    },
  };
}
