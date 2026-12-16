// @ts-check
// GLIMMERWOOD — stage 1 (the Glimmerwood) biomes: dusk forest, cold canopy, root caves, the crystal grotto, the heart.
// Merged into BIOMES by game/core/art.js before the palettes are built. Shape: see the Biome typedef in art.js.
import { rampFrom } from '../../engine/pixelcore.js';
import { ROCK, SNOW, MOSS, BARK, THORN, STONE } from '../core/ramps.js';

export const ROCK_W = rampFrom([0x0a1418, 0x14283a, 0x22405a, 0x386080, 0x5a88a8], 7);   // grotto: wet teal-blue rock
export const ROCK_R = rampFrom([0x120814, 0x2a1228, 0x46203e, 0x6a3458, 0x905078], 7);   // thorn / heart: wine rock

const DUSK_SKY = [0x1c1036, 0x2e1650, 0x4c1e68, 0x74287a, 0x9e3680, 0xc44c88, 0xe46c90, 0xf6929c, 0xfcb6aa];
const COLD_SKY = [0x140f30, 0x22184a, 0x362268, 0x522e84, 0x74409a, 0x9a58ac, 0xc078b8, 0xe0a0c4, 0xf4c8d2];
const CAVE_SKY = [0x07050e, 0x0b0816, 0x100b1e, 0x150e26, 0x1a112e];
const GROT_SKY = [0x040a12, 0x06101c, 0x081626, 0x0a1c30, 0x0e2438];
const HEART_SKY = [0x0c0410, 0x18061a, 0x260a24, 0x3a1030, 0x50163a, 0x6a2044];

/** @type {Record<string, import('../core/art.js').Biome>} */
export const BIOMES1 = {
  glade: { open: true, sky: DUSK_SKY, haze: 0xd86a98, glow: [0.32, 0.78], far: [0x6a3a7e, 0x8a4c8e, 0xb06a9e], mid: [0x3a1e56, 0x522a6c, 0x6c3a80], near: [0x160c26, 0x24143a, 0x341e4c, 0x4a2c60],
    rock: ROCK, cap: MOSS, capMax: 4, key: { color: 0xffb4c4, intensity: 1.35, azimuth: 125, elevation: 32 }, amb: [0.16, 0.12, 0.24], ambFar: [0.36, 0.22, 0.4], trees: 'pine', crystals: 0, snow: 0, spores: 1,
    music: 'glade', ambience: 'forest' },
  thorn: { open: true, sky: DUSK_SKY, haze: 0xd8607e, glow: [0.7, 0.8], far: [0x6e3466, 0x8e4676, 0xb46484], mid: [0x3e1840, 0x58224e, 0x72305c], near: [0x180816, 0x281024, 0x3a1830, 0x502440],
    rock: ROCK_R, cap: MOSS, capMax: 3, key: { color: 0xffa8a8, intensity: 1.3, azimuth: 60, elevation: 30 }, amb: [0.17, 0.11, 0.18], ambFar: [0.38, 0.2, 0.3], trees: 'trunk', crystals: 0, snow: 0, spores: 1,
    music: 'thorn', ambience: 'forest' },
  canopy: { open: true, sky: COLD_SKY, haze: 0xc890c8, glow: [0.25, 0.85], far: [0x6a5498, 0x8a70b0, 0xb092c8], mid: [0x3a2a66, 0x4e3a80, 0x664e98], near: [0x140e2a, 0x221840, 0x302254, 0x42306a],
    rock: BARK, cap: SNOW, capMax: 6, key: { color: 0xffc4d8, intensity: 1.4, azimuth: 120, elevation: 34 }, amb: [0.16, 0.14, 0.28], ambFar: [0.36, 0.3, 0.48], trees: 'pine', crystals: 0, snow: 1, spores: 0,
    music: 'canopy', ambience: 'wind' },
  hollow: { open: false, sky: CAVE_SKY, haze: 0x2a1a48, glow: [0.85, 0.5], far: [0x1c1432, 0x241a3e, 0x2e2250], mid: [0x140e26, 0x1c1432, 0x261c42], near: [0x0c0818, 0x140e24, 0x1c1432, 0x261c42],
    rock: ROCK, cap: MOSS, capMax: 3, key: { color: 0xc0a0ff, intensity: 0.8, azimuth: 70, elevation: 40 }, amb: [0.15, 0.12, 0.24], ambFar: [0.24, 0.18, 0.36], trees: 'roots', crystals: 0.9, snow: 0, spores: 1,
    music: 'cave', ambience: 'cave' },
  shaft: { open: false, sky: CAVE_SKY, haze: 0x2a1e52, glow: [0.5, 0.1], far: [0x1e1636, 0x281e46, 0x342858], mid: [0x161030, 0x1e163c, 0x281e4c], near: [0x0c0818, 0x140e26, 0x1e1636, 0x2a2048],
    rock: ROCK, cap: SNOW, capMax: 3, key: { color: 0xb8b0ff, intensity: 0.7, azimuth: 95, elevation: 60 }, amb: [0.12, 0.11, 0.22], ambFar: [0.22, 0.2, 0.36], trees: 'roots', crystals: 0.7, snow: 0.4, spores: 0,
    shafts: { dir: [0.12, 1], color: 0xb8c8ff, intensity: 0.3 }, music: 'shaft', ambience: 'cave' },
  grotto: { open: false, sky: GROT_SKY, haze: 0x103a5a, glow: [0.5, 0.5], far: [0x0e2236, 0x142e46, 0x1c3c58], mid: [0x0a1828, 0x102236, 0x182e46], near: [0x060e18, 0x0a1624, 0x102034, 0x182c44],
    rock: ROCK_W, cap: null, capMax: 0, key: { color: 0x90d0ff, intensity: 0.5, azimuth: 90, elevation: 50 }, amb: [0.08, 0.13, 0.2], ambFar: [0.14, 0.24, 0.34], trees: 'crystal', crystals: 1.6, snow: 0, spores: 0,
    water: true, strand: ROCK_W[3], music: 'grotto', ambience: 'water' },
  shrine: { open: false, sky: CAVE_SKY, haze: 0x3a2a6a, glow: [0.5, 0.4], far: [0x221a40, 0x2c2250, 0x382c62], mid: [0x181230, 0x20183e, 0x2a204e], near: [0x0e0a1c, 0x16102a, 0x1e1638, 0x2a2048],
    rock: STONE, cap: MOSS, capMax: 2, key: { color: 0xc8b8ff, intensity: 0.6, azimuth: 90, elevation: 55 }, amb: [0.13, 0.12, 0.22], ambFar: [0.22, 0.2, 0.36], trees: 'crystal', crystals: 0.6, snow: 0, spores: 1,
    strand: ROCK_W[3], music: 'shrine', ambience: 'cave' },
  heart: { open: false, sky: HEART_SKY, haze: 0x6a1a48, glow: [0.5, 0.35], far: [0x3a1032, 0x4c1840, 0x60204c], mid: [0x260a22, 0x34102e, 0x441838], near: [0x10040e, 0x1c0818, 0x2a0e24, 0x3a1430],
    rock: ROCK_R, cap: THORN, capMax: 2, key: { color: 0xff9ab0, intensity: 0.75, azimuth: 90, elevation: 45 }, amb: [0.16, 0.08, 0.14], ambFar: [0.3, 0.12, 0.24], trees: 'roots', crystals: 0, snow: 0, spores: 1,
    music: 'heart', ambience: 'cave' },
};
