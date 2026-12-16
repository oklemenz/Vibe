// @ts-check
// Glimmerwood POC audio: a procedural, adaptive orchestral-ambient score, positional ambience beds and
// soft musical sfx for every bus event. Web Audio only; never throws when there is no AudioContext.
//
//   audio = createAudio(ctx) → { unlock(), play(name, opts), setMood(m), mood, ready, renderTest(opts) }
//   moods: 'intro' | 'calm' | 'explore' | 'bloom' | 'awake' | 'silent'  (automatic: intro → calm when Lumen wakes,
//          bloom on the bus 'bloom' event, awake 16 s later; movement energy blends calm toward explore;
//          the music and ambience are lowpassed while Lumen is under water).
//   unlock() is a no-op until a real user activation (Shift / Esc / modifiers are not one); ?demo=1 shows a chip.
//   play(name, { x?, y?, gain?, pan?, ... }) plays one sfx (names: README bus events) — the bus is subscribed already.
import { createEngine } from './audio/engine.js';
import { clamp } from './audio/dsp.js';

const EVENTS = ['jump', 'airjump', 'walljump', 'land', 'step', 'dash', 'glide', 'splash', 'swim', 'collect', 'bounce',
  'bloom', 'brush', 'intro', 'wake', 'hurt'];
const PREWARM = [69, 54, 57, 61, 64, 78, 76, 73, 74, 50, 52, 54, 56, 57, 59, 61, 62, 64, 66, 68, 69, 71, 73, 74, 76, 78, 80, 81, 83, 85, 86, 88, 90, 92, 93, 95, 97, 98, 100, 102];

/** @param {any} ctx */
export function createAudio(ctx) {
  const AC = typeof window !== 'undefined' && (window.AudioContext || /** @type {any} */ (window).webkitAudioContext);
  const muted = ctx.params && ctx.params.get && ctx.params.get('mute') === '1';
  /** @type {any} */ let E = null;
  /** @type {AudioContext|null} */ let ac = null;
  let mood = 'intro', manual = false, bloomAt = -1, timer = 0, ownT = 0;
  const api = /** @type {any} */ ({ mood, ready: false, engine: null });

  const heroState = () => {
    const h = ctx.hero, lv = ctx.level;
    if (!h) return { x: 0, y: 0, energy: 0, water: 0, locked: true, state: 'sleep' };
    let water = 0;
    if (h.inWater) {
      water = 0.45;
      for (const w of (lv && lv.water) || []) if (h.x >= w.x0 && h.x <= w.x1 && h.y + (h.h || 1.3) * 0.75 < w.y1) water = 1;
    }
    const sp = Math.hypot(h.vx || 0, (h.vy || 0) * 0.5);
    const busy = h.state && h.state !== 'idle' && h.state !== 'sleep' && h.state !== 'wake';
    return { x: h.x || 0, y: h.y || 0, energy: h.locked ? 0 : clamp(sp / 7, 0, 1) * (busy ? 1 : 0.6), water, locked: !!h.locked || h.state === 'sleep', state: h.state };
  };
  const panOf = (p) => {
    if (p && typeof p.pan === 'number') return p.pan;
    const cx = ctx.camera ? ctx.camera.position.x : 0;
    return p && typeof p.x === 'number' ? clamp((p.x - cx) / 14, -0.75, 0.75) : 0;
  };

  function setMoodNow(m) {
    mood = m; api.mood = m;
    if (E) E.setMood(m, ac.currentTime);
  }

  let dawn = 0, energyHold = 0;
  function tick() {
    if (!E || !ac) return;
    const now = ac.currentTime;
    const hs = heroState();
    // automatic mood flow
    if (!manual) {
      if (mood === 'intro' && !hs.locked) setMoodNow('calm');
      if (ctx.level && ctx.level.woken && (mood === 'calm' || mood === 'intro') && bloomAt < 0) setMoodNow('awake');
    }
    if (mood === 'bloom' && bloomAt >= 0 && now - bloomAt > 16) setMoodNow('awake');
    // movement energy: rises fast, falls slowly (keeps the music full through short pauses)
    energyHold = hs.energy > energyHold ? energyHold + (hs.energy - energyHold) * 0.3 : energyHold * 0.985;
    dawn += ((ctx.level && ctx.level.woken) || mood === 'bloom' || mood === 'awake' ? 1 - dawn : -dawn) * 0.01;
    ownT += 0.05;
    const t = ctx.time || ownT;
    let wind = 0.45 + 0.35 * Math.sin(t * 0.21) * Math.sin(t * 0.077 + 1) + 0.2 * Math.max(0, Math.sin(t * 0.53)) ** 3;
    if (ctx.level && typeof ctx.level.windAt === 'function') {
      try { const w = ctx.level.windAt(hs.x, hs.y + 1, t); if (Number.isFinite(w)) wind = clamp(Math.abs(w), 0, 1.5); } catch (e) { /* keep own gusts */ }
    }
    E.control(now, { x: hs.x, y: hs.y, wind, dawn, water: hs.water, energy: energyHold, t });
    const ahead = document.hidden ? 1.6 : 0.3;
    E.pump(now, now + ahead);
  }

  let warm = 0;
  function prewarm() {
    if (!E || warm >= PREWARM.length) return;
    E.ksBuf(PREWARM[warm++]);
    setTimeout(prewarm, 24);
  }

  // Chrome only lets a context start inside a user activation; modifier keys and Esc are not activations.
  const NOT_GESTURE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'Escape', 'CapsLock', 'Fn', 'OS']);
  const isGesture = (ev) => {
    const ua = typeof navigator !== 'undefined' && /** @type {any} */ (navigator).userActivation;
    if (ua && typeof ua.isActive === 'boolean') return ua.isActive;
    if (!ev) return true;                                   // explicit call (chip / console)
    if (ev.type === 'keydown') return !NOT_GESTURE.has(ev.key);
    return ev.type !== 'touchstart';
  };
  /** @param {Event} [ev] */
  function unlock(ev) {
    if (muted || !AC) return;
    if (ac && ac.state === 'running') return;
    if (!isGesture(ev)) return;                            // wait for a real gesture; no suspended context, no warnings
    try {
      if (!ac) {
        ac = new AC({ latencyHint: 'interactive' });
        E = createEngine(ac);
        api.engine = E; api.ac = ac; api.ready = true;
        E.setMood(mood, ac.currentTime);
        timer = /** @type {any} */ (setInterval(tick, 50));
        tick();
        setTimeout(prewarm, 60);
        ac.onstatechange = () => { if (ac && ac.state === 'running') hideChip(); };
      }
      if (ac.state === 'suspended') ac.resume().then(hideChip, () => {});
      else hideChip();
    } catch (e) { console.warn('[audio] unavailable:', e); ac = null; E = null; }
  }
  if (typeof addEventListener === 'function') {
    for (const ev of ['keydown', 'pointerdown', 'pointerup', 'touchend', 'click']) addEventListener(ev, unlock, { capture: true, passive: true });
  }

  // ?demo=1 plays itself, so nothing ever unlocks audio: offer a small "click for sound" chip.
  /** @type {HTMLElement|null} */ let chip = null;
  function hideChip() { if (chip) { const c = chip; chip = null; c.style.opacity = '0'; setTimeout(() => c.remove(), 400); } }
  if (!muted && AC && typeof document !== 'undefined' && ctx.params && ctx.params.get && ctx.params.get('demo') === '1') {
    const show = () => {
      if (ac && ac.state === 'running') return;
      chip = document.createElement('button');
      chip.type = 'button'; chip.id = 'audio-chip'; chip.textContent = 'Click for sound';
      chip.setAttribute('aria-label', 'Enable sound');
      Object.assign(chip.style, {
        position: 'fixed', top: '18px', right: '18px', zIndex: '50', padding: '7px 14px 7px 12px', border: '1px solid rgba(255,226,170,0.35)',
        borderRadius: '999px', background: 'rgba(14,18,34,0.55)', color: 'rgba(255,236,200,0.92)', font: '500 13px/1 system-ui, sans-serif',
        letterSpacing: '0.04em', cursor: 'pointer', backdropFilter: 'blur(6px)', boxShadow: '0 0 18px rgba(255,190,110,0.18)',
        transition: 'opacity 0.4s', opacity: '0', pointerEvents: 'auto',
      });
      chip.addEventListener('click', (e) => { e.stopPropagation(); unlock(e); });
      document.body.appendChild(chip);
      requestAnimationFrame(() => { if (chip) chip.style.opacity = '1'; });
    };
    if (document.body) setTimeout(show, 600); else addEventListener('DOMContentLoaded', () => setTimeout(show, 600));
  }

  api.unlock = unlock;
  /** @param {string} name @param {any} [o] */
  api.play = (name, o = {}) => {
    if (!E || !ac || ac.state !== 'running') return false;
    try {
      if (name === 'bloom') { manual = false; bloomAt = ac.currentTime; setMoodNow('bloom'); }
      return E.play(name, o, ac.currentTime + 0.005, panOf(o));
    } catch (e) { console.warn('[audio]', name, e); return false; }
  };
  /** @param {string} m */
  api.setMood = (m) => { manual = m !== 'auto'; if (m === 'auto') return; if (m === 'bloom' && ac) bloomAt = ac.currentTime; setMoodNow(m); };
  api.stop = () => { clearInterval(timer); if (ac) ac.close(); ac = null; E = null; api.ready = false; };

  if (ctx.bus) for (const ev of EVENTS) ctx.bus.on(ev, (p) => api.play(ev, p || {}));

  /**
   * Offline verification: renders `seconds` of the score (intro → calm → explore → bloom → awake) plus every sfx
   * after it, into an OfflineAudioContext. Resolves { peak, rms, nan, clipped, sections: [{name, t, peak, rms}] }.
   */
  api.renderTest = async (o = {}) => {
    const OAC = window.OfflineAudioContext || /** @type {any} */ (window).webkitOfflineAudioContext;
    const sr = 44100, scoreSec = o.seconds ?? 20, names = EVENTS.filter((n) => n !== 'bloom').concat('bloom'), gap = o.gap ?? 2.4;
    const winOf = (n) => (n === 'bloom' ? 9 : gap);
    const pre = o.isolate ? 7 : 0, total = scoreSec + pre + names.reduce((a, n) => a + winOf(n), 0) + 3;
    const oac = new OAC(2, Math.ceil(sr * total), sr);
    const X = createEngine(oac);
    if (o.noAmb) X.ambOut.gain.value = 0;
    if (o.noMusic) X.musicOut.gain.value = 0;
    const moods = [[0, 'intro'], [scoreSec * 0.2, 'calm'], [scoreSec * 0.4, 'explore'], [scoreSec * 0.6, 'bloom'], [scoreSec * 0.85, 'awake']];
    // automation and scheduling are queued in time order up-front
    let mi = 0;
    for (let t = 0; t < total; t += 0.05) {
      while (mi < moods.length && moods[mi][0] <= t) X.setMood(moods[mi++][1], t);
      if (o.isolate && Math.abs(t - scoreSec) < 0.026) { X.setMood('silent', t); X.ambOut.gain.setTargetAtTime(0, t, 0.3); X.musicOut.gain.setTargetAtTime(0, t, 0.5); }
      const x = 20 + 40 * (t / total);
      X.control(t, { x, y: 2, wind: 0.5 + 0.4 * Math.sin(t), dawn: t > scoreSec * 0.6 ? 1 : 0, water: t > scoreSec * 0.3 && t < scoreSec * 0.38 ? 1 : 0, energy: t > scoreSec * 0.4 ? 1 : 0.2, t });
      X.pump(t, t + 0.3);
    }
    const sections = moods.map((m, i) => ({ name: 'score:' + m[1], t: m[0], len: (i + 1 < moods.length ? moods[i + 1][0] : scoreSec) - m[0] }));
    let at = scoreSec + pre;
    names.forEach((n) => {
      const t = at; at += winOf(n);
      if (n === 'collect') for (let k = 0; k < 5; k++) X.play(n, { kind: 'orb' }, t + k * 0.18, 0);
      else if (n === 'glide') { X.play(n, { on: true }, t, 0.2); X.play(n, { on: false }, t + 1.0, 0.2); }
      else if (n === 'brush') for (let k = 0; k < 5; k++) X.play(n, { vx: 7.2 }, t + k * 0.28, 0);   // running through grass
      else X.play(n, { speed: 18, dir: 1, vx: 6, phase: 'crane' }, t, 0);
      sections.push({ name: n, t, len: n === 'bloom' ? 6 : 1.4 });   // loudness over the sound itself (bloom: swell + hit)
    });
    const buf = await oac.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, sum = 0, nan = 0, clipped = 0;
    const res = sections.map((s) => {
      let p = 0, ss = 0; const a = Math.floor(s.t * sr), b = Math.min(L.length, Math.floor((s.t + s.len) * sr));
      for (let i = a; i < b; i++) {
        const l = L[i], r = R[i];
        if (!Number.isFinite(l) || !Number.isFinite(r)) { nan++; continue; }
        const m = Math.max(Math.abs(l), Math.abs(r)); if (m > p) p = m; if (m >= 0.999) clipped++;
        ss += l * l + r * r;
      }
      peak = Math.max(peak, p); sum += ss;
      return { name: s.name, peak: +p.toFixed(3), rmsDb: +(10 * Math.log10(ss / (2 * Math.max(1, b - a)) + 1e-12)).toFixed(1) };
    });
    return { seconds: +total.toFixed(1), peak: +peak.toFixed(3), rmsDb: +(10 * Math.log10(sum / (2 * L.length) + 1e-12)).toFixed(1), nan, clipped, sections: res, buffer: o.keep ? buf : undefined };
  };
  return api;
}
