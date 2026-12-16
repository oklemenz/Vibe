// @ts-check
// GLIMMERWOOD — the art: biome themes, one palette per biome, and the bake stages that paint a room from its grid.
// Everything is procedural (no bitmaps): sky bands, far pine planes, near trunks, terrain relief with snow/moss caps,
// branches, thorns, crystals. Behind the play plane every px is a function of its own layer px (rigid).
import {
  rampFrom, buildPalette, registerPalette, hexToLinear, litRamp, layerStack, keyLight, mergeEnv,
  Plate, skyGradient, ridgeline, scallopLine, planeTones, treeTrunk, crownMass,
  shapeMask, shapeFn, formRelief, formPlane, formRound, formFlat, patternOf, patternSum, paintSurface, bakeOcclusion,
  capColumn, erodeEdge, Z, TILE, makeRng, softField, streakField, starField, paletteBudget,
} from '../../engine/pixelcore.js';

// ---- ramps (dark → light, unlit albedo): shared, in ./ramps.js; the stage biome files bring their own -----------------
import { ROCK, SNOW, MOSS, BARK, THORN, CRYSTAL, CRYSTAL as CRYSTAL0, SPIRIT, BLIGHT, EMBER, LIFE, GOLD, STONE, WATER, UI, LAVA, ASH } from './ramps.js';
import { BIOMES1 } from '../stage1/biomes.js';
import { BIOMES2 } from '../stage2/biomes.js';
import { BIOMES3 } from '../stage3/biomes.js';
export { ROCK, SNOW, MOSS, BARK, THORN, CRYSTAL, SPIRIT, BLIGHT, EMBER, LIFE, GOLD, STONE, WATER, UI, LAVA, ASH };
export { OBSIDIAN, GLOWROCK, FORGEGLOW, IRONPLATE, BRONZE, ROOTWOOD, GOLDGRASS, CLOUD, MIRRORSTONE, CORONA, STARLIGHT } from '../stage3/biomes.js';
export { ROCK_W, ROCK_R } from '../stage1/biomes.js';

// ---- biomes ---------------------------------------------------------------------------------------------------
/** @typedef {{ open: boolean, sky: number[], haze: number, glow: [number, number], far: number[], mid: number[], near: number[],
 *   rock: number[], cap: number[] | null, capMax: number, key: { color: number, intensity: number, azimuth: number, elevation: number },
 *   amb: [number, number, number], ambFar: [number, number, number], trees: string, crystals: number,
 *   snow: number, spores: number, palette?: string, music?: string, ambience?: 'forest' | 'cave' | 'water' | 'wind' | 'mire' | 'deep' | 'fire' | 'forge' | 'sky',
 *   water?: boolean, strand?: number, shafts?: { dir: [number, number], color: number, intensity: number }, extra?: number[][],
 *   env?: any, [k: string]: any }} Biome
 *   trees picks the painting recipe: stage 1 'pine' | 'trunk' | 'roots' | 'crystal'; stage 2 'fungus' | 'ruins' | 'cliffs' | 'ribs';
 *   stage 3 'basalt' | 'gears' | 'isles' | 'void'. deepWater: water bodies baked with depth strata + a gloss material.
 *   lava: glow tones (dark → hot) pooled round lava tiles · mirror: the floor's reflect material (eclipse)
 *   water: WATER in the palette · waterKey: + its key-lit WATER slice · strand: underside strand colour · shafts: parallel light shafts
 *   from above · extra: more palette ramps · env: a LightEnv patch merged last · music / ambience: what main.js plays */
/** @type {Record<string, Biome>} */
export const BIOMES = { ...BIOMES1, ...BIOMES2, ...BIOMES3 };
/** the tile characters of the room legend (main.js LEGEND + the engine's space); any other character is a mark */
export const TILE_CHARS = '.#-/\\^w~BCXH =lvV';
/** the marks main.js reads itself (room features, items, props): a foe/boss plug-in mark must be none of these, nor a tile
 * character (main.js warns at load; tools/check-rooms.mjs reports it) */
export const BUILTIN_MARKS = 'oLKkASTZ@DGREUP';
BIOMES.cave = BIOMES.hollow;

// ---- the palette: every ramp, each big material under its key and under the hero's light ------------------------
const SPIRIT_LIGHT = hexToLinear(0xa8e0ff);
/** @param {number[]} r @param {number} b @param {number} n */
const slice = (r, b, n = 2) => r.slice(Math.max(0, b - n), b + n + 1);
/** colour count of every biome palette (filled by buildGamePalette; keep ≤ 224 — nothing warns — buildPalette throws above 256) @type {Record<string, number>} */
export const PALETTE_COUNTS = {};
export function buildGamePalette() {
  const common = [SPIRIT, BLIGHT, EMBER, LIFE, GOLD, UI, CRYSTAL, THORN, BARK, STONE, MOSS];
  const hero = SPIRIT_LIGHT.map((c) => c * 1.6);
  const seen = new Set();
  for (const id of Object.keys(BIOMES)) {
    const b = BIOMES[id];
    if (seen.has(b)) continue; seen.add(b);
    const ramps = [...common, b.sky, b.far, b.mid, b.near, b.rock];
    if (b.cap && !ramps.includes(b.cap)) ramps.push(b.cap);
    if (b.trees === 'crystal' || b.water) ramps.push(WATER);
    const key = hexToLinear(b.key.color).map((c) => c * b.key.intensity * 1.4);
    const o = { steps: 5, from: 0, to: 1, litClamp: 0.9, fill: b.amb };
    ramps.push(litRamp(slice(b.rock, 3), key, o));
    if (b.cap) ramps.push(litRamp(slice(b.cap, 3), key, o));
    ramps.push(litRamp(slice(b.rock, 3), hero, { ...o, fill: b.amb }));
    ramps.push(litRamp(slice(BARK, 3), hero, { ...o, steps: 4 }));
    ramps.push(litRamp(b.near, hero, { ...o, steps: 6 }), litRamp(b.mid, hero, { ...o, steps: 4 }));
    if (b.waterKey) ramps.push(litRamp(slice(WATER, 3), key, o));   // stage 2: water under the key
    for (const x of b.extra || []) ramps.push(x);
    PALETTE_COUNTS[id] = paletteBudget({ ramps }).count;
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
  if (b.shafts) env = mergeEnv(env, { shafts: { mode: 'parallel', dir: b.shafts.dir, color: hexToLinear(b.shafts.color), intensity: b.shafts.intensity, ...stack.between('bg1', 'bg2') } });
  if (b.open) env = mergeEnv(env, { shafts: { mode: 'parallel', dir: [k.azimuth > 90 ? 0.35 : -0.35, 1], color: hexToLinear(k.color), intensity: 0.22, ...stack.between('bg1', 'bg2') } });
  if (b.env) env = mergeEnv(env, b.env);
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
 * The bake stages for one room. `room` = { grid, seed } (marks live on grid.marks), `out` collects what the runtime needs
 * (crystal lights, emissive spots).
 * @param {any} room @param {Biome} b @param {{ crystals: Array<{x:number,y:number,c:number}> }} out
 */
export function roomStages(room, b, out) {
  const seed = room.seed;
  const tones = (/** @type {number[]} */ arr) => arr;
  /** @type {any[]} */
  const stages = [];
  const R2 = RECIPES[b.trees];   // a stage-2/3 painting recipe: its own sky / far / mid / near / fore and terrain extras
  const LAVAS = lavaPools(room.grid);   // stage 3: the lava surfaces (world px), for the glow that pools round them

  // ---- sky / back wall ------------------------------------------------------------------------------------
  stages.push({ name: 'sky', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.sky;
    if (R2 && R2.sky) { R2.sky(L, b, seed, ctx, room); return; }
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
    if (R2) { R2.far(L, P, b, r, seed, ctx, room); lavaGlow(L, ctx, 'bg3', LAVAS, b, 0.4); L.brush({ emis: 0, mat: null }); return; }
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
    if (R2) { R2.mid(L, P, b, r, seed, ctx, room); lavaGlow(L, ctx, 'bg2', LAVAS, b, 0.65); L.brush({ emis: 0, mat: null }); return; }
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
    if (R2) { R2.near(L, P, b, r, seed, ctx, room); lavaGlow(L, ctx, 'bg1', LAVAS, b, 0.9); L.brush({ emis: 0, mat: null }); return; }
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
      return (k === TILE.SOLID || k === TILE.SLOPE_L || k === TILE.SLOPE_R) && !(G.mats && G.mats[ty * G.w + tx] >= 4);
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
      { ramp: RK, body, pattern: (R2 && R2.rockPattern) ? R2.rockPattern(seed) : patternSum(patternOf('cells', { cell: 12, cracks: 0.25, seed: seed + 1 }), patternOf('grain', { align: 'rows', seed: seed + 4 })), wear: 0.15, occ: 255, seed: seed + 1, ...(b.rockLight ? { light: b.rockLight } : {}) }, { z: Z.SURFACE });
    // the inside of a big mass falls away into shadow: two steps darker past ~14 px from air, flat (no pattern)
    // own chamfer distance to air (the surface field caps its reach)
    const D = new Uint16Array(w * h);
    for (let i = 0; i < w * h; i++) D[i] = keep[i] ? 999 : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x > 0) v = Math.min(v, D[i - 1] + 1); if (y > 0) v = Math.min(v, D[i - w] + 1); D[i] = v; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x < w - 1) v = Math.min(v, D[i + 1] + 1); if (y < h - 1) v = Math.min(v, D[i + w] + 1); D[i] = v; }
    // the room's outer frame counts as open toward the edges only where it is thin: keep the outer rock dark
    const deep = shapeFn(0, 0, w, h, (x, y) => { const i = y * w + x; return keep[i] && D[i] > 18 ? 1 : 0; });
    paintSurface(P, deep, formRelief({ surface: s, round: 4, seed: seed + 9 }), { ramp: RK, body: body - 2, pattern: (R2 && R2.rockPattern) ? R2.rockPattern(seed + 5) : patternOf('cells', { cell: 30, cracks: 0.1, seed: seed + 5 }), occ: 255 }, { z: Z.SURFACE, ztest: false });
    const mid2 = shapeFn(0, 0, w, h, (x, y) => { const i = y * w + x; return keep[i] && D[i] > 8 && D[i] <= 18 ? 1 : 0; });
    paintSurface(P, mid2, formRelief({ surface: s, round: 8, bumps: [[0.06, 5]], seed: seed + 9 }), { ramp: RK, body: body - 1, pattern: (R2 && R2.rockPattern) ? R2.rockPattern(seed + 3) : patternOf('cells', { cell: 16, cracks: 0.15, seed: seed + 1 }), occ: 255, ...(b.rockLight ? { light: b.rockLight } : {}) }, { z: Z.SURFACE, ztest: false });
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
        const col = b.snow > 0.5 ? SNOW[2] : b.strand ?? BARK[2];
        P.brush({ z: Z.SURFACE - 0.004, occ: 0, emis: 0, ztest: true });
        for (let k = 0; k < len; k++) { const xx = x + (k > len * 0.6 ? (r() < 0.5 ? 1 : 0) : 0); if (!P.has(xx, run.y + k + 1)) P.put(xx, run.y + k + 1, col); }
      }
    }
    // one-way branches: a bark bough along each run of '-', lit top, small twigs below
    for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
      if (G.kinds[ty * G.w + tx] !== TILE.ONEWAY || isLive(G, tx, ty) || (tx > 0 && G.kinds[ty * G.w + tx - 1] === TILE.ONEWAY && !isLive(G, tx - 1, ty))) continue;
      let n = 0; while (tx + n < G.w && G.kinds[ty * G.w + tx + n] === TILE.ONEWAY && !isLive(G, tx + n, ty)) n++;
      const x0 = tx * 8 - 2, x1 = (tx + n) * 8 + 2, y = ty * 8;
      const sh = shapeFn(x0, y, x1 - x0, 6, (x, yy) => {
        const sag = Math.round(Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * 1);
        const th = 4 + ((x * 7 + ty) % 5 === 0 ? 1 : 0);
        return yy - y - sag >= 0 && yy - y - sag < th ? 1 : 0;
      });
      if (b.ledge) { // stone biomes: a dressed slab, no twigs
        paintSurface(P, sh, formRound({ of: 'cylinderX', box: [x0, y, x1 - x0, 6] }), { ramp: b.ledge, body: b.ledgeBody ?? 4, pattern: b.ledgeGrain ? patternOf('streaks', { cell: 2, along: 'u', seed: seed + tx }) : patternOf('courses', { cell: [11, 6], seed: seed + tx }), occ: 255, ...(b.rockLight ? { light: b.rockLight } : {}) }, { z: Z.SURFACE - 0.008 });
        if (b.cap) { P.brush({ z: Z.SURFACE - 0.012, occ: 255, emis: 0 }); for (let x = x0 + 1; x < x1 - 1; x++) if (((x * 13 + ty * 7) % 11) > 4) P.put(x, y, b.cap[3]); }
        continue;
      }
      paintSurface(P, sh, formRound({ of: 'cylinderX', box: [x0, y, x1 - x0, 6] }), { ramp: BARK, body: 3, pattern: patternOf('streaks', { cell: 2, along: 'u', seed: seed + tx }), occ: 255 }, { z: Z.SURFACE - 0.008 });
      if (b.cap) { P.brush({ z: Z.SURFACE - 0.012, occ: 255, emis: 0 }); for (let x = x0 + 1; x < x1 - 1; x++) if (((x * 13 + ty * 7) % 11) > 2) P.put(x, y, b.cap[b.cap === SNOW ? 4 : 3]); }
      P.brush({ z: Z.SURFACE - 0.004, occ: 0 });
      for (let x = x0 + 4; x < x1 - 4; x += 6 + ((x * 5) % 7)) { P.put(x, y + 6, BARK[2]); P.put(x + 1, y + 7, BARK[2]); P.put(x + 1, y + 8, MOSS[2]); }
    }
    // thorns: clusters of curved spikes on each hazard tile
    for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
      if (G.kinds[ty * G.w + tx] !== TILE.HAZARD || isLive(G, tx, ty)) continue;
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
      const rc = rngOf(seed + 51), CRYSTAL = b.glowRamp || CRYSTAL0;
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
        out.crystals.push({ x: cx, y: cy + run.dir * 4, c: b.glowColor ?? 0x6ac8ff });
      }
    }
    // mushrooms / glow buds on some tops in biomes without a painting recipe (spores set): tiny emissive points that become small lights
    if (b.spores && !R2) {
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
    if (R2 && R2.terrain) R2.terrain(P, s, G, b, out, seed, keep, D);
    if (LAVAS.length && b.lava) lavaRock(P, keep, w, h, LAVAS, b.lava, G);
    if (b.deepWater) bakeWater(P, G, b, seed);
    P.brush({ emis: 0, occ: 255, ztest: true, mat: null });
    bakeOcclusion(P, { reach: 3 });
  } });

  // ---- foreground: silhouette grass along floors near the bottom, hanging tendrils at the top (unlit ink) ------
  stages.push({ name: 'fore', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.fore; if (!L) return;
    if (R2 && R2.fore) { L.brush({ z: 0.14, occ: 0, emis: 0 }); R2.fore(L, b, rngOf(seed + 71), ctx, room); return; }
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

/** the fore layer's unlit ink of a biome: near[0..1] */
export const FORE_INK = (/** @type {Biome} */ b) => b.near.slice(0, 2);

// ---- painting recipes (stage 2: fungus ruins cliffs ribs · stage 3: basalt gears isles void) ----------------------
// Each recipe paints the five backdrop/fore planes itself and adds terrain extras on top of the shared rock/cap/ledge
// pass. Plates take tone indices (1..n → the biome's far / mid / near list); emitters go on their own plate so they
// get their own brush (emis, material). Only play-plane emitters become real lights (out.crystals).
/** the upper half of an ellipse (a cap, a dome) @param {Plate} P */
function dome(P, cx, cy, rx, ry, v) {
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy); y++) { const f = (cy - y) / ry, hw = rx * Math.sqrt(Math.max(0, 1 - f * f)); P.hspan(Math.round(cx - hw), Math.round(cx + hw), y, v); }
}
/** an arc of a limb from angle a0 to a1 round (cx, cy) @param {Plate} P */
function arc(P, cx, cy, rx, ry, a0, a1, rad, v) {
  const pts = /** @type {Array<[number, number]>} */ ([]);
  for (let k = 0; k <= 16; k++) { const a = a0 + (a1 - a0) * (k / 16); pts.push([cx + Math.cos(a) * rx, cy - Math.sin(a) * ry]); }
  P.limb(pts, rad, v);
}
/** a small cluster of 2-5 touching px in one tone (a mote group, a lichen patch): never a lone speck @param {any} L */
function cluster(L, x, y, n, col, rnd) {
  let px = Math.round(x), py = Math.round(y);
  for (let k = 0; k < n; k++) { L.put(px, py, col); if (rnd() < 0.5) px += rnd() < 0.5 ? -1 : 1; else py += rnd() < 0.5 ? -1 : 1; }
}
/** a mushroom on a Plate: curved stalk (tone st), cap dome (tone cp) with its lit crown (tone lt); returns the gill row */
function shroom(P, x, base, h, cr, lean, st, cp, lt, sw) {
  const tx = x + lean, ty = base - h, ry = Math.max(2, cr * 0.42);
  P.limb([[x, base + 3], [x + lean * 0.35, base - h * 0.5], [tx, ty]], (t) => sw * (1.25 - t * 0.45), st);
  if (lt) dome(P, tx - 1, ty - 1, cr, ry, lt);
  dome(P, tx, ty, cr, ry, cp);
  return { x0: Math.round(tx - cr * 0.85), x1: Math.round(tx + cr * 0.85), y: Math.round(ty) + 1, tx, ty, cr, ry };
}


// ---- stage-3 helpers: live tiles, lava glow, baked water bodies ---------------------------------------------------
/** a tile LIFE / CORE draw at runtime (rope bridge 4, lava 5 / 6, shade-veil 7): never baked as rock / boughs / thorns */
function isLive(/** @type {any} */ G, /** @type {number} */ tx, /** @type {number} */ ty) { return !!G.mats && G.mats[ty * G.w + tx] >= 4; }
/** a floor run whose tile row above is open air (not under lava / a hazard / a live tile) at px x */
function openAbove(/** @type {any} */ G, /** @type {number} */ x, /** @type {number} */ y) {
  const tx = x >> 3, ty = (y - 1) >> 3;
  if (tx < 0 || ty < 0 || tx >= G.w || ty >= G.h) return true;
  const k = G.kinds[ty * G.w + tx]; return k === TILE.EMPTY || k === TILE.LADDER;
}
/** lava tile? (hazard of material 5 / 6) */
function isLava(/** @type {any} */ G, /** @type {number} */ tx, /** @type {number} */ ty) {
  if (tx < 0 || ty < 0 || tx >= G.w || ty >= G.h || !G.mats) return false;
  const i = ty * G.w + tx; return G.kinds[i] === TILE.HAZARD && (G.mats[i] === 5 || G.mats[i] === 6);
}
/** the lava surfaces of a grid: runs of lava tiles with no lava above, in world px { x0, x1, y } */
function lavaPools(/** @type {any} */ G) {
  const out = [];
  if (!G || !G.mats) return out;
  for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
    if (!isLava(G, tx, ty) || isLava(G, tx, ty - 1) || (isLava(G, tx - 1, ty) && !isLava(G, tx - 1, ty - 1))) continue;
    let n = 0; while (isLava(G, tx + n, ty) && !isLava(G, tx + n, ty - 1)) n++;
    out.push({ x0: tx * 8, x1: (tx + n) * 8, y: ty * 8 });
  }
  return out;
}
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (/** @type {number} */ x, /** @type {number} */ y) => (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
/**
 * Lava light pooled on a back plane: the painted px round each lava surface (in that layer's own px) step toward the
 * biome's glow tones, hottest at the lava line, keeping the plane's own light/shade order (lit px stay a step up).
 * k = strength of the plane (nearer = stronger). No-op without lava or without b.lava.
 */
function lavaGlow(/** @type {any} */ L, /** @type {any} */ ctx, /** @type {string} */ name, /** @type {any[]} */ pools, /** @type {Biome} */ b, /** @type {number} */ k) {
  if (!pools.length || !b.lava || !L || !ctx || !ctx.toLayerX) return;
  const T = b.lava, n = T.length;
  for (const q of pools) {
    const cx = ctx.toLayerX(name, (q.x0 + q.x1) / 2), cy = ctx.toLayerY(name, q.y + 2);
    const rx = (q.x1 - q.x0) / 2 + 36 + 40 * k, up = 40 + 70 * k, dn = 10 + 8 * k;
    for (let y = Math.max(0, Math.floor(cy - up)); y < Math.min(L.h, Math.ceil(cy + dn)); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(L.w, Math.ceil(cx + rx)); x++) {
      if (!L.has(x, y)) continue;
      const dy = (y - cy) / (y < cy ? up : dn), dx = (x - cx) / rx, d = Math.sqrt(dx * dx + dy * dy);
      if (d >= 1) continue;
      const c = L.colorAt(x, y), lum = (((c >> 16) & 255) * 2 + ((c >> 8) & 255) * 3 + (c & 255)) / 1530;
      const f = Math.pow(1 - d, 1.6), t = f * k;
      const idx = Math.floor(t * (n - 0.5) + lum * 2.2 * Math.min(1, f * 2.5) + bayer(x, y) - 0.95);
      if (idx < 0) continue;
      const j = Math.min(n - 1, idx);
      L.tint(x, y, T[j]); L.setEmis(x, y, 8 + j * 14);
    }
  }
}
/** the play plane's rock round lava: lit from the lava (warm tones, faintly emissive), strongest at the edge */
function lavaRock(/** @type {any} */ P, /** @type {Uint8Array} */ keep, /** @type {number} */ w, /** @type {number} */ h, /** @type {any[]} */ pools, /** @type {number[]} */ T, /** @type {any} */ G) {
  const R = 11, n = T.length;
  const best = new Float32Array(w * h).fill(99);
  for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
    if (!isLava(G, tx, ty)) continue;
    const x0 = tx * 8, y0 = ty * 8 + (isLava(G, tx, ty - 1) ? 0 : 2);
    for (let y = Math.max(0, y0 - R); y < Math.min(h, ty * 8 + 8 + R); y++) for (let x = Math.max(0, x0 - R); x < Math.min(w, x0 + 8 + R); x++) {
      if (!keep[y * w + x]) continue;
      const dx = x < x0 ? x0 - x : x > x0 + 7 ? x - x0 - 7 : 0, dy = y < y0 ? y0 - y : y > ty * 8 + 7 ? y - ty * 8 - 7 : 0;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < best[y * w + x]) best[y * w + x] = d;
    }
  }
  void pools;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = best[y * w + x]; if (d >= R) continue;
    const t = 1 - d / R, idx = Math.floor(t * t * (n + 0.5) + bayer(x, y) - 0.6);
    if (idx < 0) continue;
    const j = Math.min(n - 1, idx);
    P.tint(x, y, T[j]); P.setEmis(x, y, 14 + j * 22);
  }
}
/**
 * Large water that reads as water (stage-2 biomes with deepWater): every pool's body is baked into the play plane just
 * behind the actors — slow depth strata (a step lighter under the surface, falling to near black at depth), swell
 * streaks near the surface, a broken crest row — on a glossy, reflective material (lamps show as gloss / streaks, the
 * runtime mirror lands on it with onMat). The runtime surface line and tint are drawn over it by main.js.
 */
function bakeWater(/** @type {any} */ P, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {number} */ seed) {
  const wet = (/** @type {number} */ tx, /** @type {number} */ ty) => { if (tx < 0 || ty < 0 || tx >= G.w || ty >= G.h) return false; const k = G.kinds[ty * G.w + tx]; return k === TILE.WATER || k === TILE.WATER_SURFACE; };
  const seen = new Uint8Array(G.w * G.h), WT = b.waterTones || [WATER[0], WATER[1], WATER[2], WATER[3], WATER[4]];
  const body = WT.slice(0, 4), streak = [WT[3], WT[4]];
  for (let ty0 = 0; ty0 < G.h; ty0++) for (let tx0 = 0; tx0 < G.w; tx0++) {
    if (seen[ty0 * G.w + tx0] || !wet(tx0, ty0)) continue;
    // one connected body of water: its tile box
    let a = tx0, bx = tx0, t = ty0, bt = ty0; const st = [[tx0, ty0]]; seen[ty0 * G.w + tx0] = 1;
    while (st.length) {
      const [x, y] = /** @type {number[]} */ (st.pop());
      if (x < a) a = x; if (x > bx) bx = x; if (y < t) t = y; if (y > bt) bt = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (wet(X, Y) && !seen[Y * G.w + X]) { seen[Y * G.w + X] = 1; st.push([X, Y]); } }
    }
    const x = a * 8, y = t * 8 + 1, w = (bx - a + 1) * 8, h = (bt - t + 1) * 8 - 1;
    const mask = (/** @type {number} */ X, /** @type {number} */ Y) => { const tx = X >> 3, ty = Y >> 3; return wet(tx, ty) && (G.kinds[ty * G.w + tx] !== TILE.WATER_SURFACE || (Y & 7) >= 1); };
    P.brush({ z: Z.SURFACE + 0.03, occ: 0, emis: 0, ztest: true, nx: 0, ny: 0, mat: b.waterMat || { reflect: 0.7, receive: 0.35, gloss: 0.6 } });
    softField(P, x, y, w, h, body, { from: 2.6, to: 0, amp: 0.9, cell: [150, 16], seam: 2, curve: 0.55, warp: 3, seed: seed + a * 7 + t, mask });
    // the lit murk: the upper strata scatter a little light of their own (deep water stays black), so depth reads
    const EM = b.waterEmis || [0, 3, 9, 16], ix = new Map(body.map((c, i) => [c & 0xffffff, i]));
    for (let Y = y; Y < y + h; Y++) for (let X = x; X < x + w; X++) { if (!mask(X, Y)) continue; const i = ix.get(P.colorAt(X, Y)); if (i !== undefined && EM[i]) P.setEmis(X, Y, EM[i]); }
    P.brush({ emis: 12 });
    streakField(P, x, y + 2, w, Math.min(h - 2, 30), streak, { gap: [2, 6], len: [4, 18], density: 0.2, persp: 1.3, runs: 0.5, seed: seed + 3 + a, mask });
    P.brush({ emis: 22 });
    for (let X = x; X < x + w; X++) if (mask(X, y) && G.kinds[(y >> 3) * G.w + (X >> 3)] === TILE.WATER_SURFACE && ((X * 7 + (X >> 3) * 3) % 9) > 1) P.put(X, y, WT[4]);
  }
}

/** @type {Record<string, any>} */
const RECIPES = {
  // ---- Lanternmire: fungus forest in a flooded cavern ------------------------------------------------------------
  fungus: {
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const G = new Plate(L.w, L.h);
      ridgeline(P, { base: 0.76, amp: 0.1, tone: 1, seed: seed + 3, freq: 0.01, lit: 2, lightX: -1 });
      for (let x = 0; x < L.w; x += 7 + r() * 18) P.spike(x, 0, L.h * (0.06 + r() * 0.2), 3 + r() * 7, r() < 0.6 ? 1 : 2, (r() - 0.5) * 6);
      for (let x = r() * 40; x < L.w; x += 34 + r() * 70) {
        const g = shroom(P, x, L.h * (0.74 + r() * 0.1), L.h * (0.14 + r() * 0.3), 8 + r() * 20, (r() - 0.5) * 18, 1, 2, 0, 1.6 + r());
        G.hspan(g.x0, g.x1, g.y, 1);
      }
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
      L.brush({ emis: 40 }); G.flush(L, [b.glowRamp[2]], { despeckle: false });
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const G = new Plate(L.w, L.h), S = new Plate(L.w, L.h);
      ridgeline(P, { base: 0.86, amp: 0.1, tone: 1, seed: seed + 5, freq: 0.014, lit: 2, lightX: -1 });
      for (let x = r() * 10; x < L.w; x += 10 + r() * 30) { // root curtains from the roof
        const len = L.h * (0.08 + r() * 0.34), sw = (r() - 0.5) * 12, ph = r() * 6, pts = /** @type {Array<[number, number]>} */ ([]);
        for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push([x + sw * t + Math.sin(t * 4 + ph) * 2, -2 + t * len]); }
        P.strip(pts, r() < 0.35 ? 2 : 1, r() < 0.7 ? 1 : 2);
      }
      for (let x = 20 + r() * 50; x < L.w; x += 60 + r() * 90) {
        const g = shroom(P, x, L.h * (0.86 + r() * 0.08), L.h * (0.2 + r() * 0.35), 14 + r() * 22, (r() - 0.5) * 24, 1, 1, 2, 2.4 + r() * 1.5);
        G.hspan(g.x0, g.x1, g.y, 1); G.hspan(g.x0 + 2, g.x1 - 2, g.y + 1, 1);
        for (let k = 0; k < 2 + r() * 3; k++) S.disc(g.tx + (r() - 0.5) * g.cr * 1.2, g.ty - g.ry * (0.2 + r() * 0.5), 1 + r() * 1.5, 1);
        if (r() < 0.6) { const c = shroom(P, x + (r() < 0.5 ? -1 : 1) * (g.cr + 4), L.h * 0.9, L.h * (0.06 + r() * 0.1), 5 + r() * 6, (r() - 0.5) * 8, 1, 1, 2, 1.2); G.hspan(c.x0, c.x1, c.y, 1); }
      }
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      L.brush({ emis: 35, mat: { transl: 0.5 } }); S.flush(L, [b.glowRamp[1]]);
      L.brush({ emis: 75, mat: null }); G.flush(L, [b.glowRamp[3]], { despeckle: false });
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const C = new Plate(L.w, L.h), G = new Plate(L.w, L.h), FR = b.glowRamp;
      for (let x = r() * 30; x < L.w; x += 26 + r() * 60) { // hanging roots: thick, tapering, a lit side
        const len = L.h * (0.1 + r() * 0.3), w = 3 + r() * 4, dx = (r() - 0.5) * 20;
        P.limb([[x, -4], [x + dx * 0.4, len * 0.5], [x + dx, len]], (t) => w * (1 - t * 0.85) * 0.5, 1);
        P.strip([[x - w * 0.3, -4], [x + dx * 0.4 - w * 0.2, len * 0.5]], 1, 2);
      }
      for (let x = 40 + r() * 80; x < L.w; x += 150 + r() * 170) { // the giant lantern caps
        const base = L.h + 4, h = L.h * (0.35 + r() * 0.3), cr = 26 + r() * 26, lean = (r() - 0.5) * 40, sw = 4 + r() * 3;
        const tx = x + lean, ty = base - h, ry = cr * 0.45;
        P.limb([[x, base], [x + lean * 0.3, base - h * 0.55], [tx, ty]], (t) => sw * (1.3 - t * 0.5), 1);
        P.strip([[x - sw, base], [x + lean * 0.3 - sw, base - h * 0.55], [tx - sw * 0.8, ty + 2]], 2, 3);   // the stalk's lit side
        dome(C, tx, ty, cr, ry, 2); dome(C, tx - 2, ty - 2, cr - 4, ry - 3, 3);
        for (let yy = Math.round(ty - 2); yy <= Math.round(ty); yy++) C.hspan(Math.round(tx - cr + 3), Math.round(tx + cr - 3), yy, 1);   // the underside in shade
        for (let k = 0; k < 4 + r() * 5; k++) C.disc(tx + (r() - 0.5) * cr * 1.4, ty - ry * (0.25 + r() * 0.5), 1.5 + r() * 2.5, 4);   // spots
        G.hspan(Math.round(tx - cr + 4), Math.round(tx + cr - 4), Math.round(ty) + 1, 1);
        for (let gx = tx - cr + 7; gx < tx + cr - 7; gx += 5 + r() * 9) { const dl = 2 + Math.round(r() * 5); for (let k = 0; k < dl; k++) G.put(gx, Math.round(ty) + 2 + k, 1); }   // dripping glow
      }
      ridgeline(P, { base: 0.95, amp: 0.05, tone: 1, seed: seed + 9, freq: 0.02, lit: 2, lightX: -1 });
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
      L.brush({ emis: 22, mat: { transl: 0.55 } }); C.flush(L, [FR[0], FR[1], FR[2], FR[3]]);
      L.brush({ emis: 100, mat: null }); G.flush(L, [FR[4]], { despeckle: false });
    },
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed) {
      const FR = b.glowRamp, ST = b.stalk, rm = rngOf(seed + 61);
      // glowing fungus clusters on the floors: each cluster a real light, caps lit through
      for (const run of s.tops || []) {
        if (run.len < 14 || rm() > 0.5) continue;
        const n = 1 + Math.floor(rm() * 3), x0 = run.x + 4 + Math.floor(rm() * (run.len - 8));
        let big = 0;
        for (let k = 0; k < n; k++) {
          const x = x0 + Math.round((k - (n - 1) / 2) * (5 + rm() * 4)), hh = 3 + Math.floor(rm() * (k === 0 ? 9 : 5)), rx = 2 + Math.floor(rm() * (k === 0 ? 5 : 3)), ry = Math.max(1, Math.round(rx * 0.5));
          big = Math.max(big, rx);
          const lean = rm() < 0.5 ? 0 : (rm() < 0.5 ? -1 : 1), y = run.y;
          P.brush({ z: Z.PROP - 0.015 + k * 0.002, occ: 0, emis: 0, mat: null });
          P.rect(x, y - hh, rx > 3 ? 2 : 1, hh, ST[3]); if (rx > 3) P.rect(x + 1, y - hh, 1, hh, ST[2]);
          const cy = y - hh + lean;
          P.brush({ emis: 55, mat: { transl: 0.5 } });
          for (let j = 0; j <= ry; j++) { const hw = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.5)) ** 2)); P.rect(x - hw, cy - j, hw * 2 + 1 + (rx > 3 ? 1 : 0), 1, j === ry ? FR[3] : FR[2]); }
          P.brush({ emis: 110, mat: null }); P.rect(x - rx + 1, cy + 1, rx * 2 - 1 + (rx > 3 ? 1 : 0), 1, FR[4]);
        }
        out.crystals.push({ x: x0, y: run.y - 8, c: b.glowColor ?? 0x50f0c0, small: big < 4 ? 1 : undefined });
      }
      // hanging roots under the overhangs, some with a glowing pod at the tip
      const rr = rngOf(seed + 81);
      for (const run of s.undersides || []) {
        for (let x = run.x + 2; x < run.x + run.len - 2; x += 5 + Math.floor(rr() * 10)) {
          if (rr() < 0.5) continue;
          const len = 6 + Math.floor(rr() * 16); let xx = x;
          P.brush({ z: Z.SURFACE - 0.004, occ: 0, emis: 0, ztest: true });
          for (let k = 1; k <= len; k++) { if (k % 5 === 0) xx += rr() < 0.5 ? -1 : 1; if (!P.has(xx, run.y + k)) P.put(xx, run.y + k, k < 3 ? ST[1] : b.strand ?? ST[1]); }
          if (rr() < 0.25) { P.brush({ emis: 100 }); P.rect(xx - 1, run.y + len + 1, 2, 2, FR[3]); P.brush({ emis: 0 }); }
        }
      }
      // reeds in the shallows: stems rise out of the water surface, a seed head on the tall ones
      for (let ty = 0; ty < G.h; ty++) for (let tx = 0; tx < G.w; tx++) {
        if (G.kinds[ty * G.w + tx] !== TILE.WATER_SURFACE) continue;
        const rq = rngOf(seed * 17 + tx * 131 + ty * 7);
        if (rq() > 0.4) continue;
        const n = 2 + Math.floor(rq() * 4);
        for (let k = 0; k < n; k++) {
          const x = tx * 8 + Math.floor(rq() * 8), hh = 6 + Math.floor(rq() * 12), bend = rq() < 0.5 ? 1 : -1, y0 = ty * 8 + 4;
          P.brush({ z: Z.PROP - 0.02 + k * 0.001, occ: 0, emis: 0, ztest: true });
          for (let j = 0; j < hh; j++) P.put(x + (j > hh * 0.7 ? bend : 0), y0 - j, j < hh * 0.4 ? ST[1] : b.cap ? b.cap[2] : ST[2]);
          if (hh > 11) P.rect(x + bend, y0 - hh - 2, 1, 3, BARK[3]);
        }
      }
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = r() * 40; x < L.w; x += 50 + r() * 130) { // reed beds along the bottom
        const bw = 20 + r() * 50;
        for (let k = 0; k < bw; k += 2 + r() * 2) { const hh = 10 + r() * 30, xx = x + k, lean = (r() - 0.5) * 6; L.line(xx, L.h, xx + lean, L.h - hh, k % 4 < 2 ? ink : ink2, 1); if (hh > 28) L.rect(Math.round(xx + lean), Math.round(L.h - hh - 4), 2, 5, ink); }
      }
      for (let x = 160 + r() * 200; x < L.w - 40; x += 360 + r() * 420) { // a near fungus silhouette, unlit
        const P = new Plate(L.w, L.h);
        shroom(P, x, L.h + 2, 40 + r() * 50, 16 + r() * 16, (r() - 0.5) * 20, 1, 1, 2, 3);
        P.flush(L, [ink, ink2]);
      }
      for (let x = r() * 80; x < L.w; x += 60 + r() * 140) { // root tangles along the roof
        const n = 2 + Math.floor(r() * 4);
        for (let k = 0; k < n; k++) { const xx = x + k * 5 + r() * 4, len = 12 + r() * 46, dx = (r() - 0.5) * 12; L.line(xx, -2, xx + dx * 0.5, len * 0.5, ink, 2); L.line(xx + dx * 0.5, len * 0.5, xx + dx, len, k % 2 ? ink : ink2, 1); }
      }
    },
  },

  // ---- the Drowned Temple: colonnades and arches in deep blue water ---------------------------------------------
  ruins: {
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      ridgeline(P, { base: 0.82, amp: 0.03, tone: 1, seed: seed + 3, freq: 0.01 });
      for (let x = 0; x < L.w; x += 10 + r() * 30) P.spike(x, 0, L.h * (0.04 + r() * 0.12), 6 + r() * 12, 1);
      const floor = Math.round(L.h * 0.8), top = Math.round(L.h * (0.32 + r() * 0.06));
      let prev = -1;
      for (let x = r() * 20; x < L.w; x += 24 + r() * 14) {
        if (r() < 0.12) { prev = -1; continue; }   // a fallen column
        const w = 5 + Math.round(r() * 2), broken = r() < 0.25, ph = broken ? Math.round((floor - top) * (0.3 + r() * 0.5)) : floor - top;
        P.rect(Math.round(x), floor - ph, w, ph + 2, 1); P.rect(Math.round(x), floor - ph, 1, ph, 2);
        if (!broken) { P.rect(Math.round(x) - 2, top - 3, w + 4, 3, 1); P.rect(Math.round(x) - 2, top - 3, w + 4, 1, 2); }
        if (!broken && prev >= 0 && r() < 0.75) { const cx = (prev + x + w) / 2, rx = (x + w * 0.5 - prev) / 2; arc(P, cx, top - 2, rx, rx * 0.8, 0, Math.PI, () => 2, 1); }
        prev = broken ? -1 : x + w * 0.5;
      }
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const RU = new Plate(L.w, L.h);
      ridgeline(P, { base: 0.9, amp: 0.05, tone: 1, seed: seed + 5, freq: 0.016, lit: 2, lightX: -1 });
      const floor = Math.round(L.h * 0.88);
      let prev = /** @type {any} */ (null);
      for (let x = 10 + r() * 40; x < L.w; x += 60 + r() * 60) {
        const w = 12 + Math.round(r() * 8), broken = r() < 0.3, top = Math.round(L.h * (0.16 + r() * 0.1));
        const ph = broken ? Math.round((floor - top) * (0.35 + r() * 0.4)) : floor - top, y0 = floor - ph, X = Math.round(x);
        P.rect(X, y0, w, ph + 4, 1);
        for (let fx = X + 2; fx < X + w - 1; fx += 3) P.rect(fx, y0 + 4, 1, ph - 8, fx < X + w / 2 ? 2 : 1);   // flutes, lit on the key side
        P.rect(X - 2, floor - 4, w + 4, 6, 1); P.rect(X - 2, floor - 4, w + 4, 1, 2);   // the base
        if (broken) { for (let k = 0; k < w; k += 2) P.rect(X + k, y0 - Math.round(r() * 5), 2, 6, 1); }   // a snapped top
        else { P.rect(X - 4, y0 - 6, w + 8, 6, 1); P.rect(X - 3, y0 - 7, w + 6, 1, 2); P.rect(X - 1, y0, w + 2, 2, 2); }   // the capital
        if (!broken && prev && r() < 0.7) { const cx = (prev.x + X + w / 2) / 2, rx = (X + w / 2 - prev.x) / 2; arc(P, cx, Math.min(prev.top, y0) - 2, rx, Math.min(rx * 0.7, 40), 0, Math.PI, (t) => 4 + Math.abs(t - 0.5) * 3, 1); arc(P, cx, Math.min(prev.top, y0) - 6, rx - 2, Math.min(rx * 0.7, 40) - 2, Math.PI * 0.55, Math.PI * 0.95, () => 0.8, 2); }
        prev = broken ? null : { x: X + w / 2, top: y0 };
        if (r() < 0.5) { // runes: a glyph of a few strokes, each one its own
          const gx = X + 3 + Math.round(r() * (w - 8)), gy = y0 + 14 + Math.round(r() * (ph * 0.4));
          for (let k = 0; k < 3; k++) { const vx = r() < 0.5; RU.rect(gx + (vx ? k * 2 : 0), gy + (vx ? 0 : k * 2), vx ? 1 : 3, vx ? 3 : 1, 1); }
        }
        if (r() < 0.4) P.ellipse(X + w + 8 + r() * 10, floor + 1, 6 + r() * 4, 3, 1);   // a fallen drum
      }
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      L.brush({ emis: 55 }); RU.flush(L, [b.glowRamp[2]], { despeckle: false });
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      for (let x = 30 + r() * 100; x < L.w; x += 200 + r() * 180) {
        const w = 28 + Math.round(r() * 16), X = Math.round(x), cap = Math.round(L.h * (0.04 + r() * 0.1));
        P.rect(X, cap, w, L.h, 1);
        for (let fx = X + 3; fx < X + w - 2; fx += 4) P.rect(fx, cap + 8, 2, L.h, fx < X + w * 0.4 ? 3 : 2);
        P.rect(X - 5, cap - 4, w + 10, 8, 1); P.rect(X - 4, cap - 5, w + 8, 1, 3); P.rect(X - 2, cap + 4, w + 4, 3, 2);
        for (let k = 0; k < 3 + r() * 4; k++) { const hx = X - 3 + r() * (w + 6), len = 6 + r() * 26; P.strip([[hx, cap + 4], [hx + (r() - 0.5) * 4, cap + 4 + len]], 1, 2); }   // weed hanging from the capital
        if (r() < 0.6) arc(P, X + w + 50, cap - 6, 50, 34, Math.PI * 0.5, Math.PI, (t) => 5 + t * 2, 1);   // the stub of an arch
      }
      ridgeline(P, { base: 0.96, amp: 0.03, tone: 1, seed: seed + 9, freq: 0.02, lit: 2, lightX: -1 });
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('courses', { cell: [18, 8], jitter: 0.3, tall: 0.15, seed }), patternOf('grain', { align: 'rows', seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed) {
      // wet sheen along the walkable tops: a 1 px lighter lip under the key (gloss does the rest)
      const rr = rngOf(seed + 91);
      for (const run of s.tops || []) {
        P.brush({ z: Z.SURFACE - 0.002, occ: 255, emis: 0, ztest: true, mat: b.rockLight });
        for (let x = run.x; x < run.x + run.len; x++) if (rr() < 0.8 && P.has(x, run.y + 1)) P.put(x, run.y + 1, b.rock[5]);
      }
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = 120 + r() * 200; x < L.w - 30; x += 320 + r() * 380) { // a broken column stump rising from the bottom
        const w = 20 + r() * 14, hh = 40 + r() * 60;
        L.rect(Math.round(x), Math.round(L.h - hh), Math.round(w), Math.round(hh) + 2, ink);
        for (let k = 0; k < w; k += 3) L.rect(Math.round(x + k), Math.round(L.h - hh - r() * 6), 3, 8, ink);
        for (let fx = 3; fx < w - 2; fx += 4) L.rect(Math.round(x + fx), Math.round(L.h - hh + 6), 1, Math.round(hh), ink2);
      }
      for (let x = r() * 60; x < L.w; x += 50 + r() * 130) { // weed streamers hanging from above, swaying in the water
        const n = 2 + Math.floor(r() * 4);
        for (let k = 0; k < n; k++) { const xx = x + k * 4 + r() * 3, len = 16 + r() * 40; let px = xx, py = -2; for (let t = 4; t <= len; t += 4) { const nx = xx + Math.sin(t * 0.25 + k) * 3, ny = t; L.line(px, py, nx, ny, k % 2 ? ink : ink2, 2); px = nx; py = ny; } }
      }
    },
  },

  // ---- the Gale Spire: moon, storm clouds, sea far below, sheer spires ---------------------------------------------
  cliffs: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      const S = b.sky, MO = b.moon, mx = Math.round(L.w * b.glow[0]), my = Math.round(L.h * b.glow[1]);
      skyGradient(L, 0, 0, L.w, L.h, S, { seam: 3, warp: 8, seed, glow: { x: mx, y: my, r: L.h * 0.45, ry: L.h * 0.3, steps: 3 } });
      const r = rngOf(seed + 13), sea = Math.round(L.h * 0.7);
      // the moon: a lit disc with its seas in clusters, a bright crown toward the upper left
      L.brush({ z: 1, emis: 120 });
      const R = 19;
      L.disc(mx, my, R, MO[2]);
      L.brush({ emis: 140 }); L.disc(mx - 2, my - 2, R - 3, MO[3]);
      L.brush({ emis: 90 });
      for (let k = 0; k < 6; k++) { const a = r() * Math.PI * 2, d = r() * R * 0.6; L.disc(mx + Math.cos(a) * d + 2, my + Math.sin(a) * d + 1, 2 + r() * 3, MO[1]); }
      L.brush({ emis: 0 });
      // storm cloud bands: long lenses, dark bellies, the moon catching their tops; one crosses the moon's lower half
      const bands = [my + R * 0.55, L.h * 0.08, L.h * 0.3, L.h * 0.46, L.h * 0.6];
      for (let i = 0; i < bands.length; i++) {
        const y = bands[i];
        for (let x = (i === 0 ? mx - 70 : -40 + r() * 80); x < (i === 0 ? mx + 80 : L.w + 40); x += (i === 0 ? 60 : 90 + r() * 140)) {
          // one cloud: a flat dark belly, a heap of lobes of different sizes on it, the moon side of each lobe lit
          const len = 50 + r() * 110, cy = y + (r() - 0.5) * 12, near = Math.max(0, 1 - Math.abs(x + len / 2 - mx) / (L.w * 0.5));
          const lobes = [];
          for (let lx = 0; lx < len; lx += 8 + r() * 16) { const f = Math.sin((lx / len) * Math.PI); lobes.push([x + lx, cy - f * (2 + r() * 5), 6 + f * (8 + r() * 10), 2 + f * (2 + r() * 4)]); }
          L.ellipse(x + len / 2, cy + 2, len / 2 + 6, 3, S[2]);
          for (const [lx, ly, rx, ry] of lobes) L.ellipse(lx, ly, rx, ry, S[3 + Math.round(near * 2)]);
          for (const [lx, ly, rx, ry] of lobes) if (ry > 2.5) L.ellipse(lx + (lx < mx ? 1 : -1) * rx * 0.2, ly - ry * 0.45, rx * 0.55, Math.max(1, ry * 0.4), S[5 + Math.round(near * 4)]);
          L.ellipse(x + len / 2, cy + 3, len / 2, 1.5, S[1]);
        }
      }
      // the sea far below: a dark band, wave rows, the moon's broken path on it
      const WR = WATER;
      L.rect(0, sea, L.w, L.h - sea, WR[1]); L.rect(0, sea, L.w, 1, S[7]);
      for (let y = sea + 3; y < L.h; y += 3 + Math.round((y - sea) / 10)) for (let x = r() * 30; x < L.w; x += 14 + r() * 40) L.rect(Math.round(x), y, Math.round(4 + r() * 14), 1, WR[2]);
      L.brush({ emis: 100 });
      for (let y = sea + 2; y < L.h; y += 2) { const spread = 3 + (y - sea) * 0.6; for (let k = 0; k < 2; k++) { if (r() < 0.35) continue; const x = mx + (r() - 0.5) * spread * 2; L.rect(Math.round(x), y, Math.round(2 + r() * 4), 1, (y - sea) < 10 ? MO[3] : WR[5]); } }
      L.brush({ emis: 0 });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = r() * 30; x < L.w; x += 30 + r() * 70) { // sea stacks: sheer, flat-topped, lit on the moon side
        const w = 10 + r() * 26, h = L.h * (0.12 + r() * 0.32), base = L.h + 2, top = base - h, X = Math.round(x);
        P.poly([X, base, X + w * 0.15, top + 6, X + w * 0.35, top, X + w * 0.7, top + 2, X + w * 0.85, top + 8, X + w, base], 1);
        P.strip([[X + w * 0.7, top + 3], [X + w * 0.86, top + 9], [X + w - 1, base]], 1, 2);
      }
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = r() * 40; x < L.w; x += 60 + r() * 110) { // tall cliff spires with ledges, a bent grass cap
        const w = 18 + r() * 30, h = L.h * (0.35 + r() * 0.55), base = L.h + 2, X = Math.round(x);
        let y = base, hw = w / 2, cx = X + hw;
        while (y > base - h) { const seg = 12 + r() * 26, nw = Math.max(4, hw * (0.75 + r() * 0.3)), ncx = cx + (r() - 0.5) * 6; P.poly([cx - hw, y, ncx - nw, y - seg, ncx + nw, y - seg, cx + hw, y], 1); P.strip([[cx + hw - 1, y], [ncx + nw - 1, y - seg]], 2, 2); if (r() < 0.4) P.rect(Math.round(ncx - nw - 3), Math.round(y - seg), Math.round(nw * 2 + 6), 2, 1); y -= seg; hw = nw; cx = ncx; }
        for (let k = -hw; k < hw; k += 2) { const hh = 2 + r() * 5; P.strip([[cx + k, y], [cx + k + 2 + r() * 2, y - hh]], 1, 2); }
      }
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      for (let x = 20 + r() * 80; x < L.w; x += 230 + r() * 260) {
        const w = 40 + r() * 40, h = L.h * (0.3 + r() * 0.3), base = L.h + 4, X = Math.round(x);
        let y = base, hw = w / 2, cx = X + hw;
        while (y > base - h) { const seg = 20 + r() * 40, nw = Math.max(8, hw * (0.8 + r() * 0.25)), ncx = cx + (r() - 0.5) * 10; P.poly([cx - hw, y, ncx - nw, y - seg, ncx + nw, y - seg, cx + hw, y], 1); P.strip([[cx + hw - 2, y], [ncx + nw - 2, y - seg]], 3, 3); P.strip([[cx + hw - 6, y], [ncx + nw - 6, y - seg]], 1, 2); y -= seg; hw = nw; cx = ncx; }
        for (let k = -hw - 2; k < hw + 2; k += 2) { const hh = 3 + r() * 8; P.strip([[cx + k, y + 1], [cx + k + 3 + r() * 3, y - hh]], 1, r() < 0.5 ? 2 : 3); }
      }
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
      void seed;
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('cells', { cell: 14, cracks: 0.3, seed: seed + 1 }), patternOf('streaks', { cell: 3, along: 'v', seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed) {
      // wind-bent grass on the tops: every blade leans with the one wind of the gale, lengths vary by tuft
      const GR = b.cap || SNOW;
      for (const run of s.tops || []) {
        const rg = rngOf(seed * 7 + run.x * 13 + run.y);
        for (let x = run.x; x < run.x + run.len; x++) {
          const tuft = Math.sin(x * 0.21 + run.y) * 0.5 + 0.5;
          if (rg() > 0.25 + tuft * 0.5) continue;
          const hh = 2 + Math.floor(rg() * (2 + tuft * 6)), col = GR[2 + Math.floor(rg() * 3)];
          P.brush({ z: Z.PROP - 0.02, occ: 0, emis: 0, ztest: true, mat: null });
          for (let j = 1; j <= hh; j++) P.put(x + Math.floor((j * j) / (hh + 1) * 0.9), run.y - j, col);
        }
      }
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = r() * 40; x < L.w; x += 40 + r() * 120) { // wind-bent grass tufts along the bottom, all leaning one way
        const bw = 20 + r() * 60;
        for (let k = 0; k < bw; k += 2) { const hh = 6 + r() * 20, xx = x + k; L.line(xx, L.h, xx + hh * 0.35, L.h - hh * 0.6, k % 4 ? ink : ink2, 2); L.line(xx + hh * 0.35, L.h - hh * 0.6, xx + hh * 0.9, L.h - hh * 0.85, ink, 1); }
      }
      for (let x = 200 + r() * 200; x < L.w - 40; x += 420 + r() * 420) { // a near crag
        const w = 30 + r() * 30, hh = 50 + r() * 50;
        L.tri(x - w, L.h + 2, x + w, L.h + 2, x + w * 0.2, L.h - hh, ink); L.tri(x, L.h + 2, x + w * 1.3, L.h + 2, x + w * 0.7, L.h - hh * 0.6, ink2);
      }
    },
  },

  // ---- the Abyssal Maw: ribs of something vast, blue life in the dark ------------------------------------------------
  ribs: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      skyGradient(L, 0, 0, L.w, L.h, b.sky, { seam: 3, warp: 10, seed });
      const r = rngOf(seed + 13), BL = b.glowRamp;
      L.brush({ z: 1, emis: 60 });
      for (let i = 0; i < L.w * L.h / 700; i++) cluster(L, r() * L.w, r() * L.h, 2 + Math.floor(r() * 3), BL[1 + Math.floor(r() * 2)], r);
      L.brush({ emis: 0 });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const D = [];
      ridgeline(P, { base: 0.86, amp: 0.08, tone: 1, seed: seed + 3, freq: 0.01 });
      // a ribcage: arcs rising from the floor, curving over, spacing and span varying rib to rib
      let x = r() * 40;
      while (x < L.w + 40) {
        const span = L.h * (0.6 + r() * 0.4), rise = L.h * (0.6 + r() * 0.25), base = L.h * 0.9;
        arc(P, x + span * 0.5, base, span * 0.5, rise, Math.PI * 0.08, Math.PI * 0.92, (t) => 5 * (1 - Math.abs(t - 0.5) * 0.8) + 1.5, 1);
        arc(P, x + span * 0.5, base - 4, span * 0.5 - 3, rise - 4, Math.PI * 0.4, Math.PI * 0.85, () => 0.7, 2);
        D.push([x + span * 0.5, base - rise]);
        x += span * (0.9 + r() * 0.5);
      }
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
      const BL = b.glowRamp; L.brush({ emis: 55 });
      for (let i = 0; i < L.w / 8; i++) { const xx = r() * L.w, yy = L.h * (0.1 + r() * 0.8); if (L.has(Math.round(xx), Math.round(yy))) cluster(L, xx, yy, 2 + Math.floor(r() * 3), BL[2], r); }
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      ridgeline(P, { base: 0.9, amp: 0.08, tone: 1, seed: seed + 5, freq: 0.012, lit: 2, lightX: -1 });
      for (let x = 0; x < L.w; x += 14 + r() * 34) P.spike(x, 0, L.h * (0.08 + r() * 0.28), 8 + r() * 16, 1, (r() - 0.5) * 8);
      for (let x = r() * 60; x < L.w; x += 220 + r() * 220) { // great rock arches, thick at the feet
        const span = 60 + r() * 100, rise = L.h * (0.4 + r() * 0.4);
        arc(P, x + span / 2, L.h * 0.92, span / 2, rise, 0, Math.PI, (t) => 6 + Math.abs(t - 0.5) * 14, 1);
        arc(P, x + span / 2, L.h * 0.92 - 6, span / 2 - 3, rise - 6, Math.PI * 0.5, Math.PI * 0.95, () => 1, 2);
      }
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      const BL = b.glowRamp; L.brush({ emis: 70 });
      for (let i = 0; i < L.w / 16; i++) { const xx = r() * L.w, yy = r() * L.h; if (L.has(Math.round(xx), Math.round(yy))) cluster(L, xx, yy, 2 + Math.floor(r() * 4), BL[r() < 0.7 ? 2 : 3], r); }
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      for (let x = r() * 120; x < L.w; x += 220 + r() * 260) { // the ribs of the maw itself, curving in from above and below
        const up = r() < 0.5, len = L.h * (0.35 + r() * 0.35), dir = r() < 0.5 ? -1 : 1, w = 7 + r() * 6;
        const y0 = up ? -6 : L.h + 6, sgn = up ? 1 : -1;
        P.limb([[x, y0], [x + dir * len * 0.25, y0 + sgn * len * 0.6], [x + dir * len * 0.6, y0 + sgn * len]], (t) => w * (1 - t * 0.8), 1);
        P.strip([[x - dir * w * 0.4, y0], [x + dir * len * 0.25 - dir * w * 0.3, y0 + sgn * len * 0.6]], 1, 2);
      }
      ridgeline(P, { base: 0.95, amp: 0.05, tone: 1, seed: seed + 9, freq: 0.02, lit: 2, lightX: -1 });
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
      const BL = b.glowRamp; L.brush({ emis: 80 });
      for (let i = 0; i < L.w / 30; i++) { const xx = r() * L.w, yy = r() * L.h; if (L.has(Math.round(xx), Math.round(yy))) cluster(L, xx, yy, 2 + Math.floor(r() * 3), BL[3], r); }
    },
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed) {
      // blue lichen in patches on tops and undersides: emissive clusters, the bigger patches real lights
      const BL = b.glowRamp, rl = rngOf(seed + 61);
      const runs = [...(s.tops || []).map((/** @type {any} */ t) => ({ ...t, dir: 1 })), ...(s.undersides || []).map((/** @type {any} */ t) => ({ ...t, dir: -1 }))];
      for (const run of runs) {
        if (run.len < 10 || rl() > 0.45) continue;
        const cx = run.x + 3 + Math.floor(rl() * (run.len - 6)), n = 3 + Math.floor(rl() * 6);
        for (let k = 0; k < n; k++) {
          const x = cx + Math.round((rl() - 0.5) * 14), y = run.y + run.dir * (1 + Math.floor(rl() * 3));
          if (!P.has(x, y)) continue;
          P.brush({ z: Z.SURFACE - 0.003, occ: 255, emis: 70 + Math.floor(rl() * 40), ztest: false, mat: null });
          P.put(x, y, BL[k % 3 === 0 ? 4 : 3]); if (P.has(x + 1, y)) P.put(x + 1, y, BL[2]);
        }
        if (n > 5) out.crystals.push({ x: cx, y: run.y - run.dir * 3, c: b.glowColor ?? 0x3a8cff, small: 1 });
      }
      // dripping strands under the overhangs, a glowing bead on a few
      const rr = rngOf(seed + 81);
      for (const run of s.undersides || []) for (let x = run.x + 3; x < run.x + run.len - 3; x += 7 + Math.floor(rr() * 12)) {
        if (rr() < 0.6) continue;
        const len = 4 + Math.floor(rr() * 12);
        P.brush({ z: Z.SURFACE - 0.004, occ: 0, emis: 0, ztest: true });
        for (let k = 1; k <= len; k++) if (!P.has(x, run.y + k)) P.put(x, run.y + k, b.strand ?? b.rock[3]);
        if (rr() < 0.4) { P.brush({ emis: 110 }); P.put(x, run.y + len + 1, BL[4]); P.put(x, run.y + len + 2, BL[3]); }
      }
    },
  },

  // ==== stage 3 ====================================================================================================
  // ---- Cinderroot Hollows: basalt columns, obsidian roots, ash drifts, magma cracks -----------------------------------
  basalt: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      skyGradient(L, 0, 0, L.w, L.h, b.sky, { seam: 3, warp: 10, seed });
      const r = rngOf(seed + 13), LV = b.glowRamp;
      // the magma's breath at the foot of the back wall: an ordered-dither warm haze rising from below
      L.brush({ z: 1, emis: 18 });
      const y0 = Math.round(L.h * 0.78);
      for (let y = y0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const t = (y - y0) / (L.h - y0); if (bayer(x, y) < t * 0.55) L.put(x, y, t > 0.7 && bayer(x + 1, y) < t - 0.55 ? LV[1] : LV[0]); }
      // a far network of glowing cracks in the back wall: wandering, branching, hottest low down
      for (let i = 0; i < Math.max(3, L.w / 90); i++) {
        let x = r() * L.w, y = L.h * (0.75 + r() * 0.25);
        const len = 4 + Math.floor(r() * 6);
        for (let k = 0; k < len; k++) {
          const nx = x + (r() - 0.5) * 12, ny = y - 1 - r() * 5, hot = y > L.h * 0.6;
          L.brush({ emis: hot ? 60 : 36 }); L.line(x, y, nx, ny, hot ? LV[2] : LV[1], 1);
          if (r() < 0.2) { L.brush({ emis: 30 }); L.line(nx, ny, nx + (r() - 0.5) * 16, ny - r() * 8, LV[1], 1); }
          x = nx; y = ny; if (y < L.h * 0.15) break;
        }
      }
      L.brush({ emis: 0 });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      basaltColumns(P, L.w, L.h, r, seed, { base: L.h + 2, hMin: 0.12, hMax: 0.5, wMin: 4, wMax: 7, body: 1, lit: 2, top: 3, gap: 0.35 });
      for (let x = 0; x < L.w; x += 8 + r() * 20) P.spike(x, 0, L.h * (0.05 + r() * 0.2), 4 + r() * 10, r() < 0.7 ? 1 : 2, (r() - 0.5) * 8);
      for (let x = r() * 60; x < L.w; x += 90 + r() * 120) { // far roots plunging from the roof into the columns
        const dx = (r() - 0.5) * 50, wr = 3 + r() * 3;
        P.limb([[x, -4], [x + dx * 0.3, L.h * 0.4], [x + dx, L.h * 0.85]], (t) => wr * (1 - t * 0.6), 1);
      }
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const A = new Plate(L.w, L.h), C = new Plate(L.w, L.h);
      for (let x = r() * 10; x < L.w; x += 12 + r() * 26) P.spike(x, 0, L.h * (0.06 + r() * 0.22), 6 + r() * 12, 1, (r() - 0.5) * 8);
      for (let x = 20 + r() * 60; x < L.w; x += 110 + r() * 130) { // obsidian roots: thick, twisting, cracked with magma
        const dx = (r() - 0.5) * 70, w = 6 + r() * 6, ph = r() * 6;
        const pts = /** @type {Array<[number, number]>} */ ([]);
        for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([x + dx * t + Math.sin(t * 3 + ph) * 8, -6 + t * (L.h + 12)]); }
        P.limb(pts, (t) => w * (0.6 + 0.5 * Math.abs(t - 0.45)), 1);
        P.strip(pts.map(([px, py]) => /** @type {[number, number]} */ ([px - w * 0.45, py])), 1, 2);
        if (r() < 0.6) { const k = 2 + Math.floor(r() * 3), [bx, by] = pts[k], d = r() < 0.5 ? -1 : 1; P.limb([[bx, by], [bx + d * 24, by + 18], [bx + d * 40, by + 50]], (t) => w * 0.45 * (1 - t * 0.7), 1); }
        for (let k = 1; k < 6; k++) { // a crack down the root's face, a few px at a time
          if (r() < 0.45) continue;
          let [cx, cy] = pts[k]; cx += (r() - 0.3) * w * 0.4;
          for (let j = 0; j < 2 + r() * 4; j++) { const nx = cx + (r() < 0.5 ? -1 : 1), ny = cy + 2 + r() * 2; C.strip([[cx, cy], [nx, ny]], 1, 1); cx = nx; cy = ny; }
        }
      }
      basaltColumns(P, L.w, L.h, r, seed + 7, { base: L.h + 2, hMin: 0.06, hMax: 0.3, wMin: 6, wMax: 10, body: 1, lit: 2, top: 3, gap: 0.55 });
      scallopLine(A, { base: 0.93, tone: 1, seed: seed + 5, rMin: 12, rMax: 30, lit: 2, lightX: -1 });   // ash drifts
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      L.brush({ emis: 0 }); A.flush(L, [ASH[0], ASH[1]]);
      L.brush({ emis: 70 }); C.flush(L, [b.glowRamp[2]], { despeckle: false });
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r, /** @type {number} */ seed) {
      const A = new Plate(L.w, L.h), C = new Plate(L.w, L.h);
      for (let x = 30 + r() * 80; x < L.w; x += 170 + r() * 200) { // a near stand of big basalt columns, hex-faceted
        const n = 2 + Math.floor(r() * 3), top0 = L.h * (0.25 + r() * 0.35);
        for (let k = 0; k < n; k++) {
          const cw = 12 + Math.round(r() * 8), X = Math.round(x + k * (cw + 1)), top = Math.round(top0 + (r() - 0.3) * 30);
          P.rect(X, top, cw, L.h - top + 4, 1); P.rect(X, top, 3, L.h - top + 4, 2); P.rect(X + cw - 2, top, 1, L.h - top, 2);
          P.rect(X + 1, top - 2, cw - 2, 2, 3); P.rect(X + 3, top - 3, cw - 6, 1, 3);
          for (let y = top + 18 + r() * 20; y < L.h; y += 22 + r() * 30) P.rect(X, Math.round(y), cw, 1, 2);   // the joints of the column
          if (r() < 0.35) { let cx = X + cw * (0.4 + r() * 0.3), cy = top + 10 + r() * 30; for (let j = 0; j < 3 + r() * 4; j++) { const nx = cx + (r() < 0.5 ? -1 : 1), ny = cy + 2 + r() * 2; C.strip([[cx, cy], [nx, ny]], 1, 1); cx = nx; cy = ny; } }
        }
      }
      for (let x = r() * 30; x < L.w; x += 30 + r() * 70) { // hanging obsidian roots
        const len = L.h * (0.1 + r() * 0.3), w = 3 + r() * 5, dx = (r() - 0.5) * 20;
        P.limb([[x, -4], [x + dx * 0.4, len * 0.5], [x + dx, len]], (t) => w * (1 - t * 0.85) * 0.5, 1);
        P.strip([[x - w * 0.3, -4], [x + dx * 0.4 - w * 0.2, len * 0.5]], 1, 2);
      }
      ridgeline(P, { base: 0.97, amp: 0.03, tone: 1, seed: seed + 9, freq: 0.02, lit: 2, lightX: -1 });
      scallopLine(A, { base: 0.985, tone: 1, seed: seed + 11, rMin: 8, rMax: 22, lit: 2, lightX: -1 });
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
      L.brush({ emis: 0 }); A.flush(L, [ASH[0], ASH[1]]);
      L.brush({ emis: 80 }); C.flush(L, [b.glowRamp[2]], { despeckle: false });
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('courses', { cell: [7, 22], jitter: 0.35, tall: 0.3, seed }), patternOf('grain', { align: 'rows', seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed, /** @type {Uint8Array} */ keep) {
      const LV = b.glowRamp, rm = rngOf(seed + 61), w = s.w;
      const inRock = (/** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < w && y < s.h && keep[y * w + x] === 1;
      // glowing magma cracks running down from a few floors into the rock: each one a small real light (≤ 4)
      let n = 0;
      for (const run of s.tops || []) {
        if (n >= 4 || run.len < 20 || run.mat >= 4 || rm() > 0.4) continue;
        let x = run.x + 6 + Math.floor(rm() * (run.len - 12)), y = run.y + 2;
        if (!inRock(x, y + 4) || !openAbove(G, x, run.y)) continue;
        const len = 8 + Math.floor(rm() * 12), x0 = x;
        for (let k = 0; k < len; k++) {
          if (!inRock(x, y)) break;
          P.brush({ z: Z.SURFACE - 0.002, occ: 255, emis: 60, ztest: false, mat: null });
          for (const [dx, dy] of [[-1, 0], [1, 0]]) if (inRock(x + dx, y + dy)) P.put(x + dx, y + dy, LV[1]);
          P.brush({ emis: k < len * 0.5 ? 150 : 110 }); P.put(x, y, k < len * 0.4 ? LV[4] : LV[3]);
          if (rm() < 0.35) x += rm() < 0.5 ? -1 : 1; y++;
          if (rm() < 0.12) { let bx = x, by = y; P.brush({ emis: 90 }); for (let j = 0; j < 4; j++) { bx += rm() < 0.5 ? -1 : 1; by++; if (inRock(bx, by)) P.put(bx, by, LV[2]); } }
        }
        P.brush({ emis: 120 }); P.rect(x0 - 1, run.y + 1, 3, 1, LV[3]);   // where the crack opens at the floor
        out.crystals.push({ x: x0, y: run.y - 2, c: b.glowColor ?? 0xff6a24, small: 1 });
        n++;
      }
      // scorched root stubs on the floors and ash-grey tufts
      for (const run of s.tops || []) {
        if (run.mat >= 4) continue;
        const rg = rngOf(seed * 5 + run.x * 11 + run.y);
        for (let x = run.x + 2; x < run.x + run.len - 2; x += 3 + Math.floor(rg() * 9)) {
          if (rg() < 0.55 || !openAbove(G, x, run.y)) continue;
          const hh = 1 + Math.floor(rg() * 4);
          P.brush({ z: Z.PROP - 0.02, occ: 0, emis: 0, ztest: true, mat: null });
          for (let j = 1; j <= hh; j++) P.put(x + (j === hh && rg() < 0.5 ? 1 : 0), run.y - j, j === hh ? ASH[3] : ASH[2]);
          if (hh >= 4 && rg() < 0.4) { P.brush({ emis: 120 }); P.put(x, run.y - hh - 1, LV[4]); }   // an ember on the tip
        }
      }
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = 100 + r() * 200; x < L.w - 30; x += 300 + r() * 380) { // a near basalt stump
        const n = 2 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) { const cw = 14 + r() * 8, hh = 30 + r() * 70; L.rect(Math.round(x + k * (cw + 1)), Math.round(L.h - hh), Math.round(cw), Math.round(hh) + 2, k % 2 ? ink : ink2); }
      }
      for (let x = r() * 80; x < L.w; x += 70 + r() * 160) { // root tangles along the roof
        const n = 2 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) { const xx = x + k * 6 + r() * 4, len = 14 + r() * 44, dx = (r() - 0.5) * 14; L.line(xx, -2, xx + dx * 0.5, len * 0.5, ink, 3); L.line(xx + dx * 0.5, len * 0.5, xx + dx, len, k % 2 ? ink : ink2, 2); }
      }
    },
  },

  // ---- the Rootforge: gears, pipes, pistons, chains, furnace mouths -------------------------------------------------
  gears: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      skyGradient(L, 0, 0, L.w, L.h, b.sky, { seam: 3, warp: 6, seed });
      const r = rngOf(seed + 13), P = new Plate(L.w, L.h);
      for (let x = r() * 40; x < L.w; x += 70 + r() * 90) gear(P, x, L.h * (0.2 + r() * 0.6), 18 + r() * 30, 14 + Math.floor(r() * 10), 1, 1, r);   // the far machine in the dark
      L.brush({ z: 1, emis: 0 }); P.flush(L, [b.sky[b.sky.length - 1]], { despeckle: false });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = r() * 60; x < L.w + 40; x += 120 + r() * 140) gear(P, x, L.h * (0.25 + r() * 0.5), 36 + r() * 46, 18 + Math.floor(r() * 12), 1, 2, r);
      for (let y = L.h * (0.15 + r() * 0.1); y < L.h; y += 40 + r() * 70) pipe(P, 0, Math.round(y), L.w, 5 + Math.round(r() * 3), 'h', 1, 3, r);
      for (let x = r() * 80; x < L.w; x += 90 + r() * 120) pipe(P, Math.round(x), 0, L.h, 5 + Math.round(r() * 4), 'v', 1, 3, r);
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const F = new Plate(L.w, L.h);
      for (let x = 20 + r() * 40; x < L.w; x += 140 + r() * 140) { // a gear train: two or three meshing wheels
        let cx = x, cy = L.h * (0.2 + r() * 0.5), R = 16 + r() * 20;
        for (let k = 0; k < 2 + r() * 2; k++) {
          gear(P, cx, cy, R, Math.max(10, Math.round(R * 0.7)), 1, 2, r);
          const R2 = 10 + r() * 18, a = (r() - 0.5) * 1.6;
          cx += Math.cos(a) * (R + R2 + 3); cy += Math.sin(a) * (R + R2 + 3); R = R2;
        }
      }
      for (let x = 60 + r() * 80; x < L.w; x += 160 + r() * 160) { // pistons: a cylinder, its rod, a crosshead
        const X = Math.round(x), top = Math.round(L.h * (0.05 + r() * 0.2)), cw = 12 + Math.round(r() * 6), ch = 26 + Math.round(r() * 16), rod = Math.round(L.h * (0.2 + r() * 0.3));
        P.rect(X, top, cw, ch, 1); P.rect(X, top, 2, ch, 2); P.rect(X - 2, top + ch - 3, cw + 4, 3, 2); P.rect(X - 2, top, cw + 4, 3, 2);
        P.rect(X + (cw >> 1) - 1, top + ch, 3, rod, 2); P.rect(X - 4, top + ch + rod, cw + 8, 6, 1); P.rect(X - 4, top + ch + rod, cw + 8, 1, 2);
        if (r() < 0.6) { F.rect(X + 2, top + 8, cw - 4, 2, 1); F.rect(X + 2, top + 13, cw - 4, 2, 1); }   // a vent glowing in the cylinder
      }
      for (let x = r() * 50; x < L.w; x += 40 + r() * 70) chain(P, Math.round(x), -2, Math.round(L.h * (0.15 + r() * 0.5)), 1);
      for (let y = L.h * 0.55; y < L.h; y += 50 + r() * 50) pipe(P, 0, Math.round(y), L.w, 7, 'h', 1, 2, r);
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      L.brush({ emis: 65 }); F.flush(L, [b.glowRamp[2]], { despeckle: false });
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = 30 + r() * 90; x < L.w; x += 200 + r() * 200) { // big riveted standpipes
        const X = Math.round(x), pw = 16 + Math.round(r() * 8);
        P.rect(X, -2, pw, L.h + 4, 1); P.rect(X + 2, -2, 3, L.h + 4, 3); P.rect(X + 5, -2, 1, L.h + 4, 2); P.rect(X + pw - 2, -2, 1, L.h + 4, 2);
        for (let y = r() * 30; y < L.h; y += 36 + r() * 30) { P.rect(X - 3, Math.round(y), pw + 6, 5, 2); P.rect(X - 3, Math.round(y), pw + 6, 1, 4); for (let k = X - 1; k < X + pw + 2; k += 4) P.put(k, Math.round(y) + 2, 4); }
      }
      for (let y = L.h * (0.06 + r() * 0.1); y < L.h * 0.5; y += 90 + r() * 60) { // girders: an I-beam with rivets
        const Y = Math.round(y);
        P.rect(0, Y, L.w, 9, 1); P.rect(0, Y, L.w, 2, 3); P.rect(0, Y + 7, L.w, 2, 2);
        for (let x = 0; x < L.w; x += 7) P.put(x, Y + 4, 4);
      }
      for (let x = r() * 60; x < L.w; x += 60 + r() * 110) { const len = Math.round(L.h * (0.15 + r() * 0.45)); chain(P, Math.round(x), -2, len, 2); P.rect(Math.round(x) - 2, len, 5, 3, 3); P.put(Math.round(x) + 2, len + 3, 3); }
      ridgeline(P, { base: 0.97, amp: 0.02, tone: 1, seed: 9, freq: 0.03, lit: 2, lightX: -1 });
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('courses', { cell: [26, 12], jitter: 0.08, tall: 0, seed }), patternOf('grain', { align: 'rows', seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed, /** @type {Uint8Array} */ keep) {
      const RK = b.rock, LV = b.glowRamp, w = s.w;
      const inRock = (/** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < w && y < s.h && keep[y * w + x] === 1;
      // riveted plates: a rivet row under every walkable top, rivets down the plate seams
      P.brush({ z: Z.SURFACE - 0.002, occ: 255, emis: 0, ztest: false, mat: b.rockLight });
      for (const run of s.tops || []) {
        if (run.mat >= 4) continue;
        for (let x = run.x + 3; x < run.x + run.len - 2; x += 6) if (inRock(x, run.y + 4) && inRock(x, run.y + 5)) { P.put(x, run.y + 4, RK[5]); P.put(x, run.y + 5, RK[1]); }
        for (let x = run.x + 13; x < run.x + run.len - 4; x += 26) for (let y = run.y + 8; y < run.y + 30; y += 6) if (inRock(x, y) && inRock(x, y + 1)) { P.put(x, y, RK[4]); P.put(x, y + 1, RK[1]); }
      }
      // furnace kilns standing on long floors: a riveted bronze dome, a glowing mouth behind a grate (real lights, ≤ 3)
      const rf = rngOf(seed + 71); let n = 0;
      for (const run of s.tops || []) {
        if (n >= 3 || run.len < 32 || run.mat >= 4 || rf() > 0.55) continue;
        const cx = run.x + 12 + Math.floor(rf() * (run.len - 24)), base = run.y, hw = 10, hh = 17;
        let free = openAbove(G, cx - hw, base) && openAbove(G, cx + hw, base) && openAbove(G, cx, base - 9) && openAbove(G, cx, base - 17);
        for (let y = base - hh - 8; y < base && free; y++) for (let x = cx - hw - 1; x <= cx + hw + 1; x++) if (P.has(x, y)) { free = false; break; }
        if (!free) continue;
        const BZ = b.cap || RK;
        P.brush({ z: Z.PROP - 0.012, occ: 255, emis: 0, ztest: true, mat: b.rockLight });
        P.rect(cx - 2, base - hh - 7, 4, 8, RK[3]); P.rect(cx - 3, base - hh - 8, 6, 2, BZ[3]);   // the stack
        for (let y = 0; y < hh; y++) { const f = y / hh, half = Math.round(hw * Math.sqrt(1 - Math.pow(Math.max(0, f - 0.25) / 0.75, 2))); const yy = base - 1 - y; P.rect(cx - half, yy, half * 2 + 1, 1, y % 5 === 4 ? BZ[1] : BZ[2]); P.put(cx - half, yy, BZ[3]); if (half > 1) P.put(cx - half + 1, yy, BZ[3]); P.put(cx + half, yy, BZ[1]); }
        for (let y = 2; y < hh - 3; y += 5) for (let x = cx - 7; x <= cx + 7; x += 4) if (P.has(x, base - 1 - y)) P.put(x, base - 1 - y, BZ[4]);   // rivets
        // the mouth: an arch of fire, white-hot low down, a dark grate
        const mw = 5, mh = 8;
        for (let y = 0; y < mh; y++) { const half = y > mh - 3 ? Math.round(mw * Math.sqrt(1 - Math.pow((y - (mh - 3)) / 3, 2))) : mw; const hot = y < 3 ? 4 : y < 5 ? 3 : 2; P.brush({ emis: 90 + hot * 30, mat: null }); P.rect(cx - half, base - 1 - y, half * 2 + 1, 1, LV[hot]); }
        P.brush({ emis: 0 }); for (let x = cx - 3; x <= cx + 3; x += 3) P.rect(x, base - mh, 1, mh, RK[1]);
        out.crystals.push({ x: cx, y: base - 6, c: b.glowColor ?? 0xff8030 });
        n++;
      }
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = 120 + r() * 200; x < L.w - 30; x += 320 + r() * 360) { const P = new Plate(L.w, L.h); gear(P, x, L.h + 10, 40 + r() * 30, 20, 1, 2, r); P.flush(L, [ink, ink2]); }
      for (let x = r() * 80; x < L.w; x += 90 + r() * 160) { const P = new Plate(L.w, L.h); chain(P, Math.round(x), -2, Math.round(20 + r() * 50), 1); P.flush(L, [ink2], { despeckle: false }); }
    },
  },

  // ---- Skyroot Crown: a dawn sky, the cloud sea, floating root islands, the burning crown far away -------------------
  isles: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      const S = b.sky, CL = b.clouds, LV = b.glowRamp, n = S.length, mx = Math.round(L.w * b.glow[0]), my = Math.round(L.h * b.glow[1]), sea = Math.round(L.h * 0.68);
      skyGradient(L, 0, 0, L.w, L.h, S, { seam: 3, warp: 8, seed, glow: { x: mx, y: my, r: L.h * 0.5, ry: L.h * 0.3, steps: 3 } });
      const r = rngOf(seed + 13);
      L.brush({ z: 1, emis: 0 });
      // high thin cirrus, lit from below by the low sun
      for (let i = 0; i < 9; i++) { const y = L.h * (0.06 + r() * 0.34), x = r() * L.w, len = 40 + r() * 100; L.ellipse(x, y, len / 2, 1, S[Math.min(n - 1, 6 + Math.round((y / L.h) * 6))]); if (r() < 0.6) L.ellipse(x + len * 0.15, y + 1, len * 0.3, 1, S[Math.min(n - 1, 8 + Math.round((y / L.h) * 4))]); }
      // the sun: low, a soft-edged disc of gold, its lower limb sinking into the haze
      L.brush({ emis: 150 }); L.disc(mx, my, 15, S[n - 2]);
      L.brush({ emis: 190 }); L.disc(mx - 1, my - 1, 12, S[n - 1]); L.disc(mx - 2, my - 3, 7, GOLD[4]);
      // the Elder Tree's crown far away on the clouds, smouldering: a smoke plume, a dark crown, embers along its rim
      const cx = Math.round(L.w * (b.glow[0] > 0.5 ? 0.24 : 0.76)), cy = sea - 36;
      for (let k = 0; k < 9; k++) { const t = k / 8; L.brush({ emis: 0 }); L.ellipse(cx + 8 + t * 70, cy - 26 - t * 60, 8 + t * 16, 4 + t * 6, S[2 + Math.round(t * 2)]); }
      for (let y = cy - 60; y < cy + 30; y++) for (let x = cx - 70; x < cx + 70; x++) { // the fire's glow round the crown
        const d = Math.hypot((x - cx) / 54, (y - cy + 14) / 40); if (d >= 1) continue;
        const lv = Math.floor(Math.pow(1 - d, 1.1) * 4 + bayer(x, y) - 0.5); if (lv <= 0) continue;
        L.brush({ emis: 20 + lv * 22 }); L.put(x, y, lv >= 3 ? LV[2] : lv === 2 ? LV[1] : S[Math.min(n - 1, 5)]);
      }
      const T = new Plate(L.w, L.h);
      T.limb([[cx - 3, sea + 6], [cx - 1, cy + 6], [cx + 2, cy - 8]], (t) => 5 - t * 2, 1);
      for (const [dx, dy, rr] of [[0, -14, 18], [-18, -6, 13], [18, -8, 14], [-8, -24, 12], [10, -24, 12], [-28, 2, 8], [28, 0, 9]]) T.disc(cx + dx, cy + dy, rr, 1);
      for (let k = 0; k < 10; k++) T.limb([[cx, cy - 6], [cx + (r() - 0.5) * 64, cy - 6 - r() * 26]], () => 1.2, 1);
      L.brush({ emis: 0 }); T.flush(L, [S[1]]);
      for (let k = 0; k < 40; k++) { const a = Math.PI * (0.02 + r() * 0.96), d = 16 + r() * 16, x = cx + Math.cos(a) * d * 1.3, y = cy - 12 - Math.sin(a) * d; if (!L.has(Math.round(x), Math.round(y))) continue; L.brush({ emis: 110 + Math.floor(r() * 80) }); cluster(L, x, y, 2 + Math.floor(r() * 2), LV[3 + Math.floor(r() * 3)], r); }
      // distant floating islands with trailing roots
      for (let i = 0; i < 6; i++) {
        const x = r() * L.w, y = L.h * (0.3 + r() * 0.3), wi = 10 + r() * 22, tone = S[4 + Math.round((y / L.h) * 2)];
        if (Math.abs(x - mx) < 30 && Math.abs(y - my) < 30) continue;
        L.brush({ emis: 0 }); L.ellipse(x, y, wi / 2, 2, tone); L.tri(x - wi / 2, y, x + wi / 2, y, x + (r() - 0.5) * 4, y + wi * 0.6, tone);
        for (let k = 0; k < 3; k++) L.line(x - wi * 0.3 + k * wi * 0.3, y + 2, x - wi * 0.3 + k * wi * 0.3 + (r() - 0.5) * 3, y + 6 + r() * 12, tone, 1);
        L.hline(Math.round(x - wi / 2 + 1), Math.round(x + wi / 2 - 1), Math.round(y - 2), S[Math.min(n - 1, 8 + (x < mx ? 1 : 0))]);
      }
      // the cloud sea: four banks, far to near, each lobed, its tops lit gold-rose toward the sun, bellies violet
      const rows = 4;
      for (let i = 0; i < rows; i++) {
        const y = sea + i * (L.h - sea) / rows, R = 6 + i * 6;
        const belly = CL[Math.max(0, 2 - i)], bodyT = CL[Math.max(1, 3 - i)];
        L.brush({ emis: 0 }); L.rect(0, Math.round(y + R * 0.4), L.w, L.h, belly);
        for (let x = -R + r() * R; x < L.w + R; x += R * (0.7 + r() * 1.1)) {
          const near = Math.max(0, 1 - Math.abs(x - mx) / (L.w * 0.35)), big = r() < 0.3 ? 1.6 : 1, rx = R * (0.8 + r() * 0.7) * big, ry = R * (0.4 + r() * 0.35) * big, ly = y - r() * R * 0.5 - (big - 1) * R * 0.3;
          const litT = i === 0 ? S[Math.min(n - 1, 9 + Math.round(near * 2))] : CL[Math.min(5, 3 + Math.round(near * 2) - (i > 2 ? 1 : 0))];
          L.ellipse(x + (x < mx ? 1 : -1), ly - 1.5 - i * 0.3, rx, ry, litT);   // the lit crown of the lobe: a crescent left by the body
          L.ellipse(x - (x < mx ? 1 : -1) * 0.5, ly + 0.5 + i * 0.4, rx * 0.97, ry * 0.94, bodyT);
        }
      }
      // the sun's path on the cloud tops: a broken column of warm glints
      L.brush({ emis: 80 });
      for (let y = sea + 1; y < L.h; y += 2) { const sp = 4 + (y - sea) * 0.5; if (r() < 0.4) continue; L.rect(Math.round(mx + (r() - 0.5) * sp * 2), y, Math.round(2 + r() * 4), 1, S[n - 2]); }
      L.brush({ emis: 0 });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = r() * 60; x < L.w; x += 80 + r() * 110) isle(P, x, L.h * (0.25 + r() * 0.4), 24 + r() * 36, r, 1, 2, 3, 1);
      P.flush(L, b.far); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = r() * 80; x < L.w; x += 130 + r() * 150) isle(P, x, L.h * (0.2 + r() * 0.5), 40 + r() * 60, r, 1, 2, 3, 1);
      for (let x = r() * 100; x < L.w; x += 220 + r() * 200) { // a great root arching between the islands
        const span = 120 + r() * 120, y0 = L.h * (0.6 + r() * 0.3), rise = 40 + r() * 60;
        arc(P, x + span / 2, y0, span / 2, rise, 0.1, Math.PI - 0.1, (t) => 3 + Math.abs(t - 0.5) * 5, 1);
        arc(P, x + span / 2, y0 - 3, span / 2 - 2, rise - 3, 0.3, Math.PI * 0.5, () => 0.8, 3);
      }
      P.flush(L, b.mid); L.computeNormals(0, 0, L.w, L.h, 7, 10);
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      for (let x = 40 + r() * 80; x < L.w; x += 220 + r() * 220) { // giant roots climbing out of the clouds, lit on the sun side
        const w = 12 + r() * 10, lean = (r() - 0.5) * 60, curl = r() < 0.5 ? -1 : 1;
        const pts = /** @type {Array<[number, number]>} */ ([[x, L.h + 8], [x + lean * 0.3, L.h * 0.6], [x + lean * 0.7, L.h * 0.25], [x + lean + curl * 20, -12]]);
        P.limb(pts, (t) => w * (1 - t * 0.4) * 0.5, 1);
        P.strip(pts.map(([px, py]) => /** @type {[number, number]} */ ([px + w * 0.32, py])), 2, 3);
        P.strip(pts.map(([px, py]) => /** @type {[number, number]} */ ([px + w * 0.15, py])), 1, 2);
        for (let k = 0; k < 1 + r() * 2; k++) { const t = 0.3 + r() * 0.5, py = L.h * (1 - t), px = x + lean * t, d = r() < 0.5 ? -1 : 1; P.limb([[px, py], [px + d * 16, py - 10], [px + d * (30 + r() * 16), py - 2], [px + d * (38 + r() * 16), py + 14]], (u) => (w * 0.3) * (1 - u * 0.75), 1); }
      }
      P.flush(L, b.near); L.computeNormals(0, 0, L.w, L.h, 5, 10);
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('streaks', { cell: 2, along: 'u', seed: seed + 1 }), patternOf('cells', { cell: 18, cracks: 0.12, seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed) {
      // gold dawn grass on every top, all of it leaning the one way the high wind blows; a few gold seed heads
      const GR = b.cap || GOLD;
      for (const run of s.tops || []) {
        if (run.mat >= 4) continue;
        const rg = rngOf(seed * 7 + run.x * 13 + run.y);
        for (let x = run.x; x < run.x + run.len; x++) {
          const tuft = Math.sin(x * 0.19 + run.y) * 0.5 + 0.5;
          if (rg() > 0.3 + tuft * 0.5) continue;
          const hh = 2 + Math.floor(rg() * (2 + tuft * 6)), col = GR[2 + Math.floor(rg() * 3)];
          P.brush({ z: Z.PROP - 0.02, occ: 0, emis: 0, ztest: true, mat: null });
          for (let j = 1; j <= hh; j++) P.put(x - Math.floor((j * j) / (hh + 1) * 0.8), run.y - j, j === hh ? GR[4] : col);
          if (hh > 6 && rg() < 0.2) P.rect(x - 4, run.y - hh - 1, 2, 2, GOLD[3]);
        }
      }
      // long roots trailing from under the platforms, the odd one ending in a curl
      const rr = rngOf(seed + 81);
      for (const run of s.undersides || []) {
        if (run.mat >= 4) continue;
        for (let x = run.x + 2; x < run.x + run.len - 2; x += 4 + Math.floor(rr() * 9)) {
          if (rr() < 0.45) continue;
          const len = 6 + Math.floor(rr() * 20); let xx = x;
          P.brush({ z: Z.SURFACE - 0.004, occ: 0, emis: 0, ztest: true, mat: null });
          for (let k = 1; k <= len; k++) { if (k % 6 === 0) xx += rr() < 0.5 ? -1 : 1; if (!P.has(xx, run.y + k)) P.put(xx, run.y + k, k < 4 ? b.rock[2] : b.rock[3]); }
          if (len > 16 && rr() < 0.5) { P.put(xx + 1, run.y + len + 1, b.rock[3]); P.put(xx + 2, run.y + len, b.rock[3]); }
        }
      }
      void out; void G;
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const ink = b.near[0], ink2 = b.near[1];
      for (let x = r() * 40; x < L.w; x += 50 + r() * 120) { // wind-bent grass tufts along the bottom
        const bw = 20 + r() * 50;
        for (let k = 0; k < bw; k += 2) { const hh = 6 + r() * 18, xx = x + k; L.line(xx, L.h, xx - hh * 0.3, L.h - hh * 0.6, k % 4 ? ink : ink2, 2); L.line(xx - hh * 0.3, L.h - hh * 0.6, xx - hh * 0.8, L.h - hh * 0.85, ink, 1); }
      }
      for (let x = 160 + r() * 200; x < L.w - 40; x += 380 + r() * 420) { // a near clump of tall seed-grass, heads heavy
        for (let k = 0; k < 7; k++) { const hh = 30 + r() * 40, xx = x + k * 3, lean = -8 - r() * 10; L.line(xx, L.h + 2, xx + lean * 0.5, L.h - hh * 0.6, k % 2 ? ink : ink2, 2); L.line(xx + lean * 0.5, L.h - hh * 0.6, xx + lean, L.h - hh, ink, 1); L.rect(Math.round(xx + lean - 1), Math.round(L.h - hh - 3), 2, 4, ink); }
      }
    },
  },

  // ---- the Hollow Star: a black sun with a burning corona, a star void, obsidian shards, a mirror floor ----------------
  void: {
    sky(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {number} */ seed) {
      const S = b.sky, CO = b.glowRamp, nc = CO.length, mx = Math.round(L.w * b.glow[0]), my = Math.round(L.h * b.glow[1]);
      const R = Math.round(Math.min(48, L.h * 0.17)), reach = 30;
      skyGradient(L, 0, 0, L.w, L.h, S, { seam: 3, warp: 10, seed, glow: { x: mx, y: my, r: L.h * 0.42, ry: L.h * 0.32, steps: 2 } });
      const r = rngOf(seed + 13);
      // a faint violet nebula drifting across the void
      L.brush({ z: 1, emis: 0 });
      for (let i = 0; i < 14; i++) { const x = r() * L.w, y = L.h * (0.1 + r() * 0.7), len = 30 + r() * 80; for (let k = 0; k < len; k += 2) if (bayer(Math.round(x + k), Math.round(y)) < 0.5) L.put(Math.round(x + k), Math.round(y + Math.sin(k * 0.05 + i) * 3), S[3 + (i % 2)]); }
      starField(L, 0, 0, L.w, L.h, b.stars, { density: 18, bright: 0.07, emis: 110, seed: seed + 3, fade: 0.3, mask: (x, y) => Math.hypot(x - mx, y - my) > R + reach + 6 });
      // the corona: rays of fire round the black disc, longest where the noise of the angle peaks, white-hot at the limb
      const p1 = r() * 6, p2 = r() * 6, p3 = r() * 6;
      for (let y = my - R - reach - 30; y <= my + R + reach + 30; y++) for (let x = mx - R - reach - 30; x <= mx + R + reach + 30; x++) {
        const dx = x - mx, dy = y - my, d = Math.sqrt(dx * dx + dy * dy);
        if (d < R) { L.brush({ emis: 0 }); L.put(x, y, d > R - 1.6 ? CO[0] : S[0]); continue; }
        const a = Math.atan2(dy, dx), ray = 0.45 + 0.25 * Math.sin(a * 7 + p1) + 0.18 * Math.sin(a * 13 + p2) + 0.12 * Math.sin(a * 31 + p3);
        const len = 5 + reach * ray * ray + (Math.sin(a * 3 + p2) > 0.86 ? 26 : 0);
        const t = 1 - (d - R) / len;
        if (t <= 0) continue;
        const idx = Math.min(nc - 1, Math.floor(Math.pow(t, 1.4) * nc + bayer(x, y) - 0.5));
        if (idx < 0) continue;
        L.brush({ emis: 50 + idx * 28 }); L.put(x, y, CO[idx]);
      }
      L.brush({ emis: 255 });
      for (let k = 0; k < 360; k++) { const a = (k / 360) * Math.PI * 2; L.put(Math.round(mx + Math.cos(a) * (R + 0.6)), Math.round(my + Math.sin(a) * (R + 0.6)), CO[nc - 1]); }
      L.brush({ emis: 0 });
    },
    far(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const sx = L.w * b.glow[0], sy = L.h * b.glow[1];
      for (let i = 0; i < L.w / 22; i++) shard(P, r() * L.w, L.h * (0.15 + r() * 0.8), 3 + r() * 6, 6 + r() * 16, r, 1, 3, sx, sy);
      P.flush(L, b.far, { despeckle: false }); L.computeNormals(0, 0, L.w, L.h, 10, 10);
    },
    mid(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const sx = L.w * b.glow[0], sy = L.h * b.glow[1], E = new Plate(L.w, L.h);
      for (let i = 0; i < L.w / 45; i++) { const x = r() * L.w, y = L.h * (0.1 + r() * 0.85), w = 6 + r() * 10, h = 12 + r() * 26; shard(P, x, y, w, h, r, 1, 3, sx, sy); if (r() < 0.4) E.put(Math.round(x + (sx > x ? w * 0.5 : -w * 0.5)), Math.round(y - h * 0.1), 1); }
      for (let x = r() * 80; x < L.w; x += 160 + r() * 140) { // a broken floating ring of the old crown hearth
        const cx = x, cy = L.h * (0.75 + r() * 0.15), rx = 30 + r() * 30;
        for (let k = 0; k < 7; k++) { if (r() < 0.3) continue; const a = Math.PI * (0.05 + k / 7 * 0.9); P.rect(Math.round(cx + Math.cos(a) * rx - 3), Math.round(cy - Math.sin(a) * rx * 0.35 - 5), 6, 10, 2); P.rect(Math.round(cx + Math.cos(a) * rx - 3), Math.round(cy - Math.sin(a) * rx * 0.35 - 5), 6, 1, 3); }
      }
      P.flush(L, b.mid, { despeckle: false }); L.computeNormals(0, 0, L.w, L.h, 7, 10);
      L.brush({ emis: 120 }); E.flush(L, [b.glowRamp[4]], { despeckle: false });
    },
    near(/** @type {any} */ L, /** @type {Plate} */ P, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const sx = L.w * b.glow[0], sy = L.h * b.glow[1];
      for (let x = r() * 60; x < L.w; x += 90 + r() * 140) { const up = r() < 0.5, h = 24 + r() * 50, w = 8 + r() * 14; shard(P, x, up ? h * 0.4 : L.h - h * 0.3, w, h, r, 1, 4, sx, sy); }
      P.flush(L, b.near, { despeckle: false }); L.computeNormals(0, 0, L.w, L.h, 5, 10);
    },
    rockPattern: (/** @type {number} */ seed) => patternSum(patternOf('cells', { cell: 22, cracks: 0.18, seed: seed + 1 }), patternOf('grain', { align: 'rows', seed: seed + 4 })),
    terrain(/** @type {any} */ P, /** @type {any} */ s, /** @type {any} */ G, /** @type {Biome} */ b, /** @type {any} */ out, /** @type {number} */ seed, /** @type {Uint8Array} */ keep) {
      const RK = b.rock, ST = b.stars || STONE, w = s.w;
      // the mirror floor: a polished, black-glass band on every walkable top (reflect material: every lamp lands on it as
      // gloss), a hard lit lip, and the void's stars caught in it
      for (const run of s.tops || []) {
        if (run.mat >= 4) continue;
        const rs = rngOf(seed * 3 + run.x * 7 + run.y);
        P.brush({ z: Z.SURFACE - 0.001, occ: 255, emis: 0, ztest: false, mat: b.mirror || null });
        for (let x = run.x; x < run.x + run.len; x++) for (let k = 0; k < 7; k++) {
          const y = run.y + k; if (y >= s.h || !keep[y * w + x]) break;
          P.brush({ emis: 0 }); P.put(x, y, k === 0 ? RK[6] : k === 1 ? RK[5] : k < 4 ? RK[4] : k < 6 ? RK[3] : (bayer(x, y) < 0.5 ? RK[3] : RK[2]));
          if (k >= 2 && rs() < 0.025) { P.brush({ emis: 60 }); P.put(x, y, ST[1 + Math.floor(rs() * 2)]); }
        }
      }
      // obsidian shards hanging from the undersides
      const rr = rngOf(seed + 81);
      for (const run of s.undersides || []) {
        if (run.mat >= 4) continue;
        for (let x = run.x + 3; x < run.x + run.len - 3; x += 6 + Math.floor(rr() * 12)) {
          if (rr() < 0.5) continue;
          const len = 4 + Math.floor(rr() * 10);
          P.brush({ z: Z.SURFACE - 0.004, occ: 255, emis: 0, ztest: true, mat: b.mirror || null });
          for (let k = 0; k < len; k++) { const hw = Math.round((1 - k / len) * 2); for (let dx = -hw; dx <= hw; dx++) if (!P.has(x + dx, run.y + 1 + k)) P.put(x + dx, run.y + 1 + k, dx < 0 ? RK[4] : RK[2]); }
        }
      }
      out.corona = { u: b.glow[0], v: b.glow[1], color: b.glowColor };
      void G;
    },
    fore(/** @type {any} */ L, /** @type {Biome} */ b, /** @type {() => number} */ r) {
      const P = new Plate(L.w, L.h);
      for (let x = 100 + r() * 200; x < L.w - 30; x += 260 + r() * 340) { const up = r() < 0.5, h = 50 + r() * 60, w = 14 + r() * 14; shard(P, x, up ? h * 0.3 : L.h - h * 0.2, w, h, r, 1, 2, L.w / 2, 0); }
      P.flush(L, [b.near[0], b.near[1]], { despeckle: false });
    },
  },
};

// ---- stage-3 shape helpers (Plate tones) ----------------------------------------------------------------------------
/** a stand of basalt columns rising from `base`: flat-topped prisms, heights in slow swells, a lit face and lit top */
function basaltColumns(/** @type {Plate} */ P, /** @type {number} */ W, /** @type {number} */ H, /** @type {() => number} */ r, /** @type {number} */ seed, /** @type {any} */ o) {
  let x = -4 + r() * 6;
  while (x < W + 4) {
    const cw = Math.round(o.wMin + r() * (o.wMax - o.wMin)), sw = Math.sin(x * 0.013 + seed) * 0.5 + 0.5;
    if (r() < o.gap * (1 - sw)) { x += cw * (1 + r() * 3); continue; }
    const hh = H * (o.hMin + (o.hMax - o.hMin) * (sw * 0.7 + r() * 0.3)), top = Math.round(o.base - hh), X = Math.round(x);
    P.rect(X, top, cw, o.base - top + 2, o.body); P.rect(X, top, 1, o.base - top + 2, o.lit); P.rect(X, top, cw - 1, 1, o.top);
    if (cw > 5) P.put(X + 1, top + 1, o.top);
    x += cw + 1;
  }
}
/** a gear on a Plate: a toothed rim, an open web of spokes, a hub; the key side of the rim a step lighter */
function gear(/** @type {Plate} */ P, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ R, /** @type {number} */ teeth, /** @type {number} */ body, /** @type {number} */ lit, /** @type {() => number} */ r) {
  const ph = r() * Math.PI, tw = Math.max(1.2, R * 0.08);
  for (let k = 0; k < teeth; k++) { const a = ph + (k / teeth) * Math.PI * 2; P.limb([[cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2)], [cx + Math.cos(a) * (R + 3), cy + Math.sin(a) * (R + 3)]], () => tw, body); }
  P.disc(cx, cy, R, body);
  if (R > 9) {
    P.disc(cx, cy, R * 0.72, 0);
    const sp = R > 30 ? 6 : 4;
    for (let k = 0; k < sp; k++) { const a = ph * 2 + (k / sp) * Math.PI * 2; P.limb([[cx, cy], [cx + Math.cos(a) * R * 0.74, cy + Math.sin(a) * R * 0.74]], () => Math.max(1, R * 0.07), body); }
    P.disc(cx, cy, R * 0.22, body);
    if (lit !== body) { arc(P, cx, cy, R * 0.86, R * 0.86, Math.PI * 0.45, Math.PI * 1.05, () => 0.7, lit); P.disc(cx - R * 0.05, cy - R * 0.05, R * 0.1, lit); }
  } else if (lit !== body) P.disc(cx - 1, cy - 1, R * 0.3, lit);
}
/** a pipe run (horizontal 'h' or vertical 'v'): a lit edge, flanges with bolts every so often */
function pipe(/** @type {Plate} */ P, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ len, /** @type {number} */ th, /** @type {'h'|'v'} */ dir, /** @type {number} */ body, /** @type {number} */ lit, /** @type {() => number} */ r) {
  if (dir === 'h') { P.rect(x, y, len, th, body); P.rect(x, y + 1, len, 1, lit); for (let k = x + r() * 40; k < x + len; k += 50 + r() * 60) { P.rect(Math.round(k), y - 2, 3, th + 4, body); P.rect(Math.round(k), y - 2, 1, th + 4, lit); } }
  else { P.rect(x, y, th, len, body); P.rect(x + 1, y, 1, len, lit); for (let k = y + r() * 40; k < y + len; k += 50 + r() * 60) { P.rect(x - 2, Math.round(k), th + 4, 3, body); P.rect(x - 2, Math.round(k), th + 4, 1, lit); } }
}
/** a hanging chain from (x, y0) down `len` px: open and edge-on links in turn */
function chain(/** @type {Plate} */ P, /** @type {number} */ x, /** @type {number} */ y0, /** @type {number} */ len, /** @type {number} */ v) {
  for (let y = y0, k = 0; y < y0 + len; y += 4, k++) { if (k % 2) { P.rect(x - 1, y, 3, 5, v); P.put(x, y + 1, 0); P.put(x, y + 2, 0); P.put(x, y + 3, 0); } else P.rect(x, y, 1, 5, v); }
}
/** a floating root island: a grassy cap, a ragged rock underside tapering to a point, roots trailing below; the sun
 * side (+x when sun > 0) lit, the far side in shade */
function isle(/** @type {Plate} */ P, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {() => number} */ r, /** @type {number} */ body, /** @type {number} */ shade, /** @type {number} */ lit, /** @type {number} */ sun) {
  const hw = w / 2, depth = w * (0.45 + r() * 0.35), ph = r() * 9, drift = (r() - 0.5) * hw * 0.5;
  for (let j = 0; j <= depth; j++) {
    const u = j / depth, half = hw * Math.pow(1 - u, 0.75) * (0.82 + 0.28 * Math.sin(j * 0.7 + ph) * Math.sin(j * 0.23 + ph * 2)), cx = x + drift * u * u;
    if (half < 0.5) continue;
    P.hspan(Math.round(cx - half), Math.round(cx + half), Math.round(y + j), body);
    P.hspan(Math.round(cx - sun * half), Math.round(cx - sun * half * 0.35), Math.round(y + j), shade);   // the side away from the sun
  }
  dome(P, x, y + 1, hw + 1, Math.max(2, w * 0.07), body);
  for (let k = 0; k < 2 + w / 12; k++) { const rx = x - hw * 0.7 + r() * hw * 1.4, y0 = y + depth * (0.2 + 0.4 * (1 - Math.abs(rx - x) / hw)), len = 5 + r() * w * 0.5; P.strip([[rx, y0], [rx + (r() - 0.5) * 3, y0 + len * 0.6], [rx + (r() - 0.5) * 5, y0 + len]], 1, shade); }
  P.hspan(Math.round(x - hw * 0.2 * sun), Math.round(x + hw * sun), Math.round(y - 1), lit);
  if (w > 26 && r() < 0.75) { const tx = x + (r() - 0.5) * hw, th = w * (0.25 + r() * 0.15); P.limb([[tx, y], [tx + 1, y - th]], () => 1, body); dome(P, tx + 1, y - th + 2, w * 0.13, w * 0.1, body); P.hspan(Math.round(tx + 1), Math.round(tx + 1 + sun * w * 0.11), Math.round(y - th - w * 0.06), lit); }
}
/** an obsidian shard: a long four-point crystal, the facet that faces the light (sx, sy) a step lighter */
function shard(/** @type {Plate} */ P, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {() => number} */ r, /** @type {number} */ body, /** @type {number} */ lit, /** @type {number} */ sx, /** @type {number} */ sy) {
  const tilt = (r() - 0.5) * w, top = [x + tilt, y - h * 0.6], bot = [x - tilt * 0.5, y + h * 0.4], L0 = [x - w / 2, y - h * 0.05], R0 = [x + w / 2, y + h * 0.05];
  P.poly([top[0], top[1], R0[0], R0[1], bot[0], bot[1], L0[0], L0[1]], body);
  const right = sx > x, upper = sy < y;
  const side = right ? R0 : L0, tip = upper ? top : bot;
  P.poly([tip[0], tip[1], side[0], side[1], x, y], lit > body + 1 ? lit - 1 : body);
  P.strip([[tip[0], tip[1]], [side[0], side[1]]], 1, lit);
}
