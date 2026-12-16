// @ts-check
// GLIMMERWOOD — the shared ramps (dark → light, unlit albedo) every stage's biomes and the game draw with.
// Their own module so the per-stage biome files (game/stageN/biomes.js) can use them while game/core/art.js merges
// those biomes (no import cycle). game/core/art.js re-exports all of them.
import { rampFrom } from '../../engine/pixelcore.js';

export const ROCK = rampFrom([0x0b0a1a, 0x1b1836, 0x2e2a56, 0x48447c, 0x6e68a4, 0x9890c8], 8);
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
// stage 3: molten rock (lava body, glow, furnace mouths, magma cracks) and ash (drifts, falling ash)
export const LAVA = rampFrom([0x420a04, 0x8e1c06, 0xd8460c, 0xff8c20, 0xffc858, 0xfff2c0], 7);
export const ASH = rampFrom([0x1e1818, 0x3a3030, 0x5a4e4a, 0x82726a, 0xaa9a8e], 6);
