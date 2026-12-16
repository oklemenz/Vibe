// @ts-check
// The audio graph on any BaseAudioContext: buses → master compressor → limiter → soft clipper,
// a generated-impulse convolver reverb, and the score / ambience / sfx built on top.
import { noiseBuffer, impulse, ksBuffer, mtof, clamp } from './dsp.js';
import { createScore } from './score.js';
import { createAmbience } from './ambience.js';
import { createSfx } from './sfx.js';

/** @param {BaseAudioContext} ac @param {{ volume?: number }} [opts] */
export function createEngine(ac, opts = {}) {
  const gain = (v, dest) => { const g = ac.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; };
  const filt = (type, f, q = 0.7, dest) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (dest) b.connect(dest); return b; };

  // master: glue compressor → fast limiter → soft clip curve (keeps every peak below 1)
  const master = gain(opts.volume ?? 0.9);
  const clip = ac.createWaveShaper();
  const N = 2048, curve = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x), k = 0.75;
    curve[i] = Math.sign(x) * (a < k ? a : k + (0.985 - k) * Math.tanh((a - k) / (0.985 - k)));
  }
  clip.curve = curve; clip.oversample = '2x';
  master.connect(clip); clip.connect(ac.destination);
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -4; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  lim.connect(master);
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 14; comp.ratio.value = 2.6; comp.attack.value = 0.02; comp.release.value = 0.35;
  comp.connect(lim);
  const mix = gain(1, comp);

  // reverb
  const verb = ac.createConvolver(); verb.buffer = impulse(ac, 3.6, 11);
  const verbLp = filt('lowpass', 6000, 0.5);
  const verbRet = gain(0.55);
  const verbIn = gain(1);
  verbIn.connect(verb); verb.connect(verbLp); verbLp.connect(verbRet); verbRet.connect(mix);
  // buses (music and ambience get the underwater lowpass)
  const musicLp = filt('lowpass', 20000, 0.5), musicOut = gain(0.62, mix); musicLp.connect(musicOut);
  const music = gain(1, musicLp);
  const musicSend = gain(0.5, verbIn); music.connect(musicSend);
  const ambLp = filt('lowpass', 20000, 0.5), ambOut = gain(0.42, mix); ambLp.connect(ambOut);
  const amb = gain(1, ambLp); const ambSend = gain(0.28, verbIn); amb.connect(ambSend);
  const verbOnly = gain(0.9, verbIn);
  const sfx = gain(0.8, mix);

  const E = /** @type {any} */ ({
    ac, music, amb, sfx, verbIn, verbOnly, musicOut, ambOut,
    noise: noiseBuffer(ac, 4, 1), pink: noiseBuffer(ac, 5, 2, 'pink'), brown: noiseBuffer(ac, 5, 3, 'brown'),
    ks: new Map(),
    ksBuf(m) {
      let b = E.ks.get(m);
      if (!b) {
        const dur = clamp(4.2 - (m - 50) * 0.055, 1.4, 4.2);
        b = ksBuffer(ac, mtof(m), { dur, t60: dur * 0.7, bright: 0.65, seed: m * 977 });
        E.ks.set(m, b);
      }
      return b;
    },
  });
  E.score = createScore(E);
  E.ambience = createAmbience(E);
  E.sfxr = createSfx(E);
  let water = 0;
  E.pump = (now, until) => { E.score.pump(now, until); E.ambience.pump(now, until); };
  /** st: { x, y, wind, dawn, water (0..1), energy, t } */
  E.control = (now, st) => {
    E.score.control(now, st.energy);
    E.ambience.control(now, st);
    if (Math.abs(st.water - water) > 0.01 || now < 0.2) {
      water = st.water;
      const f = 20000 * Math.pow(600 / 20000, water);
      musicLp.frequency.setTargetAtTime(f, now, 0.12);
      ambLp.frequency.setTargetAtTime(f * 0.8, now, 0.12);
      verbRet.gain.setTargetAtTime(0.55 + 0.35 * water, now, 0.2);
    }
  };
  /** the bloom moment: the score swells ~+5 dB over the 2 s camera rise and holds, the ambience ducks 6 dB for 4 s */
  E.bloomMoment = (t) => {
    const mg = music.gain, ag = amb.gain;
    mg.cancelScheduledValues(t); mg.setValueAtTime(mg.value, t);
    mg.linearRampToValueAtTime(1.78, t + 2); mg.setValueAtTime(1.78, t + 6.5); mg.setTargetAtTime(1.12, t + 6.5, 3);
    ag.cancelScheduledValues(t); ag.setValueAtTime(ag.value, t);
    ag.linearRampToValueAtTime(0.5, t + 0.5); ag.setValueAtTime(0.5, t + 4); ag.setTargetAtTime(1, t + 4, 0.7);
  };
  E.setMood = (m, now) => { if (m === 'bloom' && E.score.S.mood !== 'bloom') E.bloomMoment(now); E.score.setMood(m, now); };
  E.play = (name, o, t, pan) => E.sfxr.play(name, o || {}, t, pan || 0);
  return E;
}
