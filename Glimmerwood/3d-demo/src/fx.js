// @ts-check
// FX: every particle, trail and burst of the demo room. GPU-friendly: instanced camera-facing quads with one
// premultiplied (glow + soft alpha) shader and a generated sprite atlas; every pool is preallocated.
//
//   fx = createFX(ctx) → { update(dt), burst(type, x, y, opts), waves, wake, stats() }
//
// Layers: ambient (GPU only: spores/pollen in every depth layer, motes in light shafts, mist wisps) · fireflies
// (curl-noise swarms, drawn to Lumen, scatter on dash) · petals (gusts from level.windAt) · sparks (bursts,
// the hero trail, the bloom seeds) · dash ghosts (afterimages of hero.root) · one pooled flash light.
// The simulation runs once per rendered frame (scene.onBeforeRender, with the time update() accumulated), so
// 120 Hz fixed steps cost one particle pass per frame; without rendering, update() falls back to simulating itself.
//
// fx.waves: [{ x, y, t, r, speed, strength, life, kind }] world-space ripples/shockwaves (t = age s, r = current
// radius; fade over `life`). Other modules may read them (grass sway, water ripples, camera).
import * as THREE from 'three';
import { makeAtlas } from './fx/sprites.js';
import { createBatchMaterial } from './fx/batch.js';
import { createSparks, F_ATTRACT, F_EASE, F_TWINKLE, F_SWAY, F_SLOWIN, F_FLOOR } from './fx/sparks.js';
import { createAmbient } from './fx/ambient.js';
import { createFireflies } from './fx/fireflies.js';
import { createPetals } from './fx/petals.js';
import { createGhosts } from './fx/ghosts.js';
import { worldInfo, rng } from './fx/world.js';
import { createShafts, extraShafts } from './fx/shafts.js';

const BUDGET = {
  low: { sparks: 1600, flies: 90, spores: 260, motes: 80, mist: 14, petals: 40, ghosts: 2, seeds: 700, light: false },
  mid: { sparks: 3600, flies: 170, spores: 520, motes: 160, mist: 28, petals: 80, ghosts: 3, seeds: 1500, light: true },
  high: { sparks: 8000, flies: 300, spores: 950, motes: 300, mist: 52, petals: 150, ghosts: 5, seeds: 3200, light: true },
};

// linear colours
const GOLD = [1.0, 0.7, 0.3], CYAN = [0.42, 0.86, 1.0], WHITE = [1.0, 0.95, 0.86], MINT = [0.5, 1.0, 0.72],
  PINK = [1.0, 0.45, 0.72], MOSS = [0.42, 0.78, 0.46], ORB = [0.6, 0.95, 1.0], POLLEN = [0.95, 0.85, 0.5], WATER = [0.62, 0.86, 1.0], MAGENTA = [0.95, 0.4, 1.0];
const TAU = Math.PI * 2;
// hero-linked bursts sit a little in front of the play plane so foliage never swallows them; sizes and HDR gain
// are tuned for the post chain's bloom (values > 1 bloom)
const BZ = 0.65, SZ = 3, GAIN = 3.2;

/** @param {any} ctx */
export function createFX(ctx) {
  const { scene, bus } = ctx;
  const Q = BUDGET[/** @type {'low'|'mid'|'high'} */ (ctx.quality)] || BUDGET.high;
  const rnd = rng(0xf1c5);
  const R = (a, b) => a + (b - a) * rnd();
  const W0 = worldInfo(ctx);
  const W = { ...W0, shafts: () => [...W0.shafts(), ...extraShafts()] };   // + fx's own canopy-gap shafts
  const atlas = makeAtlas();
  const mat = createBatchMaterial(atlas);

  const ambient = createAmbient(ctx, atlas, W, Q, rnd);
  const shaftCards = createShafts();
  const flies = createFireflies(Q.flies, mat, W, rnd);
  const petals = createPetals(Q.petals, mat, W, rnd);
  const sparks = createSparks(Q.sparks, mat, 23);
  const ghosts = createGhosts(scene, Q.ghosts);
  const group = new THREE.Group(); group.name = 'fx';
  group.add(shaftCards.mesh, ambient.mesh, petals.batch.mesh, flies.batch.mesh, sparks.batch.mesh);
  scene.add(group);

  // one pooled flash light (always present so the scene's shader programs never change)
  /** @type {THREE.PointLight|null} */ let flash = null;
  let flashI = 0, flashT = 0, flashDur = 1;
  if (Q.light) { flash = new THREE.PointLight(0xffd9a0, 0, 14, 2); flash.castShadow = false; scene.add(flash); }
  const pulse = (x, y, color, intensity, dur, dist = 14) => {
    if (!flash) return;
    if (intensity < flashI * (1 - flashT / flashDur)) return;    // a brighter flash is still running
    flash.position.set(x, y, 1.2); flash.color.setRGB(color[0], color[1], color[2]); flash.distance = dist;
    flashI = intensity; flashT = 0; flashDur = dur;
  };

  /** @type {{x:number,y:number,t:number,r:number,speed:number,strength:number,life:number,kind:string}[]} */
  const waves = [];
  const wave = (x, y, speed, strength, life, kind) => { if (waves.length > 24) waves.shift(); waves.push({ x, y, t: 0, r: 0, speed, strength, life, kind }); };

  const hero = () => ctx.hero || { x: 0, y: 0, vx: 0, vy: 0, h: 1.3, facing: 1, state: 'idle' };
  const heroH = () => hero().h || 1.3;
  const mix = (c1, c2, k, out = TMP) => { out[0] = c1[0] + (c2[0] - c1[0]) * k; out[1] = c1[1] + (c2[1] - c1[1]) * k; out[2] = c1[2] + (c2[2] - c1[2]) * k; return out; };
  const TMP = [0, 0, 0];
  const col = (S, c, gain = 1) => { S.r = c[0] * gain; S.g = c[1] * gain; S.b = c[2] * gain; };

  // ---------- burst building blocks ----------
  const HERO_FLASH = 1.2;                                     // max radius of any hero-sized flash (units)
  const glowFlash = (x, y, z, size, c, a = 1, life = 0.22, cap = HERO_FLASH) => {
    size = Math.min(size, cap * 2);
    const S = sparks.at(x, y, z + BZ); S.life = life; S.s0 = size * 0.6; S.s1 = size; S.a = a; S.flags = F_EASE; col(S, c, GAIN * 0.8); sparks.spawn();
  };
  /** flat ring on the ground (mode 1) or camera-facing (mode 0) */
  const ring = (x, y, z, r0, r1, c, a, life, mode, width = 0.07, delay = 0, asp = 1) => {
    const S = sparks.at(x, y, z + (mode ? 0 : BZ)); S.life = life; S.s0 = r0 * 2; S.s1 = r1 * 2; S.a = a; S.sprite = 4; S.mode = mode; S.asp = asp;
    S.stretch = width; S.flags = F_EASE; S.age = -delay; col(S, c, GAIN); sparks.spawn();
  };
  const sparkle = (x, y, z, vx, vy, vz, c, size, life, o = {}) => {
    const S = sparks.at(x, y, z + (o.abs ? 0 : o.z0 ?? BZ)); S.vx = vx; S.vy = vy; S.vz = vz; S.life = life;
    S.s0 = size * SZ; S.s1 = size * SZ * (o.shrink ?? 0.3);
    S.drag = o.drag ?? 2.5; S.grav = o.grav ?? 0; S.stretch = o.stretch ?? 0; S.sprite = o.sprite ?? 0; S.add = o.add ?? 1;
    S.a = o.a ?? 1; S.flags = o.flags ?? 0; S.wind = o.wind ?? 0; S.spin = o.spin ?? 0; S.rot = o.rot ?? 0; S.age = -(o.delay ?? 0);
    if (o.floor !== undefined) { S.floor = o.floor; S.flags |= F_FLOOR; }
    col(S, c, (o.gain ?? 1) * GAIN); sparks.spawn();
  };

  // ---------- bursts ----------
  const B = {
    jump(x, y) {
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + R(-0.15, 0.15), sp = R(1.4, 2.2);
        sparkle(x + Math.cos(a) * 0.15, y + 0.05, Math.sin(a) * 0.15, Math.cos(a) * sp, R(0.5, 1.4), Math.sin(a) * sp * 0.8,
          mix(GOLD, CYAN, rnd()), R(0.06, 0.1), R(0.35, 0.55), { drag: 4 });
      }
      ring(x, y + 0.04, 0, 0.1, 0.8, CYAN, 0.28, 0.36, 1, 0.12);
    },
    airjump(x, y) {
      // a warm downward push at his feet: a small flattened ring + 8 motes + gold sparks falling away
      const cy = y + heroH() * 0.3;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + R(-0.2, 0.2), sp = R(2.2, 3.2);
        sparkle(x, y + 0.1, 0, Math.cos(a) * sp, Math.sin(a) * sp * 0.4 - 1.2, R(-0.4, 0.4), mix(GOLD, POLLEN, rnd() * 0.6), R(0.04, 0.06), R(0.25, 0.4), { drag: 6, stretch: 0.03, gain: 0.7 });
      }
      for (let i = 0; i < 6; i++) sparkle(x + R(-0.25, 0.25), y, R(-0.3, 0.3), R(-0.5, 0.5), R(-2.4, -1), 0, GOLD, R(0.06, 0.09), R(0.35, 0.6), { drag: 3, sprite: 1, flags: F_TWINKLE, gain: 0.7 });
      ring(x, y + 0.05, 0.05, 0.12, 0.95, GOLD, 0.3, 0.32, 0, 0.06, 0, 0.4);
      glowFlash(x, cy, 0.1, 1.0, GOLD, 0.35, 0.14);
      pulse(x, cy, GOLD, 3, 0.25, 6);
      wave(x, cy, 9, 0.5, 0.6, 'airjump');
    },
    walljump(x, y, o) {
      const dir = Math.sign(o.dir || -(hero().wall || 0) || 1), wx = x - dir * 0.38, cy = y + heroH() * 0.5;
      for (let i = 0; i < 18; i++) {
        const a = R(-1.0, 1.0);
        const sp = R(2.5, 6);
        sparkle(wx, cy + R(-0.35, 0.35), R(-0.2, 0.2), dir * Math.cos(a) * sp, Math.sin(a) * sp + 1.2, R(-0.6, 0.6),
          mix(GOLD, WHITE, rnd() * 0.5), R(0.04, 0.07), R(0.25, 0.45), { drag: 3, grav: 7, stretch: 0.05 });
      }
      for (let i = 0; i < 6; i++) sparkle(wx, cy + R(-0.4, 0.4), R(-0.3, 0.3), dir * R(0.2, 0.7), R(-0.2, 0.4), 0, POLLEN, R(0.14, 0.24), R(0.6, 1), { drag: 2, add: 0.5, a: 0.5 });
      glowFlash(wx, cy, 0.05, 1.1, GOLD, 0.6, 0.14);
    },
    land(x, y, o) {
      // low moss-green dust, scaled by impact speed, pushed sideways along the ground
      const k = Math.max(0.15, Math.min(1, (o.speed || 6) / 17));
      const n = Math.round(4 + 14 * k);
      for (let i = 0; i < n; i++) {
        const s = rnd() < 0.5 ? -1 : 1;
        sparkle(x + s * R(0.05, 0.3), y + R(0.03, 0.12), R(-0.25, 0.25), s * R(1.0, 3.2) * (0.35 + 0.8 * k), R(0.05, 0.35) * k, R(-0.6, 0.6) * k,
          mix(MOSS, POLLEN, rnd() * 0.35), R(0.05, 0.1) * (0.6 + 0.5 * k), R(0.45, 0.9), { drag: 4, grav: 0.6, add: 0.55, a: 0.5, shrink: 1.2, gain: 0.45, floor: y + 0.02 });
      }
      if (k > 0.45) {
        ring(x, y + 0.04, 0, 0.1, 0.5 + 0.9 * k, MOSS, 0.18 * k, 0.4, 1, 0.1);
        glowFlash(x, y + 0.12, 0, 0.6 + 0.6 * k, MOSS, 0.2 * k, 0.2);
      }
      if (k > 0.3) wave(x, y, 6 + 6 * k, k, 0.7, 'land');
    },
    step(x, y) {
      for (let i = 0; i < 2; i++) sparkle(x + R(-0.15, 0.15), y + 0.05, R(-0.2, 0.2), R(-0.4, 0.4), R(0.2, 0.6), 0, POLLEN, R(0.05, 0.08), R(0.4, 0.7), { drag: 3, a: 0.5, add: 0.7 });
    },
    dash(x, y, o) {
      const h = hero(), dir = Math.sign(o.dir || h.facing || 1), cy = y + heroH() * 0.5;
      for (let i = 0; i < 22; i++) {
        sparkle(x + R(-0.2, 0.2), cy + R(-0.45, 0.45), R(-0.3, 0.3), -dir * R(2, 7), R(-0.4, 0.4), R(-0.4, 0.4),
          mix(CYAN, WHITE, rnd() * 0.5), R(0.04, 0.07), R(0.25, 0.45), { drag: 5, stretch: 0.07 });
      }
      // speed lines behind him (long thin streaks at body height) instead of a ring
      for (let i = 0; i < 9; i++) {
        sparkle(x - dir * R(0.2, 1.2), cy + R(-0.5, 0.5), R(-0.4, 0.2), -dir * R(9, 16), 0, 0, mix(CYAN, WHITE, 0.25), R(0.025, 0.04), R(0.14, 0.24),
          { drag: 9, stretch: 0.05, gain: 0.6, a: 0.7 });
      }
      glowFlash(x, cy, 0, 0.9, CYAN, 0.35, 0.12);
      pulse(x, cy, CYAN, 3.5, 0.25, 7);
      flies.scatter(x, cy, 1);
      wave(x, cy, 12, 0.6, 0.5, 'dash');
      dashT = 0.22; ghostT = 0;
    },
    splash(x, y, o) {
      const k = Math.max(0, Math.min(1, ((o.speed || 6) - 2) / 14));
      const n = Math.round(12 + 34 * k);
      for (let i = 0; i < n; i++) {
        const s = rnd() < 0.5 ? -1 : 1, up = R(3, 8) * (0.5 + 0.7 * k);
        sparkle(x + R(-0.3, 0.3), y, R(-0.4, 0.4), s * R(0.4, 3.2), up, R(-1, 1), mix(WATER, WHITE, rnd() * 0.5), R(0.05, 0.09), R(0.5, 1.0),
          { drag: 0.6, grav: 18, stretch: 0.045, a: 0.85, floor: y - 0.05 });
      }
      ring(x, y + 0.02, 0, 0.1, 1.2 + 2 * k, WATER, 0.6, 0.7, 1, 0.08);
      ring(x, y + 0.02, 0, 0.1, 0.8 + 1.4 * k, WATER, 0.4, 0.8, 1, 0.08, 0.18);
      ring(x, y + 0.02, 0, 0.1, 0.5 + 1 * k, WATER, 0.3, 0.9, 1, 0.08, 0.36);
      for (let i = 0; i < 5; i++) sparkle(x + R(-0.8, 0.8), y + 0.3, R(-0.6, 0.6), R(-0.4, 0.4), R(0.2, 0.6), 0, WATER, R(0.6, 1.0), R(0.8, 1.4), { add: 0.4, a: 0.18, shrink: 2 });
      wave(x, y, 4, 0.5 + k, 1.5, 'splash');
    },
    swim(x, y) {
      for (let i = 0; i < 2; i++) sparkle(x + R(-0.3, 0.3), y + R(0.2, 0.8), R(-0.2, 0.2), R(-0.2, 0.2), R(0.6, 1.2), 0, WATER, R(0.05, 0.08), R(0.5, 0.9), { drag: 1, a: 0.7, flags: F_SWAY });
    },
    collect(x, y, o) {
      // the orb bursts into a short spark spiral that is pulled into Lumen; a tiny cyan ring at the orb
      const n = 9, h = hero();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + R(-0.2, 0.2), rr = R(0.12, 0.3);
        const S = sparks.at(x + Math.cos(a) * rr, y + Math.sin(a) * rr, R(-0.15, 0.15));
        S.vx = Math.cos(a) * 2.6 - Math.sin(a) * 2.2; S.vy = Math.sin(a) * 2.6 + Math.cos(a) * 2.2; S.life = R(0.45, 0.7);
        S.s0 = R(0.05, 0.08) * SZ; S.s1 = 0.03; S.flags = F_ATTRACT; S.sprite = i % 3 ? 0 : 1; S.stretch = 0.035; S.age = -R(0.04, 0.14);
        S.z += BZ; col(S, mix(ORB, WHITE, rnd() * 0.3), GAIN * 0.75); sparks.spawn();
      }
      for (let i = 0; i < 6; i++) {
        const a = rnd() * TAU, sp = R(1.2, 2.4);
        sparkle(x, y, 0, Math.cos(a) * sp, Math.sin(a) * sp, 0, ORB, R(0.03, 0.05), R(0.25, 0.4), { drag: 5, gain: 0.6 });
      }
      glowFlash(x, y, 0.05, 0.7, ORB, 0.45, 0.2);
      ring(x, y, 0.05, 0.1, 0.3, ORB, 0.35, 0.25, 0, 0.12);
      // a soft inward glow at Lumen once the sparks arrive
      glowFlash(h.x, h.y + heroH() * 0.55, 0.1, 1.0, mix(ORB, GOLD, 0.4, [0, 0, 0]), 0.3, 0.3);
      pulse(x, y, ORB, 3.5, 0.4, 7);
      wave(x, y, 6, 0.4, 0.6, 'collect');
    },
    bounce(x, y, o) {
      for (let i = 0; i < 42; i++) {
        const a = R(-1.2, 1.2) + Math.PI / 2, sp = R(2, 6.5);
        sparkle(x + R(-0.6, 0.6), y + 0.1, R(-0.6, 0.6), Math.cos(a) * sp, Math.sin(a) * sp, R(-1, 1), rnd() < 0.5 ? MAGENTA : CYAN, R(0.07, 0.15), R(1, 1.8),
          { drag: 1.8, grav: 1.4, flags: F_SWAY | F_TWINKLE, wind: 0.6 });
      }
      ring(x, y + 0.1, 0, 0.3, 1.7, MAGENTA, 0.4, 0.45, 1, 0.08);
      glowFlash(x, y + 0.3, 0, 1.6, MAGENTA, 0.45, 0.2, 1.0);
      pulse(x, y + 0.5, MAGENTA, 7, 0.4, 10);
      wave(x, y, 8, 0.8, 0.8, 'bounce');
    },
    brush(x, y, o) {
      if (rnd() < 0.5) return;
      sparkle(x + R(-0.3, 0.3), y + R(0.1, 0.9), R(-0.4, 0.4), (o.vx || 0) * 0.15 + R(-0.2, 0.2), R(0.3, 0.8), 0, rnd() < 0.6 ? MINT : POLLEN, R(0.05, 0.08), R(0.8, 1.4),
        { drag: 1.5, flags: F_SWAY | F_TWINKLE, wind: 0.4, a: 0.8 });
    },
    hurt(x, y) {
      for (let i = 0; i < 16; i++) { const a = rnd() * TAU, sp = R(2, 5); sparkle(x, y + heroH() * 0.5, 0, Math.cos(a) * sp, Math.sin(a) * sp, 0, [1, 0.35, 0.4], R(0.05, 0.08), R(0.3, 0.5), { drag: 4, stretch: 0.04 }); }
    },
    wake(x, y) {
      for (let i = 0; i < 70; i++) {
        const a = rnd() * TAU, rr = R(0.2, 1.6);
        sparkle(x + Math.cos(a) * rr, y + R(0, 0.6), Math.sin(a) * rr * 0.6, R(-0.15, 0.15), R(0.4, 1.4), 0, mix(GOLD, CYAN, rnd()), R(0.05, 0.1), R(1.6, 3), { drag: 0.4, flags: F_SWAY | F_TWINKLE | F_SLOWIN, delay: R(0, 0.8) });
      }
      glowFlash(x, y + 0.6, 0, 2.4, GOLD, 0.5, 0.6);
      pulse(x, y + 0.7, GOLD, 8, 1.2, 10);
      wave(x, y, 5, 0.6, 1.2, 'wake');
    },
    bloom(x, y) {
      // no screen-space rings: a band of light runs out along the ground (bloomSweep), a sheet of light rises at the
      // seed, and a modest gold glow; Lumen stays readable
      bloomAt = { x, y, t: 0, prevR: 0, gy: W.groundAt(x, y) };
      glowFlash(x, y, 0.2, 3.2, GOLD, 0.45, 1.0, 2);
      for (let i = 0; i < 3; i++) {                             // the vertical sheet: three soft tall cards
        const S = sparks.at(x + (i - 1) * 0.45, bloomAt.gy + 4.2, -0.4 - i * 0.3); S.life = 1.3 + i * 0.25; S.s0 = 0.5; S.s1 = 1.3 - i * 0.2;
        S.asp = 9 - i * 1.5; S.a = 0.28 - i * 0.06; S.vy = 1.2; S.flags = F_EASE; S.age = -i * 0.08; S.add = 1;
        col(S, mix(GOLD, WHITE, 0.35, [0, 0, 0]), GAIN * 0.7); sparks.spawn();
      }
      for (let i = 0; i < 60; i++) {                           // embers lifting off the seed
        const a = R(-0.5, 0.5) + Math.PI / 2, sp = R(2, 7);
        sparkle(x + R(-0.4, 0.4), y, R(-0.5, 0.5), Math.cos(a) * sp, Math.sin(a) * sp, R(-1, 1), mix(GOLD, POLLEN, rnd() * 0.6), R(0.04, 0.08), R(0.8, 1.6),
          { drag: 1.6, stretch: 0.03, flags: F_TWINKLE, gain: 0.8 });
      }
      pulse(x, y + 1, GOLD, 7, 2.4, 16);
      wave(x, y, BLOOM_SPEED, 1, 5, 'bloom');
      wakeTarget = 1;
    },
  };
  const BLOOM_SPEED = 32;
  // the bloom front matches the level's wake sweep (level.js: front x = seed.x + 6 - e*170, e = 1-(1-t/4)^2.2)
  const bloomRadius = (t) => Math.max(0, (1 - Math.pow(1 - Math.min(1, t / 4), 2.2)) * 176);
  /** @type {{x:number,y:number,t:number,prevR:number,gy:number}|null} */ let bloomAt = null;
  let wake = ctx.level && ctx.level.woken ? 1 : 0, wakeTarget = wake;
  let bandAcc = 0, dashT = 0, ghostT = 0, trailAcc = 0, glideAcc = 0, idleAcc = 0, seedsLeft = Q.seeds;

  /** @param {string} type @param {number} x @param {number} y @param {any} [opts] */
  function burst(type, x, y, opts = {}) {
    const f = B[type]; if (!f) return;
    const h = hero();
    f(Number.isFinite(x) ? x : h.x, Number.isFinite(y) ? y : h.y, opts || {});
  }
  for (const type of Object.keys(B)) bus && bus.on(type, (p) => burst(type, p && p.x, p && p.y, p));
  bus && bus.on('glide', (p) => { if (p && p.on) { const h = hero(); for (let i = 0; i < 8; i++) sparkle(h.x + R(-0.5, 0.5), h.y + heroH() * 0.6, 0, R(-0.4, 0.4), R(-0.3, 0.3), 0, CYAN, R(0.05, 0.09), R(0.5, 0.9), { drag: 2, sprite: 1, flags: F_TWINKLE }); } });

  // ---------- continuous emitters ----------
  function heroTrail(dt) {
    const h = hero(); if (!h || h.state === 'sleep') return;
    const hh = heroH(), fx = h.facing || 1, sp = Math.hypot(h.vx || 0, h.vy || 0);
    const st = h.state;
    // ears: two soft wisps always; more with speed
    idleAcc += dt * 5;
    trailAcc += dt * Math.max(0, sp - 3.5) * 7;
    while (idleAcc >= 1 || trailAcc >= 1) {
      const fast = trailAcc >= 1; if (fast) trailAcc -= 1; else idleAcc -= 1;
      const ear = rnd() < 0.5 ? -1 : 1, tail = fast && rnd() < 0.35;
      const ox = tail ? -fx * 0.32 : ear * 0.13 - fx * 0.05, oy = tail ? hh * 0.42 : hh * 0.96;
      sparkle(h.x + ox + R(-0.04, 0.04), h.y + oy + R(-0.04, 0.04), R(-0.1, 0.1),
        -(h.vx || 0) * 0.12 + R(-0.15, 0.15), -(h.vy || 0) * 0.08 + R(0.1, 0.45), R(-0.1, 0.1),
        mix(GOLD, CYAN, tail ? 0.85 : rnd() * 0.6), fast ? R(0.06, 0.1) : R(0.04, 0.065), fast ? R(0.5, 0.9) : R(0.7, 1.2),
        { drag: 1.8, a: fast ? 0.9 : 0.55, flags: F_SWAY, stretch: fast ? 0.02 : 0, z0: 0.2 });
    }
    // dash: dense streak + ghosts
    if (st === 'dash' || dashT > 0) {
      dashT -= dt;
      const n = Math.ceil(dt * 260);
      for (let i = 0; i < n; i++) {
        sparkle(h.x + R(-0.25, 0.25), h.y + R(0.1, hh * 0.95), R(-0.15, 0.15), (h.vx || 0) * 0.2 + R(-0.3, 0.3), R(-0.2, 0.2), 0,
          mix(CYAN, WHITE, rnd() * 0.6), R(0.04, 0.07), R(0.18, 0.32), { drag: 6, stretch: 0.09 });
      }
      ghostT -= dt;
      if (ghostT <= 0) { ghostT = 0.035; ghosts.snap(h, 0.5, 0.3); }
    }
    // glide: gentle sparkles from the wingtips
    if (st === 'glide') {
      glideAcc += dt * 26;
      while (glideAcc >= 1) {
        glideAcc -= 1; const s = rnd() < 0.5 ? -1 : 1;
        sparkle(h.x + s * R(0.35, 0.6), h.y + hh * R(0.5, 0.7), R(-0.2, 0.2), (h.vx || 0) * 0.2 + s * R(0.1, 0.3), R(-0.6, -0.2), 0,
          mix(CYAN, GOLD, rnd() * 0.4), R(0.05, 0.09), R(0.7, 1.2), { drag: 1.5, sprite: rnd() < 0.4 ? 1 : 0, flags: F_TWINKLE | F_SWAY });
      }
    }
  }

  /** the bloom: the wave front sweeps the room and raises the light seeds wherever it passes */
  function bloomSweep(dt) {
    if (!bloomAt) return;
    bloomAt.t += dt;
    const R1 = bloomRadius(bloomAt.t), R0 = bloomAt.prevR; bloomAt.prevR = R1;
    const Bd = W.bounds;
    const per = Q.seeds / Math.max(1, Bd.x1 - Bd.x0);               // seeds per unit of front travel
    for (const side of [-1, 1]) {
      const xa = bloomAt.x + side * R0, xb = bloomAt.x + side * R1;
      if ((side < 0 && xb < Bd.x0) || (side > 0 && xb > Bd.x1)) continue;
      // the light band: wide, low glow cards hugging every surface at the front, in a few depth layers
      bandAcc += dt * 70;
      while (bandAcc >= 1) {
        bandAcc -= 1;
        const bx = xa + (xb - xa) * rnd(), gy = W.anyTop(bx, rnd, bloomAt.gy), z = R(-4, 1.2);
        const S = sparks.at(bx, gy + R(0.15, 0.4), z); S.life = R(0.5, 0.8); S.s0 = R(2.2, 3.4); S.s1 = S.s0 * 1.2; S.asp = R(0.14, 0.2);
        S.a = R(0.4, 0.55); S.flags = F_EASE; S.vx = side * R(1, 3); S.add = 1;
        const c = rnd() < 0.7 ? GOLD : mix(GOLD, MINT, 0.5, [0, 0, 0]); col(S, c, GAIN * 0.55); sparks.spawn();
        if (rnd() < 0.5) sparkle(bx, gy + R(0.1, 0.5), z, R(-0.3, 0.3), R(0.8, 2.2), 0, mix(GOLD, POLLEN, rnd()), R(0.04, 0.07), R(0.6, 1.1),
          { drag: 1, flags: F_TWINKLE, abs: true, gain: 0.8 });
      }
      let n = (R1 - R0) * per; n = Math.floor(n) + (rnd() < n % 1 ? 1 : 0);
      for (let i = 0; i < n && seedsLeft > 0; i++) {
        seedsLeft--;
        const x = xa + (xb - xa) * rnd();
        const layer = rnd(), z = layer < 0.6 ? R(-3, 1.5) : layer < 0.9 ? R(-12, -3) : R(2, 5);
        const gy = W.anyTop(x, rnd, bloomAt.y);
        const cc = rnd(), c = cc < 0.45 ? GOLD : cc < 0.72 ? CYAN : cc < 0.88 ? PINK : MINT;
        const air = rnd() < 0.35, far = z < -3;
        const y0 = air ? gy + R(2, 14) : gy + Math.pow(rnd(), 2) * 2.5;
        sparkle(x, y0, z, R(-0.3, 0.3), air ? R(0.2, 0.8) : R(1.2, 3.2), R(-0.1, 0.1), c,
          R(0.045, 0.09) * (far ? 1.8 : 1), R(3, 6.5),
          { drag: air ? 0.2 : 0.7, flags: F_SWAY | F_TWINKLE | F_SLOWIN, shrink: 0.6, sprite: rnd() < 0.3 ? 1 : 0, wind: 0.3,
            gain: far ? 0.45 : 0.8, abs: true, a: far ? 0.6 : 0.95 });
      }
    }
    if (bloomAt.t > 4.2) bloomAt = null;
  }

  // ---------- the frame ----------
  let acc = 0, t = 0, windOff = 0, windSm = 0;
  const heroC = { x: 0, y: 0, z: 0 };
  const windX = (x, y) => W.wind(x, y, t);
  const env = { hx: 0, hy: 0, windX };
  function simulate(dt) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    t = ctx.time || t + dt;
    const h = hero(), hh = heroH();
    heroC.x = h.x; heroC.y = h.y + hh * 0.55; heroC.z = 0;
    env.hx = heroC.x; env.hy = heroC.y;
    // wake eases in behind the bloom wave
    wake += (wakeTarget - wake) * Math.min(1, dt * 0.6);
    const w = W.wind(h.x, h.y + 3, t); windSm += (w - windSm) * Math.min(1, dt * 2); windOff += windSm * dt;
    heroTrail(dt);
    bloomSweep(dt);
    flies.update(dt, t, heroC, wake);
    petals.update(dt, t, W.wind, heroC, wake);
    sparks.update(dt, env);
    ghosts.update(dt);
    for (let i = waves.length - 1; i >= 0; i--) {
      const wv = waves[i]; wv.t += dt;
      if (wv.t > wv.life) { waves.splice(i, 1); continue; }
      wv.r = wv.kind === 'bloom' ? bloomRadius(wv.t) : wv.t * wv.speed;
    }
    shaftCards.uniforms.uTime.value = t; shaftCards.uniforms.uWake.value = wake;
    const U = ambient.uniforms;
    U.uTime.value = t; U.uWindOff.value = windOff; U.uWake.value = wake; U.uHero.value.set(heroC.x, heroC.y, 0);
    const bw = waves.find((v) => v.kind === 'bloom');
    if (bw) { U.uWaveC.value.set(bw.x, bw.y); U.uWaveR.value = bloomRadius(bw.t); U.uFront.value = Math.max(0, 1 - bw.t / bw.life); }
    else if (wake > 0.01) { U.uWaveR.value = 1e4; U.uFront.value = 0; }
    if (flash) {
      flashT += dt;
      const f = Math.min(1, flashT / flashDur);
      flash.intensity = flashI * (1 - f) * (1 - f);
    }
  }
  // run the simulation right before the first render of each frame
  const hook = (...args) => {
    if (prevHook) prevHook.apply(scene, args);
    if (acc > 0) { const d = acc; acc = 0; simulate(d); }
  };
  /** @type {any} */ let prevHook = null;
  const install = () => {
    if (scene.onBeforeRender === hook) return;
    const cur = scene.onBeforeRender;
    prevHook = cur && cur !== THREE.Object3D.prototype.onBeforeRender ? cur : null;
    scene.onBeforeRender = hook;
  };
  install();

  const api = {
    waves,
    /** @param {number} dt */
    update(dt) {
      acc += dt;
      install();                                                 // re-chain if someone replaced the hook
      if (acc > 0.2) { const d = acc; acc = 0; simulate(d); }    // not rendering (headless / hidden tab)
    },
    burst,
    /** internals for tests */
    _debug: { sparks, flies, petals, ambient, sparkle: (...a) => sparkle(...a) },
    get wake() { return wake; },
    /** counts for tests and the perf HUD */
    stats() { return { sparks: sparks.count, sparkCap: sparks.cap, fireflies: flies.count, petals: petals.count, ambient: ambient.count, shafts: ambient.shafts.length, waves: waves.length, wake: +wake.toFixed(3), seedsLeft }; },
  };
  return api;
}
