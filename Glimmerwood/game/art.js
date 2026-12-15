// @ts-check
// GLIMMERWOOD — the art: biome themes, the one palette, and the bake stages that paint a room from its grid.
// Everything is procedural (no bitmaps): sky bands, far pine planes, near trunks, terrain relief with snow/moss caps,
// branches, thorns, crystals. Behind the play plane every px is a function of its own layer px (rigid).
import {
  rampFrom, buildPalette, registerPalette, hexToLinear, litRamp, layerStack, keyLight, mergeEnv,
  Plate, skyGradient, ridgeline, scallopLine, planeTones, treeTrunk, crownMass,
  shapeMask, shapeFn, formRelief, formPlane, formRound, formFlat, patternOf, patternSum, paintSurface, bakeOcclusion,
  capColumn, erodeEdge, Z, TILE, makeRng,
} from '../engine/pixelcore.js';

// ---- ramps (dark → light, unlit albedo) ---------------------------------------------------------------------
export const ROCK = rampFrom([0x0b0a1a, 0x1b1836, 0x2e2a56, 0x48447c, 0x6e68a4, 0x9890c8], 8);
export const ROCK_W = rampFrom([0x0a1418, 0x14283a, 0x22405a, 0x386080, 0x5a88a8], 7);   // grotto: wet teal-blue rock
export const ROCK_R = rampFrom([0x120814, 0x2a1228, 0x46203e, 0x6a3458, 0x905078], 7);   // thorn / heart: wine rock
export const SNOW = rampFrom([0x46427a, 0x7c78b4, 0xb4b0e2, 0xe2defa, 0xfcfaff], 7);
export const MOSS = rampFrom([0x0c2228, 0x174a4c, 0x2a7a6c, 0x52b090, 0x9ee0b8], 6);
export const BARK = rampFrom([0x120a18, 0x26142a, 0x40223e, 0x60364e, 0x8a5466], 7);
export const THORN = rampFrom([0x16040e, 0x3e0c24, 0x781e40, 0xc04a6c, 0xf8a0b4], 6);
export const CRYSTAL = rampFrom([0x0c2448, 0x1a5a96, 0x3aa0e0, 0x8ad8ff, 0xe8fbff], 6);
export const SPIRIT = rampFrom([0x24406e, 0x4a7ab8, 0x8cc4f0, 0xcdeeff, 0xffffff], 6);
export const BLIGHT = rampFrom([0x08040c, 0x1c0c22, 0x3a1638, 0x5e2448, 0x8a3a5a], 6);
export const EMBER = rampFrom([0x5a1a08, 0xb04812, 0xf08a2a, 0xffc860, 0xfff0c0], 6);
export const LIFE = rampFrom([0x0c3a1a, 0x228a3a, 0x5ad860, 0xb8ff9a, 0xf0ffe0], 5);
export const GOLD = rampFrom([0x4a3008, 0x9a6a14, 0xe0aa3a, 0xffe08a, 0xfff8e0], 5);
export const STONE = rampFrom([0x1a1828, 0x34304a, 0x545070, 0x7a7698, 0xa8a4c4], 6);
export const WATER = rampFrom([0x061426, 0x0c2a44, 0x16486a, 0x2a7098, 0x60a8cc], 6);
export const UI = rampFrom([0x0a0814, 0x241c3c, 0x4a3a70, 0x9a8ac8, 0xf2eaff], 6);

// ---- biomes ---------------------------------------------------------------------------------------------------
/** @typedef {{ open: boolean, sky: number[], haze: number, glow: [number, number], far: number[], mid: number[], near: number[],
 *   rock: number[], cap: number[] | null, capMax: number, key: { color: number, intensity: number, azimuth: number, elevation: number },
 *   amb: [number, number, number], ambFar: [number, number, number], trees: 'pine' | 'trunk' | 'rock' | 'crystal' | 'roots', crystals: number,
 *   snow: number, spores: number, palette?: string }} Biome */
const DUSK_SKY = [0x1c1036, 0x2e1650, 0x4c1e68, 0x74287a, 0x9e3680, 0xc44c88, 0xe46c90, 0xf6929c, 0xfcb6aa];
const COLD_SKY = [0x140f30, 0x22184a, 0x362268, 0x522e84, 0x74409a, 0x9a58ac, 0xc078b8, 0xe0a0c4, 0xf4c8d2];
const CAVE_SKY = [0x07050e, 0x0b0816, 0x100b1e, 0x150e26, 0x1a112e];
const GROT_SKY = [0x040a12, 0x06101c, 0x081626, 0x0a1c30, 0x0e2438];
const HEART_SKY = [0x0c0410, 0x18061a, 0x260a24, 0x3a1030, 0x50163a, 0x6a2044];
/** @type {Record<string, Biome>} */
export const BIOMES = {
  glade: { open: true, sky: DUSK_SKY, haze: 0xd86a98, glow: [0.32, 0.78], far: [0x6a3a7e, 0x8a4c8e, 0xb06a9e], mid: [0x3a1e56, 0x522a6c, 0x6c3a80], near: [0x160c26, 0x24143a, 0x341e4c, 0x4a2c60],
    rock: ROCK, cap: MOSS, capMax: 4, key: { color: 0xffb4c4, intensity: 1.35, azimuth: 125, elevation: 32 }, amb: [0.16, 0.12, 0.24], ambFar: [0.36, 0.22, 0.4], trees: 'pine', crystals: 0, snow: 0, spores: 1 },
  thorn: { open: true, sky: DUSK_SKY, haze: 0xd8607e, glow: [0.7, 0.8], far: [0x6e3466, 0x8e4676, 0xb46484], mid: [0x3e1840, 0x58224e, 0x72305c], near: [0x180816, 0x281024, 0x3a1830, 0x502440],
    rock: ROCK_R, cap: MOSS, capMax: 3, key: { color: 0xffa8a8, intensity: 1.3, azimuth: 60, elevation: 30 }, amb: [0.17, 0.11, 0.18], ambFar: [0.38, 0.2, 0.3], trees: 'trunk', crystals: 0, snow: 0, spores: 1 },
  canopy: { open: true, sky: COLD_SKY, haze: 0xc890c8, glow: [0.25, 0.85], far: [0x6a5498, 0x8a70b0, 0xb092c8], mid: [0x3a2a66, 0x4e3a80, 0x664e98], near: [0x140e2a, 0x221840, 0x302254, 0x42306a],
    rock: BARK, cap: SNOW, capMax: 6, key: { color: 0xffc4d8, intensity: 1.4, azimuth: 120, elevation: 34 }, amb: [0.16, 0.14, 0.28], ambFar: [0.36, 0.3, 0.48], trees: 'pine', crystals: 0, snow: 1, spores: 0 },
  hollow: { open: false, sky: CAVE_SKY, haze: 0x2a1a48, glow: [0.85, 0.5], far: [0x1c1432, 0x241a3e, 0x2e2250], mid: [0x140e26, 0x1c1432, 0x261c42], near: [0x0c0818, 0x140e24, 0x1c1432, 0x261c42],
    rock: ROCK, cap: MOSS, capMax: 3, key: { color: 0xc0a0ff, intensity: 0.8, azimuth: 70, elevation: 40 }, amb: [0.15, 0.12, 0.24], ambFar: [0.24, 0.18, 0.36], trees: 'roots', crystals: 0.9, snow: 0, spores: 1 },
  shaft: { open: false, sky: CAVE_SKY, haze: 0x2a1e52, glow: [0.5, 0.1], far: [0x1e1636, 0x281e46, 0x342858], mid: [0x161030, 0x1e163c, 0x281e4c], near: [0x0c0818, 0x140e26, 0x1e1636, 0x2a2048],
    rock: ROCK, cap: SNOW, capMax: 3, key: { color: 0xb8b0ff, intensity: 0.7, azimuth: 95, elevation: 60 }, amb: [0.12, 0.11, 0.22], ambFar: [0.22, 0.2, 0.36], trees: 'roots', crystals: 0.7, snow: 0.4, spores: 0 },
  grotto: { open: false, sky: GROT_SKY, haze: 0x103a5a, glow: [0.5, 0.5], far: [0x0e2236, 0x142e46, 0x1c3c58], mid: [0x0a1828, 0x102236, 0x182e46], near: [0x060e18, 0x0a1624, 0x102034, 0x182c44],
    rock: ROCK_W, cap: null, capMax: 0, key: { color: 0x90d0ff, intensity: 0.5, azimuth: 90, elevation: 50 }, amb: [0.08, 0.13, 0.2], ambFar: [0.14, 0.24, 0.34], trees: 'crystal', crystals: 1.6, snow: 0, spores: 0 },
  shrine: { open: false, sky: CAVE_SKY, haze: 0x3a2a6a, glow: [0.5, 0.4], far: [0x221a40, 0x2c2250, 0x382c62], mid: [0x181230, 0x20183e, 0x2a204e], near: [0x0e0a1c, 0x16102a, 0x1e1638, 0x2a2048],
    rock: STONE, cap: MOSS, capMax: 2, key: { color: 0xc8b8ff, intensity: 0.6, azimuth: 90, elevation: 55 }, amb: [0.13, 0.12, 0.22], ambFar: [0.22, 0.2, 0.36], trees: 'crystal', crystals: 0.6, snow: 0, spores: 1 },
  heart: { open: false, sky: HEART_SKY, haze: 0x6a1a48, glow: [0.5, 0.35], far: [0x3a1032, 0x4c1840, 0x60204c], mid: [0x260a22, 0x34102e, 0x441838], near: [0x10040e, 0x1c0818, 0x2a0e24, 0x3a1430],
    rock: ROCK_R, cap: THORN, capMax: 2, key: { color: 0xff9ab0, intensity: 0.75, azimuth: 90, elevation: 45 }, amb: [0.16, 0.08, 0.14], ambFar: [0.3, 0.12, 0.24], trees: 'roots', crystals: 0, snow: 0, spores: 1 },
};
BIOMES.cave = BIOMES.hollow;

// ---- the palette: every ramp, each big material under its key and under the hero's light ------------------------
const SPIRIT_LIGHT = hexToLinear(0xa8e0ff);
/** @param {number[]} r @param {number} b @param {number} n */
const slice = (r, b, n = 2) => r.slice(Math.max(0, b - n), b + n + 1);
export function buildGamePalette() {
  const common = [SPIRIT, BLIGHT, EMBER, LIFE, GOLD, UI, CRYSTAL, THORN, BARK, STONE, MOSS];
  const hero = SPIRIT_LIGHT.map((c) => c * 1.6);
  const seen = new Set();
  for (const id of Object.keys(BIOMES)) {
    const b = BIOMES[id];
    if (seen.has(b)) continue; seen.add(b);
    const ramps = [...common, b.sky, b.far, b.mid, b.near, b.rock];
    if (b.cap && !ramps.includes(b.cap)) ramps.push(b.cap);
    if (b.trees === 'crystal' || id === 'grotto') ramps.push(WATER);
    const key = hexToLinear(b.key.color).map((c) => c * b.key.intensity * 1.4);
    const o = { steps: 5, from: 0, to: 1, litClamp: 0.9, fill: b.amb };
    ramps.push(litRamp(slice(b.rock, 3), key, o));
    if (b.cap) ramps.push(litRamp(slice(b.cap, 3), key, o));
    ramps.push(litRamp(slice(b.rock, 3), hero, { ...o, fill: b.amb }));
    ramps.push(litRamp(slice(BARK, 3), hero, { ...o, steps: 4 }));
    ramps.push(litRamp(b.near, hero, { ...o, steps: 6 }), litRamp(b.mid, hero, { ...o, steps: 4 }));
    registerPalette('pal-' + id, buildPalette({ ramps }));
  }
  for (const id of Object.keys(BIOMES)) BIOMES[id].palette = 'pal-' + (Object.keys(BIOMES).find((k) => BIOMES[k] === BIOMES[id]));
}

// ---- the layer stack and the env of a biome -----------------------------------------------------------------
/** @param {Biome} b */
export function biomeStack(b) {
  return layerStack({ planes: 3, near: 1, sky: true, haze: { color: b.haze, from: 0.1, to: 0.66 }, quiet: true });
}
/** @param {Biome} b @param {any} stack */
export function biomeEnv(b, stack) {
  const k = b.key;
  let env = {
    palette: b.palette, areas: [],
    sun: { enabled: true, color: hexToLinear(k.color), intensity: k.intensity },
    ambient: { near: b.amb, far: b.ambFar },
    bloom: { halo: 0, threshold: 0.85, strength: 0.6 },
    lights: { dither: 0.02 },
    gi: { sky: b.open ? [0.14, 0.08, 0.16] : [0, 0, 0] },
    toe: 0.02,
  };
  env = mergeEnv(env, keyLight({ azimuth: k.azimuth, elevation: k.elevation, behind: b.open }));
  if (b === BIOMES.shaft) env = mergeEnv(env, { shafts: { mode: 'parallel', dir: [0.12, 1], color: hexToLinear(0xb8c8ff), intensity: 0.3, ...stack.between('bg1', 'bg2') } });
  if (b.open) env = mergeEnv(env, { shafts: { mode: 'parallel', dir: [k.azimuth > 90 ? 0.35 : -0.35, 1], color: hexToLinear(k.color), intensity: 0.22, ...stack.between('bg1', 'bg2') } });
  return stack.apply(env);
}

// ---- helpers ------------------------------------------------------------------------------------------------
/** a seeded rng in [0,1) @param {number} s */
const rngOf = (s) => { const g = makeRng(s >>> 0); return typeof g === 'function' ? g : () => g.next(); };
/** a conifer silhouette on a Plate: tiers of drooping triangles, trunk below @param {Plate} P */
function pine(P, x, base, h, w, tone, lit, rnd, lightX = -1) {
  const tiers = 4 + Math.floor(rnd() * 4), top = base - h;
  P.rect(Math.round(x - Math.max(1, w * 0.06)), Math.round(base - h * 0.25), Math.max(2, Math.round(w * 0.12)), Math.round(h * 0.25) + 2, tone);
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers, t1 = (i + 1.35) / tiers;
    const y0 = top + h * 0.82 * t0, y1 = top + h * 0.82 * Math.min(1, t1);
    const half = w * 0.5 * (0.25 + 0.75 * Math.min(1, t1)) * (0.85 + rnd() * 0.3);
    const sag = (y1 - y0) * 0.25;
    P.poly([x, y0, x + half, y1 + sag, x + half * 0.3, y1 - sag * 0.4, x - half * 0.3, y1 - sag * 0.4, x - half, y1 + sag], tone);
    if (lit) { // the key side of each tier, a 1-2 px rim (light from behind-left by default)
      const sx = -lightX;
      for (let yy = Math.round(y0 + 1); yy < y1 + sag - 1; yy++) {
        const f = (yy - y0) / (y1 + sag - y0), ex = x - sx * half * f;
        P.hspan(Math.round(ex), Math.round(ex) + 2, yy, lit);
      }
    }
  }
}

/** a foliage clump: overlapping discs heaped round (x, y), a lit rim on the key side @param {Plate} P */
function clump(P, x, y, r, tone, rim, rnd, lightX = -1) {
  const n = 4 + Math.floor(rnd() * 5);
  const parts = [];
  for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, d = r * (0.3 + rnd() * 0.6); parts.push([x + Math.cos(a) * d * 1.3, y + Math.sin(a) * d * 0.6, r * (0.35 + rnd() * 0.35)]); }
  parts.push([x, y, r * 0.6]);
  if (rim) for (const [px, py, pr] of parts) P.disc(px + lightX * 1.5, py - 1.5, pr, rim);
  for (const [px, py, pr] of parts) P.disc(px, py, pr, tone);
  // droop: a few hanging tips under the clump
  for (let i = 0; i < 3; i++) P.spike(x + (rnd() - 0.5) * r * 1.6, y + r * 0.35, 3 + rnd() * r * 0.4, 3 + rnd() * 3, tone);
}

/**
 * The bake stages for one room. `room` = { grid, biome, seed, marks }, `data` collects what the runtime needs
 * (crystal lights, emissive spots).
 * @param {any} room @param {Biome} b @param {{ crystals: Array<{x:number,y:number,c:number}> }} out
 */
export function roomStages(room, b, out) {
  const seed = room.seed;
  const tones = (/** @type {number[]} */ arr) => arr;
  /** @type {any[]} */
  const stages = [];

  // ---- sky / back wall ------------------------------------------------------------------------------------
  stages.push({ name: 'sky', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.sky;
    skyGradient(L, 0, 0, L.w, L.h, b.sky, { seam: 3, warp: 10, seed, glow: b.open ? { x: L.w * b.glow[0], y: L.h * b.glow[1], r: L.h * 0.55, ry: L.h * 0.35, steps: 3 } : undefined });
    if (b.open) { // the low sun's disc, soft rings of the brightest tones
      const cx = Math.round(L.w * b.glow[0]), cy = Math.round(L.h * b.glow[1]);
      L.brush({ z: 1, emis: 0 });
      L.disc(cx, cy, 13, b.sky[b.sky.length - 1]);
    }
  } });

  // ---- far plane: pines / rock spires in haze ---------------------------------------------------------------
  stages.push({ name: 'far', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.bg3, P = new Plate(L.w, L.h), r = rngOf(seed + 11);
    if (b.trees === 'pine' || b.trees === 'trunk') {
      ridgeline(P, { base: 0.78, amp: 0.1, tone: 1, seed: seed + 3, freq: 0.004 });
      for (let x = -10; x < L.w + 20; x += 16 + r() * 30) pine(P, x + r() * 10, L.h * (0.76 + r() * 0.16), L.h * (0.2 + r() * 0.55), 10 + r() * 30, r() < 0.5 ? 1 : 2, 0, r);
      P.flush(L, tones(b.far)); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    } else {
      // cave: far rock columns and a ceiling of hanging spires
      ridgeline(P, { base: 0.7, amp: 0.2, tone: 1, seed: seed + 3, freq: 0.01, lit: 2, lightX: -1 });
      for (let x = 0; x < L.w; x += 10 + r() * 26) P.spike(x, 0, L.h * (0.15 + r() * 0.35), 8 + r() * 14, r() < 0.6 ? 1 : 2);
      P.flush(L, tones(b.far)); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    }
    L.brush({ emis: 0 });
  } });

  // ---- mid plane ------------------------------------------------------------------------------------------
  stages.push({ name: 'mid', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.bg2, P = new Plate(L.w, L.h), r = rngOf(seed + 21);
    if (b.trees === 'pine') {
      scallopLine(P, { base: 0.9, tone: 1, seed: seed + 5, rMin: 8, rMax: 20, lit: 2, lightX: -1 });
      for (let x = -20; x < L.w + 30; x += 30 + r() * 50) pine(P, x, L.h * (0.9 + r() * 0.1), L.h * (0.3 + r() * 0.7), 16 + r() * 40, 1, 2, r);
    } else if (b.trees === 'trunk') {
      scallopLine(P, { base: 0.86, tone: 1, seed: seed + 5, rMin: 10, rMax: 24, lit: 2, lightX: 1 });
      for (let x = 0; x < L.w; x += 50 + r() * 70) {
        const w = 5 + r() * 6, top = L.h * (0.2 + r() * 0.25), lean = (r() - 0.5) * 24;
        P.limb([[x, L.h + 2], [x + lean * 0.5, L.h * 0.6], [x + lean, top]], (t) => w * (1 - t * 0.5) * 0.5, 1);
        for (let k = 0; k < 3; k++) { const d = r() < 0.5 ? -1 : 1, by = top + k * 14; P.limb([[x + lean * 0.8, by + 10], [x + lean + d * (14 + r() * 16), by - 6]], (t) => 2 * (1 - t * 0.6), 1); clump(P, x + lean + d * (16 + r() * 16), by - 6, 9 + r() * 8, 1, 2, r, 1); }
        clump(P, x + lean, top - 6, 14 + r() * 10, 1, 2, r, 1);
      }
    } else {
      ridgeline(P, { base: 0.82, amp: 0.12, tone: 1, seed: seed + 5, freq: 0.012, lit: 2, lightX: -1 });
      for (let x = 0; x < L.w; x += 14 + r() * 30) P.spike(x, 0, L.h * (0.1 + r() * 0.3), 10 + r() * 14, 1);
      for (let x = 0; x < L.w; x += 40 + r() * 50) { const w = 10 + r() * 16; P.rect(Math.round(x), 0, Math.round(w), L.h, 1); P.rect(Math.round(x), 0, 2, L.h, 2); }
    }
    P.flush(L, tones(b.mid)); L.computeNormals(0, 0, L.w, L.h, 7, 10);
    // far crystal glints in caves: emissive specks that bloom (small, few)
    if (b.crystals > 0) for (let i = 0; i < L.w / 60 * b.crystals; i++) {
      const x = Math.round(r() * L.w), y = Math.round(L.h * (0.3 + r() * 0.6));
      if (!L.has(x, y)) continue;
      L.brush({ z: L.zAt ? undefined : undefined, emis: 70 });
      L.rect(x, y, 2, 3, CRYSTAL[2]); L.put(x, y - 1, CRYSTAL[3]);
      L.brush({ emis: 0 });
    }
  } });

  // ---- near background: big trunks and boughs, or cave roots and pillars ------------------------------------
  stages.push({ name: 'near', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.bg1, r = rngOf(seed + 31), z = 0.676;
    const P = new Plate(L.w, L.h);
    if (b.trees === 'pine' || b.trees === 'trunk') {
      for (let x = 20 + r() * 60; x < L.w; x += 95 + r() * 120) {
        const w = 14 + r() * 14, lean = (r() - 0.5) * 30;
        // a big twisted trunk with boughs
        P.limb([[x, L.h + 4], [x + lean * 0.4, L.h * 0.55], [x + lean, L.h * 0.1], [x + lean * 1.2, -10]], (t) => w * (1 - t * 0.45) * 0.5, 1);
        for (let k = 0; k < 2 + r() * 2; k++) {
          const by = L.h * (0.15 + r() * 0.45), dir = r() < 0.5 ? -1 : 1, len = 40 + r() * 70;
          P.limb([[x + lean * 0.5, by], [x + lean * 0.5 + dir * len * 0.5, by - 10 - r() * 14], [x + lean * 0.5 + dir * len, by - 4 + r() * 20]], (t) => (w * 0.32) * (1 - t * 0.8), 1);
          clump(P, x + lean * 0.5 + dir * len, by, 10 + r() * 10, 2, 3, r);
          if (r() < 0.6) clump(P, x + lean * 0.5 + dir * len * 0.55, by - 12, 7 + r() * 6, 2, 3, r);
        }
        P.strip([[x + lean * 0.4 - w * 0.45, L.h], [x + lean - w * 0.35, 0]], 2, 3);   // a lit rim down the key side
      }
      scallopLine(P, { base: 0.97, tone: 1, seed: seed + 7, rMin: 6, rMax: 16, lit: 2, lightX: -1 });
      P.flush(L, tones(b.near)); L.computeNormals(0, 0, L.w, L.h, 5, 10);
    } else {
      for (let x = r() * 40; x < L.w; x += 60 + r() * 90) {
        const w = 8 + r() * 12;
        P.limb([[x, -4], [x + (r() - 0.5) * 20, L.h * 0.5], [x + (r() - 0.5) * 30, L.h + 4]], (t) => w * (0.7 + 0.3 * Math.abs(t - 0.5) * 2) * 0.5, 1);
        P.strip([[x - w * 0.4, -4], [x - w * 0.3, L.h + 4]], 2, 3);
      }
      for (let x = 0; x < L.w; x += 8 + r() * 18) P.spike(x, 0, 10 + r() * 30, 6 + r() * 10, 2);
      ridgeline(P, { base: 0.92, amp: 0.06, tone: 1, seed: seed + 9, freq: 0.02, lit: 2, lightX: -1 });
      P.flush(L, tones(b.near)); L.computeNormals(0, 0, L.w, L.h, 5, 10);
      if (b.crystals > 0) for (let i = 0; i < L.w / 40 * b.crystals; i++) {
        const x = Math.round(r() * L.w), y = Math.round(L.h * (0.2 + r() * 0.75)), hh = 3 + Math.round(r() * 5);
        if (!L.has(x, y)) continue;
        L.brush({ z, emis: 60 }); L.rect(x, y - hh, 2, hh, CRYSTAL[2]); L.rect(x + 2, y - hh + 2, 1, hh - 2, CRYSTAL[1]); L.put(x, y - hh - 1, CRYSTAL[3]);
        L.brush({ emis: 0 });
      }
    }
    void z;
  } });

  // ---- the play plane: terrain from the grid ------------------------------------------------------------
  stages.push({ name: 'terrain', paint(/** @type {any} */ ctx) {
    const P = ctx.layers.surface, s = ctx.surface, G = room.grid, w = s.w, h = s.h;
    const RK = b.rock, body = 3;
    // natural silhouettes: undersides and sides erode a few px; walkable tops are kept (collision agrees)
    const solidAt = (/** @type {number} */ x, /** @type {number} */ y) => {
      const tx = x >> 3, ty = y >> 3, k = G.kinds[ty * G.w + tx];
      return k === TILE.SOLID || k === TILE.SLOPE_L || k === TILE.SLOPE_R;
    };
    const keep = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!s.solid[i]) continue;
      if (!solidAt(x, y)) continue;
      if (erodeEdge(s, i, x, y, seed, { under: 5, side: 2 })) continue;
      keep[i] = 1;
    }
    const mass = shapeFn(0, 0, w, h, (x, y) => keep[y * w + x]);
    paintSurface(P, mass, formRelief({ surface: s, round: 10, bumps: [[0.06, 5], [0.16, 1.8]], seed }),
      { ramp: RK, body, pattern: patternSum(patternOf('cells', { cell: 12, cracks: 0.25, seed: seed + 1 }), patternOf('grain', { align: 'rows', seed: seed + 4 })), wear: 0.15, occ: 255, seed: seed + 1 }, { z: Z.SURFACE });
    // the inside of a big mass falls away into shadow: two steps darker past ~14 px from air, flat (no pattern)
    // own chamfer distance to air (the surface field caps its reach)
    const D = new Uint16Array(w * h);
    for (let i = 0; i < w * h; i++) D[i] = keep[i] ? 999 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x > 0) v = Math.min(v, D[i - 1] + 1); if (y > 0) v = Math.min(v, D[i - w] + 1); D[i] = v; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x < w - 1) v = Math.min(v, D[i + 1] + 1); if (y < h - 1) v = Math.min(v, D[i + w] + 1); D[i] = v; }
    // the room's outer frame counts as open toward the edges only where it is thin: keep the outer rock dark
    const deep = shapeFn(0, 0, w, h, (x, y) => { const i = y * w + x; return keep[i] && D[i] > 18 ? 1 : 0; });
    paintSurface(P, deep, formRelief({ surface: s, round: 4, seed: seed + 9 }), { ramp: RK, body: body - 2, pattern: patternOf('cells', { cell: 30, cracks: 0.1, seed: seed + 5 }), occ: 255 }, { z: Z.SURFACE, ztest: false });
    const mid2 = shapeFn(0, 0, w, h, (x, y) => { const i = y * w + x; return keep[i] && D[i] > 8 && D[i] <= 18 ? 1 : 0; });
    paintSurface(P, mid2, formRelief({ surface: s, round: 8, bumps: [[0.06, 5]], seed: seed + 9 }), { ramp: RK, body: body - 1, pattern: patternOf('cells', { cell: 16, cracks: 0.15, seed: seed + 1 }), occ: 255 }, { z: Z.SURFACE, ztest: false });
    // caps: moss / snow / thorn growth lying on the tops, thickness varies by lump; top rows face up
    if (b.cap) {
      const cap = shapeFn(0, 0, w, h, (x, y) => {
        const i = y * w + x;
        if (!keep[i]) return 0;
        const up = s.up[i];
        const d = Math.max(b.snow > 0.5 ? 2 : 1, Math.min(b.capMax, Math.round(capColumn(x, y - up, seed, { scale: b.snow > 0.5 ? 0.5 : 0.22, maxDepth: b.capMax }))));
        return up <= d ? 1 : 0;
      });
      paintSurface(P, cap, formPlane({ pitch: 55 }), { ramp: b.cap, body: b.cap === SNOW ? 3 : 2, pattern: patternOf('clumps', { cell: 3, seed: seed + 2 }), occ: 255 }, { z: Z.SURFACE, ztest: false });
      if (b.cap === SNOW) { // the snow's top row is a step brighter: the lit edge the key catches
        const top = shapeFn(0, 0, w, h, (x, y) => (keep[y * w + x] && s.up[y * w + x] === 1 ? 1 : 0));
        paintSurface(P, top, formPlane({ pitch: 70 }), { ramp: SNOW, body: 4, occ: 255 }, { z: Z.SURFACE, ztest: false });
      }
    }
    // hanging growth on undersides: short roots / icicles in 1-2 px strands
    const r = rngOf(seed + 41);
    for (const run of s.undersides || []) {
      for (let x = run.x; x < run.x + run.len; x += 3 + Math.floor(r() * 7)) {
        if (r() < 0.45) continue;
        const len = 2 + Math.floor(r() * (b.snow ? 7 : 9));
        const col = b.snow > 0.5 ? SNOW[2] : b.trees === 'crystal' ? ROCK_W[3] : BARK[2];
        P.brush({ z: Z.SURFACE - 0.004, occ: 0, emis: 0, ztest: true });
        for (let k = 0; k < len; k++) { const xx = x + (k > len * 0.6 ? (r() < 0.5 ? 1 : 0) : 0); if (!P.has(xx, run.y + k + 1)) P.put(xx, run.y + k + 1, col); }
      }
    }
    // one-way branches: a bark bough along each run of '-', lit top, small twigs below
    for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
      if (G.kinds[ty * G.w + tx] !== TILE.ONEWAY || (tx > 0 && G.kinds[ty * G.w + tx - 1] === TILE.ONEWAY)) continue;
      let n = 0; while (tx + n < G.w && G.kinds[ty * G.w + tx + n] === TILE.ONEWAY) n++;
      const x0 = tx * 8 - 2, x1 = (tx + n) * 8 + 2, y = ty * 8;
      const sh = shapeFn(x0, y, x1 - x0, 6, (x, yy) => {
        const sag = Math.round(Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * 1);
        const th = 4 + ((x * 7 + ty) % 5 === 0 ? 1 : 0);
        return yy - y - sag >= 0 && yy - y - sag < th ? 1 : 0;
      });
      paintSurface(P, sh, formRound({ of: 'cylinderX', box: [x0, y, x1 - x0, 6] }), { ramp: BARK, body: 3, pattern: patternOf('streaks', { cell: 2, along: 'u', seed: seed + tx }), occ: 255 }, { z: Z.SURFACE - 0.008 });
      if (b.cap) { P.brush({ z: Z.SURFACE - 0.012, occ: 255, emis: 0 }); for (let x = x0 + 1; x < x1 - 1; x++) if (((x * 13 + ty * 7) % 11) > 2) P.put(x, y, b.cap[b.cap === SNOW ? 4 : 3]); }
      P.brush({ z: Z.SURFACE - 0.004, occ: 0 });
      for (let x = x0 + 4; x < x1 - 4; x += 6 + ((x * 5) % 7)) { P.put(x, y + 6, BARK[2]); P.put(x + 1, y + 7, BARK[2]); P.put(x + 1, y + 8, MOSS[2]); }
    }
    // thorns: clusters of curved spikes on each hazard tile
    for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
      if (G.kinds[ty * G.w + tx] !== TILE.HAZARD) continue;
      const base = ty * 8 + 8, rr = rngOf(seed * 31 + tx * 977 + ty);
      for (let k = 0; k < 4; k++) {
        const x = tx * 8 + 1 + Math.floor(rr() * 6), hgt = 4 + Math.floor(rr() * 5), lean = rr() < 0.5 ? -1 : 1;
        P.brush({ z: Z.PROP - 0.02 + k * 0.004, occ: 0, emis: 0 });
        P.tri(x - 2, base, x + 2, base, x + lean * 2, base - hgt, THORN[2]);
        P.line(x, base - 1, x + lean * 2, base - hgt, THORN[3], 1);
        P.brush({ emis: 40 }); P.put(x + lean * 2, base - hgt, THORN[5]);
      }
    }
    // play-plane crystals: on tops and undersides in crystal biomes (each a real light at runtime)
    if (b.crystals > 0) {
      const rc = rngOf(seed + 51);
      const runs = [...(s.tops || []).map((/** @type {any} */ t) => ({ ...t, dir: -1 })), ...(s.undersides || []).map((/** @type {any} */ t) => ({ ...t, dir: 1 }))];
      for (const run of runs) {
        if (run.len < 12 || rc() > 0.35 * b.crystals) continue;
        const cx = run.x + 4 + Math.floor(rc() * (run.len - 8)), cy = run.y + (run.dir < 0 ? 0 : 1);
        const n = 2 + Math.floor(rc() * 3);
        for (let k = 0; k < n; k++) {
          const hx = cx + (k - n / 2) * 3, hh = 4 + Math.floor(rc() * 7), tilt = (rc() - 0.5) * 3;
          P.brush({ z: Z.PROP - 0.01, occ: 0, emis: 85 });
          if (run.dir < 0) P.tri(hx - 1.5, cy + 1, hx + 1.5, cy + 1, hx + tilt, cy - hh, CRYSTAL[2]);
          else P.tri(hx - 1.5, cy - 1, hx + 1.5, cy - 1, hx + tilt, cy + hh, CRYSTAL[2]);
          P.brush({ emis: 110 }); P.put(Math.round(hx + tilt * 0.5), run.dir < 0 ? cy - Math.round(hh * 0.6) : cy + Math.round(hh * 0.6), CRYSTAL[4]);
        }
        out.crystals.push({ x: cx, y: cy + run.dir * 4, c: 0x6ac8ff });
      }
    }
    // mushrooms / glow buds on some tops in open biomes: tiny emissive points that become small lights
    if (b.spores) {
      const rm = rngOf(seed + 61);
      for (const run of s.tops || []) {
        if (run.len < 16 || rm() > 0.3) continue;
        const x = run.x + 3 + Math.floor(rm() * (run.len - 6)), y = run.y;
        for (let k = 0; k < 3; k++) {
          const xx = x + k * 3 - 3, hh = 2 + Math.floor(rm() * 3);
          P.brush({ z: Z.PROP - 0.015, occ: 0, emis: 0 }); P.rect(xx, y - hh, 1, hh, BARK[3]);
          P.brush({ emis: 95 }); P.rect(xx - 1, y - hh - 1, 3, 1, k === 1 ? GOLD[3] : CRYSTAL[3]);
        }
        out.crystals.push({ x, y: y - 4, c: 0xa8d8ff, small: 1 });
      }
    }
    P.brush({ emis: 0, occ: 255, ztest: true });
    bakeOcclusion(P, { reach: 3 });
  } });

  // ---- foreground: silhouette grass along floors near the bottom, hanging tendrils at the top (unlit ink) ------
  stages.push({ name: 'fore', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.fore; if (!L) return;
    const r = rngOf(seed + 71), ink = b.near[0], ink2 = b.near[1];
    L.brush({ z: 0.14, occ: 0, emis: 0 });
    for (let x = 0; x < L.w; x += 60 + r() * 150) {
      // a grass clump along the bottom edge of the layer
      const bw = 30 + r() * 60;
      for (let k = 0; k < bw; k += 2) {
        const hh = 5 + r() * 15, xx = x + k;
        L.line(xx, L.h, xx + (r() - 0.5) * 8, L.h - hh, k % 4 ? ink : ink2, 2);
      }
    }
    // big foreground silhouettes rising from the bottom edge, far apart: ferns in the forest, stalagmites in caves
    for (let x = 140 + r() * 200; x < L.w - 40; x += 380 + r() * 420) {
      const hgt = 60 + r() * 60;
      if (b.open) {
        const fronds = 4 + Math.floor(r() * 3);
        for (let f = 0; f < fronds; f++) {
          const dir = f % 2 ? 1 : -1, lean = dir * (14 + r() * 30), top = L.h - hgt * (0.6 + r() * 0.4);
          let px = x + (r() - 0.5) * 10, py = L.h + 2;
          const steps = 14;
          for (let k = 1; k <= steps; k++) {
            const t = k / steps, nx = x + lean * t * t, ny = L.h + 2 - (L.h + 2 - top) * Math.sin(t * Math.PI * 0.5);
            L.line(px, py, nx, ny, f % 2 ? ink : ink2, 2);
            if (k > 3) { const ll = 7 * (1 - t) + 3; L.line(nx, ny, nx + dir * ll, ny + ll * 0.5, ink, 2); L.line(nx, ny, nx - dir * ll * 0.4, ny - ll * 0.6, ink2, 2); }
            px = nx; py = ny;
          }
        }
      } else {
        const bw = 12 + r() * 14;
        L.tri(x - bw, L.h + 2, x + bw, L.h + 2, x + (r() - 0.5) * 8, L.h - hgt * 0.8, ink);
        L.tri(x - bw * 0.5, L.h + 2, x + bw * 1.4, L.h + 2, x + bw * 0.6, L.h - hgt * 0.45, ink2);
      }
    }
    // hanging silhouettes along the top edge: vines and leaf clumps (caves: roots), never over the middle band
    for (let x = r() * 80; x < L.w; x += 70 + r() * 160) {
      const n = 3 + Math.floor(r() * 5);
      for (let k = 0; k < n; k++) {
        const xx = x + k * 4 + r() * 4, len = 14 + r() * 40, dx = (r() - 0.5) * 8;
        L.line(xx, -2, xx + dx, len, k % 2 ? ink : ink2, 2);
        for (let t = 6; t < len; t += 5 + r() * 4) { const px = xx + dx * (t / len), side = (t | 0) % 2 ? 1 : -1; L.line(px, t, px + side * 3, t + 2, ink, 2); L.line(px + side * 3, t + 2, px + side * 4, t + 4, ink, 2); }
      }
      if (r() < 0.5) { L.ellipse(x + 8, 0, 18 + r() * 14, 5 + r() * 4, ink); }
    }
  } });
  return stages;
}

/** layer defs for a room: the stack's layers with the fore layer's unlit ink */
export const FORE_INK = (/** @type {Biome} */ b) => b.near.slice(0, 2);
