// @ts-check
// GLIMMERWOOD — the living-world layer (AGENTS.md "Living-world layer"). One pixelcore createLife per room, with ONE wind,
// built procedurally from the room's rows and its biome (seeded by the room id), so every room of every stage gains
// life without touching a rooms file: grass / reeds / sprouts on exposed floor tops, roots / vines / chains / glowing
// bead strands and moss fringes from ceilings, banners (cloth) in the forge and the sky crown, hanging lanterns that
// are real lights, critters (birds, bats, fish, insects), ambient particles (ash, embers, lava sparks, spores,
// bubbles, petals) and the ROPE BRIDGES: every horizontal run of '=' tiles is a plank deck on a sprung load curve
// under two verlet rope handrails (createSpan sim), pinned to posts at both ends, dipping under Lumen and swaying in
// the wind. Purely visual: collision and progression stay CORE's (the '=' run is a fixed ONE-WAY line; the drawn
// deck stays within ~3 px of it).
//
//   const LIFE = createWorldLife({ app, W, H });
//   enterRoom end: LIFE.enter(ctx)  · play(): LIFE.update(dt, ctx) after CTL.update · render(): LIFE.draw(r, ctx) after
//   the hero / foes, before the particles · heroEvent / slam / hits: LIFE.event(type, { x, y, vx?, fall?, dir? })
//   start of every enterRoom / respawn: LIFE.leave()
// ctx = main.js LCTX { R, MAP, WORLD, cam, hero: { body, ctl }, foes, boss, …, env }; read here: R MAP cam hero foes boss env.
// Never throws: any failure turns the layer off for the room (one console warning) and the game runs on without it.
import {
  createLife, createWind, createParticles, defineEmitters, createCollider, createBlades, createStrands, createFringe,
  createSpan, createHanger, createNet, createCritters, makeStyle, Z,
} from '../../engine/pixelcore.js';
import { ROCK, SNOW, MOSS, BARK, THORN, CRYSTAL, BLIGHT, EMBER, GOLD, STONE, WATER } from './ramps.js';
import { TILE_CHARS as TILES } from './art.js';     // tile chars of the legend (anything else is a mark)

const T = 8;                                         // tile px
const MAX_GRASS = 34, MAX_HANG = 22, MAX_FRINGE = 8;   // kit budgets per room (culling keeps the cost to the view)

// ---- small helpers -------------------------------------------------------------------------------------------
/** @param {string} s */
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000 + 1; }
/** mulberry32: a seeded rng in [0, 1) @param {number} seed */
function rngOf(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => (v < a ? a : v > b ? b : v);
/** four tones of a ramp from index i0 up (clamped), dark → light @param {number[] | null | undefined} r @param {number} [i0] */
function tones(r, i0 = 1) {
  if (!r || !r.length) return [STONE[1], STONE[2], STONE[3], STONE[4]];
  const o = [];
  for (let k = 0; k < 4; k++) o.push(r[clamp(i0 + k, 0, r.length - 1)]);
  return o;
}
/** the options without their undefined fields (a kit spreads its preset under them) @param {Record<string, any>} o */
const opts = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
const isRamp = (/** @type {any} */ v) => Array.isArray(v) && v.length >= 3 && typeof v[0] === 'number';

// ---- the recipe of a biome: what lives where -------------------------------------------------------------------
/**
 * @param {string} id biome id @param {any} b biome def
 * @returns {any} { wind: [x, gust], grass, hang, fringe, birds, bats, insects, fish, bubbles, ash, embers, petals, spores, chains, lanterns, banners }
 */
function recipeOf(id, b) {
  const cap = isRamp(b.cap) ? b.cap : null, rock = isRamp(b.rock) ? b.rock : ROCK, near = isRamp(b.near) ? b.near : ROCK;
  const glow = isRamp(b.glowRamp) ? b.glowRamp : null, stalk = isRamp(b.stalk) ? b.stalk : null;
  const birdCols = [near[Math.min(1, near.length - 1)], near[0], rock[Math.min(3, rock.length - 1)]];
  const batCols = [BLIGHT[1], BLIGHT[0], BLIGHT[3]];
  /** @type {any} */
  const P = {
    wind: b.open ? [16, 24] : [4, 8], grass: null, hang: null, fringe: null, birds: null, bats: null, insects: null,
    fish: b.water ? { colors: [WATER[4], WATER[3], WATER[5]], emis: 0 } : null, bubbles: !!b.water, ash: 0, embers: false, petals: null,
    spores: null, chains: null, lanterns: 0, banners: null, poles: null,
  };
  switch (id) {
    case 'glade':
      P.grass = { preset: 'grass', colors: tones(MOSS, 2), cover: 0.75, density: 1.3 };
      P.hang = { preset: 'vine', colors: tones(MOSS, 0), cover: 0.25, len: [8, 20] };
      P.birds = { colors: birdCols }; P.petals = { colors: [THORN[4], THORN[3]], rate: 0.7 };
      break;
    case 'thorn':
      P.grass = { preset: 'grass', colors: tones(MOSS, 2), cover: 0.45 };
      P.hang = { preset: 'vine', colors: tones(THORN, 0), cover: 0.25, len: [8, 18] };
      P.birds = { colors: birdCols }; P.petals = { colors: [THORN[4], THORN[3]], rate: 0.5 };
      break;
    case 'canopy':   // the canopy has its own snow: no second snowfall here
      P.grass = { preset: 'sprouts', colors: tones(SNOW, 0), cover: 0.35 };
      P.fringe = { preset: 'icicle', colors: tones(SNOW, 1), cover: 0.25 };
      P.birds = { colors: birdCols }; P.wind = [18, 28];
      break;
    case 'cave': case 'hollow':
      P.grass = { preset: 'sprouts', colors: tones(MOSS, 1), cover: 0.35 };
      P.hang = { preset: 'root', colors: tones(BARK, 0), cover: 0.4, len: [10, 28] };
      P.fringe = { preset: 'moss', colors: tones(MOSS, 0), cover: 0.25 };
      P.bats = { colors: batCols };
      break;
    case 'shaft':
      P.hang = { preset: 'root', colors: tones(BARK, 0), cover: 0.3, len: [10, 26] };
      P.fringe = { preset: 'icicle', colors: tones(SNOW, 1), cover: 0.3 };
      P.bats = { colors: batCols };
      break;
    case 'grotto':
      P.hang = { preset: 'beads', colors: tones(CRYSTAL, 0), cover: 0.25, len: [8, 20], glow: CRYSTAL[4] };
      P.bats = { colors: batCols };
      P.fish = { colors: [CRYSTAL[3], CRYSTAL[2], CRYSTAL[4]], emis: 40 };
      break;
    case 'shrine':
      P.grass = { preset: 'sprouts', colors: tones(MOSS, 1), cover: 0.3 };
      P.hang = { preset: 'vine', colors: tones(MOSS, 0), cover: 0.3, len: [8, 22] };
      P.insects = { colors: [GOLD[3], GOLD[2], GOLD[4]], emis: 120, count: 4 };
      break;
    case 'heart':
      P.hang = { preset: 'root', colors: tones(THORN, 0), cover: 0.35, len: [10, 30] };
      break;
    case 'mire':
      P.grass = { preset: 'reeds', colors: stalk ? [stalk[1], stalk[2], cap ? cap[3] : stalk[3], stalk[3]] : tones(cap || MOSS, 1), cover: 0.65, density: 1.3 };
      P.hang = { preset: 'beads', colors: tones(glow || MOSS, 0), cover: 0.35, len: [10, 26], glow: glow ? glow[4] : MOSS[4] };
      P.insects = { colors: glow ? [glow[3], glow[2], glow[4]] : [MOSS[4], MOSS[3], MOSS[4]], emis: 150, count: 5 };
      P.spores = { colors: glow ? [glow[4], glow[3]] : [MOSS[4], MOSS[3]] };
      P.wind = [5, 8];
      break;
    case 'temple':
      P.grass = { preset: 'sprouts', colors: tones(cap || MOSS, 1), cover: 0.2 };
      P.fringe = { preset: 'moss', colors: tones(cap || MOSS, 0), cover: 0.35 };
      break;
    case 'spire':
      P.grass = { preset: 'grass', colors: tones(cap || MOSS, 1), cover: 0.75, height: 9, stiff: 50, density: 1.3 };
      P.birds = { colors: birdCols }; P.wind = [30, 40];
      break;
    case 'abyss':
      P.hang = { preset: 'beads', colors: tones(glow || CRYSTAL, 0), cover: 0.18, len: [10, 30], glow: glow ? glow[4] : CRYSTAL[4] };
      P.fish = { colors: glow ? [glow[3], glow[1], glow[4]] : [CRYSTAL[2], CRYSTAL[1], CRYSTAL[4]], emis: 70 };
      break;
    case 'cinder':
      P.grass = { preset: 'sprouts', colors: cap ? [cap[1], cap[2], cap[Math.min(3, cap.length - 1)], EMBER[1]] : [rock[1], rock[Math.min(3, rock.length - 1)], EMBER[0], EMBER[1]], cover: 0.4 };
      P.hang = { preset: 'root', colors: [BARK[0], BARK[1], rock[Math.min(2, rock.length - 1)], EMBER[1]], cover: 0.35, len: [10, 28] };
      P.bats = { colors: [BLIGHT[1], BLIGHT[0], EMBER[2]] };
      P.ash = 7; P.embers = true; P.wind = [6, 10];
      break;
    case 'forge':
      P.chains = { colors: cap ? tones(cap, 0) : [STONE[0], STONE[1], GOLD[0], GOLD[1]], cover: 0.35, len: [14, 40] };
      P.lanterns = 3;
      P.banners = { colors: [THORN[1], THORN[2], GOLD[1], GOLD[2]], count: 3 };
      P.ash = 2; P.embers = true; P.wind = [3, 6];
      break;
    case 'skyroot':
      P.grass = { preset: 'grass', colors: cap ? tones(cap, 1) : [GOLD[0], GOLD[1], GOLD[2], GOLD[3]], cover: 0.75, height: 8, density: 1.2 };
      P.hang = { preset: 'root', colors: tones(BARK, 0), cover: 0.45, len: [10, 30] };
      P.birds = { colors: birdCols }; P.petals = { colors: [GOLD[4], GOLD[3]], rate: 0.45 };
      P.poles = { colors: [THORN[1], THORN[2], GOLD[2], GOLD[3]], count: 2 };
      P.wind = [22, 32];
      break;
    case 'eclipse':
      P.wind = [2, 4];
      break;
    default:     // an unknown biome: grass where it is open, sprouts and roots where it is a cave
      if (b.open) { P.grass = { preset: 'grass', colors: tones(cap || MOSS, 1), cover: 0.5 }; P.birds = { colors: birdCols }; }
      else { P.grass = { preset: 'sprouts', colors: tones(cap || MOSS, 1), cover: 0.3 }; P.hang = { preset: 'root', colors: tones(BARK, 0), cover: 0.3, len: [10, 24] }; }
  }
  return P;
}

// ---- the grid read: floor tops, ceilings, water pools, lava and bridge runs ------------------------------------
/** @param {string[]} rows */
function scanRows(rows) {
  const h = rows.length, w = h ? rows[0].length : 0;
  const ch = (/** @type {number} */ tx, /** @type {number} */ ty) => (ty < 0 || ty >= h || tx < 0 || tx >= w ? '#' : rows[ty][tx] || '.');
  const tileOf = (/** @type {string} */ c) => (TILES.includes(c) ? c : '.');   // a mark stands in an empty tile
  const empty = (/** @type {number} */ tx, /** @type {number} */ ty) => { const c = tileOf(ch(tx, ty)); return c === '.' || c === ' '; };
  const busy = (/** @type {number} */ tx, /** @type {number} */ ty) => 'DEGRUZPA'.includes(ch(tx, ty));   // doors, lifts, gates, crushers, updrafts, braziers, start, shrine
  /** @type {Array<{ tx0: number, tx1: number, ty: number }>} */ const floors = [], ceils = [], lava = [], bridges = [];
  for (let ty = 0; ty < h; ty++) {
    let f0 = -1, c0 = -1, l0 = -1, b0 = -1;
    for (let tx = 0; tx <= w; tx++) {
      const c = tx < w ? ch(tx, ty) : '';
      const floor = c === '#' && ty > 1 && empty(tx, ty - 1) && empty(tx, ty - 2) && !busy(tx, ty - 1) && !busy(tx, ty - 2);
      const ceil = c === '#' && ty < h - 2 && empty(tx, ty + 1) && empty(tx, ty + 2) && !busy(tx, ty + 1) && !busy(tx, ty + 2);
      const lv = c === 'v' || (c === 'l' && ty > 0 && ch(tx, ty - 1) !== 'l' && ch(tx, ty - 1) !== 'v');
      const br = c === '=';
      if (floor && f0 < 0) f0 = tx; if (!floor && f0 >= 0) { floors.push({ tx0: f0, tx1: tx - 1, ty }); f0 = -1; }
      if (ceil && c0 < 0) c0 = tx; if (!ceil && c0 >= 0) { ceils.push({ tx0: c0, tx1: tx - 1, ty }); c0 = -1; }
      if (lv && l0 < 0) l0 = tx; if (!lv && l0 >= 0) { lava.push({ tx0: l0, tx1: tx - 1, ty }); l0 = -1; }
      if (br && b0 < 0) b0 = tx; if (!br && b0 >= 0) { bridges.push({ tx0: b0, tx1: tx - 1, ty }); b0 = -1; }
    }
  }
  /** empty tiles below (tx, ty) before the next non-empty one, up to max @param {number} tx @param {number} ty @param {number} max */
  const clearBelow = (tx, ty, max) => { let n = 0; while (n < max && empty(tx, ty + 1 + n)) n++; return n; };
  return { w, h, ch, empty, floors, ceils, lava, bridges, clearBelow };
}

// ---- the rope bridge: a plank deck on a sprung load curve + two verlet handrails --------------------------------
const DECK_Z = Z.SURFACE - 0.012, POST_Z = Z.SURFACE - 0.014;
/** in front of the baked play plane (its caps and rims), behind the actors */
const KIT_Z = Z.SURFACE - 0.01, CRIT_Z = Z.SURFACE - 0.016;
/**
 * @param {{ x0: number, x1: number, y: number, wood: number[], rope: number[], open: boolean }} o
 *   x0 / x1: the run's left / right px, y: the collision line (the tiles' top)
 */
function createBridgeDeck(o) {
  const x0 = o.x0, x1 = o.x1, y0 = o.y, span = Math.max(8, x1 - x0);
  const s0 = Math.min(1, span / 48);                 // rest sag at mid-span (px): a taut deck
  const DIP = 1.9;                                   // px under a standing load (L = 1); the spring overshoots to ~3
  const n = Math.max(2, Math.floor(span / 4)), dy = new Int8Array(n);
  const bounds = new Float32Array([x0 - 6, y0 - 14, span + 12, 22]), stat = new Float32Array(2);
  const ST = makeStyle({ z: DECK_Z, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' });
  const SP = makeStyle({ z: POST_Z, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' });
  const AT = new Float32Array(2);
  /** @type {any} */ let rail = null;
  const k = { L: 0, V: 0, uh: 0.5, foes: new Float32Array(4), nf: 0, heave: 0, was: false };
  /** the deck's offset below the line at u (px, unrounded) @param {number} u */
  const offAt = (u) => {
    const b = 4 * u * (1 - u), L = k.L;
    const tri = u <= k.uh ? (k.uh > 0 ? u / k.uh : 1) : (k.uh < 1 ? (1 - u) / (1 - k.uh) : 1);
    let d = s0 * b * (1 - 0.6 * clamp(L, 0, 1)) + DIP * L * tri + k.heave * b;
    for (let i = 0; i < k.nf; i++) { const uf = k.foes[i], tf = u <= uf ? (uf > 0 ? u / uf : 1) : (uf < 1 ? (1 - u) / (1 - uf) : 1); d += DIP * 0.6 * tf; }
    return clamp(d, -1, 3.2);
  };
  const kit = {
    kind: 'bridge', bounds, stat, reactive: true, x0, x1, y: y0,
    /** set by the layer each tick: is the hero on the deck, and where (u), the foes on it */
    load: { on: false, u: 0.5 },
    /** a landing on the deck: a kick of the spring @param {number} v */
    kick(v) { k.V += clamp(v, 0, 9); },
    setRail(/** @type {any} */ r) { rail = r; },
    /** the deck offset at world x (whole px): for anyone who wants the drawn deck @param {number} x */
    deckAt(x) { const i = clamp(Math.floor((x - x0) / 4), 0, n - 1); return y0 + dy[i]; },
    update(/** @type {number} */ dt, /** @type {any} */ ctx) {
      const on = kit.load.on, tgt = on ? 1 : 0;
      if (on) k.uh += (clamp(kit.load.u, 0.02, 0.98) - k.uh) * Math.min(1, dt * 14);
      // the load spring: f = 3 Hz, z = 0.3 (a bounce on landing, settles in about a second)
      const w = Math.PI * 2 * 3, acc = -w * w * (k.L - tgt) - 2 * 0.3 * w * k.V;
      k.V += acc * dt; k.L = clamp(k.L + k.V * dt, -0.4, 1.7);
      const wa = ctx && ctx.wind ? ctx.wind.at((x0 + x1) * 0.5, y0) : 0;
      k.heave = o.open ? wa * 0.7 * (1 - clamp(k.L, 0, 1)) : 0;
      let moved = 0;
      for (let i = 0; i < n; i++) { const v = Math.round(offAt((i * 4 + 1.5) / span)); if (v !== dy[i]) { dy[i] = v; moved++; } }
      stat[0] = moved;
      if (on && !k.was) stat[1]++;
      k.was = on;
      k.nf = 0;
    },
    draw(/** @type {any} */ b, /** @type {any} */ _ctx, /** @type {number} */ pass) {
      if (pass !== 0) return;
      const wd = o.wood, rp = o.rope;
      // posts at both ends: a dark shaft with a lit edge and a cap
      b.style(SP);
      for (const px of [x0 - 2, x1]) {
        b.rect(px, y0 - 10, 2, 13, wd[0]); b.rect(px + (px < x0 ? 0 : 1), y0 - 10, 1, 12, wd[1]); b.rect(px - 1 + (px < x0 ? 0 : 1), y0 - 11, 2, 1, wd[2]);
      }
      b.style(ST);
      // suspenders from the back rail to the deck, every 8 px
      if (rail) {
        for (let x = x0 + 6; x < x1 - 3; x += 8) {
          rail.at((x - x0) / span, AT);
          const ry = Math.floor(AT[1]) + 1, dyv = y0 + dy[clamp(Math.floor((x - x0) / 4), 0, n - 1)];
          if (dyv - ry > 1) b.rect(Math.floor(AT[0]), ry, 1, dyv - ry, rp[0]);
        }
      }
      // planks (3 px, a 1 px gap), lit top row, the binding rope under them
      for (let i = 0; i < n; i++) {
        const x = x0 + i * 4, y = y0 + dy[i], wv = i === n - 1 ? Math.min(3, x1 - x) : 3;
        if (wv <= 0) continue;
        b.rect(x, y, wv, 1, (i * 7) % 5 === 0 ? wd[3] : wd[2]);
        b.rect(x, y + 1, wv, 1, wd[1]);
        b.rect(x, y + 2, 4, 1, rp[0]);
      }
    },
  };
  return kit;
}

// ---- static dressing: banner poles and rods (rects, drawn every frame, culled as one kit per room) ---------------
function createDressing() {
  /** @type {number[]} */ const rects = [];   // x, y, w, h, colour
  const bounds = new Float32Array([Infinity, Infinity, Infinity, Infinity]), stat = new Float32Array(2);
  const ST = makeStyle({ z: KIT_Z + 0.002, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' });
  return {
    kind: 'dressing', bounds, stat, rects,
    add(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ c) { rects.push(x, y, w, h, c); },
    update() {},
    draw(/** @type {any} */ b, /** @type {any} */ _c, /** @type {number} */ pass) {
      if (pass !== 0 || !rects.length) return;
      b.style(ST);
      for (let i = 0; i < rects.length; i += 5) b.rect(rects[i], rects[i + 1], rects[i + 2], rects[i + 3], rects[i + 4]);
    },
  };
}

// ---- the layer -------------------------------------------------------------------------------------------------
/**
 * @param {{ app?: any, W?: number, H?: number }} [o]
 */
export function createWorldLife(o = {}) {
  const W = o.W ?? 480, H = o.H ?? 270;
  /** @type {any} */ let L = null, PS = null, EM = null, WIND = null, COL = null, ENV = null, DRESS = null;
  /** @type {any[]} */ let BRIDGES = [], BEADS = [], LAVA = [], AMB = [];
  /** @type {any} */ let REC = null;
  let broken = false, room = '', biomeId = '', tickN = 0;
  let sparkT = 0, rnd = rngOf(1);
  const perf = { upd: 0, draw: 0, n: 0, peak: 0, kits: 0, build: 0 };
  /** particle draw styles (alpha / add in fx, solid in the batch) */
  const PSTY = {
    solid: makeStyle({ z: Z.PROP - 0.02, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' }),
    alpha: { blend: 'alpha', lit: false, gain: 1, z: 0 },
    add: { blend: 'add', lit: false, gain: 1.15, z: 0 },
  };
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  /** @param {string} where @param {any} err */
  const fail = (where, err) => {
    if (!broken) { try { console.warn(`[life] ${where} failed in room ${room}: ${err && err.message ? err.message : err}`); } catch (_) { /* */ } }
    broken = true;
  };

  /** the room's kits, from its rows and biome @param {any} ctx */
  function build(ctx) {
    const R = ctx.R, def = R.def || {}, b = R.biome || {}, rows = /** @type {string[]} */ (def.rows || []);
    if (!rows.length) return;
    room = R.id || ''; biomeId = R.biomeId || def.biome || '';
    const seed = hashStr(room || 'room');
    rnd = rngOf(seed);
    REC = recipeOf(biomeId, b);
    const G = scanRows(rows), pxW = G.w * T, pxH = G.h * T;
    WIND = createWind({ x: REC.wind[0], gust: REC.wind[1], seed });
    PS = createParticles({ capacity: 640, seed });
    const ashC = biomeId === 'forge' ? [STONE[3], STONE[2]] : [STONE[3], STONE[2], ROCK[3]];
    EM = defineEmitters(PS, {
      embers: { colors: [EMBER[4], EMBER[3], EMBER[2]], rate: 0.9 },
      sparks: { colors: [EMBER[4], EMBER[3], EMBER[2]] },
      ash: { colors: ashC, rate: Math.max(0.5, REC.ash || 1), area: [W + 120, H], alpha: [0, 0.65, 0.65, 0] },
      dust: { colors: [STONE[3], STONE[2]] },
      spores: { colors: REC.spores ? REC.spores.colors : [MOSS[4], MOSS[3]], rate: 0.5, area: [40, 6] },
      bubbles: { colors: [WATER[5], WATER[4]], rate: 0.45, life: [0.8, 1.3], area: [10, 2] },
      petals: { colors: REC.petals ? REC.petals.colors : [THORN[4], THORN[3]], rate: REC.petals ? REC.petals.rate : 0.5, area: [W + 120, 6] },
    });
    // a collider over the room's live tilemap, for particles and critter perches
    COL = createCollider({ tilemap: ctx.MAP || null });
    L = createLife({ wind: WIND, particles: PS, collider: COL, emit: EM, view: [W, H], seed, maxLights: 4 });
    DRESS = L.add(createDressing());
    const inBounds = (/** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < pxW && y < pxH;

    // grass / reeds / sprouts on exposed floor tops: patches of 2-5 tiles with gaps (clusters, not speckle)
    let nG = 0;
    if (REC.grass) {
      const gr = REC.grass;
      for (const f of G.floors) {
        let tx = f.tx0;
        while (tx <= f.tx1 && nG < MAX_GRASS) {
          const len = 2 + Math.floor(rnd() * 4), gap = 1 + Math.floor(rnd() * 3);
          const a = tx, e = Math.min(f.tx1, tx + len - 1);
          tx = e + 1 + gap;
          if (e - a < 1 || rnd() > gr.cover) continue;
          const x = a * T + 1, w = (e - a + 1) * T - 2;
          L.add(createBlades(opts({ x, y: f.ty * T, w, preset: gr.preset, colors: gr.colors, seed: seed + nG, density: gr.density ?? 1,
            height: gr.height, stiff: gr.stiff, front: gr.preset === 'reeds' ? 0.2 : 0.15, z: KIT_Z })));
          nG++;
        }
      }
    }
    // ceilings: roots / vines / beads (strand curtains), moss / icicle fringes, forge chains + lanterns + banners
    let nH = 0, nF = 0, nLan = 0, nBan = 0;
    const ceils = G.ceils.slice();
    for (const c of ceils) {
      let tx = c.tx0;
      while (tx <= c.tx1) {
        const len = 1 + Math.floor(rnd() * 3), gap = 1 + Math.floor(rnd() * 4);
        const a = tx, e = Math.min(c.tx1, tx + len - 1);
        tx = e + 1 + gap;
        const mid = (a + e) >> 1, clear = G.clearBelow(mid, c.ty, 10), y = (c.ty + 1) * T;
        if (clear < 3) continue;
        const roll = rnd();
        // forge: lanterns (real lights), banners, chains
        if (REC.lanterns && nLan < REC.lanterns && clear >= 5 && roll < 0.16) {
          const lx = mid * T + 4, ll = Math.round(10 + rnd() * Math.min(22, clear * T - 34));
          L.add(createHanger(opts({ x: lx, y, len: ll, preset: 'lantern', chain: 'chain', colors: [STONE[0], STONE[1], GOLD[1], EMBER[3]],
            z: KIT_Z, light: { color: 0xffb468, radius: 72, intensity: 0.85, model: 'steady', soft: true, palette: [...EMBER, ...GOLD, ...STONE] } })));
          nLan++; continue;
        }
        if (REC.banners && nBan < REC.banners.count && clear >= 6 && roll < 0.32) {
          const bx = a * T + 1, bw = 9, bh = Math.round(18 + rnd() * 8);
          DRESS.add(bx - 2, y, bw + 4, 1, STONE[1]);
          L.add(createNet(opts({ x: bx, y: y + 1, w: bw, h: bh, preset: 'banner', colors: REC.banners.colors, seed: seed + 50 + nBan, z: KIT_Z })));
          nBan++; continue;
        }
        if (REC.chains && nH < MAX_HANG && roll < REC.chains.cover) {
          const cl = Math.round(clamp(REC.chains.len[0] + rnd() * (REC.chains.len[1] - REC.chains.len[0]), 8, clear * T - 22));
          L.add(createStrands(opts({ x: a * T + 3, y, w: (e - a) * T + 2, len: cl, preset: 'chain', colors: REC.chains.colors, seed: seed + 100 + nH, nodes: 6, z: KIT_Z })));
          nH++; continue;
        }
        if (REC.fringe && nF < MAX_FRINGE && roll < REC.fringe.cover * 0.6) {
          L.add(createFringe(opts({ x: a * T, y, w: (e - a + 1) * T, len: REC.fringe.preset === 'icicle' ? 6 : 5 + Math.floor(rnd() * 5), preset: REC.fringe.preset, colors: REC.fringe.colors, seed: seed + 200 + nF, z: KIT_Z })));
          nF++; continue;
        }
        if (REC.hang && nH < MAX_HANG && roll < REC.hang.cover) {
          const hl = Math.round(clamp(REC.hang.len[0] + rnd() * (REC.hang.len[1] - REC.hang.len[0]), 6, clear * T - 22));
          if (hl < 6) continue;
          const single = e === a && rnd() < 0.5;
          const kit = L.add(createStrands(opts({ x: single ? a * T + 4 : a * T + 1, y, w: single ? 0 : (e - a + 1) * T - 2, len: hl, preset: REC.hang.preset, colors: REC.hang.colors,
            seed: seed + 300 + nH, nodes: 5, leaves: REC.hang.preset === 'beads' ? 0.7 : undefined, loops: 0, z: KIT_Z })));
          if (REC.hang.glow) BEADS.push(kit);
          nH++;
        }
      }
    }
    // banner poles on the sky crown's floor tops: a pole, a cross-bar, a cloth that flies in the wind
    if (REC.poles) {
      const runs = G.floors.filter((f) => f.tx1 - f.tx0 >= 3);
      for (let i = 0; i < REC.poles.count && runs.length; i++) {
        const f = runs.splice(Math.floor(rnd() * runs.length), 1)[0];
        const tx = f.tx0 + 1 + Math.floor(rnd() * (f.tx1 - f.tx0 - 1)), px = tx * T + 3, top = f.ty * T - 34;
        if (!G.empty(tx, f.ty - 5) || !inBounds(px, top)) continue;
        DRESS.add(px, top, 2, 34, BARK[1]); DRESS.add(px, top, 1, 34, BARK[2]); DRESS.add(px - 1, top - 1, 4, 1, GOLD[2]);
        DRESS.add(px + 2, top + 2, 11, 1, BARK[2]);
        L.add(createNet(opts({ x: px + 3, y: top + 3, w: 9, h: 16, preset: 'banner', colors: REC.poles.colors, seed: seed + 400 + i, z: KIT_Z })));
      }
    }
    // rope bridges: every run of '=' tiles
    for (const br of G.bridges) {
      const x0 = br.tx0 * T, x1 = (br.tx1 + 1) * T, y = br.ty * T, span = x1 - x0;
      const deck = L.add(createBridgeDeck({ x0, x1, y, wood: [BARK[2], BARK[3], BARK[4], GOLD[1]], rope: [GOLD[0], GOLD[1], GOLD[2]], open: !!b.open }));
      const sag = clamp(span / 18, 2, 7);
      const rail = L.add(createSpan(opts({ x0: x0 - 1, y0: y - 10, x1: x1 + 1, y1: y - 10, sag, preset: 'rope', sim: true, colors: [GOLD[0], GOLD[1], GOLD[2], GOLD[2]],
        z: DECK_Z + 0.004, seed: seed + 500, dangle: Math.round(span / 40), fray: 2 })));
      L.add(createSpan(opts({ x0: x0 - 1, y0: y - 7, x1: x1 + 1, y1: y - 7, sag: sag * 0.8, preset: 'rope', sim: true, colors: [GOLD[0], GOLD[1], GOLD[1], GOLD[2]],
        z: Z.HERO - 0.02, front: 1, seed: seed + 501, dangle: 0, fray: 0 })));
      deck.setRail(rail);
      BRIDGES.push(deck);
    }
    // critters
    const pools = (R.pools || []).filter((/** @type {any} */ p) => p && p.w >= 40 && p.h >= 16);
    const start = (R.grid && R.grid.marks && R.grid.marks.get && (R.grid.marks.get('P') || [])[0]) || null;
    const farFromStart = (/** @type {number} */ x, /** @type {number} */ y) => !start || Math.abs(start.x - x) > 48 || Math.abs(start.y - y) > 32;
    if (REC.birds) {
      const runs = G.floors.filter((f) => f.tx1 - f.tx0 >= 3);
      for (let i = 0; i < 2 && runs.length; i++) {
        const f = runs.splice(Math.floor(rnd() * runs.length), 1)[0];
        const n = 2 + Math.floor(rnd() * 3), x = (f.tx0 + 1) * T + Math.floor(rnd() * Math.max(1, (f.tx1 - f.tx0 - 2) * T - n * 9)), y = f.ty * T;
        if (!farFromStart(x, y)) continue;
        /** @type {number[][]} */ const spots = [];
        for (let k = 0; k < n; k++) spots.push([x + k * (7 + Math.floor(rnd() * 5)), y]);
        L.add(createCritters(opts({ spots, preset: 'birds', colors: REC.birds.colors, perch: 'top', seed: seed + 600 + i, scare: 52, z: CRIT_Z })));
      }
    }
    if (REC.bats) {
      const runs = G.ceils.filter((c) => c.tx1 - c.tx0 >= 2 && G.clearBelow(c.tx0 + 1, c.ty, 6) >= 4);
      for (let i = 0; i < 2 && runs.length; i++) {
        const c = runs.splice(Math.floor(rnd() * runs.length), 1)[0];
        const n = 2 + Math.floor(rnd() * 2), x = c.tx0 * T + 4, y = (c.ty + 1) * T;
        /** @type {number[][]} */ const spots = [];
        for (let k = 0; k < n; k++) spots.push([Math.min((c.tx1 + 1) * T - 3, x + k * 6), y]);
        L.add(createCritters(opts({ spots, preset: 'bats', colors: REC.bats.colors, perch: 'under', seed: seed + 700 + i, scare: 48, z: CRIT_Z })));
      }
    }
    if (REC.insects) {
      const runs = G.floors.filter((f) => f.tx1 - f.tx0 >= 2);
      for (let i = 0; i < 2 && runs.length; i++) {
        const f = runs.splice(Math.floor(rnd() * runs.length), 1)[0];
        const x = ((f.tx0 + f.tx1 + 1) * T) >> 1, y = f.ty * T - 14;
        L.add(createCritters(opts({ x, y, count: REC.insects.count, spacing: 8, preset: 'insects', colors: REC.insects.colors, emis: REC.insects.emis, seed: seed + 800 + i, z: CRIT_Z })));
      }
    }
    if (REC.fish) {
      let nf = 0;
      for (const p of pools) {
        if (nf >= 3) break;
        const n = clamp(Math.floor(p.w / 56), 1, 3);
        /** @type {number[][]} */ const spots = [];
        for (let k = 0; k < n; k++) spots.push([Math.round(p.x + p.w * (k + 0.5) / n), Math.round(p.y + clamp(8 + rnd() * (p.h - 12), 6, p.h - 5))]);
        L.add(createCritters(opts({ spots, preset: 'fish', colors: REC.fish.colors, emis: REC.fish.emis, seed: seed + 900 + nf, scare: 40 })));
        nf++;
      }
    }
    // ambient particles: bubbles in pools, embers + sparks off lava, spores off the mire floor, ash / petals in the air
    if (REC.bubbles) for (const p of pools) for (let x = p.x + 24; x < p.x + p.w - 8; x += 72) {
      const e = PS.emitter(EM.bubbles, x + Math.floor(rnd() * 16), p.y + Math.min(p.h - 3, 34)); e.rate = 0.35 + rnd() * 0.3; AMB.push(e);
    }
    for (const lv of G.lava) {
      const x0 = lv.tx0 * T, x1 = (lv.tx1 + 1) * T;
      LAVA.push({ x0, x1, y: lv.ty * T + 1 });
      if (REC.embers !== false) for (let x = x0 + 12; x < x1 - 4; x += 44) { const e = PS.emitter(EM.embers, x + Math.floor(rnd() * 20), lv.ty * T); e.rate = 0.5 + rnd() * 0.6; AMB.push(e); }
    }
    if (REC.spores) {
      const runs = G.floors.filter((f) => f.tx1 - f.tx0 >= 2);
      for (let i = 0; i < 4 && runs.length; i++) { const f = runs.splice(Math.floor(rnd() * runs.length), 1)[0]; AMB.push(PS.emitter(EM.spores, ((f.tx0 + f.tx1 + 1) * T) >> 1, f.ty * T - 4)); }
    }
    if (REC.ash > 0) { const e = PS.emitter(EM.ash, 0, 0); e.rate = REC.ash; e.follow = 'mid'; AMB.push(e); }
    if (REC.petals) { const e = PS.emitter(EM.petals, 0, 0); e.rate = REC.petals.rate; e.follow = 'top'; AMB.push(e); }
    perf.kits = L.kits.length;
  }

  /** feed the hero, nearby foes and the boss to the disturbers, and the bridges their loads @param {any} ctx */
  function feed(ctx) {
    const hb = ctx.hero && ctx.hero.body, ctl = ctx.hero && ctx.hero.ctl, cam = ctx.cam || { x: 0, y: 0 };
    if (hb && Number.isFinite(hb.x) && Number.isFinite(hb.y)) {
      L.actor(hb, ctl ? ctl.vx || 0 : 0, ctl ? ctl.vy || 0 : 0);
      const fx = hb.x + hb.w * 0.5, fy = hb.y + hb.h;
      const grounded = !ctl || ctl.grounded !== false;
      for (const d of BRIDGES) {
        const on = grounded && fx >= d.x0 - 2 && fx <= d.x1 + 2 && Math.abs(fy - d.y) <= 1.5 && (!ctl || Math.abs(ctl.vy || 0) < 60);
        d.load.on = on; if (on) d.load.u = (fx - d.x0) / (d.x1 - d.x0);
      }
    }
    let nf = 0;
    const foes = Array.isArray(ctx.foes) ? ctx.foes : [];
    for (let i = 0; i < foes.length && nf < 6; i++) {
      const e = foes[i];
      if (!e || e.dead || !(e.w > 0) || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      if (e.x + e.w < cam.x - 60 || e.x > cam.x + W + 60 || e.y + e.h < cam.y - 60 || e.y > cam.y + H + 60) continue;
      L.actor(e, e.vx || 0, e.vy || 0); nf++;
    }
    const B = ctx.boss;
    if (B && !B.dead && B.w > 0 && Number.isFinite(B.x) && Number.isFinite(B.y)) L.actor(B, B.vx || 0, B.vy || 0);
  }

  const api = {
    /** the room's wind (a pixelcore wind field: at(x, y) in -1.5..1.5, sample(x, y, out) px/s) or null */
    get wind() { return WIND; },
    /** the scalar wind at a point (-1.5..1.5) for legacy draws; 0 without a room @param {number} x @param {number} y */
    windAt(x, y) { try { return WIND ? WIND.at(x, y) : 0; } catch (_) { return 0; } },
    /** the drawn deck line of a rope bridge at world x (or null when no bridge is there) @param {number} x @param {number} y */
    deckAt(x, y) { for (const d of BRIDGES) if (x >= d.x0 && x <= d.x1 && Math.abs(y - d.y) <= 4) return d.deckAt(x); return null; },

    /** @param {any} ctx */
    enter(ctx) {
      api.leave();
      broken = false;
      const t0 = now();
      try {
        if (!ctx || !ctx.R) return;
        ENV = ctx.R.env || null;
        // spills a previous manager wrote into this (cached, shared) env: drop them, keep everyone else's
        if (ENV && Array.isArray(ENV.areas)) for (let i = ENV.areas.length - 1; i >= 0; i--) { const a = ENV.areas[i]; if (a && a.owner && typeof a.owner === 'object') ENV.areas.splice(i, 1); }
        build(ctx);
        // let the sims settle so ropes and cloth do not drop in on the first frame
        // and pre-warm the air (ash, embers, bubbles already drifting when the room appears): 3 s, culled kits are cheap
        if (L) {
          const cam = ctx.cam || { x: 0, y: 0 };
          for (const e of AMB) if (e.follow) { e.x = cam.x + W * 0.5; e.y = e.follow === 'mid' ? cam.y + H * 0.5 : cam.y + 3; }
          for (let i = 0; i < 180; i++) { if (i < 40) L.update(1 / 60, cam); PS.update(1 / 60, COL, WIND.sample); }
        }
      } catch (err) { fail('enter', err); }
      perf.build = now() - t0;
    },

    /** @param {number} dt @param {any} ctx */
    update(dt, ctx) {
      if (!L || broken || !ctx) return;
      const t0 = now();
      try {
        tickN++;
        feed(ctx);
        const cam = ctx.cam || { x: 0, y: 0 };
        for (const e of AMB) if (e.follow) { e.x = cam.x + W * 0.5; e.y = e.follow === 'mid' ? cam.y + H * 0.5 : cam.y + 3; }
        // lava: a short spray of sparks off a surface in view now and then
        if (LAVA.length && (sparkT -= dt) <= 0) {
          sparkT = 0.5 + rnd() * 1.1;
          const vis = LAVA.filter((l) => l.x1 > cam.x && l.x0 < cam.x + W && l.y > cam.y && l.y < cam.y + H + 8);
          if (vis.length) { const l = vis[Math.floor(rnd() * vis.length)], x = Math.max(cam.x, l.x0) + rnd() * (Math.min(cam.x + W, l.x1) - Math.max(cam.x, l.x0)); PS.burst(EM.sparks, x, l.y - 1, 3 + Math.floor(rnd() * 4), -90, 0, -20, 50); }
        }
        L.update(dt, cam);
        PS.update(dt, COL, WIND.sample);
      } catch (err) { fail('update', err); }
      const ms = now() - t0; perf.upd = perf.upd * 0.95 + ms * 0.05;
    },

    /** @param {any} r @param {any} [ctx] */
    draw(r, ctx) {
      if (!L || broken || !r) return;
      const t0 = now();
      try {
        const camera = r.camera || (ctx && ctx.cam) || null;
        L.draw(r.batch, 0, camera);
        L.draw(r.batch, 1);
        PS.drawInto(r.batch, r.fx, PSTY);
        // the glowing bead strands: their tips light up (additive, unlit), a slow shimmer per strand
        if (BEADS.length) {
          const fx = r.fx, gc = REC && REC.hang && REC.hang.glow;
          fx.style({ blend: 'add', lit: false, gain: 1.3, z: Z.PROP - 0.02 });
          const cx = camera ? camera.x : 0, cy = camera ? camera.y : 0;
          for (const k of BEADS) {
            const bd = k.bounds;
            if (bd[0] > cx + W || bd[0] + bd[2] < cx || bd[1] > cy + H || bd[1] + bd[3] < cy) continue;
            const xs = k.xs, ys = k.ys, nodes = 5, ns = Math.floor(xs.length / nodes);
            for (let s = 0; s < ns; s++) {
              const i = s * nodes + nodes - 1, a = 0.55 + 0.35 * Math.sin(tickN * 0.03 + s * 1.7);
              fx.rect(Math.floor(xs[i]), Math.floor(ys[i]), 1, 2, gc, a);
              fx.rect(Math.floor(xs[i - 2]), Math.floor(ys[i - 2]), 1, 1, gc, a * 0.5);
            }
          }
        }
        L.drawFx(r.fx);
        L.lights(r);
        const env = (ctx && ctx.env && Array.isArray(ctx.env.areas)) ? ctx.env : ENV;
        if (env && Array.isArray(env.areas)) L.areas(env);
        if (r.batch && typeof r.batch.resetStyle === 'function') r.batch.resetStyle();
      } catch (err) { fail('draw', err); }
      const ms = now() - t0; perf.draw = perf.draw * 0.95 + ms * 0.05;
      perf.n++; const tot = perf.upd + perf.draw; if (perf.n > 60 && tot > perf.peak) perf.peak = tot;
    },

    /**
     * A gameplay fact: 'land' { x, y, fall } · 'slam' / 'slamland' { x, y } · 'hit' / 'dashhit' { x, y } · 'dash' { x, y, dir }
     * · 'roar'/'quake'/'boom' (unsent yet) · 'crush' · 'brazier'/'altar' · 'flare' {dir} · 'hurt' · 'jump'/'walljump'/'airjump'. Needs finite x, y.
     * @param {string} type @param {any} p
     */
    event(type, p) {
      if (!L || broken || !p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      try {
        const x = p.x, y = p.y;
        const scatter = (/** @type {number} */ rad) => { for (const k of L.kits) if (typeof k.scatter === 'function') k.scatter(x, y, rad); };
        if (type === 'land') {
          const fall = Number.isFinite(p.fall) ? p.fall : 24;
          if (fall > 12) { L.impact(x, y - 2, 14 + Math.min(14, fall * 0.1), 60 + Math.min(160, fall * 1.4)); WIND.puff(x, y - 4, 22, 0, -10, 0.3); }
          for (const d of BRIDGES) if (x >= d.x0 - 2 && x <= d.x1 + 2 && Math.abs(y - d.y) <= 3) d.kick(2 + fall / 18);
          if (fall > 60) scatter(70);
        } else if (type === 'slam' || type === 'slamland') {
          L.impact(x, y - 4, 44, 240); scatter(130);
          WIND.puff(x - 20, y - 6, 40, -70, -10, 0.45); WIND.puff(x + 20, y - 6, 40, 70, -10, 0.45);
          for (const d of BRIDGES) if (x >= d.x0 - 8 && x <= d.x1 + 8 && Math.abs(y - d.y) <= 8) d.kick(9);
          if (REC && REC.embers) PS.burst(EM.sparks, x, y - 2, 10, -90, 0, 0, 120);
        } else if (type === 'hit' || type === 'dashhit') {
          L.impact(x, y, 14, 150);
          if (REC && REC.embers) PS.burst(EM.sparks, x, y, 5, -90, 0, 0, 140);
        } else if (type === 'dash') {
          const dir = p.dir || (p.vx < 0 ? -1 : 1);
          WIND.puff(x, y - 6, 30, dir * 90, 0, 0.35); scatter(60);
        } else if (type === 'roar' || type === 'quake' || type === 'boom') {
          L.impact(x, y, 120, 260); scatter(400);
        } else if (type === 'crush') {
          L.impact(x, y, 40, 200); scatter(110);
          PS.burst(EM.dust, x - 10, y - 2, 5, -90, 0, 0, 160); PS.burst(EM.dust, x + 10, y - 2, 5, -90, 0, 0, 160);
        } else if (type === 'brazier' || type === 'altar') {
          L.impact(x, y, 30, 120); WIND.puff(x, y - 8, 36, 0, -40, 0.5);
          PS.burst(EM.embers, x, y - 4, type === 'altar' ? 16 : 8, -90, 0, -20, 70);
        } else if (type === 'flare') {
          WIND.puff(x, y, 26, (p.dir || 1) * 80, 0, 0.3);
        } else if (type === 'hurt') {
          L.impact(x, y, 16, 120);
        } else if (type === 'jump' || type === 'walljump' || type === 'airjump') {
          L.impact(x, y, 10, 70);
          for (const d of BRIDGES) if (x >= d.x0 - 2 && x <= d.x1 + 2 && Math.abs(y - d.y) <= 3) d.kick(1.5);
        }
      } catch (err) { fail('event', err); }
    },

    /** drop the room's kits and particles (the layer draws nothing until the next enter) */
    leave() {
      try {
        if (PS) PS.clear(true);
        if (ENV && Array.isArray(ENV.areas)) for (let i = ENV.areas.length - 1; i >= 0; i--) { const a = ENV.areas[i]; if (a && a.owner && typeof a.owner === 'object') ENV.areas.splice(i, 1); }
      } catch (_) { /* */ }
      L = null; PS = null; EM = null; WIND = null; COL = null; ENV = null; DRESS = null; REC = null;
      BRIDGES = []; BEADS = []; LAVA = []; AMB = [];
      sparkT = 0;
    },

    /** cost and contents: { kits, active, particles, lights, ms (update + draw, smoothed), peak, build, bridges, broken } */
    stats() {
      const s = L ? L.stats : null;
      return { room, biome: biomeId, kits: s ? s.kits : 0, active: s ? s.active : 0, reacted: s ? s.reacted : 0, particles: PS ? PS.count : 0,
        ms: Math.round((perf.upd + perf.draw) * 1000) / 1000, upd: Math.round(perf.upd * 1000) / 1000, draw: Math.round(perf.draw * 1000) / 1000,
        peak: Math.round(perf.peak * 1000) / 1000, build: Math.round((perf.build || 0) * 100) / 100, bridges: BRIDGES.length, broken };
    },
  };
  return api;
}
