// @ts-check
// GLIMMERWOOD — stage 3 (the Ashen Crown) biomes: Cinderroot Hollows, the Rootforge, Skyroot Crown, the Hollow Star.
// Merged into BIOMES by game/core/art.js before the palettes are built. Each names its painting recipe in `trees`
// (art.js roomStages: 'basalt' · 'gears' · 'isles' · 'void'); `extra` ramps go into the biome's palette.
// Shared tile contract: tiles of material 4 (rope bridge '='), 5/6 (lava 'l' / 'v') and 7 (shade-veil 'V') are never
// baked as rock / branches / thorns — LIFE draws the bridges, main.js the lava (EMBER/GOLD) and the veils; the bake only
// lets lava glow pool on the rock round it and on the back planes (biome field `lava`: the glow tones, dark → bright).
import { rampFrom } from '../../engine/pixelcore.js';
import { LAVA, ASH, WATER } from '../core/ramps.js';

// ---- Cinderroot Hollows: obsidian root caverns over magma -----------------------------------------------------------
const CINDER_SKY = [0x060305, 0x0a0407, 0x10060a, 0x18080b, 0x220b0b, 0x2e0f0b];
export const OBSIDIAN = rampFrom([0x070509, 0x140c14, 0x22141c, 0x342028, 0x4e2e34, 0x74443e], 7);   // glassy root-rock
export const GLOWROCK = [0x2c0e0c, 0x4a160e, 0x6e240e, 0x9a3a12, 0xc85a1a];                         // rock lit by lava, dark → hot

// ---- the Rootforge: bronze root-machinery, furnace light ------------------------------------------------------------
const FORGE_SKY = [0x070504, 0x0c0806, 0x120c08, 0x1a100a, 0x22150c];
export const IRONPLATE = rampFrom([0x0a0909, 0x161414, 0x24201e, 0x36302a, 0x4e443a, 0x6c5e4c], 7);  // riveted plate
export const BRONZE = rampFrom([0x2a1608, 0x56300e, 0x8a561c, 0xbc8634, 0xe8bc64, 0xfff0b0], 6);     // gears, lips, girders
export const FORGEGLOW = [0x2c1a0e, 0x46280f, 0x683812, 0x8e5016, 0xb46c1e];                       // bronze lit by the melt

// ---- Skyroot Crown: above the clouds at dawn ---------------------------------------------------------------------------
const DAWN_SKY = [0x1e1440, 0x2c1a54, 0x3e2066, 0x582874, 0x76307c, 0x983a80, 0xbc4c80, 0xdc6680, 0xf08a7c, 0xfab07a, 0xffd286, 0xffeab0];
export const ROOTWOOD = rampFrom([0x140a10, 0x28141a, 0x422220, 0x62342a, 0x8a4e36, 0xb4724a], 7);   // living root platforms
export const GOLDGRASS = rampFrom([0x3a2a0e, 0x6c5418, 0xa88a2c, 0xdcbc4a, 0xfee688], 6);
export const CLOUD = rampFrom([0x5e3e74, 0x8e5e8e, 0xc48ea2, 0xf0bcb4, 0xffe8d6], 6);               // violet belly → gold-lit top

// ---- the Hollow Star: a black sun in a star void, a mirror floor ---------------------------------------------------------
const VOID_SKY = [0x010103, 0x030208, 0x06040e, 0x0a0616, 0x0e081c];
export const MIRRORSTONE = rampFrom([0x05040a, 0x100c1c, 0x1c1630, 0x2c2448, 0x423866, 0x645694], 7);
export const CORONA = rampFrom([0x4a0c04, 0x9a2608, 0xe0601a, 0xffa040, 0xffd890, 0xfffae8], 7);
export const STARLIGHT = [0x2e2a44, 0x5c5880, 0xa8a4d0, 0xf4f2ff];

/** @type {Record<string, import('../core/art.js').Biome>} */
export const BIOMES3 = {
  cinder: { open: false, sky: CINDER_SKY, haze: 0x3a1410, glow: [0.5, 0.9], far: [0x2a1212, 0x3a1814, 0x4e2016], mid: [0x180a0c, 0x24100f, 0x341612], near: [0x080406, 0x10080a, 0x1a0c0e, 0x261212],
    rock: OBSIDIAN, cap: ASH, capMax: 2, key: { color: 0xff9a5a, intensity: 0.7, azimuth: 90, elevation: 70 }, amb: [0.13, 0.07, 0.07], ambFar: [0.26, 0.12, 0.1],
    trees: 'basalt', crystals: 0, snow: 0, spores: 0, strand: OBSIDIAN[2], glowRamp: LAVA, glowColor: 0xff6a24, lava: GLOWROCK, ledge: OBSIDIAN, ledgeBody: 3, rockLight: { gloss: 0.4, receive: 0.9 },
    extra: [LAVA, GLOWROCK, ASH], env: { bloom: { halo: 0, threshold: 0.78, strength: 0.8 } }, music: 'cinder', ambience: 'fire' },
  forge: { open: false, sky: FORGE_SKY, haze: 0x3a2614, glow: [0.5, 0.6], far: [0x2c2014, 0x3a2a1a, 0x4c3822], mid: [0x1a120c, 0x261a10, 0x382616], near: [0x0a0706, 0x140e0a, 0x1e150e, 0x2c1e12],
    rock: IRONPLATE, cap: BRONZE, capMax: 1, key: { color: 0xffb478, intensity: 0.6, azimuth: 95, elevation: 60 }, amb: [0.12, 0.09, 0.07], ambFar: [0.24, 0.17, 0.11],
    trees: 'gears', crystals: 0, snow: 0, spores: 0, strand: IRONPLATE[3], glowRamp: LAVA, glowColor: 0xff8030, lava: FORGEGLOW, ledge: BRONZE, ledgeBody: 2,
    rockLight: { gloss: 0.35, receive: 0.85 }, extra: [LAVA, FORGEGLOW, WATER], env: { bloom: { halo: 0, threshold: 0.8, strength: 0.75 } }, music: 'forge', ambience: 'forge' },
  skyroot: { open: true, sky: DAWN_SKY, haze: 0xe08a90, glow: [0.72, 0.62], far: [0xa0587e, 0xbc6c88, 0xd88a94], mid: [0x52284e, 0x6c3460, 0x8a4470], near: [0x1c0c1e, 0x2c1428, 0x401c32, 0x582840],
    rock: ROOTWOOD, cap: GOLDGRASS, capMax: 3, key: { color: 0xffc890, intensity: 1.35, azimuth: 60, elevation: 22 }, amb: [0.18, 0.12, 0.2], ambFar: [0.42, 0.28, 0.4],
    trees: 'isles', crystals: 0, snow: 0, spores: 0, strand: ROOTWOOD[3], glowRamp: LAVA, glowColor: 0xffb060, clouds: CLOUD,
    extra: [CLOUD, GOLDGRASS, LAVA], env: { gi: { sky: [0.16, 0.1, 0.14] } }, music: 'skyroot', ambience: 'sky' },
  eclipse: { open: false, sky: VOID_SKY, haze: 0x140c26, glow: [0.5, 0.34], far: [0x1c1838, 0x2a2450, 0x3e3670], mid: [0x100e22, 0x1a1634, 0x2a2450], near: [0x060410, 0x0c0918, 0x141026, 0x221c3c],
    rock: MIRRORSTONE, cap: null, capMax: 0, key: { color: 0xffa060, intensity: 0.6, azimuth: 90, elevation: 40 }, amb: [0.15, 0.12, 0.21], ambFar: [0.18, 0.13, 0.25],
    trees: 'void', crystals: 0, snow: 0, spores: 0, strand: MIRRORSTONE[3], glowRamp: CORONA, glowColor: 0xffa050, ledge: MIRRORSTONE, ledgeBody: 3, stars: STARLIGHT,
    mirror: { reflect: 0.8, receive: 0.3, gloss: 0.75 }, extra: [CORONA, STARLIGHT], env: { bloom: { halo: 0, threshold: 0.75, strength: 0.9 } }, music: 'eclipse', ambience: 'deep' },
};
