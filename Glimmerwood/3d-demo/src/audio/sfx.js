// @ts-check
// Soft, musical sound effects for every bus event. Pitched sfx follow the score's current chord / scale.
import { rng, clamp, mtof } from './dsp.js';
import { pluck, bell, choirNote, padNote } from './instruments.js';

/** @param {any} E engine (E.sfx bus, E.score for harmony) */
export function createSfx(E) {
  const ac = E.ac, r = rng(0x5f1d);
  const vary = (v, k = 0.15) => v * (1 + (r() * 2 - 1) * k);
  const node = {
    gain(v, dest) { const g = ac.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; },
    filt(type, f, q, dest) { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q ?? 0.7; if (dest) b.connect(dest); return b; },
    pan(v, dest) { const p = ac.createStereoPanner(); p.pan.value = clamp(v, -1, 1); if (dest) p.connect(dest); return p; },
  };
  /** a noise burst through a filter whose centre sweeps f0 → f1; returns the output gain */
  function noise(t, dur, f0, f1, q, vol, dest, type = 'bandpass', a = 0.01, buf = E.noise) {
    const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
    const f = node.filt(type, f0, q);
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = node.gain(0);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, r() * 3); s.stop(t + dur + 0.05);
    return g;
  }
  function tone(t, dur, f0, f1, vol, dest, type = 'sine', a = 0.005) {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = node.gain(0);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
    return o;
  }
  const chordTones = () => { const c = E.score.S.chord; return c.top.concat(c.top.map((m) => m + 12)); };
  const SCALE_UP = [74, 76, 78, 81, 83, 85, 86, 88, 90, 93, 95, 97, 98];   // D lydian, a collect ladder
  const collect = { n: 0, last: -9 };
  let glide = null;

  /** @type {Record<string, (t:number, o:any, out:AudioNode, send:AudioNode) => void>} */
  const R = {
    step(t, o, out) {                                   // moss footstep: a soft damp pat, never the same twice
      noise(t, vary(0.07, 0.3), vary(900, 0.4), vary(260, 0.3), 0.9, vary(0.12, 0.3), out, 'bandpass', 0.004);
      tone(t, 0.06, vary(120, 0.2), 60, 0.05, out);
      if (r() < 0.35) noise(t + 0.02, 0.05, 4200, 2500, 1.5, 0.012, out);   // a leaf tick
    },
    jump(t, o, out, send) {
      // a soft airy lift (no buzz): a short, gently rising breath of high noise, plus a quiet glassy wing-flick on a
      // chord tone so it sits inside the music; both kept well under the footsteps' level
      noise(t, vary(0.16, 0.1), vary(1600, 0.15), vary(3400, 0.1), 0.6, 0.032, out, 'bandpass', 0.02);
      noise(t + 0.01, 0.1, 5200, 7000, 0.5, 0.008, out, 'highpass', 0.015);
      const c = chordTones(), n = c[Math.floor(r() * Math.min(3, c.length))] + 12;
      bell(E, n, t + 0.005, 0.035, send, 0.7, { index: 0.35, ratio: 2.0 });
    },
    airjump(t, o, out, send) {
      noise(t, 0.25, 800, 3000, 1, 0.1, out, 'bandpass', 0.02);
      const c = chordTones(), n = c[c.length - 3 + Math.floor(r() * 3)];
      bell(E, n, t, 0.12, send, 1.6, { index: 1.2, ratio: 2.01 });
      bell(E, n + 7, t + 0.05, 0.06, send, 1.2, { index: 0.8, ratio: 2.01 });
    },
    walljump(t, o, out) {
      tone(t, 0.08, 340, 160, 0.13, out, 'triangle', 0.002);       // a bark tap
      noise(t, 0.04, 2500, 1200, 2, 0.06, out, 'bandpass', 0.001);
      noise(t + 0.02, 0.2, 600, 2200, 1.2, 0.09, out, 'bandpass', 0.03);
    },
    land(t, o, out) {
      const k = clamp((o.speed ?? 8) / 22, 0.15, 1.3);
      tone(t, 0.12 + 0.2 * k, 85 + 25 * k, 38, 0.12 + 0.28 * k, out, 'sine', 0.003);
      noise(t, 0.08 + 0.16 * k, 1400, 220, 0.6, 0.05 + 0.14 * k, out, 'lowpass', 0.003);
      if (k > 0.7) noise(t + 0.03, 0.35, 5000, 2500, 0.7, 0.025 * k, out, 'bandpass', 0.02);   // leaves shaken loose
    },
    dash(t, o, out, send) {
      const dir = o.dir || 1, p = node.pan(-0.6 * dir, out);
      p.pan.linearRampToValueAtTime(0.6 * dir, t + 0.3);
      noise(t, 0.34, 3200, 520, 1.1, 0.2, p, 'bandpass', 0.012);
      noise(t, 0.16, 7000, 3000, 0.7, 0.04, p, 'highpass', 0.005);
      // shimmering tail: a quick glittering run up the chord
      const c = chordTones().slice(-5);
      c.forEach((n, i) => bell(E, n + 12, t + 0.06 + i * 0.045, 0.05 - i * 0.006, send, 1.1, { index: 0.6, ratio: 2.0, pan: (i / 4 - 0.5) * dir }));
    },
    glide(t, o, out) {
      if (o.on) {
        if (glide) return;
        const s = ac.createBufferSource(); s.buffer = E.pink; s.loop = true;
        const bp = node.filt('bandpass', 700, 0.9), g = node.gain(0);
        const lfo = ac.createOscillator(); lfo.frequency.value = 0.7; const lg = node.gain(180);
        lfo.connect(lg); lg.connect(bp.frequency);
        const flut = ac.createOscillator(); flut.frequency.value = 13; const fg = node.gain(0.02); flut.connect(fg); fg.connect(g.gain);
        s.connect(bp); bp.connect(g); g.connect(out);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.25);
        s.start(t, r() * 3); lfo.start(t); flut.start(t);
        glide = { s, g, bp, nodes: [s, lfo, flut] };
      } else if (glide) {
        const G = glide; glide = null;
        G.g.gain.cancelScheduledValues(t); G.g.gain.setTargetAtTime(0, t, 0.08);
        for (const n of G.nodes) n.stop(t + 0.6);
      }
    },
    splash(t, o, out, send) {
      const k = clamp((o.speed ?? 8) / 16, 0.25, 1.4);
      noise(t, 0.25 + 0.3 * k, 3000, 500, 0.5, 0.12 + 0.18 * k, out, 'lowpass', 0.004);
      noise(t, 0.5 + 0.3 * k, 6000, 2000, 0.8, 0.03 + 0.04 * k, send, 'bandpass', 0.01);  // spray, reverberant
      tone(t, 0.2, 90, 45, 0.18 * k, out);
      const nb = 3 + Math.floor(5 * k);
      for (let i = 0; i < nb; i++) { const s = t + 0.05 + r() * 0.4, f = 350 + r() * 600; tone(s, 0.06 + r() * 0.05, f, f * 2.2, 0.03, out, 'sine', 0.003); }
    },
    swim(t, o, out) {
      noise(t, 0.35, 300, 900, 1.2, 0.17, out, 'bandpass', 0.1);
      for (let i = 0; i < 2; i++) { const s = t + 0.1 + r() * 0.2, f = 420 + r() * 300; tone(s, 0.07, f, f * 1.9, 0.05, out); }
    },
    collect(t, o, out, send) {
      collect.n = t - collect.last < 2.2 ? collect.n + 1 : 0; collect.last = t;
      const n = SCALE_UP[Math.min(collect.n, SCALE_UP.length - 1)] + (collect.n >= SCALE_UP.length ? 12 : 0);
      pluck(E, n, t, 0.28, send, { bright: 0.7 });
      bell(E, n + 12, t + 0.01, 0.07, send, 1.8, { index: 1, ratio: 2.0 });
      bell(E, n + 19, t + 0.07, 0.035, send, 1.2, { index: 0.5, ratio: 2.0 });
      noise(t, 0.4, 9000, 6000, 1, 0.012, send, 'bandpass', 0.01);         // sparkle
    },
    bounce(t, o, out, send) {
      // the mushroom cap: a low rubbery "bwomp" whose pitch springs up and wobbles, tuned to the chord root
      const root = mtof(E.score.S.chord.bass + 12);
      const osc = ac.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(root * 0.6, t); osc.frequency.exponentialRampToValueAtTime(root * 2, t + 0.12);
      osc.frequency.exponentialRampToValueAtTime(root * 1.5, t + 0.5);
      const wob = ac.createOscillator(); wob.frequency.value = 11; const wg = node.gain(0);
      wg.gain.setValueAtTime(root * 0.12, t); wg.gain.exponentialRampToValueAtTime(0.5, t + 0.5);
      wob.connect(wg); wg.connect(osc.frequency);
      const lp = node.filt('lowpass', 1400, 2), g = node.gain(0);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(t); wob.start(t); osc.stop(t + 0.6); wob.stop(t + 0.6);
      noise(t, 0.12, 700, 200, 0.7, 0.12, out, 'lowpass', 0.002);
      pluck(E, E.score.S.chord.top[2] + 12, t + 0.1, 0.12, send, { bright: 0.6 });
    },
    brush(t, o, out) {                                  // grass parting: quiet, scaled by run speed (|vx| / 7)
      const k = clamp(Math.abs(o.vx ?? 4) / 7, 0, 1);
      if (k < 0.05) return;
      noise(t, vary(0.13, 0.25), vary(4600, 0.25), 2400, 0.8, 0.0115 * k, out, 'bandpass', 0.025);
    },
    hurt(t, o, out) {
      tone(t, 0.3, 180, 70, 0.2, out, 'triangle', 0.004);
      tone(t, 0.3, 191, 74, 0.1, out, 'triangle', 0.004);
      noise(t, 0.2, 1200, 300, 0.8, 0.08, out, 'lowpass', 0.002);
    },
    intro(t, o, out, send) {                             // the camera crane / title card: a soft harp shimmer
      [62, 69, 73, 76, 78].forEach((n, i) => pluck(E, n + 12, t + i * 0.11, 0.12, send, { bright: 0.4, pan: -0.5 + i * 0.25 }));
    },
    wake(t, o, out, send) {                              // Lumen wakes: a breath and a rising arpeggio
      noise(t, 1.2, 400, 1800, 0.8, 0.05, send, 'bandpass', 0.5, E.pink);
      [69, 74, 76, 78, 81, 85].forEach((n, i) => pluck(E, n, t + 0.3 + i * 0.13, 0.2 - i * 0.015, send, { bright: 0.55, pan: (i - 2.5) * 0.15 }));
      bell(E, 86, t + 1.1, 0.08, send, 3);
    },
    bloom(t, o, out, send) {                             // THE GROVE WAKES: the loudest moment of the room
      const big = send;
      // a low swell under a rising luminous breath, peaking with the hit at t+2 (the camera rise)
      noise(t, 2.6, 300, 7000, 0.5, 0.2, big, 'bandpass', 2.1, E.pink);
      const sw = ac.createOscillator(); sw.type = 'sine';
      sw.frequency.setValueAtTime(36.7, t); sw.frequency.exponentialRampToValueAtTime(73.4, t + 2);
      const swg = node.gain(0); swg.gain.setValueAtTime(0.0001, t); swg.gain.exponentialRampToValueAtTime(0.32, t + 1.95);
      swg.gain.setTargetAtTime(0.0001, t + 2.05, 0.25);
      sw.connect(swg); swg.connect(out); sw.start(t); sw.stop(t + 4);
      // the hit: sub drop + a soft low drum bloom
      tone(t + 2, 3.8, 73.4, 36.7, 0.62, out, 'sine', 0.02);
      noise(t + 2, 1.4, 1800, 120, 0.6, 0.28, out, 'lowpass', 0.01, E.brown);
      // choir chord + wide pad on Dmaj9 with the lydian G# (the score's choir layer swells underneath)
      for (const [n, v] of [[62, 'o'], [69, 'a'], [73, 'a'], [78, 'o'], [80, 'a']]) choirNote(E, n, t + 1.1, 6.5, 0.16, big, v);
      for (const n of [38, 50, 57, 61, 64, 66, 69, 76]) padNote(E, n, t + 0.6, 6, n < 45 ? 0.16 : 0.11, big, { cutoff: n < 45 ? 900 : 5200, attack: 1.4, release: 6, detune: [-7, 6] });
      // bell cascade climbing through the scale, starting on the hit
      const up = [74, 76, 78, 81, 83, 85, 86, 88, 90, 93, 95, 97];
      up.forEach((n, i) => bell(E, n, t + 2 + i * 0.12, 0.13, send, 4, { pan: Math.sin(i * 1.7) * 0.7, index: 1.4, ratio: 3.01 }));
      up.forEach((n, i) => { if (i % 2 === 0) pluck(E, n - 12, t + 2.05 + i * 0.12, 0.3, send, { bright: 0.6, pan: -Math.sin(i * 1.7) * 0.6 }); });
      noise(t + 2, 4, 9000, 5000, 0.8, 0.04, send, 'bandpass', 0.05);   // glitter air
    },
  };
  // minimum retrigger gaps (s) and the reverb send per sound
  const GAP = { step: 0.07, brush: 0.12, land: 0.08, splash: 0.12, collect: 0.03, swim: 0.15, bounce: 0.1, bloom: 3 };
  const SEND = { step: 0.08, jump: 0.15, airjump: 0.3, walljump: 0.15, land: 0.12, dash: 0.3, glide: 0.25, splash: 0.35, swim: 0.3, collect: 0.5, bounce: 0.3, brush: 0.15, hurt: 0.2, intro: 0.6, wake: 0.6, bloom: 0.8 };
  const lastAt = {};
  return {
    names: Object.keys(R),
    /** @param {string} name @param {any} o @param {number} t @param {number} pan */
    play(name, o, t, pan) {
      const f = R[name]; if (!f) return false;
      if (lastAt[name] !== undefined && t - lastAt[name] < (GAP[name] ?? 0.02) && !(name === 'glide')) return false;
      lastAt[name] = t;
      const v = o.gain ?? (name === 'bloom' ? 1.45 : 1);
      const g = node.gain(v), p = node.pan(pan);
      g.connect(p); p.connect(E.sfx);
      const sp = node.pan(pan * 0.6, E.verbIn); const sg = node.gain(SEND[name] ?? 0.2, sp); p.connect(sg);
      // `send`: the musical, more reverberant path (dry through the panner plus an extra reverb feed)
      const send = node.gain(v, p); const extra = node.gain(0.45, sp); send.connect(extra);
      f(t, o, g, send);
      return true;
    },
  };
}
