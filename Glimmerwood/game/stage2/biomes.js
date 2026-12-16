// @ts-check
// GLIMMERWOOD — stage 2 (the Drowned Reach) biomes: Lanternmire, the Drowned Temple, the Gale Spire, the Abyssal Maw.
// Merged into BIOMES by game/core/art.js before the palettes are built. Each names its painting recipe in `trees`
// (art.js roomStages: 'fungus' · 'ruins' · 'cliffs' · 'ribs'), carries WATER (+ the water under its key) and, except
// the spire (the cliffs recipe needs none), its own glow ramp; `extra` ramps go into the biome's palette. deepWater: the pools' bodies are baked (depth strata, swell
// streaks, a glossy reflective material) so large water reads as deep water; waterTones = deep → light, 5 steps.
import { rampFrom } from '../../engine/pixelcore.js';
import { WATER } from '../core/ramps.js';

// ---- Lanternmire: a cavern marsh under glowing fungus ------------------------------------------------------------
const MIRE_SKY = [0x030908, 0x05100e, 0x081814, 0x0b201a, 0x0e2820];
export const MIRE_ROCK = rampFrom([0x08090a, 0x141a16, 0x222a20, 0x34402c, 0x4c583a, 0x6a764e], 7);   // peat and silt
export const MIRE_MOSS = rampFrom([0x0e1e0c, 0x1c3812, 0x32561a, 0x587a26, 0x90a63c], 6);              // marsh moss
export const FUNGI = rampFrom([0x062a28, 0x0c6458, 0x1eae88, 0x66e8b8, 0xd0ffea], 6);                  // the glowing caps
export const STALK = rampFrom([0x141c1a, 0x2c3a34, 0x4c6054, 0x7a9282, 0xb0c6b4], 5);                  // pale stalks, reeds

// ---- the Drowned Temple: sunken sand-gold ruins in deep blue water ------------------------------------------------
const TEMPLE_SKY = [0x02080e, 0x041018, 0x061a24, 0x082430, 0x0a2e3c];
export const SANDSTONE = rampFrom([0x120c08, 0x2a1e12, 0x48361c, 0x6e5428, 0x98783a, 0xc2a058, 0xe6ca88], 8);
export const ALGAE = rampFrom([0x101a10, 0x1e3020, 0x2e4a2e, 0x4a6a3e, 0x6e8e52], 6);
export const DEEPS = rampFrom([0x0c1e2a, 0x173646, 0x245264, 0x387486, 0x5a9aac, 0x88c4d0], 7);   // the lit murk: shafts on far stone
export const TIDE = rampFrom([0x0a3048, 0x1a6a8a, 0x3ab4d0, 0x90e8f4, 0xeafcff], 6);                   // moonstone glow

// ---- the Gale Spire: sea-cliff spires under a stormy moonlit sky ---------------------------------------------------
const SPIRE_SKY = [0x05071a, 0x090d24, 0x0f142e, 0x151c38, 0x1c2644, 0x263250, 0x323f5c, 0x414e6a, 0x55627a, 0x6e7c92];
export const SLATE = rampFrom([0x0a0c14, 0x181c2a, 0x282e42, 0x3c445c, 0x566078, 0x788298], 7);
export const GALEGRASS = rampFrom([0x121e1c, 0x20362c, 0x324e3a, 0x4a6a48, 0x6a8a5c], 6);
export const MOON = rampFrom([0x58647e, 0x9aa6be, 0xd2dbea, 0xf6f9ff], 5);

// ---- the Abyssal Maw: near-black deep, faint blue life, huge ribs ---------------------------------------------------
const ABYSS_SKY = [0x010104, 0x020308, 0x03050c, 0x040710, 0x050914];
export const ABYSS_ROCK = rampFrom([0x030407, 0x090c14, 0x111824, 0x1c2636, 0x2a384c, 0x3e5068], 7);
export const BIOLUME = rampFrom([0x041434, 0x0a3270, 0x165ebc, 0x44a0f0, 0xaee0ff], 6);

/** @type {Record<string, import('../core/art.js').Biome>} */
export const BIOMES2 = {
  // mire: spores 0 — its floating spores are life.js recipeOf('mire'); biome `spores` only drives art.js's buds on
  // non-recipe biomes and main.js's fireflies on open ones, neither of which the mire is
  mire: { open: false, sky: MIRE_SKY, haze: 0x16483c, glow: [0.5, 0.4], far: [0x0e2a26, 0x163a32, 0x1e4a3e], mid: [0x0a1e1c, 0x102a26, 0x183a32], near: [0x040c0c, 0x0a1614, 0x10221e, 0x183228],
    rock: MIRE_ROCK, cap: MIRE_MOSS, capMax: 3, key: { color: 0x8affd8, intensity: 0.5, azimuth: 90, elevation: 55 }, amb: [0.08, 0.13, 0.12], ambFar: [0.12, 0.24, 0.2],
    trees: 'fungus', crystals: 0, snow: 0, spores: 0, water: true, waterKey: true, deepWater: true, waterTones: [MIRE_ROCK[0], WATER[0], WATER[1], WATER[2], WATER[3]], strand: MIRE_ROCK[3], glowRamp: FUNGI, glowColor: 0x50f0c0, stalk: STALK, ledge: STALK, ledgeBody: 2, ledgeGrain: true,
    extra: [FUNGI, STALK], env: { bloom: { halo: 0, threshold: 0.8, strength: 0.75 } }, music: 'mire', ambience: 'mire' },
  temple: { open: false, sky: TEMPLE_SKY, haze: 0x1a4a66, glow: [0.5, 0.2], far: [0x14303e, 0x1c3e4c, 0x284e5a], mid: [0x0e222e, 0x16303c, 0x22424e], near: [0x050c12, 0x0a161e, 0x12222a, 0x1c3038],
    rock: SANDSTONE, cap: ALGAE, capMax: 1, key: { color: 0xc8f0ff, intensity: 0.95, azimuth: 95, elevation: 70 }, amb: [0.1, 0.12, 0.16], ambFar: [0.12, 0.22, 0.32],
    trees: 'ruins', crystals: 0.45, snow: 0, spores: 0, water: true, waterKey: true, deepWater: true, strand: WATER[3], glowRamp: TIDE, glowColor: 0x80e8ff, ledge: SANDSTONE,
    rockLight: { gloss: 0.3, receive: 0.9 }, shafts: { dir: [0.06, 1], color: 0x9fe8ff, intensity: 0.34 }, extra: [TIDE, DEEPS], music: 'temple', ambience: 'water' },
  spire: { open: true, sky: SPIRE_SKY, haze: 0x3a4a6c, glow: [0.7, 0.24], far: [0x2a3450, 0x36425e, 0x46526c], mid: [0x121828, 0x1a2236, 0x2c3a58], near: [0x080a16, 0x101424, 0x1a2034, 0x2a3248],
    rock: SLATE, cap: GALEGRASS, capMax: 3, key: { color: 0xc4d2ff, intensity: 1.05, azimuth: 60, elevation: 30 }, amb: [0.09, 0.1, 0.19], ambFar: [0.24, 0.28, 0.42],
    trees: 'cliffs', crystals: 0, snow: 0, spores: 0, water: true, waterKey: true, ledge: SLATE, moon: MOON,
    extra: [MOON], env: { gi: { sky: [0.07, 0.09, 0.16] }, shafts: { intensity: 0.1 } }, music: 'spire', ambience: 'wind' },
  abyss: { open: false, sky: ABYSS_SKY, haze: 0x050c1c, glow: [0.5, 0.5], far: [0x0b1426, 0x111c36, 0x24385e], mid: [0x05080f, 0x080e1a, 0x16264a], near: [0x020306, 0x05080e, 0x080e18, 0x0e1624],
    rock: ABYSS_ROCK, cap: null, capMax: 0, key: { color: 0x6a8ad0, intensity: 0.35, azimuth: 90, elevation: 60 }, amb: [0.04, 0.05, 0.1], ambFar: [0.06, 0.09, 0.18],
    trees: 'ribs', crystals: 0, snow: 0, spores: 0, water: true, waterKey: true, deepWater: true, waterTones: [ABYSS_ROCK[0], ABYSS_ROCK[1], WATER[0], WATER[1], WATER[2]], strand: ABYSS_ROCK[3], glowRamp: BIOLUME, glowColor: 0x3a8cff, ledge: ABYSS_ROCK,
    extra: [BIOLUME], env: { bloom: { halo: 0, threshold: 0.8, strength: 0.8 } }, music: 'abyss', ambience: 'deep' },
};
