// @ts-check
// The adaptive ambient score: D lydian, ~66 bpm, two bars per chord.
// Layers (pad, harp, strings, bass, choir, bells) each have a bus gain that eases toward the mood's mix,
// so mood changes are slow crossfades, never cuts. Scheduling is look-ahead: pump(until) queues every step before `until`.
import { rng, clamp } from './dsp.js';
import { pluck, bell, padNote, stringNote, choirNote, bassNote } from './instruments.js';

// chords: bass midi + pad voicing. D lydian (D E F# G# A B C#).
const CH = {
  Dmaj9: { bass: 38, pad: [54, 57, 61, 64], top: [69, 73, 76, 78] },
  'E/D': { bass: 38, pad: [56, 59, 64, 66], top: [71, 76, 80, 83] },
  Bm9:   { bass: 47, pad: [50, 54, 57, 61], top: [69, 73, 74, 78] },
  'A/C#':{ bass: 45, pad: [52, 57, 59, 61], top: [69, 71, 73, 76] },
  'F#m7':{ bass: 42, pad: [52, 57, 61, 64], top: [69, 73, 76, 81] },
  'E/G#':{ bass: 44, pad: [56, 59, 64, 68], top: [71, 76, 80, 83] },
};
const PROG_NIGHT = ['Dmaj9', 'E/D', 'Bm9', 'A/C#'];
const PROG_DAWN = ['Dmaj9', 'E/D', 'F#m7', 'E/G#', 'Dmaj9', 'E/D', 'Bm9', 'A/C#'];
const SCALE = [2, 4, 6, 8, 9, 11, 1];                 // pitch classes of D lydian
const inScale = (m) => SCALE.includes(((m % 12) + 12) % 12);
// Glimmerwood's waking motif (two chords = 32 eighths): rises to the lydian G# over E/D.
const THEME = [[0, 69], [2, 78], [3, 76], [6, 73], [8, 74], [12, 76], [16, 76], [18, 80], [19, 78], [22, 76], [24, 71], [28, 73]];

/** Mixes per mood: layer gains, pad brightness, harp density, tempo. */
export const MOODS = {
  silent:  { pad: 0,    harp: 0,    strings: 0,    bass: 0,    choir: 0,   bells: 0,   cut: 700,  dens: 0,    bpm: 66 },
  intro:   { pad: 0.75, harp: 0.55, strings: 0,    bass: 0.35, choir: 0,   bells: 0,   cut: 950,  dens: 0.14, bpm: 64 },
  calm:    { pad: 0.85, harp: 0.75, strings: 0.25, bass: 0.6,  choir: 0,   bells: 0,   cut: 1400, dens: 0.26, bpm: 66 },
  explore: { pad: 0.95, harp: 0.95, strings: 0.8,  bass: 0.85, choir: 0,   bells: 0.1, cut: 2600, dens: 0.42, bpm: 66 },
  bloom:   { pad: 1.2,  harp: 1.05, strings: 1.35, bass: 1.15, choir: 1.4, bells: 1.1,   cut: 4200, dens: 0.55, bpm: 68 },
  awake:   { pad: 0.95, harp: 0.95, strings: 0.65, bass: 0.8,  choir: 0.55,bells: 0.6, cut: 3000, dens: 0.42, bpm: 70 },
};

/** @param {any} E engine */
export function createScore(E) {
  const ac = E.ac, r = rng(0x61a7);
  const out = E.music;
  const layer = (name, g0) => { const g = ac.createGain(); g.gain.value = g0; g.connect(out); return g; };
  // pad: notes → global tone filter → chorus → layer gain
  const padTone = ac.createBiquadFilter(); padTone.type = 'lowpass'; padTone.frequency.value = 1000; padTone.Q.value = 0.4;
  const L = {
    pad: layer('pad', 0), harp: layer('harp', 0), strings: layer('strings', 0),
    bass: layer('bass', 0), choir: layer('choir', 0), bells: layer('bells', 0),
  };
  // stereo chorus on the pad: two modulated delays panned apart
  const dry = ac.createGain(); dry.gain.value = 0.7; padTone.connect(dry); dry.connect(L.pad);
  for (const [pan, rate, base] of [[-0.7, 0.23, 0.012], [0.7, 0.31, 0.017]]) {
    const d = ac.createDelay(0.05); d.delayTime.value = base;
    const lfo = ac.createOscillator(); lfo.frequency.value = rate;
    const lg = ac.createGain(); lg.gain.value = 0.0035; lfo.connect(lg); lg.connect(d.delayTime); lfo.start();
    const p = ac.createStereoPanner(); p.pan.value = pan;
    const wg = ac.createGain(); wg.gain.value = 0.55;
    padTone.connect(d); d.connect(wg); wg.connect(p); p.connect(L.pad);
  }
  const padIn = ac.createGain(); padIn.gain.value = 1; padIn.connect(padTone);
  // harp gets a gentle dotted-eighth echo (into the reverb-heavy music bus)
  const harpIn = ac.createGain(); harpIn.connect(L.harp);
  const echo = ac.createDelay(2); const fb = ac.createGain(); fb.gain.value = 0.28;
  const echoLp = ac.createBiquadFilter(); echoLp.type = 'lowpass'; echoLp.frequency.value = 2600;
  const echoG = ac.createGain(); echoG.gain.value = 0.3;
  harpIn.connect(echo); echo.connect(echoLp); echoLp.connect(fb); fb.connect(echo); echoLp.connect(echoG); echoG.connect(L.harp);

  const S = {
    mood: 'silent', mix: { ...MOODS.silent }, target: { ...MOODS.silent }, energy: 0,
    step: 0, next: -1, chord: CH.Dmaj9, chordName: 'Dmaj9', prog: PROG_NIGHT, ci: -1,
    melody: /** @type {number} */ (74), tau: 2.2, phrase: /** @type {Map<number, number>} */ (new Map()), themeLoop: 0, swellT: -1,
  };
  const stepDur = () => 60 / S.mix.bpm / 2;

  function setMood(m, now) {
    if (!MOODS[m]) return;
    S.mood = m; S.target = { ...MOODS[m] };
    if (m === 'bloom' || m === 'awake') S.prog = PROG_DAWN;
    if (m === 'bloom') {
      S.swellT = now;
      // re-centre the progression so the bloom lands on the home chord at the next downbeat
      S.ci = -1; S.step = S.step - (S.step % 16) + 16;
    }
    S.tau = m === 'bloom' ? 0.67 : 2.2;          // bloom: ~95 % in 2 s, over the camera rise
    applyMix(now, S.tau);
  }

  function applyMix(now, tau) {
    const t = S.target, e = S.energy;
    // movement energy pushes calm toward explore
    const lift = (k) => (S.mood === 'calm' ? t[k] + (MOODS.explore[k] - t[k]) * e : S.mood === 'awake' ? t[k] + 0.25 * e * (1.1 - t[k]) : t[k]);
    for (const k of ['pad', 'harp', 'strings', 'bass', 'choir', 'bells', 'cut', 'dens']) S.mix[k] = lift(k);
    S.mix.bpm = t.bpm;
    const GAIN = { pad: 0.42, harp: 0.5, strings: 0.11, bass: 0.2, choir: 0.11, bells: 0.16 };
    for (const k of Object.keys(GAIN)) L[k].gain.setTargetAtTime(Math.max(0, S.mix[k]) * GAIN[k], now, tau);
    padTone.frequency.setTargetAtTime(S.mix.cut, now, tau);
  }

  function newChord(t) {
    S.ci = (S.ci + 1) % S.prog.length;
    S.chordName = S.prog[S.ci]; S.chord = CH[S.chordName];
    const dur = stepDur() * 16, m = S.mix;
    const c = S.chord;
    if (m.pad > 0.01) for (const n of c.pad) padNote(E, n, t, dur, 0.16, padIn, { cutoff: 2400, attack: 2.4 });
    if (m.pad > 0.01 && S.mood !== 'intro') padNote(E, c.pad[0] + 12, t + 0.4, dur, 0.06, padIn, { cutoff: 3000, attack: 3, detune: [-5, 6] });
    if (m.bass > 0.01) bassNote(E, c.bass, t, dur, 0.5, L.bass);
    if (m.strings > 0.03) {
      stringNote(E, c.top[1], t + 0.1, dur, 0.5, L.strings);
      stringNote(E, c.top[2] - 12, t + 0.3, dur, 0.4, L.strings);
      if (m.strings > 0.6) stringNote(E, c.top[3], t + stepDur() * 8, dur * 0.6, 0.35, L.strings);
    }
    if (m.choir > 0.03) {
      const v = S.ci % 2 ? 'o' : 'a';
      for (const n of [c.pad[1], c.pad[2], c.top[1]]) choirNote(E, n, t + 0.2, dur, 0.33, L.choir, v);
    }
    // a rolled harp chord opens each chord (the orchestral "breath")
    const roll = S.mood === 'intro' ? [c.pad[0], c.pad[1], c.pad[2], c.top[0]] : [c.bass + 12, c.pad[1], c.pad[2], c.top[0], c.top[2]];
    roll.forEach((n, i) => pluck(E, n, t + i * 0.085, 0.22 - i * 0.02, harpIn, { bright: 0.35, pan: -0.4 + i * 0.2 }));
    // phrase for this chord
    S.phrase = new Map();
    const loopPos = S.ci % 4;
    if ((loopPos === 0 || loopPos === 1) && S.themeLoop % 2 === 0 && S.mood !== 'silent') {
      for (const [s, n] of THEME) if (s >= loopPos * 16 && s < loopPos * 16 + 16) S.phrase.set(s - loopPos * 16, n + (S.prog === PROG_DAWN ? 12 : 0));
    } else {
      const d = m.dens;
      for (let s = 0; s < 16; s++) {
        const strong = s % 4 === 0;
        if (r() < (strong ? d * 1.6 : s % 2 === 0 ? d : d * 0.45)) {
          // random walk preferring chord tones on strong steps
          let n = S.melody + Math.round((r() - 0.5) * 6);
          n = clamp(n, 66, 86);
          if (strong) { let best = c.top[0], bd = 99; for (const k of c.top.concat(c.top.map((x) => x + 12))) { const dd = Math.abs(k - n); if (dd < bd) { bd = dd; best = k; } } n = best; }
          else while (!inScale(n)) n++;
          S.phrase.set(s, n); S.melody = n;
        }
      }
    }
    if (S.ci === S.prog.length - 1) S.themeLoop++;
  }

  function scheduleStep(t) {
    const s = S.step % 16;
    if (s === 0) newChord(t);
    const m = S.mix;
    const n = S.phrase.get(s);
    if (n !== undefined && m.harp > 0.01) {
      const vel = (s % 4 === 0 ? 0.42 : 0.3) * (0.8 + r() * 0.3);
      pluck(E, n, t + (r() - 0.5) * 0.012, vel, harpIn, { bright: 0.5 + m.cut / 12000, pan: (r() - 0.5) * 0.5 });
    }
    // bells: sparse high sparkle in the bright moods
    if (m.bells > 0.05 && (s === 6 || s === 13) && r() < 0.35 + m.bells * 0.3) {
      const c = S.chord, k = c.top[Math.floor(r() * c.top.length)] + 12;
      bell(E, k, t, 0.22, L.bells, 3.6, { pan: (r() - 0.5) * 1.2 });
    }
    S.step++;
  }

  return {
    S, L, setMood,
    /** queue steps up to `until` */
    pump(now, until) {
      if (S.next < now) S.next = now + 0.05;
      while (S.next < until) { scheduleStep(S.next); S.next += stepDur(); }
    },
    /** energy 0..1 from the hero's movement; re-applies the mix */
    control(now, energy) {
      S.energy += (energy - S.energy) * 0.04;
      applyMix(now, S.tau);
    },
  };
}
