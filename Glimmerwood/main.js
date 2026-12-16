// @ts-check
// GLIMMERWOOD — a small Metroidvania on the pixelcore engine. One hero (Lumen, a lantern-moth spirit), three stages:
// the Glimmerwood (Leap, Cling, Dash; three Ember Seeds for the Elder Tree; the Blightmoth in the Heart of the Grove),
// the Drowned Reach below it (Glide, Slam, Dive; four Tide Seeds for the Moonwell; the Lurelight in the Maw) and the
// Ashen Crown above all (Tether, Phase, Flare; five Sun Seeds for the Crown Hearth; the Hollow in the Hollow Star).
// Per-stage words and looks come from game/stages.js; the foes and bosses of every stage are plug-ins (game/stageN/foes.js).
// Every px is procedural; light is computed by the engine (deferred 2D light, bloom, haze), the palette snaps it.
import {
  createApp, readParam, STEP, setFrame, bakeScene, bakeSceneSteps, parseGrid, createTilemap, createMoverWorld, createCamera, createRide, TILE, Z, font, makeIcon, drawIcon, DEFAULT_PAD_BUTTONS,
} from './engine/pixelcore.js';
import { createHeroCtl } from './game/core/ctl.js';
import { ROOMS, START_ROOM, STAGES, stageOf, stageOfBoss } from './game/world.js';
import { FOES as FOES1, BOSSES as BOSSES1 } from './game/stage1/foes.js';
import { FOES as FOES2, BOSSES as BOSSES2 } from './game/stage2/foes.js';
import { FOES as FOES3, BOSSES as BOSSES3 } from './game/stage3/foes.js';
import { createWorldLife } from './game/core/life.js';
import * as ART from './game/core/art.js';
import {
  BIOMES, buildGamePalette, biomeStack, biomeEnv, roomStages,
  ROCK, SNOW, MOSS, BARK, THORN, CRYSTAL, SPIRIT, BLIGHT, EMBER, LIFE, GOLD, STONE, WATER, UI,
} from './game/core/art.js';
import { createSound } from './game/core/sound.js';

/** the foe and boss plug-ins of every stage, in stage order (clashes are reported once at load, below: the later entry wins) */
const PLUGS = [['stage1', FOES1, BOSSES1], ['stage2', FOES2, BOSSES2], ['stage3', FOES3, BOSSES3]];
const FOES = /** @type {Record<string, any>} */ ({}), BOSSES = /** @type {Record<string, any>} */ ({});
for (const [, F, B] of PLUGS) { Object.assign(FOES, F); Object.assign(BOSSES, B); }
const W = 480, H = 270;
setFrame(W, H);
const PAL = buildGamePalette();
void PAL;
const SFX = createSound();
/** touch-zone state: used once any finger touched the game; hint = seconds the zone guide still shows */
const TOUCH = { used: false, hint: 0, shown: false };
const { FONT_UI, FONT_TINY, FONT_BOLD } = font;

// ---- collision legend ---------------------------------------------------------------------------------------
const LEGEND = {
  '#': [TILE.SOLID, 1], '-': [TILE.ONEWAY, 1], '/': [TILE.SLOPE_R, 1], '\\': [TILE.SLOPE_L, 1], '^': [TILE.HAZARD, 0],
  'w': [TILE.WATER, 0], '~': [TILE.WATER_SURFACE, 0], 'B': [TILE.BREAKABLE, 2], 'C': [TILE.CRUMBLE, 1], 'X': [TILE.BREAKABLE, 3],
  // stage 3: rope bridge (one-way top, drawn by LIFE), lava body / surface (hazards, drawn here), shade-veil (solid unless phasing)
  '=': [TILE.ONEWAY, 4], 'l': [TILE.HAZARD, 5], 'v': [TILE.HAZARD, 6], 'V': [TILE.SOLID, 7],
};
/** tile characters (everything else in a room's rows is a mark: LEGEND plus ' ' and 'H' from the engine's DEFAULT_LEGEND)
 * and the marks main.js reads itself, both from art.js (shared with life.js and tools/check-rooms.mjs) */
const { TILE_CHARS, BUILTIN_MARKS } = ART;
{   // report (once, at load) a plug-in key used twice (in FOES or BOSSES of two stages, or in both tables) and a mark used
    // twice or shadowed by a built-in mark / tile character (a FOES mark beats a BOSSES mark; a built-in mark beats both)
  /** @type {Record<string, string>} */ const keys = {}, marks = {};
  for (const [sk, F, B] of PLUGS) for (const [tab, T] of /** @type {[string, any][]} */ ([['FOES', F], ['BOSSES', B]])) for (const [k, d] of Object.entries(T || {})) {
    const who = `${sk} ${tab}.${k}`;
    if (keys[k]) console.warn(`foes: key "${k}" is used by ${keys[k]} and ${who} (the later one wins)`); keys[k] = who;
    const m = d && /** @type {any} */ (d).mark; if (!m) continue;
    if (BUILTIN_MARKS.includes(m) || TILE_CHARS.includes(m)) console.warn(`foes: ${who} uses mark "${m}", a built-in ${TILE_CHARS.includes(m) ? 'tile character' : 'mark'} (the built-in shadows it, or both apply)`);
    else if (marks[m]) console.warn(`foes: mark "${m}" is used by ${marks[m]} and ${who}`);
    marks[m] = who;
  }
}
/** materials of the live tiles (>= 4: never baked as rock): lava and veils are drawn here, the bridge by LIFE */
const MAT_LAVA = 5, MAT_LAVA_TOP = 6, MAT_VEIL = 7, MAT_BRIDGE = 4;
/** breakable materials: bramble (the dash tears it) and cracked stone (only a slam breaks it) */
const MAT_BRAMBLE = 2, MAT_CRACKED = 3;
/** every power in the order the HUD shows them */
const ALL_ABILITIES = STAGES.flatMap((s) => s.abilities);
/** @param {string} id */
const shrineAbility = (id) => (/** @type {any} */ (ROOMS)[id] || {}).ability || 'leap';
const ICONS = {
  leap: makeIcon('...a.../..aaa../.a.a.a./...a.../..aaa../.a.a.a./...a...', { a: 0x8ad8ff }),
  tether: makeIcon('..aaa../.a...a./..aaa../...b.../...b.../..b..../.bc....', { a: 0xcdeeff, b: 0x8ad8ff, c: 0xffffff }),
  phase: makeIcon('a.b.b../a.bb.b./a..b.../a.bb.b./a.b.b../a......./.......', { a: 0x9a70e0, b: 0xe2d0ff }),
  flare: makeIcon('...a.../..aba../.abcba./.abcba./..aba../...a.../.......', { a: 0xf08a2a, b: 0xffc860, c: 0xfff0c0 }),
  cling: makeIcon('b......./b..a.../b.aaa../baaaaa./b.aaa../b..a.../b.......', { a: 0x9ee0b8, b: 0x52b090 }),
  dash: makeIcon('......./a..a.../.a..a../..a..a./.a..a../a..a.../.......', { a: 0xe2defa }),
  glide: makeIcon('......./......./aa.b.aa/.aabaa./...b.../...b.../.......', { a: 0xcdeeff, b: 0x8ad8ff }),
  slam: makeIcon('...a.../...a.../...a.../.a.a.a./..aaa../...a.../bbbbbbb', { a: 0xffc860, b: 0x7a7698 }),
  dive: makeIcon('aaaaaaa/......./...b.../...b.../.b.b.b./..bbb../...b...', { a: 0x60a8cc, b: 0x8ad8ff }),
};
const ABILITY_INFO = {
  leap: { name: 'SPIRIT LEAP', how: 'Press JUMP again in the air to leap once more.' },
  cling: { name: 'BARK CLING', how: 'Hold toward a wall to slide; JUMP to kick off it.' },
  dash: { name: 'WIND DASH', how: 'Press C / SHIFT to dash. Dash through bramble walls.' },
  glide: { name: 'MOTH GLIDE', how: 'Hold JUMP while falling to glide. Updrafts lift a glider.' },
  slam: { name: 'STONE SLAM', how: 'In the air hold DOWN and press X to slam. It breaks cracked stone.' },
  dive: { name: 'TIDE DIVE', how: 'Hold DOWN in water to dive. Swim and dash under the surface.' },
  tether: { name: 'SPIRIT TETHER', how: 'In the air near a spirit anchor press DASH to swing. JUMP lets go.' },
  phase: { name: 'SHADE STEP', how: 'Your dash passes through shade-veils and enemy shots.' },
  flare: { name: 'EMBER FLARE', how: 'Hold X, then release: an ember bolt. It lights braziers.' },
};
// title-screen controls table: one column per action, one row per device (TOUCH shows once a finger touched the game)
const HELP = (() => {
  const head = ['', 'MOVE', 'JUMP', 'STRIKE', 'DASH', 'HEAL', 'MAP', 'PAUSE'];
  const rows = [
    ['KEYS', 'ARROWS', 'Z/SPACE', 'X', 'C/SHIFT', 'E HOLD', 'M', 'ESC'],
    ['PAD', 'STICK', 'A', 'X', 'B/RB', 'LB', 'SELECT', 'START'],
    ['TOUCH', 'SIDES', 'TOP', 'CENTRE', 'CORNERS', 'BOTTOM', 'MAP', 'II'],
  ];
  const cols = head.map((_, c) => Math.max(...[head, ...rows].map((r) => font.measure(r[c], FONT_UI))));
  const sum = cols.reduce((a, b) => a + b, 0);
  const gap = Math.max(6, Math.min(14, Math.floor((W - 40 - sum) / (cols.length - 1))));   // fit the frame with a margin
  return { head, rows, cols, gap, width: sum + gap * (cols.length - 1) };
})();

// ---- persistent state ---------------------------------------------------------------------------------------
const SAVE_KEY = 'glimmerwood.save.v1';
function freshState() {
  /** @type {Record<string, boolean>} */ const abilities = {}; for (const k of ALL_ABILITIES) abilities[k] = false;
  /** @type {Record<number, boolean>} */ const altars = {}; /** @type {Record<number, number>} */ const offered = {};
  for (const st of STAGES) { altars[st.id] = false; offered[st.id] = 0; }
  // seeds / orbs / lifecells / keysGot / doors / braziers / gates hold "room:ch:tx:ty", broken "room:tx:ty", escaped room ids
  return { room: START_ROOM, spawn: /** @type {any} */ (null), abilities, seeds: /** @type {string[]} */ ([]),
    altars, offered, bosses: /** @type {string[]} */ ([]), keys: 0, keysGot: /** @type {string[]} */ ([]), doors: /** @type {string[]} */ ([]),
    stagesSeen: /** @type {number[]} */ ([1]), lifecells: /** @type {string[]} */ ([]), orbs: /** @type {string[]} */ ([]),
    broken: /** @type {string[]} */ ([]), braziers: /** @type {string[]} */ ([]), gates: /** @type {string[]} */ ([]), escaped: /** @type {string[]} */ ([]), flags: /** @type {string[]} */ ([]), hintHeal: false, hints: /** @type {string[]} */ ([]), visited: /** @type {string[]} */ ([]), maxHp: 4, deaths: 0, time: 0, done: false };
}
/** @type {ReturnType<typeof freshState>} */
let G = freshState();
const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } };
/**
 * The seed of an escape that is running (set by startEscape, cleared when it is survived or lost): it is never written
 * to the save, so a reload or Save & Quit mid-escape finds the seed back in its room and the escape runs again.
 */
let ESC_SEED = '';
function saveGame() {
  const g = ESC_SEED ? { ...G, seeds: G.seeds.filter((k) => k !== ESC_SEED) } : G;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(g)); } catch { /* private mode */ }
}
function loadGame() { try { const s = localStorage.getItem(SAVE_KEY); if (s) { G = migrate(JSON.parse(s)); return true; } } catch { /* */ } return false; }
/** a save of any version on top of a fresh state: nested records deep-merged, stage-1 fields (treeOpen, offered as a number, bossDead) moved over @param {any} o */
function migrate(o) {
  const f = freshState(), g = { ...f, ...o };
  g.abilities = { ...f.abilities, ...(o.abilities || {}) };
  g.altars = { ...f.altars, ...(typeof o.altars === 'object' && o.altars ? o.altars : {}) };
  g.offered = { ...f.offered, ...(typeof o.offered === 'object' && o.offered ? o.offered : {}) };
  if (typeof o.offered === 'number') g.offered[1] = o.offered;
  if (o.treeOpen) g.altars[1] = true;
  g.bosses = Array.isArray(o.bosses) ? o.bosses.slice() : [];
  if (o.bossDead && !g.bosses.includes(STAGES[0].boss)) g.bosses.push(STAGES[0].boss);
  if (!('altars' in o) && o.done) g.done = false;   // an old save that saw the stage-1 ending carries on into stage 2
  if (g.done && !g.bosses.includes(STAGES[STAGES.length - 1].boss)) g.done = false;   // an ending before the last stage carries on
  if (!Array.isArray(g.stagesSeen)) g.stagesSeen = [1];
  for (const k of ['keysGot', 'doors', 'seeds', 'orbs', 'lifecells', 'broken', 'hints', 'visited', 'braziers', 'gates', 'escaped', 'flags']) if (!Array.isArray(g[k])) g[k] = [];
  if (typeof g.keys !== 'number') g.keys = 0;
  delete g.treeOpen; delete g.bossDead;
  // a room id the game no longer has (renamed, removed): the start of the furthest stage reached; a lost well is dropped
  if (!isRoom(g.room)) { const to = reachedStage(g.bosses).start; console.warn(`save: unknown room "${g.room}", continuing at ${to}`); g.room = to; }
  if (g.spawn && !isRoom(g.spawn.room)) g.spawn = null;
  // an older build saved an escape's seed the moment it was taken: a save holding the seed of a seed-set escape that is not
  // in `escaped` would never see the seed (so the escape) again, and the forge would never cool; count it as survived
  for (const id of Object.keys(ROOMS)) {
    const E = ROOMS[id].escape;
    if (E && E.seed !== false && !g.escaped.includes(id) && g.seeds.some((/** @type {any} */ k) => typeof k === 'string' && k.startsWith(`${id}:K:`))) g.escaped.push(id);
  }
  return g;
}
/** @param {any} id @returns {boolean} is `id` a room of some stage? */
const isRoom = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(ROOMS, id);
/** the furthest stage reached: the last one whose earlier stages' bosses are all dead @param {string[]} bosses */
function reachedStage(bosses) { let st = STAGES[0]; for (let i = 1; i < STAGES.length && bosses.includes(STAGES[i - 1].boss); i++) st = STAGES[i]; return st; }
const ROOM_WARNED = new Set();
/**
 * A room id asked for from outside (?room=, the first bake): itself when it exists, else the start room (warned once).
 * gameScene's enter() and firstRoomId() both go through here, so the room baked first is the room entered.
 * @param {string} id
 */
function knownRoom(id) {
  if (isRoom(id)) return id;
  if (!ROOM_WARNED.has(id)) { ROOM_WARNED.add(id); console.warn(`unknown room "${id}": starting at ${START_ROOM}`); }
  return START_ROOM;
}
/** @param {string} key a room-scoped key @returns {number} the stage id of its room */
const stageIdOfKey = (key) => stageOf(key.split(':')[0]).id;
/** seeds gathered in a stage @param {number} sid */
const seedsIn = (sid) => G.seeds.filter((k) => stageIdOfKey(k) === sid).length;
/**
 * Is a lock open? 'seeds' = the altar of the room's stage is awake; 'bossN' = stage N's boss is dead ('boss1' the
 * Blightmoth, 'boss2' the Lurelight, …); 'flag:<name>' = a story flag is set. An unknown lock stays shut.
 * @param {string} lock @param {string} roomId
 */
const LOCKS_WARNED = new Set();
function lockOpen(lock, roomId) {
  if (!lock) return true;
  if (lock === 'seeds') return !!G.altars[stageOf(roomId).id];
  const m = /^boss(\d+)$/.exec(lock);
  if (m) { const st = STAGES[+m[1] - 1]; return !!st && G.bosses.includes(st.boss); }
  if (lock.startsWith('flag:')) return G.flags.includes(lock.slice(5));
  if (!LOCKS_WARNED.has(lock)) { LOCKS_WARNED.add(lock); console.warn(`unknown lock "${lock}" (stays shut)`); }
  return false;
}

// totals for the map / ending
let ORB_TOTAL = 0;
/** per stage id: { orbs, life } marks in its rooms */
/** @type {Record<number, { orbs: number, life: number }>} */
const TOTALS = {};
for (const st of STAGES) TOTALS[st.id] = { orbs: 0, life: 0 };
for (const [id, r] of Object.entries(ROOMS)) for (const row of /** @type {any} */ (r).rows) for (const ch of row) {
  const t = TOTALS[stageOf(id).id];
  if (ch === 'o') { ORB_TOTAL++; t.orbs++; } else if (ch === 'L') t.life++;
}
/** the ramps of art.js (every exported array of colours), for the foe plug-ins */
/** @type {Record<string, number[]>} */
const RAMPS = {};
for (const [k, v] of Object.entries(ART)) if (Array.isArray(v) && typeof v[0] === 'number') RAMPS[k] = /** @type {number[]} */ (v);
/** a stage's seed colour (its ramp + shade in stages.js) @param {any} st */
const seedColor = (st) => { const r = RAMPS[st.seedRamp] || EMBER; return r[Math.min(r.length - 1, st.seedShade ?? 3)]; };
/** a stage's sealed-exit look (stages.js `seal`: 'bark' roots or a stone 'slab'; its burst colour = ramp + shade) @param {{ stage: number }} seal */
const sealOf = (seal) => (STAGES[seal.stage - 1] || STAGES[0]).seal || { look: 'slab', ramp: 'STONE', shade: 4 };
/** the colour of the burst when a seal breaks open @param {{ stage: number }} seal */
const sealBurstColor = (seal) => { const s = sealOf(seal), r = RAMPS[s.ramp] || STONE; return r[Math.min(r.length - 1, s.shade ?? 4)]; };
/** seconds STRIKE is held before its release looses an ember flare; tether reach (px) */
const FLARE_HOLD = 0.45, TETHER_REACH = 72;
/** the engine's per-frame budget of lights shown in full (engine POINT_BUDGET), the most baked crystals lit at once, HUD power slots a row */
const LIGHT_BUDGET = 12, MAX_BAKED_LIGHTS = 9, HUD_ROW = 9;
/** how much of its light a capped-out crystal gains or loses per frame (fully off or on in 6 frames) */
const CRYSTAL_FADE = 1 / 6;

// ---- room build and cache -----------------------------------------------------------------------------------
const STACK0 = biomeStack(BIOMES.glade);
/** @type {Map<string, any>} */
const CACHE = new Map();
/**
 * A room's rows for collision and art: a mark standing IN water (water above it, or on both sides) is water, not a
 * dry tile (an eel, a seed in a flooded alcove); the mark itself is still read from the authored rows. Cached on def.
 * @param {any} def @returns {string[]}
 */
function wetRows(def) {
  if (def._wet) return def._wet;
  const rows = def.rows, wet = (/** @type {string|undefined} */ c) => c === 'w' || c === '~';
  const known = new Set([...TILE_CHARS]);
  def._wet = rows.map((/** @type {string} */ row, /** @type {number} */ ty) => row.replace(/./g, (ch, tx) => {
    if (known.has(ch)) return ch;
    const up = ty > 0 ? rows[ty - 1][tx] : undefined;
    if (wet(up)) return 'w';
    if (wet(row[tx - 1]) && wet(row[tx + 1])) return row[tx - 1] === '~' && row[tx + 1] === '~' ? '~' : 'w';   // keep a surface whole
    return ch;
  }));
  return def._wet;
}
/** everything a room's bake needs (grid, biome, stages): shared by buildRoom and buildRoomAsync @param {string} id */
function roomPlan(id) {
  const def = /** @type {any} */ (ROOMS)[id];
  const exits = def.exits.map((/** @type {any} */ e, /** @type {number} */ i) => ({ ...e, id: i }));
  const grid = parseGrid(wetRows(def), /** @type {any} */ (LEGEND), { exits, seed: hashStr(id) });
  grid.marks = parseGrid(def.rows, /** @type {any} */ (LEGEND), { exits, seed: hashStr(id) }).marks;   // marks in water too
  const b = BIOMES[def.biome] || unknownBiome(def.biome, id);
  const stack = biomeStack(b);
  const env = biomeEnv(b, stack);
  const out = { crystals: /** @type {any[]} */ ([]) };
  const stages = roomStages({ grid, seed: hashStr(id) }, b, out);
  return { id, def, grid, b, env, out, stages, bake: { grid, layers: stack.layers, stages, view: [W, H], seed: hashStr(id) } };
}
const BIOME_WARNED = new Set();
/** a room's biome id that BIOMES lacks: warned once per id, baked as glade @param {string} b @param {string} room */
function unknownBiome(b, room) {
  if (!BIOME_WARNED.has(b)) { BIOME_WARNED.add(b); console.warn(`room "${room}": unknown biome "${b}" (baked as glade)`); }
  return BIOMES.glade;
}
/** @param {ReturnType<typeof roomPlan>} p @param {any} baked @param {number} ms */
function cacheRoom(p, baked, ms) {
  const room = { id: p.id, def: p.def, grid: p.grid, biome: p.b, biomeId: p.def.biome, env: p.env, baked, lights: p.out.crystals, out: p.out, bakeMs: ms };
  CACHE.set(p.id, room);
  while (CACHE.size > 3) CACHE.delete(CACHE.keys().next().value);
  return room;
}
/** @param {string} id */
function buildRoom(id) {
  if (CACHE.has(id)) { const c = CACHE.get(id); CACHE.delete(id); CACHE.set(id, c); return c; }
  const p = roomPlan(id);
  const t0 = performance.now();
  const baked = bakeScene(p.bake);
  return cacheRoom(p, baked, performance.now() - t0);
}
/**
 * The same bake as buildRoom, stepped (engine bakeSceneSteps): onStep(done, total) after every bake stage, and
 * `pause()` is awaited whenever ~1/20 s of work has run, so the page can paint a loading bar in between.
 * Same output as buildRoom (slicing only splits the work); the room lands in CACHE, so buildRoom(id) is then free.
 * @param {string} id @param {(done: number, total: number) => void} onStep @param {() => Promise<void>} pause
 */
async function buildRoomAsync(id, onStep, pause) {
  if (CACHE.has(id)) return CACHE.get(id);
  const p = roomPlan(id);
  const total = p.stages.length + 1;   // + the finishing passes after the last stage
  let done = 0, work = 0, last = performance.now();
  const it = bakeSceneSteps({ ...p.bake, budgetMs: 12 });
  for (;;) {
    const t = performance.now();
    const r = it.next(true);
    work += performance.now() - t;
    if (r.done) { onStep(total, total); return cacheRoom(p, r.value, work); }
    if (typeof r.value === 'string') onStep(++done, total);   // a stage finished (slices yield undefined)
    if (performance.now() - last > 50) { await pause(); last = performance.now(); }
  }
}
/** @param {string} s */
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000 + 1; }

// ---- small helpers --------------------------------------------------------------------------------------------
const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => (v < a ? a : v > b ? b : v);
/** @param {any} a @param {any} b */
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
let seedN = 1;
const rnd = () => { seedN = (seedN * 1664525 + 1013904223) >>> 0; return seedN / 4294967296; };
const lin = (/** @type {number} */ hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((c) => c * c);

// ---- particles (fx, additive) ------------------------------------------------------------------------------------
/** @type {Array<{x:number,y:number,vx:number,vy:number,life:number,max:number,c:number,s:number,g:number}>} */
let PARTS = [];
/** @param {number} x @param {number} y @param {number} n @param {number} c @param {number} [spd] @param {number} [g] @param {number} [life] */
function burst(x, y, n, c, spd = 60, g = 0, life = 0.5) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, s = spd * (0.3 + rnd() * 0.7);
    PARTS.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + rnd() * 0.6), max: life, c, s: rnd() < 0.3 ? 2 : 1, g });
  }
  if (PARTS.length > 600) PARTS.splice(0, PARTS.length - 600);
}

// ---- the game scene ------------------------------------------------------------------------------------------
/** @param {any} app */
function gameScene(app) {
  const cam = createCamera({ viewW: W, viewH: H, seed: 3 });
  /** @type {any} */ let R = null;          // current room
  /** @type {any} */ let MAP = null, WORLD = null, CTL = null;
  let mode = 'title', modeT = 0, fade = 1, fadeDir = -1, pending = /** @type {any} */ (null);
  let titleSel = 0, pauseSel = 0;
  /** the title's "start a new game?" question (only when a save exists): open, and the picked answer (0 No, 1 Yes) */
  let confirmNew = false, confirmSel = 0;
  /** top of the "start a new game?" box (drawConfirmNew; its rows are hit-tested by menuRows) */
  const CONFIRM_Y = Math.round((H - 92) / 2);
  /**
   * The menu rows on screen now, as drawn (centred on W/2, one row per 16 px): what a touch can pick directly.
   * null = this mode has no menu rows. @returns {null | Array<{ y: number, w: number }>}
   */
  function menuRows() {
    const rows = (/** @type {number} */ n, /** @type {number} */ y0, /** @type {number} */ w) => Array.from({ length: n }, (_, i) => ({ y: y0 + i * 16, w }));
    if (mode === 'pause') return rows(3, 110, 140);                       // drawPause
    if (mode === 'title') return confirmNew ? rows(2, CONFIRM_Y + 48, 140) : rows(hasSave() ? 2 : 1, 140, 100);   // drawConfirmNew / drawTitle
    return null;
  }
  const hero = { hp: 4, energy: 0, inv: 0, attackT: 0, attackCd: 0, attackDir: 'side', healT: 0, safe: { x: 0, y: 0 }, lastSafeT: 0,
    runPh: 0, landSquash: 0, charge: 0, dead: 0, drift: 0, driftDir: 1, trail: /** @type {Array<{x:number,y:number,a:number}>} */ ([]), blink: 0, ear: 0, onBridge: false };
  /** @type {any[]} */ let ENEMIES = [], SHOTS = [], ITEMS = [], PROPS = [], GHOSTS = [];
  /** stage-2 level features: key doors, lifts (engine rides), updraft columns @type {any[]} */ let DOORS = [], LIFTS = [], DRAFTS = [];
  /** @type {any} */ let BOSS = null;
  /**
   * stage-3 level features: lava surface runs, crushers (moving solids), braziers + flame gates, shade-veil tiles and
   * their clusters, spirit anchors, the player's ember bolts, the rising lava of an escape @type {any[]}
   */
  let LAVAS = [], CRUSHERS = [], BRAZIERS = [], GATES = [], VEILS = [], VEIL_CL = [], ANCHORS = [], BOLTS = [], LIFTCOL = [];
  /** the rising lava of a running escape: its surface y, top y, speed, clock, the seed that set it off ('' none), the start spot @type {null | { y: number, top: number, speed: number, t: number, key: string, home: { x: number, y: number }, hold?: number }} */ let ESC = null;
  let veilOpen = false, anchorNear = -1, phased = false, bridgeT = 0, chargeSnd = false;
  let dtNow = STEP;
  let toast = { text: '', sub: '', t: 0 }, banner = { title: '', how: '', t: 0 };
  let tick = 0, flash = 0, wind = 0;

  // ---- the context handed to the foe / boss plug-ins of every stage (game/stageN/foes.js; AGENTS.md "Foes and bosses") ----
  const CTX = {
    get MAP() { return MAP; }, get WORLD() { return WORLD; }, get R() { return R; },
    get hero() { return { body: CTL.body, ctl: CTL, inv: hero.inv, dead: hero.dead }; },
    get tick() { return tick; }, get dt() { return dtNow; },
    /** what the current hit came from: 'side' | 'up' | 'down' (down-strike) | 'slam' | 'dash' | 'flare' */
    hitFrom: 'side',
    get enemies() { return ENEMIES; },
    rnd,
    hurtHero: (/** @type {number} */ n, /** @type {number} */ fromX) => hurtHero(n, fromX),
    /** @param {{ x: number, y: number, vx: number, vy: number, r?: number, g?: number, life?: number, kind?: string, color?: number }} o */
    shoot: (o) => { SHOTS.push({ r: 3, g: 0, life: 4, ...o }); },
    /** @param {string} kind @param {number} x @param {number} y */
    spawn: (kind, x, y) => { const e = makeFoe(kind, x, y); if (e) ENEMIES.push(e); return e; },
    burst, SFX, cam,
    toast: (/** @type {string} */ text, /** @type {string} */ sub = '') => { toast = { text, sub, t: 3 }; },
    music: (/** @type {string} */ name) => SFX.music(name),
    Z, ramps: RAMPS, lin,
    // (stage 3) set pieces: a banner, a white flash, a hit on a foe from a plug-in, the hero's life, the room's lights
    banner: (/** @type {string} */ title, /** @type {string} */ how = '', /** @type {number} */ t = 4.5) => { banner = { title, how, t }; },
    flash: (/** @type {number} */ v) => { flash = Math.max(flash, v); },
    hitEnemy: (/** @type {any} */ e, /** @type {number} */ n, /** @type {number} */ dir) => hitEnemy(e, n, dir),
    get heroHp() { return hero.hp; },
    get abilities() { return G.abilities; },
    /** lit braziers ({x, y, lit}), the player's ember bolts ({x, y}), the lava runs: the lights a boss may need */
    get braziers() { return BRAZIERS; }, get bolts() { return BOLTS; }, get lavas() { return LAVAS; },
    /** the light sources that reveal things in an eclipse: lit braziers and the ember bolts in flight [{ x, y, radius }] */
    get lights() {
      const L = [];
      for (const z of BRAZIERS) if (z.lit) L.push({ x: z.x, y: z.y - 20, radius: 88 * Math.min(1, z.t * 3) });
      for (const o of BOLTS) L.push({ x: o.x, y: o.y, radius: 72 });
      return L;
    },
    /** how lit (0..1) a point is by lava (the fixed surfaces and the rising escape lava); the lights above add to it */
    lightAt: (/** @type {number} */ x, /** @type {number} */ y) => {
      let v = 0;
      if (!(R.def.escape && G.escaped.includes(G.room))) for (const L of LAVAS) { const d = Math.hypot(clamp(x, L.x0, L.x1) - x, L.y - y); v = Math.max(v, 1 - d / 64); }
      if (ESC) v = Math.max(v, 1 - Math.max(0, ESC.y - y) / 80);
      return clamp(v, 0, 1);
    },
    /** the environment set on the renderer now; setEnv swaps it (an eclipse), resetEnv restores the room's own */
    get env() { return envNow; },
    setEnv: (/** @type {any} */ e) => { if (e) { envNow = e; app.renderer.setEnvironment(e); } },
    resetEnv: () => { envNow = R.env; app.renderer.setEnvironment(R.env); },
    flag: (/** @type {string} */ name) => G.flags.includes(name),
    setFlag: (/** @type {string} */ name) => { if (!G.flags.includes(name)) { G.flags.push(name); saveGame(); } },
    /** a living-world event (LIFE, purely visual): 'roar' / 'quake' / 'boom' / … at { x, y } */
    event: (/** @type {string} */ type, /** @type {any} */ p) => lifeCall('event', type, p),
  };
  /** @type {any} */ let envNow = null;
  /** the arena light level applied for a boss's eclipse (1 = the room's own env; BOSS.light eases it toward 0.12) */
  let eclK = 1;

  // ---- the living-world layer (game/core/life.js): bridges, chains, emitters; never allowed to break the game ----
  /** a private seeded rng for LIFE's bursts, so the living layer never shifts the game's own rnd() sequence */
  let seedL = 9;
  const rndL = () => { seedL = (seedL * 1664525 + 1013904223) >>> 0; return seedL / 4294967296; };
  /** @param {number} x @param {number} y @param {number} n @param {number} c @param {number} [spd] @param {number} [g] @param {number} [life] */
  const lifeBurst = (x, y, n, c, spd = 60, g = 0, life = 0.5) => {
    for (let i = 0; i < n && i < 40; i++) { const a = rndL() * Math.PI * 2, sp = spd * (0.3 + rndL() * 0.7); PARTS.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life * (0.6 + rndL() * 0.6), max: life, c, s: rndL() < 0.3 ? 2 : 1, g }); }
    if (PARTS.length > 600) PARTS.splice(0, PARTS.length - 600);
  };
  const LHERO = { get body() { return CTL && CTL.body; }, get ctl() { return CTL; } };
  const LCTX = {
    get R() { return R; }, get MAP() { return MAP; }, get WORLD() { return WORLD; }, cam, hero: LHERO,
    get foes() { return ENEMIES; }, get boss() { return BOSS; }, get tick() { return tick; }, get wind() { return wind; },
    ramps: RAMPS, burst: lifeBurst, SFX, get env() { return envNow; }, get events() { return app.events; }, get mode() { return mode; },
  };
  /** the living-world layer (createWorldLife); not the LIFE colour ramp @type {any} */ let lifeLayer = null;
  const lifeErr = new Set();
  /** call lifeLayer[fn](...args), never throwing (each failing hook is reported once) @param {string} fn @param {...any} args */
  function lifeCall(fn, ...args) {
    try {
      if (!lifeLayer) lifeLayer = createWorldLife({ app, W, H });
      if (lifeLayer && typeof lifeLayer[fn] === 'function') lifeLayer[fn](...args);
    } catch (err) { if (!lifeErr.has(fn)) { lifeErr.add(fn); console.warn(`life.${fn} failed:`, err); } }
  }
  /** a foe of a plug-in kind, FOES[kind].make at the mark's centre-bottom (x, y) @param {string} kind @param {number} x @param {number} y */
  function makeFoe(kind, x, y) {
    const def = /** @type {any} */ (FOES)[kind];
    if (!def || typeof def.make !== 'function') return null;
    const e = def.make(x, y, CTX);
    if (!e) return null;
    e.kind = kind; e.plug = def;
    if (e.hurt === undefined) e.hurt = 0;
    if (e.ph === undefined) e.ph = 0;
    return e;
  }
  /** the mark letters of the plug-in foes and bosses */
  const FOE_OF_MARK = /** @type {Record<string, string>} */ ({}), BOSS_OF_MARK = /** @type {Record<string, string>} */ ({});
  for (const [k, d] of Object.entries(FOES)) if (d && /** @type {any} */ (d).mark) FOE_OF_MARK[/** @type {any} */ (d).mark] = k;
  for (const [k, d] of Object.entries(BOSSES)) if (d && /** @type {any} */ (d).mark) BOSS_OF_MARK[/** @type {any} */ (d).mark] = k;

  // ---- entering a room ----
  /** @param {string} id @param {{ x: number, y: number, vx?: number, vy?: number, facing?: number } | null} at */
  function enterRoom(id, at) {
    if (ESC) abortEscape();   // left without surviving it (Save & Quit, a debug jump): the seed waits in its room again
    lifeCall('leave');
    R = buildRoom(id); pending = null;
    ESC = null; BOLTS = []; veilOpen = false; anchorNear = -1; hero.charge = 0;
    G.room = id;
    if (!G.visited.includes(id)) G.visited.push(id);
    const exitOpen = (/** @type {any} */ ex) => lockOpen(ex.locked, id);
    // a sealed door is FLOOR at the floor's level (not a lid at the bottom of the pit): the collision grid
    // fills the exit's columns from the floor row down while its lock holds; the baked art keeps the pit
    let cgrid = R.grid; R.seal = null;
    const lock = R.def.exits.find((/** @type {any} */ e) => e.locked && e.side === 'down' && !lockOpen(e.locked, id));
    if (lock) {
      const rows = wetRows(R.def).map((/** @type {string} */ r) => r.split(''));
      const hh = rows.length, solid = (/** @type {string} */ ch) => ch === '#' || ch === '/' || ch === '\\';
      let fy = hh - 1; while (fy > 0 && solid(rows[fy - 1][lock.from - 1])) fy--;
      for (let ty = fy; ty < hh; ty++) for (let tx = lock.from; tx <= lock.to; tx++) rows[ty][tx] = '#';
      cgrid = parseGrid(rows.map((/** @type {string[]} */ r) => r.join('')), /** @type {any} */ (LEGEND), { exits: R.grid.exits, seed: R.grid.seed });
      R.seal = { x0: lock.from * 8, x1: (lock.to + 1) * 8, y: fy * 8, y1: hh * 8, lock: lock.locked, stage: stageOf(id).id };
    }
    MAP = createTilemap(cgrid, { exitOpen, breakHits: 1, crumbleDelay: 0.45, crumbleRespawn: 2.5 });
    for (const k of G.broken) { const [rid, tx, ty] = k.split(':'); if (rid === id) MAP.breakTile(+tx, +ty); }
    MAP.onChange = (/** @type {number} */ tx, /** @type {number} */ ty, /** @type {number} */ k, /** @type {number} */ pk, /** @type {string} */ why) => {
      if (why === 'crumble') { SFX.play('crumble', { gain: 0.6 }); burst(tx * 8 + 4, ty * 8 + 4, 6, ROCK[4], 40, 300, 0.6); }
      else if (why === 'shake' && rnd() < 0.5) burst(tx * 8 + 4, ty * 8 + 7, 1, ROCK[4], 10, 200, 0.4);
    };
    // key doors: a closed gate is three SOLID tiles stamped into the live collision grid (foes see it too)
    DOORS = [];
    for (const m of R.grid.marks.get('D') || []) {
      const key = `${id}:D:${m.tx}:${m.ty}`, open = G.doors.includes(key);
      const d = { key, tx: m.tx, ty: m.ty, x: m.tx * 8, y: (m.ty - 2) * 8, open, lift: open ? 1 : 0, told: false };
      if (!open) setDoorTiles(d, TILE.SOLID);
      DOORS.push(d);
    }
    // flame gates: G = the bottom tile of a 3-tall wall of fire, open for good once every brazier Z of the room burns
    GATES = [];
    for (const m of R.grid.marks.get('G') || []) {
      const key = `${id}:G:${m.tx}:${m.ty}`, open = G.gates.includes(key);
      const g = { key, tx: m.tx, ty: m.ty, x: m.tx * 8, y: (m.ty - 2) * 8, open, fade: open ? 1 : 0 };
      if (!open) setDoorTiles(g, TILE.SOLID);
      GATES.push(g);
    }
    // a cooled forge (its escape survived): the lava is a black crust floor for good
    if (R.def.escape && G.escaped.includes(id)) {
      for (let ty = 0; ty < MAP.h; ty++) for (let tx = 0; tx < MAP.w; tx++) if (MAP.kind(tx, ty) === TILE.HAZARD && MAP.mat(tx, ty) >= MAT_LAVA && MAP.mat(tx, ty) <= MAT_LAVA_TOP) MAP.kinds[ty * MAP.w + tx] = TILE.SOLID;
      MAP.version++;
    }
    // lava surface runs (lights, glow, spits) and shade-veil tiles (+ their clusters, one light each)
    LAVAS = []; VEILS = []; VEIL_CL = [];
    {
      const seen = new Uint8Array(MAP.w * MAP.h);
      for (let ty = 0; ty < MAP.h; ty++) {
        let x0 = -1;
        for (let tx = 0; tx <= MAP.w; tx++) {
          const lava = tx < MAP.w && MAP.kind(tx, ty) === TILE.HAZARD && MAP.mat(tx, ty) >= MAT_LAVA && MAP.mat(tx, ty) <= MAT_LAVA_TOP
            && !(ty > 0 && MAP.kind(tx, ty - 1) === TILE.HAZARD && MAP.mat(tx, ty - 1) >= MAT_LAVA);
          if (lava && x0 < 0) x0 = tx;
          if (!lava && x0 >= 0) { LAVAS.push({ x0: x0 * 8, x1: tx * 8, y: ty * 8 }); x0 = -1; }
          if (tx < MAP.w && MAP.kind(tx, ty) === TILE.SOLID && MAP.mat(tx, ty) === MAT_VEIL) VEILS.push(ty * MAP.w + tx);
        }
      }
      for (const i0 of VEILS) {
        if (seen[i0]) continue;
        const st = [i0]; let n = 0, sx = 0, sy = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; seen[i0] = 1;
        while (st.length) {
          const i = /** @type {number} */ (st.pop()), tx = i % MAP.w, ty = (i / MAP.w) | 0; n++; sx += tx; sy += ty;
          x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty);
          for (const j of [i - 1, i + 1, i - MAP.w, i + MAP.w]) if (j >= 0 && j < MAP.w * MAP.h && !seen[j] && MAP.mat(j % MAP.w, (j / MAP.w) | 0) === MAT_VEIL && R.grid.kinds[j] === TILE.SOLID) { seen[j] = 1; st.push(j); }
        }
        VEIL_CL.push({ x: (sx / n) * 8 + 4, y: (sy / n) * 8 + 4, x0: x0 * 8, x1: (x1 + 1) * 8, y0: y0 * 8, y1: (y1 + 1) * 8 });
      }
    }
    WORLD = createMoverWorld(MAP);
    // crushers: R = the left tile of a 3-wide bronze piston hung at the ceiling; it slams down to the floor on a period
    CRUSHERS = [];
    for (const m of R.grid.marks.get('R') || []) {
      const top = m.ty * 8, x = m.tx * 8;
      let fy = m.ty + 2; while (fy < MAP.h && ![0, 1, 2].some((i) => MAP.isSolidTile(m.tx + i, fy))) fy++;
      const bot = Math.max(top, fy * 8 - 16);
      const solid = WORLD.addSolid(x, top, 24, 16, { material: 1 });
      CRUSHERS.push({ solid, x, top, bot, y: top, anchor: m.ty * 8, st: 'wait', t: -((m.tx * 0.37) % 2.4), shake: 0 });
    }
    // lifts: E = the left tile of a 4-tile deck at its lower stop; it rises to 3 tiles under the first solid above
    LIFTS = [];
    for (const m of R.grid.marks.get('E') || []) {
      let sy = m.ty - 1;
      while (sy > 0 && ![0, 1, 2, 3].some((i) => MAP.isSolidTile(m.tx + i, sy))) sy--;
      const botY = m.ty * 8, topY = Math.min(botY, sy > 0 ? (sy + 3) * 8 : 8);
      const ride = createRide(WORLD, { path: [[m.tx * 8, botY], [m.tx * 8, topY]], w: 32, h: 6, oneWay: true, speed: 50, wait: 1, start: 'board', mode: 'pingpong', material: 1,
        onEvent: (/** @type {string} */ t) => { if (t === 'depart') SFX.play('lift'); else if (t === 'arrive') SFX.play('lift', { gain: 0.5, pitch: 0.7 }); } });
      LIFTS.push({ ride, x: m.tx * 8, top: topY, bot: botY, anchor: Math.max(0, sy + 1) * 8 });
    }
    // updrafts: U = the bottom-centre tile of a 3-tile column of wind that rises to the first solid
    DRAFTS = [];
    for (const m of R.grid.marks.get('U') || []) {
      let ty = m.ty; while (ty > 0 && !MAP.isSolidTile(m.tx, ty - 1)) ty--;
      DRAFTS.push({ x0: (m.tx - 1) * 8, x1: (m.tx + 2) * 8, y0: ty * 8, y1: (m.ty + 1) * 8 });
    }
    // the moonlight column: an open up exit locked 'bossN' (today the Maw's 'boss2' exit) lifts Lumen into the room above
    LIFTCOL = [];
    // (armed: it lifts only a hero who walks or jumps into it from the Maw; one dropping in from the crown above is let
    // down, and the column re-arms once he has stepped out of its span)
    for (const e of R.def.exits) if (e.side === 'up' && e.locked && /^boss\d+$/.test(e.locked) && lockOpen(e.locked, id)) {
      const c = { x0: e.from * 8, x1: (e.to + 1) * 8, y0: 0, y1: R.grid.pxH, armed: true };
      if (at && at.y < 24 && at.x + 4 >= c.x0 - 8 && at.x + 4 < c.x1 + 8) c.armed = false;
      LIFTCOL.push(c);
    }
    const marks = R.grid.marks;
    let sx = 40, sy = 100;
    if (at) { sx = at.x; sy = at.y; }
    else { const p = (marks.get('P') || marks.get('S') || [{ x: 40, y: 200 }])[0]; sx = p.x - 4; sy = p.y - 16; }
    const feel = abilityFeel({ SWIM: 1, END_MARGIN: 0, WALL_JUMP_Y: 290, WALL_REACH: 2 });
    const prev = CTL;
    CTL = createHeroCtl(WORLD, sx, sy, { feel, onEvent: heroEvent });
    CTL.body.squish = () => { lifeCall('event', 'boom', { x: CTL.body.x + 4, y: CTL.body.y + 8 }); unCrush(); hurtHero(1, CTL.body.x, true); };   // a crusher's hit
    if (at && prev) { CTL.vx = at.vx ?? 0; CTL.vy = at.vy ?? 0; CTL.facing = at.facing ?? 1; CTL.refresh(); }
    hero.safe = { x: CTL.body.x, y: CTL.body.y };
    // entities from the marks
    ENEMIES = []; SHOTS = []; ITEMS = []; PROPS = []; BOSS = null; PARTS = []; GHOSTS = []; BRAZIERS = []; ANCHORS = [];
    const sid = stageOf(id).id;
    let oi = 0;
    for (const [ch, list] of marks) for (const m of list) {
      const key = `${id}:${ch}:${m.tx}:${m.ty}`;
      if (ch === 'o') { oi++; if (!G.orbs.includes(key)) ITEMS.push({ kind: 'orb', x: m.x, y: m.y - 4, key, ph: rnd() * 6 }); }
      else if (ch === 'L') { if (!G.lifecells.includes(key)) ITEMS.push({ kind: 'life', x: m.x, y: m.y - 8, key, ph: 0 }); }
      else if (ch === 'K') { if (!G.seeds.includes(key)) ITEMS.push({ kind: 'seed', x: m.x, y: m.y - 9, key, ph: 0, stage: sid }); }
      else if (ch === 'k') { if (!G.keysGot.includes(key)) ITEMS.push({ kind: 'key', x: m.x, y: m.y - 7, key, ph: 0 }); }
      else if (ch === 'A') { PROPS.push({ kind: 'shrine', x: m.x, y: m.y, ability: shrineAbility(id) }); }
      else if (ch === 'S') { PROPS.push({ kind: 'well', x: m.x, y: m.y, key }); }
      else if (ch === 'T') { PROPS.push({ kind: 'altar', look: STAGES[sid - 1].altar || 'moonwell', x: m.x, y: m.y, stage: sid }); }
      else if (ch === 'Z') BRAZIERS.push({ key, x: m.x, y: m.y, lit: G.braziers.includes(key), t: G.braziers.includes(key) ? 9 : 0 });
      else if (ch === '@') ANCHORS.push({ x: m.x, y: m.y - 4, glow: 0 });
      else if (FOE_OF_MARK[ch]) { const e = makeFoe(FOE_OF_MARK[ch], m.x, m.y); if (e) ENEMIES.push(e); }
      else if (BOSS_OF_MARK[ch]) {
        const k = BOSS_OF_MARK[ch], def = /** @type {any} */ (BOSSES)[k];
        if (!G.bosses.includes(k) && def && typeof def.make === 'function') {
          const B0 = def.make(m.x, m.y, CTX);
          // the BOSSES key is the boss's id everywhere (G.bosses, STAGES[].boss): main reads B.bossId, never a plug's own `id`
          if (B0) { B0.kind = k; B0.plug = def; B0.bossId = k; B0.name = B0.name || def.name || k.toUpperCase(); if (B0.hurt === undefined) B0.hurt = 0; if (B0.max === undefined) B0.max = B0.maxHp ?? B0.hp; BOSS = B0; }
        }
      }
    }
    void oi;
    if (!R.pools) { const WR = wetRows(R.def); R.pools = []; WR.forEach((/** @type {string} */ row, /** @type {number} */ ty) => { let x0 = -1; for (let tx = 0; tx <= row.length; tx++) { const on = row[tx] === '~'; if (on && x0 < 0) x0 = tx; if (!on && x0 >= 0) { let d = 0; while (ty + d < WR.length && /[~w]/.test(WR[ty + d][x0])) d++; R.pools.push({ x: x0 * 8, y: ty * 8, w: (tx - x0) * 8, h: d * 8 }); x0 = -1; } } }); }
    cam.setScene({ pxW: R.grid.pxW, pxH: R.grid.pxH });
    cam.snap(CTL.body);
    // a dark room: the biome's light all but gone (computed once per cached room; braziers, flares, lava and Lumen light it)
    if (R.def.dark && !R.envDark) {
      const e = R.env, mul = (/** @type {number[]} */ a, /** @type {number} */ k) => (Array.isArray(a) ? a.map((v) => v * k) : a);
      R.envDark = { ...e, areas: e.areas || [], ambient: { ...e.ambient, near: mul(e.ambient.near, 0.22), far: mul(e.ambient.far, 0.3) },
        sun: { ...e.sun, intensity: (e.sun.intensity || 1) * 0.12 }, gi: { ...(e.gi || {}), sky: [0, 0, 0] } };
      R.envLit = e; R.env = R.envDark;
    }
    envNow = R.env; eclK = 1;
    app.renderer.setEnvironment(R.env);
    app.setLayers(R.baked);
    SFX.music((BOSS && BOSS.plug.introMusic) || roomMusic());
    SFX.ambience(R.biome.ambience || 'cave');   // every biome names its own (game/stageN/biomes.js); 'cave' is only a safe default
    toast = { text: R.def.name, sub: '', t: 3 };
    // the first room of a new stage: its name and goal
    if (!G.stagesSeen.includes(sid)) { G.stagesSeen.push(sid); const st = stageOf(id); banner = { title: st.name.toUpperCase(), how: st.goal, t: 5.5 }; saveGame(); }
    lifeCall('enter', LCTX);
    // an escape that is not set off by the room's seed (escape.seed === false) wakes as Lumen comes in
    if (R.def.escape && R.def.escape.seed === false && !G.escaped.includes(id)) startEscape('');
  }
  /** the room's own music: the room's, else its biome's (every biome names one), else a safe default */
  const roomMusic = () => R.def.music || R.biome.music || 'cave';
  /** the controller feel numbers of the powers owned @param {Record<string, number>} [base] */
  function abilityFeel(base = {}) {
    const A = G.abilities;
    return { ...base,
      AIR_JUMPS: A.leap ? 1 : 0, DASH: A.dash ? 1 : 0, WALL_SLIDE_MAX: A.cling ? 55 : 0, WALL_JUMP_X: A.cling ? 150 : 0,
      GLIDE: A.glide ? 1 : 0, SLAM: A.slam ? 1 : 0, DIVE: A.dive ? 1 : 0, WATER_DASH: A.dive && A.dash ? 1 : 0,
      SWIM_SINK: A.dive ? 110 : 70, SWIM_RISE: A.dive ? 90 : 50, SWIM_RUN_MAX: A.dive ? 90 : 60, SWIM_STROKE: A.dive ? 160 : 120 };
  }
  /** stamp a door's three tiles (SOLID closed, EMPTY open) into the live collision grid @param {any} d @param {number} k */
  function setDoorTiles(d, k) {
    for (let i = 0; i < 3; i++) { const ty = d.ty - i; if (ty >= 0 && d.tx >= 0 && d.tx < MAP.w && ty < MAP.h) MAP.kinds[ty * MAP.w + d.tx] = k; }
    MAP.version++;
  }

  // ---- hero events from the controller ----
  /** @param {string} type @param {any} e */
  function heroEvent(type, e) {
    if (type === 'jump') SFX.play('jump');
    else if (type === 'airjump') { SFX.play('doublejump'); burst(e.x, e.y, 10, SPIRIT[3], 50, 0, 0.4); hero.ear = 1; }
    else if (type === 'walljump') { SFX.play('walljump'); burst(e.x - e.dir * 4, e.y - 8, 6, SNOW[3], 40, 60, 0.35); }
    else if (type === 'land') { if (e.fall > 24) { SFX.play('land'); hero.landSquash = 0.12; burst(e.x, e.y, 5, R.biome.cap ? R.biome.cap[3] : ROCK[4], 30, 80, 0.3); } }
    else if (type === 'dash') { SFX.play('dash'); hero.ear = 1; }
    else if (type === 'dashhit') { breakBramble(e.x, e.y); }
    else if (type === 'water') { if (e.on && e.speed > 60) { SFX.play('splash'); burst(e.x, e.y, 12, WATER[5], 70, 300, 0.5); } }
    else if (type === 'stroke') { if (G.abilities.dive) { SFX.play('dive', { gain: 0.6 }); burst(e.x, e.y + 8, 4, WATER[5], 30, -30, 0.5); } }
    else if (type === 'glide') { if (e.on) { SFX.play('glide', { gain: 0.6 }); hero.ear = 1; } }
    else if (type === 'slam') { SFX.play('slam'); hero.ear = 1; burst(e.x, e.y - 8, 8, GOLD[3], 40, 0, 0.3); }
    else if (type === 'slamland') slamLand(e.x, e.y);
    else if (type === 'tether') {
      if (e.on) { SFX.play('tether'); hero.ear = 1; lifeBurst(e.x, e.y, 8, SPIRIT[4], 40, 0, 0.35); }
      else if (e.jump) { SFX.play('tetherRelease'); lifeBurst(e.x, e.y, 6, CRYSTAL[4], 40, 0, 0.3); hero.ear = 1; }
      else SFX.play('tetherRelease', { gain: 0.5 });
    }
    lifeCall('event', type, e);
  }
  /**
   * A slam lands: cracked stone under and beside the feet breaks (and the slam plunges on through the hole), foes
   * near the feet take 2, the camera shakes. @param {number} x feet centre @param {number} y feet
   */
  function slamLand(x, y) {
    const tx = Math.floor(x) >> 3, ty = Math.floor(y) >> 3;
    const seeds = [];
    for (let dy = 0; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) seeds.push([tx + dx, ty + dy]);
    seeds.push([tx - 2, ty - 1], [tx + 1, ty - 1], [tx - 1, ty - 1]);
    const n = breakCluster(seeds, MAT_CRACKED, 48);
    cam.addTrauma(n ? 0.75 : 0.5); flash = Math.max(flash, n ? 0.08 : 0.03);
    SFX.play('slamland');
    burst(x, y, 14, ROCK[4], 90, 300, 0.5);
    const box = { x: x - 22, y: y - 20, w: 44, h: 26 };
    CTX.hitFrom = 'slam';
    for (const e of ENEMIES) if (!e.dead && overlap(box, e)) hitEnemy(e, 2, 0);
    if (BOSS && !BOSS.dead && BOSS.st !== 'intro' && overlap(box, BOSS)) hitEnemy(BOSS, 2, 0);
    CTX.hitFrom = 'side';
    if (n) { SFX.play('crumble'); CTL.resumeSlam(); }
  }
  /**
   * Break every breakable tile of material `mat` connected to the seed tiles (at most `max`), recorded in G.broken.
   * @param {number[][]} seeds @param {number} mat @param {number} [max] @returns {number} tiles broken
   */
  function breakCluster(seeds, mat, max = 400) {
    const stack = seeds.filter(([cx, cy]) => MAP.kind(cx, cy) === TILE.BREAKABLE && MAP.mat(cx, cy) === mat);
    const seen = new Set();
    let n = 0;
    while (stack.length && n < max) {
      const [cx, cy] = /** @type {number[]} */ (stack.pop()); const k = cx + ',' + cy;
      if (seen.has(k) || MAP.kind(cx, cy) !== TILE.BREAKABLE || MAP.mat(cx, cy) !== mat) continue; seen.add(k);
      MAP.breakTile(cx, cy); n++; G.broken.push(`${G.room}:${cx}:${cy}`);
      if (mat === MAT_BRAMBLE) burst(cx * 8 + 4, cy * 8 + 4, 4, THORN[3], 80, 200, 0.6);
      else { burst(cx * 8 + 4, cy * 8 + 4, 5, ROCK[3], 90, 400, 0.7); burst(cx * 8 + 4, cy * 8 + 4, 2, STONE[4], 60, 300, 0.5); }
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return n;
  }
  /** @param {number} x @param {number} y */
  function breakBramble(x, y) {
    const tx = Math.floor(x) >> 3, ty0 = (Math.floor(y) >> 3) - 2;
    // flood the connected bramble cluster from any bramble tile touched (the dash never breaks cracked stone)
    const seeds = [];
    for (let ty = ty0; ty <= ty0 + 3; ty++) for (let dx = -1; dx <= 1; dx++) seeds.push([tx + dx, ty]);
    if (breakCluster(seeds, MAT_BRAMBLE)) { SFX.play('bramble'); cam.addTrauma(0.35); }
  }

  /**
   * A boss's death has played out: the last stage's boss ends the game, any other opens its 'bossN' exits (the room is
   * re-entered where the hero stands) with its stage's banner and music. @param {any} B
   */
  function bossCleared(B) {
    const id = B.bossId;
    if (!G.bosses.includes(id)) G.bosses.push(id);
    const last = STAGES[STAGES.length - 1];
    if (id === last.boss) { if (!G.done) finishGame(); return; }
    saveGame();
    const st = stageOfBoss(id) || stageOf(G.room);
    const bb = CTL.body, seal0 = R.seal;
    enterRoom(G.room, { x: bb.x, y: bb.y, vx: CTL.vx, vy: CTL.vy, facing: CTL.facing }); toast.t = 0;
    SFX.play('door'); if (st.clearMusic) SFX.music(st.clearMusic); cam.addTrauma(0.9); flash = 0.3;
    if (seal0) burst((seal0.x0 + seal0.x1) / 2, seal0.y, 40, sealBurstColor(seal0), 120, 300, 1);
    for (const c of LIFTCOL) burst((c.x0 + c.x1) / 2, Math.min(R.grid.pxH - 8, CTL.body.y), 30, SPIRIT[4], 90, -60, 1.2);
    const cb = st.clearBanner || { title: `${(B.name || id).toUpperCase()} FALLS`, how: '' };
    banner = { title: cb.title, how: cb.how, t: 6 };
  }
  function finishGame() {
    G.done = true; saveGame();
    setMode('ending'); SFX.music('ending');
    // the heart blooms: more fill and a warmer key over the arena
    const e = R.env, mul = (/** @type {number[]} */ a, /** @type {number} */ k) => a.map((v) => v * k);
    const base = R.envLit || e;   // a `dark` room lights up again for the ending (the eclipse never changes R.env)
    envNow = { ...base, ambient: { ...base.ambient, near: mul(base.ambient.near, 1.7), far: mul(base.ambient.far, 1.4) }, sun: { ...base.sun, intensity: (base.sun.intensity || 1) * 1.5 } };
    app.renderer.setEnvironment(envNow);
  }

  // ---- damage ----
  /** @param {number} n @param {number} fromX @param {boolean} [respawnSafe] */
  function hurtHero(n, fromX, respawnSafe = false) {
    if (hero.inv > 0 || hero.dead !== 0 || mode !== 'play') return;
    hero.hp -= n; hero.inv = 1.1; flash = 0.12; cam.addTrauma(0.5);
    lifeCall('event', 'hurt', { x: CTL.body.x + 4, y: CTL.body.y + 8, n });
    SFX.play('hurt');
    burst(CTL.body.x + 4, CTL.body.y + 8, 14, THORN[4], 90, 0, 0.5);
    if (hero.hp <= 0) { heroDie(); return; }
    if (respawnSafe) {
      if (ESC && hero.safe.y + 16 > ESC.y - 24) escapeRescue();
      CTL.endDash(); if (CTL.tethered) CTL.release(); CTL.place(hero.safe.x, hero.safe.y); cam.snap(CTL.body);
    }
    else { const d = CTL.body.x + 4 < fromX ? -1 : 1; CTL.knock(d * 150, -170, 0.22); }
  }
  function heroDie() {
    if (ESC) { abortEscape(); saveGame(); }   // the escape starts over: the seed waits again
    if (CTL.tethered) CTL.release();
    hero.dead = 1.6; G.deaths++; SFX.play('die'); burst(CTL.body.x + 4, CTL.body.y + 8, 40, SPIRIT[3], 120, 0, 1.2);
  }
  function respawn() {
    // back to the last well (or the start), full health
    hero.hp = G.maxHp; hero.inv = 1; hero.dead = 0; hero.drift = 0;
    const sp = G.spawn;
    if (sp) enterRoom(sp.room, { x: sp.x - 4, y: sp.y - 16 }); else enterRoom(stageOf(G.room).start in ROOMS ? stageOf(G.room).start : START_ROOM, null);
  }
  /** did the last hitEnemy call clink off a plug-in's hit() (blocked, no damage)? */
  let hitBlocked = false;
  /** @param {any} e @param {number} n @param {number} dir */
  function hitEnemy(e, n, dir) {
    hitBlocked = false;
    if (e.hurt > 0.12 || e.dead) return false;
    const isBoss = e === BOSS;
    // a plug-in foe may refuse the hit (armour): a clink, no damage, but it still counts for a bounce
    if (e.plug && typeof e.plug.hit === 'function' && e.plug.hit(e, n, dir, CTX) === false) {
      if (!(e.clinkT > 0)) { SFX.play('shellclink'); burst(e.x + e.w / 2 - dir * e.w / 2, e.y + e.h / 2, 5, GOLD[4], 70, 0, 0.25); cam.kick(dir, 0); }
      e.clinkT = 0.15; hitBlocked = true;
      return true;
    }
    e.hp -= n; e.hurt = 0.3; e.kb = dir * 120;
    lifeCall('event', 'hit', { x: e.x + e.w / 2, y: e.y + e.h / 2, dir, boss: isBoss, from: CTX.hitFrom });
    cam.kick(dir * (isBoss ? 3 : 2), 0); flash = Math.max(flash, 0.04);
    SFX.play(isBoss ? (e.plug && e.plug.sfxHit) || 'boss2Hit' : 'hit');
    burst(e.x + e.w / 2, e.y + e.h / 2, 8, SPIRIT[4], 90, 0, 0.35);
    if (e.hp <= 0) {
      e.dead = true;
      // a boss's killing blow: saved at once; main plays its death roar ONCE here (a plug must not roar again on its
      // first dead tick; sfxRoar: false mutes it), and its burst of death is a 'boom' for the living layer
      if (isBoss) { const bid = e.bossId; if (!G.bosses.includes(bid)) G.bosses.push(bid); saveGame(); SFX.play('enemyDie', { pitch: 0.5 }); if (!e.plug || e.plug.sfxRoar !== false) SFX.play((e.plug && e.plug.sfxRoar) || 'boss2Roar', { pitch: 0.7 }); cam.addTrauma(1); e.dieT = 0; for (const x of ENEMIES) x.dead = true; SHOTS = []; lifeCall('event', 'boom', { x: e.x + e.w / 2, y: e.y + e.h / 2 }); lifeCall('event', 'roar', { x: e.x + e.w / 2, y: e.y + e.h / 2 }); }
      else { SFX.play('enemyDie'); burst(e.x + e.w / 2, e.y + e.h / 2, 18, EMBER[3], 100, 0, 0.6); for (let i = 0; i < 2; i++) ITEMS.push({ kind: 'mote', x: e.x + e.w / 2 + (rnd() - 0.5) * 10, y: e.y + e.h / 2, vx: (rnd() - 0.5) * 60, vy: -60 - rnd() * 40, ph: 0, t: 0 }); }
    }
    return true;
  }

  const panT = { x: 0, y: 0, w: 8, h: 16 };
  function titleBackdrop() {
    enterRoom('glade', null); toast.t = 0;
    panT.x = 200; panT.y = R.grid.pxH - 80; cam.snap(panT);
  }
  // ---- modes ----
  /** @param {string} m */
  function setMode(m) { mode = m; modeT = 0; }
  function newGame() { G = freshState(); hero.dead = 0; hero.drift = 0; hero.inv = 0; hero.hp = G.maxHp; hero.energy = 0; saveGame(); enterRoom(START_ROOM, null); setMode('play'); banner = { title: 'GLIMMERWOOD', how: STAGES[0].goal, t: 4.5 }; }
  function continueGame() { loadGame(); hero.dead = 0; hero.drift = 0; hero.inv = 0; hero.hp = G.maxHp; hero.energy = 0; const sp = G.spawn; if (sp) enterRoom(sp.room, { x: sp.x - 4, y: sp.y - 16 }); else enterRoom(G.room || START_ROOM, null); setMode('play'); }

  // ---- the play tick ----
  /** @param {number} dt */
  function play(dt) {
    const input = app.input;
    G.time += dt; tick++; dtNow = dt;
    wind = Math.sin(tick / 200) * 0.6 + Math.sin(tick / 77) * 0.4;
    if (hero.dead !== 0) { if (hero.dead > 0) { hero.dead -= dt; if (hero.dead <= 0) { hero.dead = -1; startFade(() => respawn()); } } return; }
    if (input.pressed('pause')) { setMode('pause'); pauseSel = 0; SFX.play('pause'); return; }
    if (input.pressed('map')) { setMode('map'); SFX.play('menu'); return; }
    // healing: hold interact on the ground with 3 energy
    const canHeal = CTL.grounded && hero.energy >= 3 && hero.hp < G.maxHp;
    if (input.down('interact') && canHeal) { hero.healT += dt; if (hero.healT > 0.8) { hero.healT = 0; hero.energy -= 3; hero.hp++; SFX.play('heal'); burst(CTL.body.x + 4, CTL.body.y + 8, 16, LIFE[3], 50, -40, 0.7); } }
    else hero.healT = 0;
    const healing = hero.healT > 0;
    WORLD.update(dt);
    for (const L of LIFTS) L.ride.update(dt);
    if (CRUSHERS.length) updateCrushers(dt);
    MAP.update(dt);
    if (hero.drift > 0) { hero.drift -= dt; if (input.axisX() === 0) CTL.vx = hero.driftDir * 100; }
    {   // updraft columns lift a glider; currents push a swimmer
      const hb = CTL.body, cx = hb.x + hb.w / 2;
      CTL.updraft = DRAFTS.some((d) => cx >= d.x0 && cx < d.x1 && hb.y + hb.h > d.y0 && hb.y < d.y1);
      let cur = 0;
      if (CTL.swimming || CTL.anim.inWater) for (const c of R.def.currents || []) if (cx >= c.x0 * 8 && cx < (c.x1 + 1) * 8 && hb.y + 8 >= c.y0 * 8 && hb.y + 8 < (c.y1 + 1) * 8) cur += c.dx || 0;
      CTL.current = cur;
    }
    stage3Pre(dt, healing ? IDLE : input);
    CTL.update(dt, healing ? IDLE : input);
    const b = CTL.body;
    stage3Post(dt);
    lifeCall('update', dt, LCTX);
    // a slam into thorns or a foe bounces off them like a down-strike
    if (CTL.slamming) {
      const below = { x: b.x - 2, y: b.y + b.h - 4, w: b.w + 4, h: 10 };
      let bounce = MAP.hazardAt(Math.floor(below.x), Math.floor(below.y), below.w, below.h);
      CTX.hitFrom = 'slam';
      for (const e of ENEMIES) if (!e.dead && overlap(below, e) && hitEnemy(e, 2, 0)) bounce = true;
      if (BOSS && !BOSS.dead && BOSS.st !== 'intro' && overlap(below, BOSS) && hitEnemy(BOSS, 2, 0)) bounce = true;
      CTX.hitFrom = 'side';
      if (bounce) { CTL.endSlam(); CTL.vy = -260; CTL.refresh(); hero.inv = Math.max(hero.inv, 0.25); cam.addTrauma(0.3); SFX.play('slamland', { gain: 0.6, pitch: 1.3 }); }
    }
    if (CTL.grounded) MAP.standOn(b.x, b.y + b.h, b.w);
    // attack
    if (hero.attackCd > 0) hero.attackCd -= dt;
    if (hero.attackT > 0) hero.attackT -= dt;
    if (input.pressed('attack') && hero.attackCd <= 0 && !CTL.dashing && !CTL.slamming) {
      hero.attackT = 0.16; hero.attackCd = 0.28;
      hero.attackDir = input.down('up') ? 'up' : input.down('down') && !CTL.grounded ? 'down' : 'side';
      SFX.play('attack', { pitch: 0.95 + rnd() * 0.1 });
      const box = attackBox();
      let pogo = false;
      CTX.hitFrom = hero.attackDir;
      for (const e of ENEMIES) if (!e.dead && overlap(box, e) && hitEnemy(e, 1, CTL.facing)) pogo = true;
      if (BOSS && !BOSS.dead && BOSS.st !== 'intro' && overlap(box, BOSS) && hitEnemy(BOSS, 1, CTL.facing)) pogo = true;
      CTX.hitFrom = 'side';
      for (const s of SHOTS) if (overlap(box, { x: s.x - 3, y: s.y - 3, w: 6, h: 6 })) { s.life = 0; burst(s.x, s.y, 5, SPIRIT[3], 50); }
      if (G.abilities.flare) for (const z of BRAZIERS) if (!z.lit && overlap(box, { x: z.x - 6, y: z.y - 14, w: 12, h: 14 })) lightBrazier(z);
      if (hero.attackDir === 'down' && (pogo || MAP.hazardAt(Math.floor(box.x), Math.floor(box.y), box.w, box.h))) { CTL.vy = -250; CTL.refresh(); }
    }
    // ember flare: hold STRIKE, release to loose a bolt (the hold glows on Lumen)
    if (G.abilities.flare) {
      if (input.down('attack') && !healing && !CTL.dashing && !CTL.slamming && !CTL.swimming) {
        hero.charge += dt;
        if (!chargeSnd && hero.charge >= 0.12) { chargeSnd = true; SFX.play('flareCharge'); }   // a held strike, not a tap
      } else { if (hero.charge >= FLARE_HOLD) fireFlare(); hero.charge = 0; chargeSnd = false; }
    }
    if (BOLTS.length) updateBolts(dt);
    for (const z of BRAZIERS) if (z.lit) z.t += dt;
    for (const g of GATES) if (g.open && g.fade < 1) g.fade = Math.min(1, g.fade + dt * 1.4);
    if (ESC) updateEscape(dt);
    stage3Sounds(dt);
    // hazards: thorns hurt and send the hero back to safe ground
    if (MAP.hazardAt(b.x + 1, b.y + 2, b.w - 2, b.h - 2)) {
      // lava never holds a body: still invulnerable from the last hurt, it is lifted straight back to safe ground
      const lava = LAVAS.length > 0 && inLava(b);
      if (lava) SFX.play('lavaHiss');
      if (hero.inv > 0 && lava) { CTL.endDash(); CTL.place(hero.safe.x, hero.safe.y); cam.snap(CTL.body); lifeBurst(b.x + 4, b.y + 12, 10, EMBER[3], 60, 200, 0.5); }
      else hurtHero(1, b.x, true);
    }
    // the last safe ground
    hero.lastSafeT -= dt;
    if (CTL.grounded && hero.lastSafeT <= 0 && !(ESC && b.y + b.h > ESC.y - 24) && !underCrusher(b.x, b.w) && !MAP.hazardAt(b.x - 10, b.y, b.w + 20, b.h + 4) && MAP.rectSolid(b.x - 4, b.y + b.h, b.w + 8, 1) && !MAP.overlapKind(b.x - 8, b.y + b.h, b.w + 16, 8, TILE.CRUMBLE)) { hero.safe = { x: b.x, y: b.y }; hero.lastSafeT = 0.25; }
    // fell out of the room bottom (no exit): back to safe ground
    if (!pending && b.y > R.grid.pxH + 24 && !MAP.exitAt(b.x, b.y, b.w, b.h)) hurtHero(1, b.x, true);
    if (hero.inv > 0) hero.inv -= dt;
    // enemies, shots, contact
    for (const e of ENEMIES) if (!e.dead) {
      if (e.hurt > 0) e.hurt -= dt; if (e.clinkT > 0) e.clinkT -= dt;
      e.plug.update(e, dt, CTX); if (e.dead) continue;
      if (!e.noContact && overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 2 }, e)) {
        if (CTL.dashing && G.abilities.dash) { CTX.hitFrom = 'dash'; hitEnemy(e, 1, CTL.dashDir); CTX.hitFrom = 'side'; }
        else if (!CTL.slamming) { const was = hero.inv; hurtHero(1, e.x + e.w / 2); if (hero.inv > was && typeof e.plug.contact === 'function') e.plug.contact(e, CTX); }
      }
    }
    ENEMIES = ENEMIES.filter((e) => !e.dead);
    if (BOSS) {
      if (BOSS.hurt > 0) BOSS.hurt -= dt; if (BOSS.clinkT > 0) BOSS.clinkT -= dt;
      BOSS.plug.update(BOSS, dt, CTX);
      // music on waking (plug.music; `false`: the plug starts its own), its intro roar for the living layer
      if (BOSS.awake && !BOSS.musicOn && !BOSS.dead) { BOSS.musicOn = true; if (BOSS.plug.music !== false) SFX.music(BOSS.plug.music || 'boss2'); }
      if (BOSS.roared && !BOSS.roarSent) { BOSS.roarSent = true; lifeCall('event', 'roar', { x: BOSS.x + BOSS.w / 2, y: BOSS.y + BOSS.h / 2 }); }
      if (BOSS.dead && BOSS.done && !BOSS.cleared) { BOSS.cleared = true; bossCleared(BOSS); }
      if (BOSS && !BOSS.dead && BOSS.awake && BOSS.st !== 'intro' && !BOSS.noContact && overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 2 }, { x: BOSS.x + 3, y: BOSS.y + 3, w: BOSS.w - 6, h: BOSS.h - 6 })) {
        // a dash into a boss is a dash into a foe: the boss takes 1 (its own i-frames apply) and Lumen nothing, unless
        // the boss's hit() turns it aside (a clink): then its body hurts as usual
        let hurt = true;
        if (CTL.dashing && G.abilities.dash) { CTX.hitFrom = 'dash'; hitEnemy(BOSS, 1, CTL.dashDir); CTX.hitFrom = 'side'; hurt = hitBlocked; }
        if (hurt && BOSS && !BOSS.dead) hurtHero(1, BOSS.x + BOSS.w / 2);
      }
    }
    updateEclipse();
    // key doors: touching a closed one with a key opens it for good
    for (const d of DOORS) {
      if (d.open) { if (d.lift < 1) d.lift = Math.min(1, d.lift + dt * 1.2); continue; }
      if (overlap({ x: b.x - 2, y: b.y, w: b.w + 4, h: b.h }, { x: d.x, y: d.y, w: 8, h: 24 })) {
        if (G.keys > 0) {
          G.keys--; d.open = true; G.doors.push(d.key); setDoorTiles(d, TILE.EMPTY); saveGame();
          SFX.play('door'); cam.addTrauma(0.35); burst(d.x + 4, d.y + 12, 16, GOLD[3], 50, 0, 0.8);
          toast = { text: 'The gate opens', sub: G.keys ? `${G.keys} key${G.keys === 1 ? '' : 's'} left` : '', t: 2.5 };
        } else if (!d.told) { d.told = true; toast = { text: 'Locked - find a key', sub: '', t: 2.5 }; }
      }
    }
    for (const s of SHOTS) {
      s.vy += s.g * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (MAP.solidAt(Math.floor(s.x), Math.floor(s.y))) { s.life = 0; burst(s.x, s.y, 4, EMBER[2], 40); }
      if (s.life > 0 && !(CTL.dashing && G.abilities.phase) && overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 3 }, { x: s.x - 2, y: s.y - 2, w: 4, h: 4 })) { s.life = 0; hurtHero(1, s.x); }
    }
    SHOTS = SHOTS.filter((s) => s.life > 0);
    // items
    for (const it of ITEMS) {
      it.ph += dt;
      if (it.kind === 'mote') { it.t += dt; it.vy += 160 * dt; it.vx *= 0.98; it.x += it.vx * dt; it.y += it.vy * dt; if (MAP.solidAt(Math.floor(it.x), Math.floor(it.y + 2))) { it.vy *= -0.4; it.y -= 1; } const dx = b.x + 4 - it.x, dy = b.y + 8 - it.y; if (it.t > 0.4 && Math.hypot(dx, dy) < 60) { it.x += dx * dt * 6; it.y += dy * dt * 6; } }
      const box = { x: it.x - 5, y: it.y - 5, w: 10, h: 10 };
      if (overlap({ x: b.x - 1, y: b.y, w: b.w + 2, h: b.h }, box)) collect(it);
    }
    ITEMS = ITEMS.filter((it) => !it.got && !(it.kind === 'mote' && it.t > 8));
    // props: wells, shrines, the tree
    for (const p of PROPS) {
      const near = Math.abs(b.x + 4 - p.x) < 14 && Math.abs(b.y + 16 - p.y) < 20;
      if (p.kind === 'well' && near && CTL.grounded) {
        if (!G.spawn || G.spawn.room !== G.room || G.spawn.x !== p.x || hero.hp < G.maxHp || p.cool === undefined) {
          if (!p.cool || p.cool <= 0) { G.spawn = { room: G.room, x: p.x, y: p.y }; hero.hp = G.maxHp; saveGame(); SFX.play('save'); burst(p.x, p.y - 10, 20, SPIRIT[3], 40, -30, 1); toast = { text: 'Spirit Well', sub: 'Rested. Progress saved.', t: 2.2 }; }
          p.cool = 4;
        }
      }
      if (p.cool > 0) p.cool -= dt;
      if (p.kind === 'shrine' && near && !G.abilities[/** @type {'leap'} */ (p.ability)]) {
        G.abilities[/** @type {'leap'} */ (p.ability)] = true;
        Object.assign(CTL.feel, abilityFeel());
        CTL.refresh(); saveGame(); SFX.play('ability'); flash = 0.4; cam.addTrauma(0.4);
        burst(p.x, p.y - 20, 60, SPIRIT[4], 140, 0, 1.4);
        const info = /** @type {any} */ (ABILITY_INFO)[p.ability] || { name: String(p.ability).toUpperCase(), how: '' };
        banner = { title: info.name, how: info.how, t: 5 };
      }
      if (p.kind === 'altar' && Math.abs(b.x + 4 - p.x) < 34 && Math.abs(b.y + 16 - p.y) < 40) {
        // the altar of this stage (stages.js: the Elder Tree, the Moonwell, the Crown Hearth) takes the stage's seeds
        const st = STAGES[p.stage - 1], got = seedsIn(st.id);
        const seedWord = st.seedName.charAt(0) + st.seedName.slice(1).toLowerCase().replace(/ (\w)/g, (_m, c) => ' ' + c.toUpperCase());
        const altar = st.altarName.charAt(0).toUpperCase() + st.altarName.slice(1), seedC = seedColor(st);
        if (got > G.offered[st.id]) { G.offered[st.id] = got; SFX.play('seed'); flash = 0.25; burst(p.x, p.y - 30, 40, seedC, 80, -20, 1.2);
          if (G.offered[st.id] >= st.seeds && !G.altars[st.id]) { G.altars[st.id] = true; R.seal0 = R.seal; { const bb = CTL.body; enterRoom(G.room, { x: bb.x, y: bb.y, vx: CTL.vx, vy: CTL.vy, facing: CTL.facing }); toast.t = 0; } SFX.play('door'); if (R.seal0) burst((R.seal0.x0 + R.seal0.x1) / 2, R.seal0.y, 40, sealBurstColor(R.seal0), 120, 300, 1); cam.addTrauma(0.9);
            banner = { title: st.awakenBanner.title, how: st.awakenBanner.how, t: 5 }; lifeCall('event', 'altar', { x: p.x, y: p.y, stage: st.id }); }
          else toast = { text: `Seed offered ${G.offered[st.id]} / ${st.seeds}`, sub: st.altarHint, t: 3 };
          saveGame(); }
        else if (!G.altars[st.id] && p.hint !== true) { p.hint = true; const need = st.seeds - G.offered[st.id]; toast = { text: altar, sub: `It needs ${need} more ${seedWord}${need === 1 ? '' : 's'}.`, t: 3 }; }
      }
    }
    // first-cave control hints, each shown once per save
    if (G.room === START_ROOM) {
      const H = TOUCH.used
        ? [[60, 'move', 'Hold the screen sides to run', 'Tap the top of the screen to jump - hold for height'], [300, 'strike', 'Tap the centre to strike', 'Spirit light hits what is in front of you'], [470, 'drop', 'Branches can be dropped through', 'Hold the bottom centre and tap the top']]
        : [[60, 'move', 'ARROWS / A D to run', 'Z, SPACE or UP to jump - hold for height'], [300, 'strike', 'X to strike with spirit light', 'Hold UP or DOWN to strike that way'], [470, 'drop', 'Branches can be dropped through', 'DOWN + JUMP on a branch']];
      for (let hi = 0; hi < H.length; hi++) { const [hx, id, t1, t2] = H[hi], nx = hi + 1 < H.length ? H[hi + 1][0] : 1e9; if (b.x > hx && b.x < nx && !G.hints.includes(id)) { G.hints.push(id); toast = { text: t1, sub: t2, t: 4 }; break; } }
    }
    // exits
    const ex = MAP.exitAt(b.x, b.y, b.w, b.h);
    if (ex && !pending && hero.dead === 0 && !(BOSS && BOSS.dead)) { if (ESC) { if (escapeExit(ex, b)) endEscape(); else abortEscape(); } goThrough(ex); }
    // particles
    for (const p of PARTS) { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.life -= dt; }
    PARTS = PARTS.filter((p) => p.life > 0);
    // hero trail and pose state
    const ph0 = Math.floor(hero.runPh);
    hero.runPh += Math.abs(CTL.anim.vx) * dt * 0.09;
    if (CTL.anim.state === 'run' && Math.floor(hero.runPh) !== ph0 && Math.floor(hero.runPh) % 2 === 0) SFX.play('step', { gain: 0.35, pitch: 0.9 + rnd() * 0.2 });
    if (hero.landSquash > 0) hero.landSquash -= dt;
    hero.ear = Math.max(0, hero.ear - dt * 2);
    if (tick % 2 === 0) { hero.trail.unshift({ x: b.x + 4 - CTL.facing * 3, y: b.y + 7, a: 1 }); if (hero.trail.length > 10) hero.trail.pop(); }
    if (CTL.dashing && tick % 2 === 0) { burst(b.x + 4, b.y + 8, 2, SPIRIT[3], 20, 0, 0.3); GHOSTS.push({ x: b.x + 4, y: b.y + 16, f: CTL.facing, t: 0.22 }); }
    for (const g of GHOSTS) g.t -= dt; GHOSTS = GHOSTS.filter((g) => g.t > 0);
    cam.update(dt, b);
    if (toast.t > 0) toast.t -= dt;
    if (banner.t > 0) banner.t -= dt;
  }
  // ---- stage 3: tether, phase, flares, crushers, braziers + gates, the escape ----
  /** before the controller's tick: pick the anchor in reach, attach on DASH in the air, open the veils for a phase dash, the moonlight column @param {number} dt @param {any} input */
  function stage3Pre(dt, input) {
    const b = CTL.body, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    anchorNear = -1;
    if (ANCHORS.length && G.abilities.tether) {
      let best = TETHER_REACH * TETHER_REACH;
      for (let i = 0; i < ANCHORS.length; i++) {
        const A = ANCHORS[i], d = (A.x - cx) ** 2 + (A.y - cy) ** 2;
        if (d < best && MAP.lineOfSight(cx, cy, A.x, A.y)) { best = d; anchorNear = i; }
      }
      if (anchorNear >= 0 && !CTL.grounded && !CTL.tethered && !CTL.swimming && !CTL.climbing && input.pressed('dash')) { const A = ANCHORS[anchorNear]; if (CTL.attach(A.x, A.y)) A.glow = 1; }
    }
    for (const A of ANCHORS) A.glow = Math.max(0, A.glow - dt * 2);
    if (VEILS.length && G.abilities.phase && !veilOpen && (CTL.dashing || (input.pressed('dash') && !CTL.tethered))) setVeils(true);
    for (const c of LIFTCOL) {
      const inCol = cx >= c.x0 && cx < c.x1 && b.y < c.y1;
      if (!c.armed) { if (!inCol) c.armed = true; continue; }
      if (inCol) { CTL.vy = Math.min(CTL.vy, -210); if (tick % 3 === 0) lifeBurst(cx + (rndL() - 0.5) * 16, b.y + 18, 1, SPIRIT[4], 20, -80, 0.6); }
    }
    void dt;
  }
  /** after the controller's tick: shut the veils once the dash is over and Lumen is out of them @param {number} dt */
  function stage3Post(dt) {
    if (veilOpen && !CTL.dashing) {
      if (!inVeil(CTL.body)) setVeils(false);
    }
    if (veilOpen && CTL.dashing && !phased && inVeil(CTL.body)) { phased = true; SFX.play('phase'); }
    if (veilOpen && CTL.dashing && tick % 2 === 0) lifeBurst(CTL.body.x + 4, CTL.body.y + 8, 2, 0xb890ff, 30, 0, 0.35);
    void dt;
  }
  /** does the body overlap a shade-veil tile of the room? @param {any} b */
  function inVeil(b) {
    const w = MAP.w;
    for (let ty = b.y >> 3; ty <= (b.y + b.h - 1) >> 3; ty++) for (let tx = b.x >> 3; tx <= (b.x + b.w - 1) >> 3; tx++) if (R.grid.kinds[ty * w + tx] === TILE.SOLID && MAP.mat(tx, ty) === MAT_VEIL && VEILS.includes(ty * w + tx)) return true;
    return false;
  }
  /** is the span [x, x + w) under a crusher's column (never safe ground)? @param {number} x @param {number} w */
  function underCrusher(x, w) { for (const C of CRUSHERS) if (x < C.x + 28 && x + w > C.x - 4) return true; return false; }
  /** a squish: the safe spot moves out of the crusher's column, to the free side nearest the hero */
  function unCrush() {
    const s0 = hero.safe, bw = CTL.body.w, bh = CTL.body.h;
    for (const C of CRUSHERS) {
      if (!(s0.x < C.x + 28 && s0.x + bw > C.x - 4)) continue;
      const cands = [C.x - 6 - bw, C.x + 30].sort((a, b) => Math.abs(a - CTL.body.x) - Math.abs(b - CTL.body.x));
      for (const nx of cands) if (!MAP.rectSolid(nx, s0.y, bw, bh) && MAP.rectSolid(nx, s0.y + bh, bw, 2)) { hero.safe = { x: nx, y: s0.y }; return; }
      const nx = cands[0]; hero.safe = { x: nx, y: s0.y }; return;
    }
  }
  /**
   * Room sounds of stage 3: an occasional lava bubble when lava (or the rising escape lava) is near, panned to it; a
   * creak when Lumen steps onto a rope bridge (rate-limited). Uses the living layer's rng, never the game's.
   * @param {number} dt
   */
  function stage3Sounds(dt) {
    const b = CTL.body, hx = b.x + 4, hy = b.y + 8;
    if (bridgeT > 0) bridgeT -= dt;
    if (!(R.def.escape && G.escaped.includes(G.room)) && (LAVAS.length || ESC)) {
      let bd = 1e9, bx = hx;
      for (const L of LAVAS) { const x = clamp(hx, L.x0, L.x1), d = Math.hypot(x - hx, L.y - hy); if (d < bd) { bd = d; bx = x; } }
      if (ESC) { const d = Math.max(0, ESC.y - hy); if (d < bd) { bd = d; bx = hx; } }
      if (bd < 160 && rndL() < dt * 0.7) SFX.play('lava', { gain: 0.35 + 0.5 * (1 - bd / 160), pan: clamp((bx - (cam.x + W / 2)) / (W / 2), -1, 1) });
    }
    if (CTL.grounded) {
      const tx = (b.x + 4) >> 3, ty = (b.y + b.h) >> 3, onBridge = MAP.kind(tx, ty) === TILE.ONEWAY && MAP.mat(tx, ty) === MAT_BRIDGE;
      if (onBridge && !hero.onBridge && bridgeT <= 0) { SFX.play('bridge', { gain: 0.6 }); bridgeT = 0.6; }
      else if (onBridge && Math.abs(CTL.vx) > 40 && bridgeT <= 0 && rndL() < dt * 1.2) { SFX.play('bridge', { gain: 0.35 }); bridgeT = 0.6; }
      hero.onBridge = onBridge;
    } else hero.onBridge = false;
  }
  /** does the body overlap a live lava tile? @param {any} b */
  function inLava(b) {
    for (let ty = (b.y + 2) >> 3; ty <= (b.y + b.h - 1) >> 3; ty++) for (let tx = b.x >> 3; tx <= (b.x + b.w - 1) >> 3; tx++) if (MAP.kind(tx, ty) === TILE.HAZARD && MAP.mat(tx, ty) >= MAT_LAVA && MAP.mat(tx, ty) <= MAT_LAVA_TOP) return true;
    return false;
  }
  /** stamp every shade-veil tile EMPTY (open) or SOLID (shut) into the live grid @param {boolean} open */
  function setVeils(open) {
    if (open === veilOpen) return;
    veilOpen = open;
    for (const i of VEILS) MAP.kinds[i] = open ? TILE.EMPTY : TILE.SOLID;
    MAP.version++;
    if (open) phased = false;
  }
  /** the bronze pistons: wait up, rattle (tell), slam down, wait, rise slowly @param {number} dt */
  function updateCrushers(dt) {
    for (const C of CRUSHERS) {
      C.t += dt;
      let ny = C.y;
      const pan = clamp((C.x + 12 - (cam.x + W / 2)) / (W / 2), -1, 1), near = Math.abs(C.x + 12 - (CTL.body.x + 4)) < W * 0.6 && Math.abs(C.bot - CTL.body.y) < H * 0.6;
      if (C.st === 'wait' && C.t >= 1.4) { C.st = 'tell'; C.t = 0; if (near) SFX.play('crusherTell', { pan, gain: 0.8 }); }
      else if (C.st === 'tell') { C.shake = 1; if (C.t >= 0.3) { C.st = 'fall'; C.t = 0; C.v = 0; C.shake = 0; } }
      else if (C.st === 'fall') {
        C.v = Math.min(480, (C.v || 0) + 2600 * dt); ny = Math.min(C.bot, C.y + C.v * dt);
        if (ny >= C.bot) {
          C.st = 'down'; C.t = 0;
          if (near) { cam.addTrauma(0.25); SFX.play('crusher', { pan }); }
          lifeBurst(C.x + 2, C.bot + 16, 5, STONE[3], 50, 200, 0.5); lifeBurst(C.x + 22, C.bot + 16, 5, STONE[3], 50, 200, 0.5);
          lifeCall('event', 'crush', { x: C.x + 12, y: C.bot + 16 });
        }
      } else if (C.st === 'down' && C.t >= 0.5) { C.st = 'rise'; C.t = 0; }
      else if (C.st === 'rise') { ny = Math.max(C.top, C.y - 46 * dt); if (ny <= C.top) { C.st = 'wait'; C.t = 0; } }
      if (ny !== C.y) { C.solid.move(0, ny - C.y); C.y = ny; }
    }
  }
  /** a brazier catches: persistent; when every brazier of the room burns, its flame gates open for good @param {any} z */
  function lightBrazier(z) {
    if (z.lit) return;
    z.lit = true; z.t = 0.001; if (!G.braziers.includes(z.key)) G.braziers.push(z.key);
    SFX.play('brazier'); flash = Math.max(flash, 0.06);
    burst(z.x, z.y - 12, 24, EMBER[3], 80, -60, 0.8);
    lifeCall('event', 'brazier', { x: z.x, y: z.y });
    if (BRAZIERS.every((q) => q.lit)) {
      let opened = 0;
      for (const g of GATES) if (!g.open) { g.open = true; G.gates.push(g.key); setDoorTiles(g, TILE.EMPTY); opened++; burst(g.x + 4, g.y + 12, 30, EMBER[4], 90, -80, 0.9); }
      if (opened) { SFX.play('gate'); cam.addTrauma(0.4); toast = { text: 'The flame gate parts', sub: '', t: 2.5 }; }
    }
    saveGame();
  }
  /** loose an ember bolt from Lumen's lantern the way he faces */
  function fireFlare() {
    const b = CTL.body, f = CTL.facing || 1;
    BOLTS.push({ x: b.x + 4 + f * 6, y: b.y + 6, vx: f * 250, vy: 0, life: 1.6, t: 0 });
    SFX.play('flare'); hero.ear = 1; cam.kick(-f, 0);
    lifeBurst(b.x + 4 + f * 6, b.y + 6, 10, EMBER[4], 60, 0, 0.3);
    lifeCall('event', 'flare', { x: b.x + 4, y: b.y + 6, dir: f });
  }
  /** ember bolts: fly, home a little on foes within 80 px, hit foes (2), light braziers, burst on walls @param {number} dt */
  function updateBolts(dt) {
    for (const o of BOLTS) {
      o.t += dt; o.life -= dt;
      let tgt = null, best = 80 * 80;
      for (const e of ENEMIES) if (!e.dead) { const dx = e.x + e.w / 2 - o.x, dy = e.y + e.h / 2 - o.y, d = dx * dx + dy * dy; if (d < best && dx * o.vx > 0) { best = d; tgt = e; } }
      if (BOSS && !BOSS.dead && BOSS.st !== 'intro') { const dx = BOSS.x + BOSS.w / 2 - o.x, dy = BOSS.y + BOSS.h / 2 - o.y, d = dx * dx + dy * dy; if (d < best && dx * o.vx > 0) { best = d; tgt = BOSS; } }
      if (tgt) {
        const sp = Math.hypot(o.vx, o.vy), a = Math.atan2(o.vy, o.vx), want = Math.atan2(tgt.y + tgt.h / 2 - o.y, tgt.x + tgt.w / 2 - o.x);
        let da = want - a; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        const na = a + clamp(da, -3.2 * dt, 3.2 * dt); o.vx = Math.cos(na) * sp; o.vy = Math.sin(na) * sp;
      }
      o.x += o.vx * dt; o.y += o.vy * dt;
      if (tick % 2 === 0) lifeBurst(o.x, o.y, 1, rndL() < 0.5 ? EMBER[3] : GOLD[4], 15, -30, 0.35);
      const box = { x: o.x - 4, y: o.y - 4, w: 8, h: 8 };
      for (const z of BRAZIERS) if (!z.lit && overlap(box, { x: z.x - 6, y: z.y - 16, w: 12, h: 16 })) { lightBrazier(z); o.life = 0; }
      if (o.life > 0) {
        CTX.hitFrom = 'flare';
        for (const e of ENEMIES) if (!e.dead && overlap(box, e)) { hitEnemy(e, 2, Math.sign(o.vx) || 1); o.life = 0; break; }
        if (o.life > 0 && BOSS && !BOSS.dead && BOSS.st !== 'intro' && overlap(box, BOSS)) { hitEnemy(BOSS, 2, Math.sign(o.vx) || 1); o.life = 0; }
        CTX.hitFrom = 'side';
      }
      if (o.life > 0) for (const s of SHOTS) if (overlap(box, { x: s.x - 3, y: s.y - 3, w: 6, h: 6 })) { s.life = 0; o.life = 0; }
      if (o.life > 0 && MAP.solidAt(Math.floor(o.x), Math.floor(o.y))) o.life = 0;
      if (o.life <= 0) { lifeBurst(o.x, o.y, 14, EMBER[3], 90, 120, 0.5); lifeBurst(o.x, o.y, 6, GOLD[4], 50, 0, 0.3); SFX.play('flarehit', { gain: 0.7 }); }
    }
    BOLTS = BOLTS.filter((o) => o.life > 0);
  }
  /**
   * A boss that dims its arena (the Hollow: BOSS.light 1 → 0.12, BOSS.eclipse): the room's ambient, key light and sky
   * fill sink toward near-black with it, smoothly (it eases BOSS.light itself); every real light (Lumen, braziers,
   * flares, lava) stays as it is, only the corona fades (drawCorona). The eclipse turns the music to the boss's dark track.
   */
  function updateEclipse() {
    const Bo = BOSS && BOSS.plug ? BOSS : null;
    if (Bo && Bo.eclipse && !Bo.dead && !Bo.darkMusic) { Bo.darkMusic = true; SFX.music(Bo.plug.darkMusic || 'boss3dark'); }
    const want = Bo && typeof Bo.light === 'number' && Number.isFinite(Bo.light) ? clamp(Bo.light, 0, 1) : 1;
    if (want === eclK || (Math.abs(want - eclK) < 0.004 && want < 1)) return;
    eclK = want;
    if (eclK >= 0.999) { eclK = 1; envNow = R.env; app.renderer.setEnvironment(R.env); return; }
    const base = R.env, f = clamp((1 - eclK) / 0.88, 0, 1), m = 1 - 0.94 * f;
    const mul = (/** @type {any} */ a, /** @type {number} */ k) => (Array.isArray(a) ? a.map((v) => v * k) : a);
    const e = { ...base, ambient: { ...base.ambient, near: mul(base.ambient.near, m), far: mul(base.ambient.far, m) },
      sun: { ...base.sun, intensity: (base.sun.intensity ?? 1) * m }, gi: { ...(base.gi || {}), sky: mul((base.gi && base.gi.sky) || [0, 0, 0], m) } };
    if (base.shafts) e.shafts = { ...base.shafts, intensity: (base.shafts.intensity ?? 0) * m };
    envNow = e; app.renderer.setEnvironment(e);
  }
  /**
   * The forge wakes: lava rises from def.escape.startRow to endRow. Set off by taking the room's seed (`key`; def.escape.seed
   * true or unset), or, with def.escape.seed === false, by entering the room (key ''). The seed is not saved until the
   * escape is survived (ESC_SEED, saveGame). @param {string} key
   */
  function startEscape(key) {
    const E = R.def.escape || {};
    const startRow = E.startRow ?? R.grid.h - 1, endRow = E.endRow ?? 2;
    // where a lost climb starts over: the seed's tile (Lumen stood there), else where he came in
    let home = { x: CTL.body.x, y: CTL.body.y };
    if (key) { const [, , tx0, ty0] = key.split(':').map(Number); home = { x: tx0 * 8, y: (ty0 + 1) * 8 - 16 }; }
    ESC = { y: startRow * 8, top: endRow * 8, speed: E.speed || 18, t: 0, key, home };
    ESC_SEED = key;
    banner = { title: 'THE FORGE WAKES', how: 'The lava rises. Climb!', t: 4.5 };
    cam.addTrauma(1); flash = Math.max(flash, 0.3); SFX.play('bossRoar', { gain: 0.6, pitch: 0.6 }); SFX.music('escape');
    const hx = CTL.body.x + 4;
    lifeCall('event', 'escape', { on: true, x: hx, y: ESC.y });
    lifeCall('event', 'quake', { x: hx, y: CTL.body.y + 16 });
  }
  /**
   * Does leaving through `ex` survive the escape? Only through an exit the lava never reaches (an up exit, or a side
   * exit wholly above its end row) with Lumen's feet above the lava; any other way out loses it (the seed waits again).
   * @param {any} ex @param {any} b the hero body
   */
  function escapeExit(ex, b) {
    if (!ESC || ex.side === 'down' || b.y + b.h >= ESC.y - 4) return false;
    return ex.side === 'up' || (ex.to + 1) * 8 <= ESC.top;
  }
  /** @param {number} dt */
  function updateEscape(dt) {
    const E = /** @type {NonNullable<typeof ESC>} */ (ESC);
    E.t += dt;
    if (E.t > 1.2 && E.y > E.top) E.y = Math.max(E.top, E.y - E.speed * dt * Math.min(1, (E.t - 1.2) / 1.5));
    if (tick % 20 === 0) cam.addTrauma(0.12);
    const b = CTL.body;
    // the lava touches Lumen: 1 damage and back onto the nearest ledge well above its surface (never into it)
    if (b.y + b.h > E.y + 3 && hero.dead === 0) {
      if (hero.inv <= 0) { SFX.play('lavaHiss'); hurtHero(1, b.x, true); }
      else { escapeRescue(); CTL.endDash(); if (CTL.tethered) CTL.release(); CTL.place(hero.safe.x, hero.safe.y); cam.snap(CTL.body); }
    }
    // it has risen as far as it goes and Lumen stands above it: the forge cools where he is
    if (E.y <= E.top) { E.hold = (E.hold || 0) + dt; if (E.hold > 2.5 && hero.dead === 0 && b.y + b.h < E.y - 4) { endEscape(); coolRoom(); SFX.music(roomMusic()); toast = { text: 'The forge cools', sub: '', t: 3 }; return; } }
    if (tick % 3 === 0) { const x = cam.x + rndL() * W; lifeBurst(x, E.y, 2, rndL() < 0.5 ? EMBER[3] : EMBER[4], 70, 260, 0.8); }
  }
  /**
   * The rising lava has passed the last safe ground: the safe spot becomes the nearest standable ledge whose feet are at
   * least 48 px (else 20 px) above the lava surface (the closest one to Lumen in that band, so the climb is never skipped); with no
   * such ledge left the escape starts over from the seed's spot (the lava back at its start row).
   */
  function escapeRescue() {
    if (!ESC) return;
    const E = ESC, w = MAP.w, ox = CTL.body.x + 4;
    const stand = (/** @type {number} */ tx, /** @type {number} */ ty) => {
      const k = MAP.kind(tx, ty + 1);
      if (!(k === TILE.SOLID || k === TILE.ONEWAY) || MAP.isSolidTile(tx, ty) || MAP.isSolidTile(tx, ty - 1)) return false;
      return !MAP.hazardAt(tx * 8, (ty - 1) * 8, 8, 16) && !underCrusher(tx * 8, 8);
    };
    for (const margin of [48, 20]) for (let ty = Math.floor((E.y - margin) / 8) - 1; ty >= 1; ty--) {
      let best = -1, bd = 1e9;
      for (let tx = 1; tx < w - 1; tx++) if (stand(tx, ty)) { const d = Math.abs(tx * 8 + 4 - ox); if (d < bd) { bd = d; best = tx; } }
      if (best >= 0) { hero.safe = { x: best * 8, y: (ty + 1) * 8 - 16 }; return; }
    }
    // nothing above it any more: start over at the seed (the seed stays taken; the lava sinks back to its start)
    const startRow = (R.def.escape && R.def.escape.startRow) ?? R.grid.h - 1;
    E.y = startRow * 8; E.t = 0; E.hold = 0;
    hero.safe = { x: E.home.x, y: E.home.y };
    banner = { title: 'THE FORGE WAKES', how: 'The lava rises. Climb!', t: 3 };
  }
  /** a survived forge turns its lava to black crust for good (also done on entry by enterRoom) */
  function coolRoom() {
    for (let ty = 0; ty < MAP.h; ty++) for (let tx = 0; tx < MAP.w; tx++) if (MAP.kind(tx, ty) === TILE.HAZARD && MAP.mat(tx, ty) >= MAT_LAVA && MAP.mat(tx, ty) <= MAT_LAVA_TOP) MAP.kinds[ty * MAP.w + tx] = TILE.SOLID;
    MAP.version++;
  }
  /** the escape is survived: the forge cools for good (the seed is saved with it) */
  function endEscape() {
    if (!ESC) return;
    if (!G.escaped.includes(G.room)) G.escaped.push(G.room);
    ESC = null; ESC_SEED = ''; saveGame();
    lifeCall('event', 'escape', { on: false, x: CTL.body.x + 4, y: CTL.body.y + 16 });
  }
  /** the escape is lost (death, leaving below the lava's reach, leaving the room otherwise): its seed waits again (not saved here) */
  function abortEscape() {
    if (!ESC) return;
    const k = ESC.key;
    if (k) G.seeds = G.seeds.filter((s0) => s0 !== k);
    ESC = null; ESC_SEED = '';
    lifeCall('event', 'escape', { on: false, x: CTL.body.x + 4, y: CTL.body.y + 16 });
  }
  const IDLE = { down: () => false, pressed: () => false, buffered: () => false, consume() {}, axisX: () => 0, axisY: () => 0 };
  function attackBox() {
    const b = CTL.body, f = CTL.facing;
    if (hero.attackDir === 'up') return { x: b.x - 8, y: b.y - 20, w: 24, h: 22 };
    if (hero.attackDir === 'down') return { x: b.x - 8, y: b.y + 10, w: 24, h: 22 };
    return { x: f > 0 ? b.x + 4 : b.x - 22, y: b.y - 4, w: 26, h: 22 };
  }
  /** @param {any} it */
  function collect(it) {
    if (it.got) return; it.got = true;
    if (it.kind === 'orb') { G.orbs.push(it.key); hero.energy = Math.min(6, hero.energy + 1); SFX.play('orb'); burst(it.x, it.y, 8, CRYSTAL[4], 50, 0, 0.4);
      if (hero.energy >= 3 && !G.hintHeal) { G.hintHeal = true; toast = { text: 'Spirit light gathered', sub: 'Hold E (HEAL) on the ground to turn 3 light into 1 life.', t: 4 }; } }
    else if (it.kind === 'mote') { hero.energy = Math.min(6, hero.energy + 1); SFX.play('orb', { gain: 0.5, pitch: 1.5 }); }
    else if (it.kind === 'life') { G.lifecells.push(it.key); G.maxHp++; hero.hp = G.maxHp; SFX.play('lifecell'); flash = 0.2; burst(it.x, it.y, 30, LIFE[3], 90, 0, 0.9); banner = { title: 'LIFE CELL', how: 'Your light grows stronger. +1 life.', t: 3.5 }; saveGame(); }
    else if (it.kind === 'seed') {
      G.seeds.push(it.key); SFX.play('seed'); flash = 0.35; cam.addTrauma(0.3);
      const st = STAGES[(it.stage || 1) - 1], n = seedsIn(st.id);
      burst(it.x, it.y, 50, seedColor(st), 110, 0, 1.2);
      banner = { title: `${st.seedName}  ${n} / ${st.seeds}`, how: n < st.seeds ? st.seedHow || `Bring it to ${st.altarName}.` : st.seedDone || `All ${st.seeds}! Return to ${st.altarName}.`, t: 4.5 };
      if (R.def.escape && R.def.escape.seed !== false && !G.escaped.includes(G.room) && !ESC) startEscape(it.key);   // before the save: an escape's seed is saved only once it is survived
      saveGame();
    }
    else if (it.kind === 'key') { G.keysGot.push(it.key); G.keys++; SFX.play('key'); flash = 0.15; burst(it.x, it.y, 24, GOLD[4], 70, 0, 0.8); toast = { text: 'KEY', sub: 'It opens a sealed gate.', t: 3 }; saveGame(); }
  }
  /** @param {any} ex */
  function goThrough(ex) {
    const def = R.def, b = CTL.body;
    const target = /** @type {any} */ (ROOMS)[ex.room];
    if (!target) return;
    const opp = { left: 'right', right: 'left', up: 'down', down: 'up' }[/** @type {'left'} */ (ex.side)];
    const same = def.exits.filter((/** @type {any} */ e) => e.room === ex.room && e.side === ex.side);
    const k = Math.max(0, same.findIndex((/** @type {any} */ e) => e.from === ex.from && e.to === ex.to));
    const back = target.exits.filter((/** @type {any} */ e) => e.room === G.room && e.side === opp)[k] || target.exits.find((/** @type {any} */ e) => e.room === G.room);
    if (!back) return;
    const tw = target.rows[0].length * 8, th = target.rows.length * 8;
    let x = 0, y = 0, vx = CTL.vx, vy = CTL.vy;
    if (ex.side === 'left' || ex.side === 'right') {
      const off = clamp(b.y - ex.from * 8, -8, (back.to - back.from + 1) * 8 - 16);
      y = back.from * 8 + off;
      x = back.side === 'left' ? 2 : tw - 10;
    } else {
      const off = clamp(b.x - ex.from * 8, 0, (back.to - back.from + 1) * 8 - 8);
      x = back.from * 8 + off;
      if (ex.side === 'down') { y = 2; vy = Math.max(vy, 60); }
      else {
        // rising out of a floor hole: start at the hole's edge on the side the hero faces and drift onto the floor
        const f = CTL.facing || 1;
        x = f > 0 ? (back.to + 1) * 8 - 10 : back.from * 8 + 2;
        y = th - 20; vy = -380; vx = 0; hero.drift = 0.5; hero.driftDir = f;
      }
    }
    const facing = CTL.facing;
    pending = true;
    startFade(() => { enterRoom(ex.room, { x, y, vx, vy, facing }); pending = null; if (ex.side === 'up') CTL.refresh(); });
  }
  /** @param {() => void} fn */
  function startFade(fn) { if (fadeDir > 0 && fadeCb) return; fadeDir = 1; fadeCb = fn; }
  /** @type {null | (() => void)} */ let fadeCb = null;

  // ---- drawing ----
  /** @param {any} r */
  function drawHero(r) {
    if (hero.dead !== 0) return;
    const A = CTL.anim, b = CTL.body, f = CTL.facing;
    if (hero.inv > 0 && Math.floor(hero.inv * 20) % 2 === 0) return;
    const x = Math.round(b.x + 4), y = Math.round(b.y + 16);   // feet centre
    const st = A.state, B = r.batch;
    const sq = hero.landSquash > 0 ? 1 : 0;
    const run = st === 'run' ? Math.floor(hero.runPh) % 4 : 0;
    const bob = st === 'run' ? (run % 2) : st === 'idle' ? (Math.floor(tick / 40) % 2) : 0;
    const glide = st === 'glide', slam = st === 'slam';
    const air = st === 'jump' || st === 'fall' || glide || st === 'tether';
    B.style({ z: Z.HERO, occ: 0, emis: 40, emisGI: null, outline: null, shade: 'round' });
    if (slam) { drawHeroSlam(r, x, y, f); return; }
    // legs: two thin dark-blue limbs
    const legC = SPIRIT[2];
    B.style({ emis: 35 });
    const L = (/** @type {number} */ dx, /** @type {number} */ top, /** @type {number} */ len) => B.rect(x + dx, y - top, 2, len, legC);
    if (st === 'run') { const o = [[-3, 1], [-1, 0], [1, -1], [-1, 0]][run]; L(o[0] * f - 1, 4 + (run % 2), 4); L(-o[0] * f, 4, 4 - (run % 2)); }
    else if (air) { L(-2, 5, 3); L(1, 4, 2); }
    else if (st === 'wall') { L(f, 5, 4); L(f - 2, 3, 2); }
    else if (st === 'dash') { L(-f * 3, 4, 2); L(-f * 1, 4, 2); }
    else { L(-2, 4, 4); L(1, 4, 4); }
    const by = y - 6 - bob + sq;
    // cape of light trailing behind: two layered triangles that stream with speed
    const stream = clamp(Math.abs(CTL.anim.vx) / 120, 0, 1), cy = by - 1;
    B.style({ emis: 45 });
    B.tri(x - f * 1, cy - 4, x - f * (4 + Math.round(stream * 5)), cy + 3 - Math.round(stream * 2), x + f * 1, cy + 3, SPIRIT[2]);
    // body
    B.style({ emis: 55 });
    B.ellipse(x + 0.5, by - 1, 3, 4 - sq, 0, SPIRIT[3]);
    // head: a wide soft dome with two big dark eyes
    const hy = by - 9 + sq;
    B.style({ emis: 70 });
    B.ellipse(x + 0.5 + f, hy, 5, 4, 0, SPIRIT[4]);
    B.rect(x - 3 + f, hy + 2, 8, 2, SPIRIT[4]);
    B.style({ emis: 0 });
    const ex = x + (f > 0 ? 1 : -2);
    const blink = (tick % 190) < 6;
    B.rect(ex, hy - 1 + (blink ? 1 : 0), 1, blink ? 1 : 2, 0x0c1430);
    B.rect(ex + f * 3, hy - 1 + (blink ? 1 : 0), 1, blink ? 1 : 2, 0x0c1430);
    // antennae: feathered, swept back, lifting on jumps and dashes
    const lift = air || hero.ear > 0 ? -2 : 0, sway = Math.round(Math.sin(tick / 25 + wind) * 1);
    B.style({ emis: 80 });
    for (const s of [0, 1]) {
      const ax = x + f * (s ? -1 : 1), ay = hy - 3;
      const mx = ax - f * (2 + s), my = ay - 4 - s + lift * 0.5;
      const tx = ax - f * (6 + s * 2) + sway, ty = ay - 6 - s + lift;
      B.line(ax, ay, mx, my, 1, SPIRIT[3]); B.line(mx, my, tx, ty, 1, SPIRIT[3]);
      B.rect(tx - 1, ty - 1, 2, 2, CRYSTAL[4]);
    }
    // gliding: both wings spread wide and still, a soft shimmer along their edges
    if (glide) {
      const sh = Math.floor(tick / 10) % 2;
      B.style({ emis: 70 });
      for (const s of [-1, 1]) {
        B.tri(x + s, by - 4, x + s * 12, by - 7 - sh, x + s * 10, by, CRYSTAL[3]);
        B.tri(x + s, by - 2, x + s * 10, by, x + s * 5, by + 2, SPIRIT[3]);
        B.style({ emis: 110 }); B.rect(x + s * 11 - (s < 0 ? 1 : 0), by - 7 - sh, 1, 1, CRYSTAL[5]); B.style({ emis: 70 });
      }
    } else if (air || st === 'wall' || st === 'dash' || st === 'swim') {
      const flap = Math.floor(tick / 4) % 2;
      B.style({ emis: 60 });
      B.tri(x - f * 1, by - 3, x - f * (8 + flap * 2), by - 8 - flap * 3, x - f * 6, by + 1, CRYSTAL[3]);
    }
    // the light it carries (wider in a dark room: there it is most of the light there is)
    const dark = !!(R && R.def.dark);
    r.addLight({ x: x + 0.5, y: by - 2, color: [0.55, 0.85, 1.0], intensity: dark ? 1.3 : 1.15, radius: dark ? 124 : 96, kind: 'point', important: true, name: 'lumen' });
    drawCharge(r, x, by);
  }
  /** an ember flare charging: warm motes drawn in to the lantern, a ring once it is ready @param {any} r @param {number} x @param {number} by */
  function drawCharge(r, x, by) {
    if (!(hero.charge > 0.12) || !G.abilities.flare) return;
    const k = Math.min(1, hero.charge / FLARE_HOLD), ready = k >= 1, fx = r.fx, cx = x + 0.5 + CTL.facing * 2, cy = by - 2;
    fx.style({ blend: 'add', z: 0, lit: false, gain: 1.4 });
    fx.circle(cx, cy, 2 + k * 3, EMBER[2], 0.25 + 0.3 * k);
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + tick / 9, rr = (1 - ((tick / 20 + i / 6) % 1)) * 12 * (1.1 - k); fx.pixel(Math.round(cx + Math.cos(a) * rr), Math.round(cy + Math.sin(a) * rr), i % 2 ? GOLD[4] : EMBER[3], 0.8); }
    if (ready) { const p = Math.floor(tick / 6) % 2; fx.circle(cx, cy, 6 + p, GOLD[3], 0.14); fx.rect(Math.round(cx), Math.round(cy) - 1, 1, 1, 0xffffff, 1); }
    r.addLight({ x: cx, y: cy, color: [1, 0.62, 0.3], intensity: 0.4 + 0.6 * k, radius: 40 + 30 * k, kind: 'point', soft: true, gi: 0 });
  }
  /** the slam pose: Lumen tucked into a ball of light, wings folded up, a bright streak above @param {any} r @param {number} x @param {number} y @param {number} f */
  function drawHeroSlam(r, x, y, f) {
    const B = r.batch, cy = y - 7;
    B.style({ emis: 60 });
    B.tri(x - 1, cy - 2, x - 4, cy - 12, x + 1, cy - 4, CRYSTAL[3]); B.tri(x + 1, cy - 2, x + 5, cy - 12, x, cy - 4, CRYSTAL[3]);
    B.style({ emis: 55 }); B.ellipse(x + 0.5, cy + 1, 3, 3, 0, SPIRIT[3]);
    B.style({ emis: 70 }); B.ellipse(x + 0.5 + f, cy - 4, 4, 3, 0, SPIRIT[4]);
    B.style({ emis: 0 }); B.rect(x + (f > 0 ? 1 : -2), cy - 4, 1, 1, 0x0c1430); B.rect(x + (f > 0 ? 1 : -2) + f * 3, cy - 4, 1, 1, 0x0c1430);
    const fx = r.fx;
    fx.style({ blend: 'add', lit: false, gain: 1.4, z: 0 });
    for (let i = 0; i < 4; i++) fx.rect(x - 2 + i + (i > 1 ? 1 : 0), cy - 10 - i * 5, 1, 10 + i * 2, i % 2 ? GOLD[4] : CRYSTAL[4], 0.55 - i * 0.1);
    r.addLight({ x: x + 0.5, y: cy - 2, color: [0.75, 0.9, 1.0], intensity: 1.3, radius: 96, kind: 'point', important: true, name: 'lumen' });
  }
  /** @param {any} r */
  function drawTrail(r) {
    const fx = r.fx;
    fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
    for (const g of GHOSTS) { const a = g.t / 0.22 * 0.45, x = Math.round(g.x), y = Math.round(g.y); fx.ellipse(x + 0.5, y - 7, 3, 4, CRYSTAL[3], a); fx.ellipse(x + 0.5 + g.f, y - 15, 5, 4, SPIRIT[3], a); }
    for (let i = 0; i < hero.trail.length; i++) { const p = hero.trail[i]; const a = 0.35 * (1 - i / hero.trail.length); fx.rect(Math.round(p.x), Math.round(p.y + Math.sin(i + tick / 9) * 1.5), 1, 2, CRYSTAL[3], a); }
    if (hero.attackT > 0) {
      const b = CTL.body, cx = b.x + 4, cy = b.y + 7, f = CTL.facing, t = 1 - hero.attackT / 0.16;
      const base = hero.attackDir === 'up' ? -Math.PI / 2 : hero.attackDir === 'down' ? Math.PI / 2 : f > 0 ? 0 : Math.PI;
      fx.style({ blend: 'add', lit: false, gain: 1.6, z: 0 });
      const n = 15, sweep = 2.4, rr = 13 + t * 9;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1), a = base + (u - 0.5) * sweep;
        const thick = Math.sin(u * Math.PI);                       // fat in the middle, thin at the tips
        const r0 = rr - 2 - thick * 5, x0 = cx + Math.cos(a) * r0, y0 = cy + Math.sin(a) * r0;
        const x1 = cx + Math.cos(a) * rr, y1 = cy + Math.sin(a) * rr;
        fx.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), 2, u > 0.3 && u < 0.7 ? 0xffffff : CRYSTAL[4], (1 - t) * (0.5 + thick * 0.5));
      }
      r.addLight({ x: cx + Math.cos(base) * 14, y: cy + Math.sin(base) * 14, color: [0.6, 0.9, 1], intensity: 0.9 * (1 - t), radius: 60, kind: 'point', soft: true, gi: 0 });
    }
  }
  /** @param {any} r @param {any} it */
  function drawItem(r, it) {
    const B = r.batch, bob = Math.round(Math.sin(it.ph * 2.6) * 1.5), x = Math.round(it.x), y = Math.round(it.y) + bob;
    B.style({ z: Z.ACTOR, occ: 0, emis: it.kind === 'orb' || it.kind === 'mote' ? 70 : 120, emisGI: null, outline: null, shade: 'flat' });
    if (it.kind === 'orb' || it.kind === 'mote') {
      B.rect(x - 1, y - 2, 3, 5, CRYSTAL[3]); B.rect(x - 2, y - 1, 5, 3, CRYSTAL[3]); B.rect(x, y - 1, 1, 2, CRYSTAL[5]);
      if (Math.floor(it.ph * 1.3 + x) % 4 === 0 && (it.ph * 1.3 % 1) < 0.2) { r.fx.style({ blend: 'add', z: 0, lit: false }); r.fx.star(x + 2, y - 3, 3, CRYSTAL[5], 0.8); }
    } else if (it.kind === 'life') {
      B.circle(x, y, 4, LIFE[2]); B.circle(x - 1, y - 1, 2, LIFE[4]);
      r.addLight({ x, y, color: [0.4, 1, 0.5], intensity: 0.8, radius: 48, kind: 'point', soft: true });
    } else if (it.kind === 'key') {
      // a small old key of pale gold, its bow glowing
      B.style({ emis: 120 });
      B.circle(x - 2, y, 2.5, GOLD[3]); B.style({ emis: 0 }); B.rect(x - 2, y, 1, 1, GOLD[0]); B.style({ emis: 120 });
      B.rect(x, y, 5, 1, GOLD[3]); B.rect(x + 3, y + 1, 1, 2, GOLD[3]); B.rect(x + 5, y + 1, 1, 2, GOLD[2]);
      r.addLight({ x, y, color: [1, 0.85, 0.45], intensity: 0.7, radius: 44, kind: 'point', soft: true, name: 'key' });
      r.fx.style({ blend: 'add', z: 0, lit: false }); if (Math.floor(it.ph * 1.5) % 3 === 0) r.fx.star(x - 3, y - 3, 3, GOLD[4], 0.8);
    } else if (it.kind === 'seed' && (STAGES[(it.stage || 1) - 1] || STAGES[0]).seedLook === 'sun') {
      // a Sun Seed: a small white-gold sun, a ring of rays turning in held steps, a hot core
      const rot = Math.floor(it.ph * 3) % 2;
      B.style({ emis: 120 });
      for (let i = 0; i < 8; i++) { if ((i + rot) % 2) continue; const a = i * Math.PI / 4, rx = Math.round(Math.cos(a) * 6), ry = Math.round(Math.sin(a) * 6); B.rect(x + rx, y + ry, 1, 1, GOLD[3]); B.rect(x + Math.round(rx * 0.7), y + Math.round(ry * 0.7), 1, 1, GOLD[2]); }
      B.style({ emis: 170 }); B.circle(x, y, 4, GOLD[2]); B.circle(x, y, 3, GOLD[3]);
      B.style({ emis: 230 }); B.circle(x - 0.5, y - 0.5, 1.6, GOLD[4]); B.rect(x - 1, y - 1, 1, 1, 0xffffff);
      r.addLight({ x, y, color: [1, 0.86, 0.5], intensity: 1.25, radius: 76, kind: 'point', soft: true, name: 'seed' });
      r.fx.style({ blend: 'add', z: 0, lit: false }); r.fx.circle(x, y, 7, GOLD[3], 0.18); if (Math.floor(it.ph * 2) % 3 === 0) r.fx.star(x + 5, y - 5, 3, GOLD[4], 0.9);
    } else if (it.kind === 'seed' && (STAGES[(it.stage || 1) - 1] || STAGES[0]).seedLook === 'tide') {
      // a Tide Seed: a teardrop of sea light with a pale core
      B.style({ emis: 150 });
      B.ellipse(x, y, 4, 5, 0, CRYSTAL[2]); B.tri(x - 3, y - 2, x + 3, y - 2, x, y - 9, CRYSTAL[2]); B.ellipse(x - 1, y - 1, 2, 2, 0, CRYSTAL[4]);
      B.style({ emis: 200 }); B.rect(x - 1, y - 2, 1, 1, CRYSTAL[5]);
      r.addLight({ x, y, color: [0.4, 0.8, 1], intensity: 1.1, radius: 70, kind: 'point', soft: true, name: 'seed' });
      r.fx.style({ blend: 'add', z: 0, lit: false }); if (Math.floor(it.ph * 2) % 3 === 0) r.fx.star(x + 4, y - 5, 3, CRYSTAL[5], 0.9);
    } else if (it.kind === 'seed') {
      B.style({ emis: 150 });
      B.ellipse(x, y, 4, 6, 0, EMBER[2]); B.ellipse(x - 1, y - 1, 2, 3, 0, EMBER[4]);
      B.style({ emis: 60 }); B.tri(x - 1, y - 6, x + 1, y - 6, x + 3, y - 11, MOSS[3]);
      r.addLight({ x, y, color: [1, 0.7, 0.3], intensity: 1.1, radius: 70, kind: 'point', soft: true, name: 'seed' });
      r.fx.style({ blend: 'add', z: 0, lit: false }); if (Math.floor(it.ph * 2) % 3 === 0) r.fx.star(x + 4, y - 5, 3, GOLD[4], 0.9);
    }
  }
  /** @param {any} r @param {any} p */
  function drawProp(r, p) {
    const B = r.batch, x = p.x, y = p.y;
    if (p.kind === 'well') {
      B.style({ z: Z.PROP, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(x - 9, y - 6, 18, 6, STONE[2]); B.rect(x - 10, y - 7, 20, 2, STONE[3]); B.rect(x - 7, y - 4, 14, 1, STONE[1]);
      B.style({ emis: 110 }); B.rect(x - 7, y - 8, 14, 1, CRYSTAL[3]);
      const pulse = 0.7 + Math.sin(tick / 30) * 0.2;
      r.fx.style({ blend: 'add', z: 0, lit: false });
      for (let i = 0; i < 4; i++) { const t = ((tick / 60 + i * 0.25) % 1); r.fx.pixel(x - 5 + i * 3, Math.round(y - 9 - t * 18), CRYSTAL[4], 0.8 * (1 - t)); }
      r.addLight({ x, y: y - 10, color: [0.4, 0.8, 1], intensity: pulse, radius: 70, kind: 'point', soft: true, name: 'well' });
    } else if (p.kind === 'shrine') {
      const got = G.abilities[/** @type {'leap'} */ (p.ability)];
      B.style({ z: Z.PROP, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(x - 16, y - 5, 32, 5, STONE[2]); B.rect(x - 12, y - 8, 24, 3, STONE[3]);
      // floating rune stones circling a light
      const n = 5;
      for (let i = 0; i < n; i++) {
        const a = tick / 70 + (i / n) * Math.PI * 2, rx = Math.round(Math.cos(a) * 13), ry = Math.round(Math.sin(a) * 5);
        B.style({ emis: 0 }); B.rect(x + rx - 2, y - 30 + ry - 2 + Math.round(Math.sin(tick / 40 + i)), 5, 4, STONE[3]);
      }
      B.style({ emis: got ? 30 : 140 }); B.circle(x, y - 30 + Math.round(Math.sin(tick / 50) * 2), 4, got ? STONE[4] : SPIRIT[4]);
      if (!got) r.addLight({ x, y: y - 30, color: [0.6, 0.85, 1], intensity: 1.2, radius: 100, kind: 'point', name: 'shrine' });
    } else if (p.kind === 'altar' && p.look === 'tree') {
      // the Elder Tree: an old trunk on splayed roots, a crown of dark clumps, three ember sockets in its bark
      const awake = !!G.altars[p.stage], glow = G.offered[p.stage] || 0;
      B.style({ z: Z.PROP + 0.02, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
      for (const s of [-1, 1]) { B.capsule(x + s * 6, y - 18, x + s * 26, y, 4, 2, BARK[2]); B.capsule(x + s * 4, y - 10, x + s * 16, y, 3, 2, BARK[1]); }
      B.capsule(x, y - 4, x - 3, y - 70, 10, 7, BARK[2]);
      B.capsule(x - 3, y - 60, x - 30, y - 84, 4, 2, BARK[2]); B.capsule(x - 2, y - 66, x + 26, y - 92, 4, 2, BARK[2]);
      B.style({ z: Z.PROP + 0.03 });
      const crown = [[-34, -90, 14], [-14, -100, 18], [10, -102, 17], [30, -94, 13], [-22, -80, 12], [20, -82, 12], [0, -86, 14]];
      for (const [cx, cy, cr] of crown) B.circle(x + cx, y + cy, cr, awake ? MOSS[1] : BLIGHT[2]);
      for (const [cx, cy, cr] of crown) { B.style({ emis: awake ? 50 : 0 }); B.circle(x + cx - 3, y + cy - 4, Math.round(cr * 0.45), awake ? MOSS[3] : BLIGHT[3]); }
      B.style({ z: Z.PROP + 0.01, emis: 0 });
      B.rect(x - 7, y - 50, 9, 30, BARK[1]);
      for (let i = 0; i < 3; i++) {
        const lit = i < glow, sx = x - 3, sy = y - 46 + i * 9;
        B.style({ emis: lit ? 170 : 0 }); B.circle(sx, sy, 2.5, lit ? EMBER[3] : BARK[0]);
        if (lit) r.addLight({ x: sx, y: sy, color: [1, 0.7, 0.3], intensity: 0.6, radius: 46, kind: 'point', soft: true });
      }
      if (awake) {
        r.fx.style({ blend: 'add', z: 0, lit: false });
        for (let i = 0; i < 10; i++) { const t = ((tick / 120 + i * 0.1) % 1); r.fx.pixel(x - 30 + ((i * 37) % 60), Math.round(y - 70 - t * 50), i % 2 ? EMBER[4] : MOSS[4], 0.8 * (1 - t)); }
        r.addLight({ x, y: y - 80, color: [0.6, 1, 0.7], intensity: 0.9, radius: 120, kind: 'point', soft: true, name: 'tree' });
      }
    } else if (p.kind === 'altar' && p.look === 'hearth') {
      drawHearth(r, p);
    } else if (p.kind === 'altar') {
      // the Moonwell: a round stone basin on a stepped plinth, four sockets in its rim that fill with seed light;
      // awake, a column of light-water rises from it
      const st = STAGES[p.stage - 1], awake = G.altars[st.id], glow = G.offered[st.id] || 0;
      B.style({ z: Z.PROP + 0.02, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(x - 26, y - 4, 52, 4, STONE[1]); B.rect(x - 22, y - 7, 44, 3, STONE[2]);
      B.ellipse(x, y - 14, 20, 8, 0, STONE[2]);
      B.rect(x - 20, y - 22, 40, 9, STONE[2]); B.rect(x - 20, y - 22, 40, 2, STONE[3]);
      for (let i = 0; i < 5; i++) B.rect(x - 18 + i * 9, y - 19, 1, 6, STONE[1]);
      B.ellipse(x, y - 22, 20, 4, 0, STONE[3]);
      B.style({ emis: awake ? 120 : 40 }); B.ellipse(x, y - 22, 17, 3, 0, awake ? CRYSTAL[3] : WATER[2]);
      B.style({ z: Z.PROP + 0.03, emis: 0 });
      for (const s of [-1, 1]) { B.rect(x + s * 24 - 2, y - 34, 4, 27, STONE[2]); B.rect(x + s * 24 - 3, y - 36, 6, 3, STONE[3]); }
      B.style({ z: Z.PROP + 0.01 });
      for (let i = 0; i < st.seeds; i++) {
        const lit = i < glow, sx = x - 13 + Math.round(i * 26 / Math.max(1, st.seeds - 1)), sy = y - 17;
        B.style({ emis: 0 }); B.rect(sx - 2, sy - 2, 5, 5, STONE[1]);
        B.style({ emis: lit ? 190 : 0 }); B.rect(sx - 1, sy - 1, 3, 3, lit ? CRYSTAL[4] : STONE[0]);
        if (lit) r.addLight({ x: sx + 0.5, y: sy + 0.5, color: [0.45, 0.85, 1], intensity: 0.55, radius: 40, kind: 'point', soft: true });
      }
      const pulse = 0.8 + Math.sin(tick / 40) * 0.15;
      if (awake) {
        const fx = r.fx;
        fx.style({ blend: 'add', z: 0, lit: false, gain: 1.2 });
        fx.rect(x - 6, y - 140, 12, 118, CRYSTAL[2], 0.25 * pulse); fx.rect(x - 3, y - 140, 6, 118, CRYSTAL[4], 0.35 * pulse); fx.rect(x - 1, y - 140, 2, 118, 0xffffff, 0.3);
        for (let i = 0; i < 12; i++) { const t = ((tick / 90 + i / 12) % 1); fx.pixel(x - 5 + ((i * 7) % 11), Math.round(y - 24 - t * 110), i % 3 ? CRYSTAL[5] : WATER[5], 0.9 * (1 - t)); }
        r.addLight({ x, y: y - 60, color: [0.45, 0.85, 1], intensity: 1.1 * pulse, radius: 140, kind: 'point', soft: true, name: 'moonwell' });
      } else r.addLight({ x, y: y - 24, color: [0.3, 0.6, 0.9], intensity: 0.25 + glow * 0.12, radius: 60, kind: 'point', soft: true, name: 'moonwell' });
    }
  }
  /**
   * The Crown Hearth: a wide stone brazier-bowl on a stepped plinth, one socket per Sun Seed in its rim; the fire in the
   * bowl grows with every seed offered; awake, a tall column of flame climbs from it and lights the crown.
   * @param {any} r @param {any} p
   */
  function drawHearth(r, p) {
    const B = r.batch, x = p.x, y = p.y, st = STAGES[p.stage - 1], awake = !!G.altars[st.id], glow = G.offered[st.id] || 0;
    const f = awake ? 1 : glow / Math.max(1, st.seeds), step = Math.floor(tick / 6);
    B.style({ z: Z.PROP + 0.02, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
    B.rect(x - 28, y - 4, 56, 4, STONE[1]); B.rect(x - 24, y - 8, 48, 4, STONE[2]); B.rect(x - 24, y - 8, 48, 1, STONE[3]);
    B.rect(x - 7, y - 16, 14, 8, STONE[2]); B.rect(x - 5, y - 16, 2, 8, STONE[3]); B.rect(x + 4, y - 16, 2, 8, STONE[1]);
    // the bowl: a wide trapezoid with a bronze-gold lip
    B.tri(x - 24, y - 30, x + 24, y - 30, x - 14, y - 16, STONE[2]); B.tri(x + 24, y - 30, x + 14, y - 16, x - 14, y - 16, STONE[2]);
    B.rect(x - 25, y - 32, 50, 3, GOLD[1]); B.rect(x - 25, y - 32, 50, 1, GOLD[2]);
    for (const s0 of [-1, 1]) { B.capsule(x + s0 * 26, y - 31, x + s0 * 31, y - 40, 2, 1, GOLD[1]); B.rect(x + s0 * 31 - 1, y - 42, 2, 2, GOLD[2]); }
    B.style({ z: Z.PROP + 0.01, shade: 'flat' });
    for (let i = 0; i < st.seeds; i++) {
      const lit = i < glow || awake, sx = x - 16 + Math.round(i * 32 / Math.max(1, st.seeds - 1)), sy = y - 24 + (i === 0 || i === st.seeds - 1 ? -2 : 0);
      B.style({ emis: 0 }); B.rect(sx - 2, sy - 2, 5, 5, STONE[1]);
      B.style({ emis: lit ? 200 : 0 }); B.rect(sx - 1, sy - 1, 3, 3, lit ? GOLD[3] : STONE[0]); if (lit) B.rect(sx, sy, 1, 1, GOLD[4]);
      if (lit && i % 2 === 0) r.addLight({ x: sx + 0.5, y: sy + 0.5, color: [1, 0.8, 0.45], intensity: 0.45, radius: 36, kind: 'point', soft: true });
    }
    // the fire in the bowl: tongues in held steps, taller with every seed
    const fx = r.fx;
    fx.style({ blend: 'add', z: 0, lit: false, gain: 1.3 });
    const nT = 5 + Math.round(f * 6), hMax = 4 + f * 22;
    for (let i = 0; i < nT; i++) {
      const u = (i + 0.5) / nT, tx = Math.round(x - 20 + u * 40), hh = Math.round(hMax * (0.55 + 0.45 * Math.sin(u * Math.PI)) * (0.75 + 0.25 * (((step + i * 3) % 4) / 3)));
      if (glow === 0 && !awake && i % 2) continue;
      fx.rect(tx - 1, y - 32 - hh, 3, hh, EMBER[2], 0.55); fx.rect(tx, y - 32 - Math.round(hh * 0.7), 1, Math.round(hh * 0.7), GOLD[4], 0.6);
    }
    fx.rect(x - 22, y - 34, 44, 2, EMBER[3], 0.35 + f * 0.3);
    if (awake) {
      const pulse = 0.85 + 0.15 * Math.sin(tick / 23), wob = ((step % 3) - 1);
      fx.rect(x - 8 + wob, y - 170, 16, 136, EMBER[2], 0.22 * pulse); fx.rect(x - 4, y - 170, 8, 136, GOLD[3], 0.3 * pulse); fx.rect(x - 1 - wob, y - 170, 2, 136, 0xffffff, 0.3);
      for (let i = 0; i < 14; i++) { const t = ((tick / 80 + i / 14) % 1); fx.pixel(x - 7 + ((i * 5) % 15), Math.round(y - 36 - t * 130), i % 3 ? GOLD[4] : EMBER[4], 0.95 * (1 - t)); }
      r.addLight({ x, y: y - 70, color: [1, 0.78, 0.42], intensity: 1.3 * pulse, radius: 170, kind: 'point', soft: true, name: 'hearth' });
      r.addLight({ x, y: y - 36, color: [1, 0.6, 0.3], intensity: 0.9, radius: 70, kind: 'point', soft: true });
    } else r.addLight({ x, y: y - 38, color: [1, 0.6, 0.3], intensity: 0.25 + f * 0.8, radius: 50 + f * 50, kind: 'point', soft: true, name: 'hearth' });
  }
  /** @param {any} r */
  function drawRuntimeTiles(r) {
    const B = r.batch, x0 = Math.max(0, Math.floor(cam.x / 8) - 1), x1 = Math.min(R.grid.w - 1, Math.ceil((cam.x + W) / 8) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / 8) - 1), y1 = Math.min(R.grid.h - 1, Math.ceil((cam.y + H) / 8) + 1);
    const fx = r.fx;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const k0 = R.grid.kinds[ty * R.grid.w + tx];
      if (k0 === TILE.BREAKABLE && MAP.kind(tx, ty) === TILE.BREAKABLE && MAP.mat(tx, ty) === MAT_CRACKED) {
        // cracked stone: a pale block split by dark fissures (only a slam breaks it)
        const s = (tx * 31 + ty * 17) % 5, X0 = tx * 8, Y0 = ty * 8;
        B.style({ z: Z.SURFACE - 0.01, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
        B.rect(X0, Y0, 8, 8, STONE[2]); B.rect(X0, Y0, 8, 1, STONE[3]); B.rect(X0, Y0 + 7, 8, 1, STONE[1]);
        B.style({ shade: 'flat' });
        B.line(X0 + 1 + s % 3, Y0, X0 + 4, Y0 + 4, 1, STONE[0]); B.line(X0 + 4, Y0 + 4, X0 + 2 + (s % 2) * 4, Y0 + 7, 1, STONE[0]);
        B.line(X0 + 4, Y0 + 4, X0 + 7, Y0 + 2 + (s % 3), 1, STONE[1]);
        B.pixel(X0 + 5, Y0 + 5, STONE[4]);
      } else if (k0 === TILE.BREAKABLE && MAP.kind(tx, ty) === TILE.BREAKABLE) {
        // bramble: tangled thorny vines in front of a dark core
        const s = (tx * 31 + ty * 17) % 7;
        B.style({ z: Z.SURFACE - 0.01, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'round' });
        B.rect(tx * 8, ty * 8, 8, 8, BARK[1]);
        B.line(tx * 8, ty * 8 + s, tx * 8 + 8, ty * 8 + 8 - s, 2, THORN[2]);
        B.line(tx * 8 + s, ty * 8, tx * 8 + 8 - s, ty * 8 + 8, 1, THORN[3]);
        B.style({ emis: 50 }); B.pixel(tx * 8 + (s + 3) % 8, ty * 8 + s, THORN[5]);
      } else if (k0 === TILE.CRUMBLE && MAP.kind(tx, ty) === TILE.CRUMBLE) {
        const prog = MAP.crumbleProgress(tx, ty) || 0, sh = prog > 0 ? ((tick >> 1) % 2) : 0;
        B.style({ z: Z.SURFACE - 0.01, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
        B.rect(tx * 8 + sh, ty * 8, 8, 6, ROCK[3]); B.rect(tx * 8 + sh, ty * 8, 8, 2, R.biome.cap ? R.biome.cap[3] : ROCK[4]);
        B.rect(tx * 8 + 2 + sh, ty * 8 + 6, 4, 1, ROCK[2]);
      } else if (k0 === TILE.HAZARD && R.grid.mats[ty * R.grid.w + tx] >= MAT_LAVA && R.grid.mats[ty * R.grid.w + tx] <= MAT_LAVA_TOP) {
        drawLavaTile(r, tx, ty, MAP.kind(tx, ty) !== TILE.HAZARD);
      } else if (k0 === TILE.SOLID && R.grid.mats[ty * R.grid.w + tx] === MAT_VEIL) {
        drawVeilTile(r, tx, ty);
      }
    }
    // the sealed door over the locked exit: root bark in the Glimmerwood, a carved stone slab below it
    if (R.seal && sealOf(R.seal).look !== 'bark') {
      const S0 = R.seal, w0 = S0.x1 - S0.x0;
      B.style({ z: Z.SURFACE - 0.012, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
      B.rect(S0.x0, S0.y, w0, S0.y1 - S0.y, STONE[1]); B.rect(S0.x0, S0.y, w0, 3, STONE[3]);
      for (let i = 1; i < Math.ceil(w0 / 8); i++) B.rect(S0.x0 + i * 8, S0.y + 3, 1, S0.y1 - S0.y - 3, STONE[0]);
      const lit = S0.lock === 'seeds' ? (G.offered[S0.stage] || 0) : 0;
      B.style({ emis: 120 }); B.circle((S0.x0 + S0.x1) / 2, S0.y + 9, 2, lit ? CRYSTAL[Math.min(5, 1 + lit)] : WATER[3]);
      R.seal0 = S0;
    } else if (R.seal) {
      const S0 = R.seal, w0 = S0.x1 - S0.x0;
      B.style({ z: Z.SURFACE - 0.012, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(S0.x0, S0.y + 4, w0, S0.y1 - S0.y - 4, BARK[0]);
      for (let i = 0; i < 4; i++) B.capsule(S0.x0 - 3, S0.y + 2 + i * 5, S0.x1 + 3, S0.y + 4 + ((i * 3) % 5), 2, 2, i % 2 ? BARK[2] : BARK[3]);
      B.capsule(S0.x0 + 4, S0.y, S0.x0 + 10, S0.y + 22, 2, 1, BARK[2]); B.capsule(S0.x1 - 4, S0.y, S0.x1 - 12, S0.y + 20, 2, 1, BARK[2]);
      B.style({ emis: 90 }); B.circle((S0.x0 + S0.x1) / 2, S0.y + 8, 2, S0.lock === 'seeds' ? EMBER[1 + Math.min(3, G.offered[S0.stage] || 0)] : BLIGHT[4]);
      R.seal0 = S0;
    }
    drawFeatures(r);
    drawStage3(r);
  }
  /** is (tx, ty) a lava tile of the room's own grid? @param {number} tx @param {number} ty */
  const lavaTile = (tx, ty) => tx >= 0 && ty >= 0 && tx < R.grid.w && ty < R.grid.h && R.grid.kinds[ty * R.grid.w + tx] === TILE.HAZARD && R.grid.mats[ty * R.grid.w + tx] >= MAT_LAVA && R.grid.mats[ty * R.grid.w + tx] <= MAT_LAVA_TOP;
  /**
   * One tile of lava: a glowing molten body that darkens with depth, slow bright blobs in held steps, and on the top
   * tile a rolling crest with a glow above it. Cooled (a survived forge): black crust with dim cracks.
   * @param {any} r @param {number} tx @param {number} ty @param {boolean} cooled
   */
  function drawLavaTile(r, tx, ty, cooled) {
    const B = r.batch, X0 = tx * 8, Y0 = ty * 8, top = !lavaTile(tx, ty - 1), h0 = (tx * 73 + ty * 151) % 17;
    let d = 0; for (let k = 1; k < 4 && lavaTile(tx, ty - k); k++) d++;
    if (cooled) {
      B.style({ z: Z.SURFACE - 0.01, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
      B.rect(X0, Y0, 8, 8, BLIGHT[1]); if (top) B.rect(X0, Y0, 8, 2, STONE[1]);
      B.style({ emis: 70, shade: 'flat' }); if (h0 % 3 === 0) B.line(X0 + (h0 % 5), Y0 + 2, X0 + 3 + (h0 % 4), Y0 + 7, 1, EMBER[0]);
      return;
    }
    const step = Math.floor(tick / 8);
    B.style({ z: Z.SURFACE - 0.015, occ: 0, emis: 190 - d * 30, emisGI: null, outline: null, shade: 'flat' });
    B.rect(X0, Y0 + (top ? 2 : 0), 8, top ? 6 : 8, d >= 2 ? EMBER[0] : EMBER[1]);
    if (d < 2) B.rect(X0, Y0 + (top ? 2 : 0), 8, 3, d ? EMBER[1] : EMBER[2]);
    // slow blobs rolling through the body
    const bx = (h0 + step) % 10;
    if (bx < 7) { B.style({ emis: 220 - d * 30 }); B.rect(X0 + bx, Y0 + 4 + (h0 % 3), 2, 1, d >= 2 ? EMBER[1] : EMBER[3]); }
    if (top) {
      const wv = ((tx + step) % 4 === 0) ? -1 : ((tx + step) % 4 === 2 ? 1 : 0);
      B.style({ emis: 255 }); B.rect(X0, Y0 + 2 + wv, 8, 1, GOLD[4]); B.rect(X0, Y0 + 3 + wv, 8, 1, EMBER[3]);
      const fx = r.fx;
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1 });
      fx.rect(X0, Y0 - 2, 8, 4, EMBER[2], 0.22); fx.rect(X0, Y0 - 7, 8, 5, EMBER[2], 0.1); fx.rect(X0, Y0 - 14, 8, 7, EMBER[1], 0.06);
      if ((h0 + step) % 11 === 0) fx.rect(X0 + (h0 % 6), Y0 + 1 + wv, 2, 1, 0xffffff, 0.6);
    }
  }
  /** one tile of shade-veil: a violet translucent membrane with a slow ripple, its edges lit; faint while phased @param {any} r @param {number} tx @param {number} ty */
  function drawVeilTile(r, tx, ty) {
    const fx = r.fx, X0 = tx * 8, Y0 = ty * 8, i = ty * R.grid.w + tx, open = veilOpen;
    const veil = (/** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < R.grid.w && y < R.grid.h && R.grid.kinds[y * R.grid.w + x] === TILE.SOLID && R.grid.mats[y * R.grid.w + x] === MAT_VEIL;
    const a = open ? 0.35 : 1, step = Math.floor(tick / 10);
    fx.style({ blend: 'alpha', z: 0, lit: false, gain: 1 });
    fx.rect(X0, Y0, 8, 8, 0x2a1850, 0.42 * a);
    fx.style({ blend: 'add', z: 0, lit: false, gain: 1 });
    fx.rect(X0, Y0, 8, 8, 0x5a3aa0, 0.16 * a);
    // ripple: two bright threads drifting down the membrane
    const off = (ty * 3 + tx + step) % 8, off2 = (ty * 5 + 3 + (step >> 1)) % 8;
    fx.rect(X0 + off, Y0, 1, 8, 0xb890ff, 0.28 * a); fx.rect(X0 + off2, Y0 + (step % 3), 1, 5, 0xe2d0ff, 0.18 * a);
    if (!veil(tx - 1, ty)) fx.rect(X0, Y0, 1, 8, 0xe2d0ff, 0.5 * a);
    if (!veil(tx + 1, ty)) fx.rect(X0 + 7, Y0, 1, 8, 0xe2d0ff, 0.5 * a);
    if (!veil(tx, ty - 1)) fx.rect(X0, Y0, 8, 1, 0xe2d0ff, 0.45 * a);
    if ((i * 7 + step) % 23 === 0) fx.rect(X0 + 3, Y0 + 3, 1, 1, 0xffffff, 0.8 * a);
  }
  /** stage-3 features in view: lava lights and the rising escape lava, crushers, braziers, flame gates, veil lights, anchors, the rope, bolts @param {any} r */
  function drawStage3(r) {
    const B = r.batch, fx = r.fx, vx0 = cam.x - 32, vx1 = cam.x + W + 32, vy0 = cam.y - 32, vy1 = cam.y + H + 32;
    const vis = (/** @type {number} */ x, /** @type {number} */ y) => x > vx0 && x < vx1 && y > vy0 && y < vy1;
    const cooled = R.def.escape && G.escaped.includes(G.room);
    // lava: a real light every ~72 px along the surfaces in view (at most 4), flickering
    if (!cooled) {
      let nl = 0;
      for (const L of LAVAS) for (let x = L.x0 + 20; x < L.x1 && nl < 4; x += 72) {
        if (!vis(x, L.y)) continue;
        nl++;
        r.addLight({ x, y: L.y - 6, color: [1, 0.42, 0.14], intensity: 0.85 + 0.12 * Math.sin(tick / 13 + x), radius: 72, kind: 'point', soft: true, gi: 0.6 });
      }
    }
    if (ESC) {
      const y = Math.round(ESC.y), bot = Math.max(y, Math.round(cam.y + H + 8)), step = Math.floor(tick / 6);
      if (y < bot) {
        B.style({ z: Z.FRONT - 0.02, occ: 0, emis: 200, emisGI: null, outline: null, shade: 'flat' });
        const x0 = Math.floor(cam.x / 8) * 8 - 8;
        B.style({ emis: 110 }); B.rect(x0, y + 2, W + 24, bot - y, EMBER[0]);
        B.style({ emis: 160 }); B.rect(x0, y + 2, W + 24, Math.min(16, bot - y), EMBER[1]);
        B.style({ emis: 215 }); B.rect(x0, y + 2, W + 24, Math.min(5, bot - y), EMBER[2]);
        // molten blobs rolling slowly in the deep body (held steps), fewer and dimmer with depth
        for (let i = 0; i < 26; i++) {
          const hx = (i * 7919) % (W + 24), hy = 8 + ((i * 104729) % 120), bx = x0 + ((hx + (step >> 1) * (1 + (i % 3))) % (W + 24));
          if (y + hy > bot) continue;
          B.style({ emis: hy < 30 ? 190 : 130 }); B.rect(bx, y + hy, 2 + (i % 3), 1, hy < 30 ? EMBER[2] : EMBER[1]);
        }
        B.style({ emis: 255 });
        for (let x = x0; x < x0 + W + 24; x += 8) { const wv = (((x >> 3) + step) % 4 === 0) ? -1 : (((x >> 3) + step) % 4 === 2 ? 1 : 0); B.rect(x, y + 1 + wv, 8, 1, GOLD[4]); B.rect(x, y + 2 + wv, 8, 1, EMBER[3]); }
        fx.style({ blend: 'add', z: 0, lit: false, gain: 1 });
        fx.rect(x0, y - 4, W + 24, 4, EMBER[2], 0.24); fx.rect(x0, y - 10, W + 24, 6, EMBER[2], 0.12); fx.rect(x0, y - 20, W + 24, 10, EMBER[1], 0.07); fx.rect(x0, y - 36, W + 24, 16, EMBER[1], 0.035);
        for (let i = 0; i < 3; i++) r.addLight({ x: cam.x + W * (0.17 + i * 0.33), y: y - 6, color: [1, 0.45, 0.15], intensity: 1.1, radius: 110, kind: 'point', soft: true, gi: 0.6, important: i === 1 });
      }
    }
    // crushers: a bronze piston head on two rods out of a housing in the ceiling, chains beside; a rattle tells the drop
    for (const C of CRUSHERS) {
      if (!vis(C.x + 12, C.y)) continue;
      const jx = C.st === 'tell' ? ((tick >> 1) % 2 ? 1 : -1) : 0, x = Math.round(C.x) + jx, y = Math.round(C.y);
      B.style({ z: Z.PROP + 0.01, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' });
      for (const cx of [x + 1, x + 22]) for (let cy = C.anchor; cy < y; cy += 3) B.rect(cx, cy, 1, 2, (cy >> 1) % 2 ? STONE[2] : GOLD[1]);
      B.style({ z: Z.SURFACE - 0.008, shade: 'round' });
      if (y > C.anchor) { B.rect(x + 7, C.anchor, 3, y - C.anchor, GOLD[1]); B.rect(x + 14, C.anchor, 3, y - C.anchor, GOLD[1]); B.rect(x + 8, C.anchor, 1, y - C.anchor, GOLD[2]); B.rect(x + 15, C.anchor, 1, y - C.anchor, GOLD[2]); }
      B.style({ occ: 255, shade: 'bevel' });
      B.rect(x - 2, C.anchor - 3, 28, 3, STONE[1]);
      B.rect(x, y, 24, 13, GOLD[1]); B.rect(x, y, 24, 2, GOLD[2]); B.rect(x + 1, y + 4, 22, 1, GOLD[0]); B.rect(x + 1, y + 9, 22, 1, GOLD[0]);
      for (let i = 0; i < 4; i++) B.rect(x + 2 + i * 6, y + 5, 2, 3, GOLD[2]);
      B.style({ shade: 'flat' });
      for (let i = 0; i < 6; i++) B.tri(x + i * 4, y + 13, x + i * 4 + 4, y + 13, x + i * 4 + 2, y + 16, STONE[3]);
      const hot = C.st === 'tell' || C.st === 'fall';
      B.style({ emis: hot ? 200 : 90 }); B.rect(x + 11, y + 6, 2, 2, hot ? EMBER[3] : EMBER[1]);
      if (hot) r.addLight({ x: x + 12, y: y + 8, color: [1, 0.5, 0.2], intensity: 0.5, radius: 34, kind: 'point', soft: true, gi: 0 });
    }
    // braziers: a stone bowl on a short post; lit, a flame in held steps and a flickering real light
    let nb = 0;
    for (const z of BRAZIERS) {
      if (!vis(z.x, z.y)) continue;
      const x = z.x, y = z.y;
      B.style({ z: Z.PROP + 0.02, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(x - 6, y - 3, 12, 3, STONE[1]); B.rect(x - 6, y - 3, 12, 1, STONE[2]); B.rect(x - 2, y - 10, 4, 7, STONE[2]); B.rect(x - 1, y - 10, 1, 7, STONE[3]);
      B.tri(x - 8, y - 15, x + 8, y - 15, x - 3, y - 10, GOLD[0]); B.tri(x + 8, y - 15, x + 3, y - 10, x - 3, y - 10, GOLD[0]);
      B.rect(x - 8, y - 16, 16, 2, GOLD[1]); B.rect(x - 8, y - 16, 16, 1, GOLD[2]); B.rect(x - 9, y - 17, 2, 2, GOLD[2]); B.rect(x + 7, y - 17, 2, 2, GOLD[2]);
      if (!z.lit) { B.style({ emis: 60 }); B.rect(x - 4, y - 16, 8, 1, EMBER[0]); if ((tick >> 5) % 3 === 0) B.pixel(x - 1 + ((tick >> 5) % 2) * 2, y - 16, EMBER[1]); continue; }
      const grow = Math.min(1, z.t * 3), step = Math.floor(tick / 5), fl = 0.85 + 0.15 * Math.sin(tick / 4.3 + x) * Math.sin(tick / 7.1 + x * 0.3);
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1.4 });
      for (let i = 0; i < 4; i++) {
        const hh = Math.round((8 + ((step + i * 2) % 4) * 2 + (i === 1 || i === 2 ? 6 : 0)) * grow), fx0 = x - 4 + i * 2 + (i > 1 ? 1 : 0);
        fx.rect(fx0, y - 16 - hh, 2, hh, EMBER[2], 0.7); fx.rect(fx0, y - 16 - Math.round(hh * 0.6), 1, Math.round(hh * 0.6), GOLD[4], 0.8);
      }
      fx.rect(x - 1, y - 21, 2, 4, 0xffffff, 0.5 * grow);
      if (nb++ < 4) r.addLight({ x, y: y - 22, color: [1, 0.62, 0.28], intensity: 1.05 * fl * grow, radius: 92, kind: 'point', soft: true, gi: 0.6, name: 'brazier' });
    }
    // flame gates: a wall of fire in its frame; parting, the flames sink into the floor
    for (const g of GATES) {
      if (g.fade >= 1 || !vis(g.x, g.y)) continue;
      const h = Math.round(24 * (1 - g.fade * g.fade)), step = Math.floor(tick / 4), x = g.x, yb = g.y + 24;
      B.style({ z: Z.SURFACE - 0.011, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
      B.rect(x - 1, g.y - 3, 10, 3, STONE[3]); B.rect(x - 1, yb - 1, 10, 1, STONE[1]);
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1.4 });
      fx.rect(x - 1, yb - h, 10, h, EMBER[1], 0.35); fx.rect(x + 1, yb - h, 6, h, EMBER[2], 0.25);
      for (let i = 0; i < 4; i++) {
        const t0 = (step + i * 3) % 6, hh = Math.max(0, h + 3 - t0);
        fx.rect(x + i * 2, yb - hh, 2, hh, i % 2 ? EMBER[2] : EMBER[3], 0.75);
        fx.rect(x + i * 2 + (i % 2), yb - Math.round(hh * 0.55), 1, Math.round(hh * 0.55), GOLD[4], 0.7);
        if (hh > 4 && (step + i) % 5 === 0) fx.pixel(x + i * 2, yb - hh - 2, GOLD[4], 0.8);
      }
      if (h > 2) r.addLight({ x: x + 4, y: yb - h / 2, color: [1, 0.5, 0.2], intensity: 0.9 * (h / 24), radius: 60, kind: 'point', soft: true, gi: 0.5 });
    }
    // shade-veil clusters: one cool violet light each (at most 2 in view)
    let nv = 0;
    for (const c of VEIL_CL) { if (nv >= 2 || !vis(c.x, c.y)) continue; nv++; r.addLight({ x: c.x, y: c.y, color: [0.6, 0.42, 1], intensity: veilOpen ? 0.25 : 0.5, radius: 44, kind: 'point', soft: true, gi: 0 }); }
    // spirit anchors: a ring of light on a small knot; in reach it brightens and a second ring pulses
    let na = 0;
    for (let i = 0; i < ANCHORS.length; i++) {
      const A = ANCHORS[i];
      if (!vis(A.x, A.y)) continue;
      const near = i === anchorNear && !CTL.tethered, held = CTL.tethered && CTL.tether && CTL.tether.ax === A.x && CTL.tether.ay === A.y;
      const x = Math.round(A.x), y = Math.round(A.y), on = near || held, pulse = Math.floor(tick / 8) % 2;
      B.style({ z: Z.PROP + 0.01, occ: 0, emis: on ? 220 : 110, emisGI: null, outline: null, shade: 'flat' });
      for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; B.pixel(Math.round(x + Math.cos(a) * 4), Math.round(y + Math.sin(a) * 4), on ? SPIRIT[4] : SPIRIT[2]); }
      B.style({ emis: on ? 255 : 150 }); B.rect(x - 1, y - 1, 2, 2, on ? 0xffffff : CRYSTAL[3]);
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1.2 });
      fx.circle(x, y, 6, CRYSTAL[3], on ? 0.22 : 0.08);
      if (near) fx.circle(x, y, 8 + pulse, SPIRIT[4], 0.12);
      if (na++ < 3) r.addLight({ x, y, color: [0.55, 0.8, 1], intensity: on ? 0.8 : 0.3 + A.glow * 0.5, radius: on ? 46 : 28, kind: 'point', soft: true, gi: 0 });
    }
    // the light-rope while swinging: a few segments with a little sag, a bright core in a soft glow
    if (CTL.tethered && CTL.tether) {
      const T = CTL.tether, b = CTL.body, hx = b.x + 4, hy = b.y + 6, k = Math.min(1, T.t / 0.08);
      const ex = T.ax + (hx - T.ax) * k, ey = T.ay + (hy - T.ay) * k, n = 6, sag = Math.min(3, Math.hypot(ex - T.ax, ey - T.ay) / 30) * (1 - Math.min(1, Math.abs(T.om) * 0.6));
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1.4 });
      let px = T.ax, py = T.ay;
      for (let i = 1; i <= n; i++) {
        const u = i / n, qx = T.ax + (ex - T.ax) * u, qy = T.ay + (ey - T.ay) * u + Math.sin(u * Math.PI) * sag;
        fx.line(Math.round(px), Math.round(py), Math.round(qx), Math.round(qy), 2, CRYSTAL[3], 0.3);
        fx.line(Math.round(px), Math.round(py), Math.round(qx), Math.round(qy), 1, i % 2 ? SPIRIT[4] : 0xffffff, 0.85);
        px = qx; py = qy;
      }
      r.addLight({ x: (T.ax + ex) / 2, y: (T.ay + ey) / 2, color: [0.55, 0.85, 1], intensity: 0.5, radius: 40, kind: 'point', soft: true, gi: 0 });
    }
    // ember bolts: a hot core in a flame and a real light
    for (const o of BOLTS) {
      const x = Math.round(o.x), y = Math.round(o.y), f = o.vx > 0 ? 1 : -1;
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1.5 });
      fx.circle(x, y, 4, EMBER[2], 0.55); fx.rect(x - f * 7, y - 1, 6, 2, EMBER[3], 0.5); fx.circle(x, y, 2, GOLD[4], 0.95); fx.rect(x, y, 1, 1, 0xffffff, 1);
      r.addLight({ x, y, color: [1, 0.66, 0.3], intensity: 1.1, radius: 84, kind: 'point', soft: true, gi: 0.6, important: true });
    }
  }
  /** key doors, lifts and updraft columns @param {any} r */
  function drawFeatures(r) {
    const B = r.batch, fx = r.fx;
    for (const d of DOORS) {
      if (d.lift >= 1) continue;
      // a carved stone gate in a frame; opening, it slides up into the rock
      const up = Math.round(d.lift * d.lift * 24), gx = d.x, gy = d.y - up, gh = 24 - up;
      B.style({ z: Z.SURFACE - 0.011, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'bevel' });
      B.rect(gx - 1, d.y - 3, 10, 3, STONE[3]);
      if (gh > 0) {
        B.rect(gx, d.y, 8, gh, STONE[2]); B.rect(gx + 1, d.y, 1, gh, STONE[3]); B.rect(gx + 6, d.y, 1, gh, STONE[1]);
        for (let i = 1; i < 3; i++) if (i * 8 - up > 0 && i * 8 < gh + up) B.rect(gx, d.y + i * 8 - up, 8, 1, STONE[1]);
        const kh = d.y + 12 - up;
        if (kh > d.y) { B.style({ emis: d.open ? 40 : 150 }); B.rect(gx + 3, kh, 2, 2, GOLD[3]); B.rect(gx + 3, kh + 2, 2, 3, GOLD[2]); B.style({ emis: 0 }); }
        if (!d.open) r.addLight({ x: gx + 4, y: d.y + 13, color: [1, 0.8, 0.4], intensity: 0.4 + Math.sin(tick / 30) * 0.1, radius: 28, kind: 'point', soft: true });
      }
      void gy;
    }
    for (const L of LIFTS) {
      const rd = L.ride, x = Math.round(rd.x), y = Math.round(rd.y);
      B.style({ z: Z.PROP + 0.01, occ: 0, emis: 0, emisGI: null, outline: null, shade: 'flat' });
      // chains from the anchor beam down to the deck's ends
      for (const cx of [x + 3, x + 28]) for (let cy = L.anchor; cy < y; cy += 3) B.rect(cx, cy, 1, 2, (cy >> 1) % 2 ? STONE[2] : STONE[3]);
      B.rect(x - 2, L.anchor, 36, 2, STONE[1]);
      B.style({ z: Z.SURFACE - 0.01, shade: 'bevel' });
      B.rect(x, y, 32, 4, BARK[2]); B.rect(x, y, 32, 1, BARK[4]); B.rect(x + 2, y + 4, 28, 2, STONE[2]);
      for (let i = 0; i < 4; i++) B.rect(x + 3 + i * 8, y + 1, 1, 3, BARK[1]);
      B.style({ emis: 120 }); B.rect(x + 15, y + 4, 2, 1, rd.moving ? GOLD[4] : CRYSTAL[3]);
      r.addLight({ x: x + 16, y: y + 6, color: rd.moving ? [1, 0.85, 0.5] : [0.5, 0.8, 1], intensity: 0.35, radius: 30, kind: 'point', soft: true, gi: 0 });
    }
    // updrafts: streaks of wind rising up the column, always visible
    fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
    for (const D of DRAFTS) {
      if (D.x1 < cam.x || D.x0 > cam.x + W || D.y1 < cam.y || D.y0 > cam.y + H) continue;
      const hh = D.y1 - D.y0, n = Math.max(6, Math.round(hh / 10));
      for (let i = 0; i < n; i++) {
        const h1 = ((i * 9301 + 49297) % 233280) / 233280, t = ((G.time * (0.55 + h1 * 0.4) + i / n) % 1);
        const px = D.x0 + 2 + Math.round(((i * 37) % 20) + Math.sin(G.time * 3 + i) * 1.5), py = Math.round(D.y1 - t * hh);
        fx.rect(px, py, 1, 4 + (i % 3) * 2, i % 4 === 0 ? SNOW[4] : CRYSTAL[3], 0.45 * Math.sin(t * Math.PI));
      }
      fx.rect(D.x0, D.y1 - 2, D.x1 - D.x0, 1, CRYSTAL[3], 0.25 + 0.1 * Math.sin(G.time * 4));
    }
  }
  /**
   * Lights added this frame in or near the view. render() wraps each renderer's addLight once (COUNTED), around the
   * method it had then; a wrapper some tool puts on top later still reaches this one, and is never wrapped again.
   */
  let lightsAdded = 0;
  const COUNTED = new WeakSet();
  /** @param {any} r */
  function countLights(r) {
    if (COUNTED.has(r)) return;
    COUNTED.add(r);
    const base = r.addLight.bind(r);
    r.addLight = (/** @type {any} */ l) => {
      const rad = (l && l.radius) || 64;
      if (l && l.x > cam.x - rad && l.x < cam.x + W + rad && l.y > cam.y - rad && l.y < cam.y + H + rad) lightsAdded++;
      return base(l);
    };
  }
  /** @param {any} r */
  function drawAmbient(r) {
    const fx = r.fx, bi = R.biome;
    fx.style({ blend: 'add', lit: false, gain: 1, z: bi.snow > 0.5 ? 0 : 0.5 });   // motes sit behind the rock; snow falls in front
    // drifting motes / spores / snow, a pure function of time and index, placed in view
    const n = bi.snow ? 70 : 36;
    for (let i = 0; i < n; i++) {
      const h1 = (i * 9301 + 49297) % 233280 / 233280, h2 = (i * 4093 + 1777) % 1000 / 1000;
      const sp = bi.snow ? 14 + h2 * 16 : 4 + h2 * 6;
      const px = ((h1 * (W + 40) + (bi.snow ? wind * 20 * G.time * 0.2 : Math.sin(G.time * 0.5 + i) * 8) + G.time * (bi.snow ? 6 : 2)) % (W + 40) + W + 40) % (W + 40) - 20;
      const py = ((h2 * (H + 20) + G.time * sp * (bi.snow ? 1 : -0.4)) % (H + 20) + H + 20) % (H + 20) - 10;
      const x = Math.round(cam.x + px), y = Math.round(cam.y + py);
      if (bi.snow) fx.rect(x, y, (i % 3) ? 1 : 2, 1, SNOW[4], 0.55);
      else { const tw = 0.3 + 0.3 * Math.sin(G.time * 2 + i); fx.rect(x, y, i % 2 ? 2 : 1, i % 2 ? 1 : 2, i % 4 === 0 ? GOLD[3] : CRYSTAL[3], tw); }
    }
    // the baked crystals and glow buds as real lights: the ones in view nearest its centre, at most MAX_BAKED_LIGHTS, and
    // only as many as the engine budget has left after every light so far this frame (Lumen, the boss, foes, props, LIFE)
    // and the ones still to come (the corona, fireflies): the crystals are the first to give way
    const reserve = (R.out && R.out.corona ? 1 : 0) + (R.biome.spores && R.biome.open ? 4 : 0);
    const cap = clamp(LIGHT_BUDGET - lightsAdded - reserve, 0, MAX_BAKED_LIGHTS);
    const vx = cam.x + W / 2, vy = cam.y + H / 2, near = [];
    for (const c of R.lights) if (!(c.x < cam.x - 40 || c.x > cam.x + W + 40 || c.y < cam.y - 40 || c.y > cam.y + H + 40)) near.push(c);
    if (near.length > cap) near.sort((a, b) => Math.hypot(a.x - vx, a.y - vy) - Math.hypot(b.x - vx, b.y - vy));
    // a crystal that falls out of (or into) the cap fades over a few frames instead of switching at full strength;
    // one first seen this room starts at its target, so a room never fades its crystals in on entry
    if (crystalRoom !== R) { crystalRoom = R; crystalW.clear(); }
    const seen = new Set();
    for (let i = 0; i < near.length; i++) {
      const c = near[i], want = i < cap ? 1 : 0;
      let w = crystalW.has(c) ? crystalW.get(c) : want;
      w = want > w ? Math.min(want, w + CRYSTAL_FADE) : Math.max(want, w - CRYSTAL_FADE);
      crystalW.set(c, w); seen.add(c);
      if (w <= 0) continue;
      const col = lin(c.c);
      r.addLight({ x: c.x, y: c.y, color: col.map((v) => Math.sqrt(v)), intensity: (c.small ? 0.35 : 0.7) * w, radius: c.small ? 32 : 56, kind: 'point', soft: true });
    }
    for (const c of crystalW.keys()) if (!seen.has(c)) crystalW.delete(c);   // out of view: seen afresh next time
  }
  /** per-crystal light weight (0..1) easing toward lit / unlit, for the room it was kept for */
  const crystalW = new Map();
  let crystalRoom = /** @type {any} */ (null);
  /**
   * The Hollow Star's black sun (art.js out.corona: its place as a share of the sky layer): a real, large, warm light
   * at the corona, placed on the sky layer's px (parallax .05) so it stays on the baked disc. In an eclipse it dies
   * with the arena light and a near-black veil closes over the sky plane (in front of the sky, behind every plane).
   * @param {any} r
   */
  function drawCorona(r) {
    const C = R.out && R.out.corona, f = clamp((1 - eclK) / 0.88, 0, 1);
    if (C && Number.isFinite(C.u) && Number.isFinite(C.v)) {
      const P = 0.05, lw = Math.ceil(Math.max(0, R.grid.pxW - W) * P) + W, lh = Math.ceil(Math.max(0, R.grid.pxH - H) * P) + H;
      const x = C.u * lw - Math.floor(cam.x * P) + Math.floor(cam.x), y = C.v * lh - Math.floor(cam.y * P) + Math.floor(cam.y);
      const col = lin(typeof C.color === 'number' ? C.color : 0xff8a3a).map((v) => Math.sqrt(v)), k = 1 - f * 0.97, fl = 0.94 + 0.06 * Math.sin(tick / 23);
      if (k > 0.02) r.addLight({ x, y, color: col, intensity: 1.15 * k * fl, radius: 300, kind: 'point', soft: true, gi: 0.8, name: 'corona' });
    }
    if (f > 0.01) { r.fx.style({ blend: 'alpha', lit: false, gain: 1, z: 0.97 }); r.fx.rect(cam.x - 8, cam.y - 8, W + 16, H + 16, 0x030208, 0.92 * f); }
  }
  /** slow cloud wisps on the sky plane: placed in the sky layer's own px (parallax .05), so they stay rigid with it @param {any} r */
  function drawSkyWisps(r) {
    if (!R.biome.open) return;
    const fx = r.fx, P = 0.05, sky = R.biome.sky;
    fx.style({ blend: 'alpha', lit: false, gain: 1, z: 0.975 });
    for (let i = 0; i < 7; i++) {
      const lw = W + 300, lx = ((i * 173 + G.time * (3 + (i % 3))) % lw) - 150, ly = 18 + ((i * 47) % 110);
      const sx = Math.round(lx + cam.x * (1 - P)), sy = Math.round(ly + cam.y * (1 - P));
      const w0 = 60 + (i * 37) % 70;
      fx.rect(sx, sy, w0, 2, sky[5 + (i % 3)], 0.35);
      fx.rect(sx + 10, sy - 2, Math.round(w0 * 0.6), 2, sky[6 + (i % 2)], 0.3);
      fx.rect(sx - 14, sy + 2, Math.round(w0 * 0.5), 2, sky[4 + (i % 3)], 0.25);
    }
  }
  /**
   * Water: per tile a body that darkens with depth (two bands per tile), slow caustic threads of light drifting in held
   * steps, a bright surface line whose ripple steps every few ticks with glints; then a rippled reflection of the play
   * band under each pool's surface. @param {any} r
   */
  function drawWater(r) {
    const fx = r.fx, gw = R.grid.w, gk = R.grid.kinds;
    if (!R.wdepth) {   // rows below the surface (or the first water tile) per water tile, cached on the room
      R.wdepth = new Uint8Array(gw * R.grid.h);
      for (let tx = 0; tx < gw; tx++) { let d = 0; for (let ty = 0; ty < R.grid.h; ty++) { const k = gk[ty * gw + tx]; if (k === TILE.WATER || k === TILE.WATER_SURFACE) { R.wdepth[ty * gw + tx] = Math.min(255, d); d++; } else d = 0; } }
    }
    const x0 = Math.max(0, Math.floor(cam.x / 8) - 1), x1 = Math.min(gw - 1, Math.ceil((cam.x + W) / 8) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / 8) - 1), y1 = Math.min(R.grid.h - 1, Math.ceil((cam.y + H) / 8) + 1);
    const ts = Math.floor(G.time * 3), ws = tick >> 3, deep = !!R.biome.deepWater;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const i = ty * gw + tx, k0 = gk[i];
      if (k0 !== TILE.WATER && k0 !== TILE.WATER_SURFACE) continue;
      const d = R.wdepth[i], X0 = tx * 8, Y0 = ty * 8;
      fx.style({ blend: 'alpha', z: 0, lit: false, gain: 1 });
      // (a deep-water biome bakes the depth strata into the play layer: only a thin tint over it here)
      for (let hb = 0; hb < 2; hb++) { const band = d * 2 + hb; fx.rect(X0, Y0 + hb * 4, 8, 4, WATER[Math.max(0, 3 - Math.floor(band / 3))], deep ? 0.18 : Math.min(0.82, 0.44 + band * 0.035)); }
      fx.style({ blend: 'add', z: 0, lit: false, gain: 1 });
      // caustics: threads of light that slide sideways a px at a time, fading with depth
      const h1 = (tx * 92821 + ty * 68917) % 97, cy = Y0 + 1 + (h1 % 6), cx = X0 + ((h1 + ts + ty * 3) % 11) - 3;
      const ca = 0.13 * Math.max(0.15, 1 - d * 0.18);
      fx.rect(Math.max(X0, cx), cy, Math.min(X0 + 8, cx + 4 + (h1 % 3)) - Math.max(X0, cx), 1, WATER[4], ca);
      if (h1 % 3 === 0) fx.rect(X0 + ((h1 * 3 + (ts >> 1)) % 8), Y0 + 5, 2, 1, WATER[5], ca * 0.8);
      if (k0 === TILE.WATER_SURFACE) {
        const wv = ((tx + ws) % 5 === 0) ? -1 : ((tx + ws) % 5 === 2 ? 1 : 0);
        fx.rect(X0, Y0 + 1 + wv, 8, 1, WATER[5], 0.7);
        fx.rect(X0, Y0 + 2 + wv, 8, 1, WATER[4], 0.25);
        if ((tx * 7 + (tick >> 4)) % 9 === 0) fx.rect(X0 + 2, Y0 + 1 + wv, 3, 1, 0xffffff, 0.55);
      }
    }
    for (const p of R.pools || []) {
      if (p.x > cam.x + W || p.x + p.w < cam.x || p.y > cam.y + H || p.y + p.h < cam.y) continue;
      fx.style({ blend: 'alpha', lit: false, gain: 1, z: 0 });
      fx.mirrorStyle({ row: 1, jitter: 1, gap: 0.4, stretch: 1, src: null, seed: 3 });
      fx.mirror(p.x, p.y + 2, p.w, Math.min(p.h - 2, 40), p.y + 1, 0x6fa8d0, 0.45, Math.floor(G.time * 6));
    }
  }
  /** fireflies: a few small warm and cool lights drifting low over the ground of the forest rooms @param {any} r */
  function drawFireflies(r) {
    if (!R.biome.spores || !R.biome.open) return;
    const fx = r.fx;
    fx.style({ blend: 'add', lit: false, gain: 1.4, z: 0 });
    for (let i = 0; i < 6; i++) {
      const lw = W + 80;
      const bx = ((i * 211 + Math.sin(G.time * 0.21 + i) * 60 + G.time * 6) % lw + lw) % lw - 40;
      const x = Math.round(cam.x + bx), y = Math.round(cam.y + H * 0.45 + ((i * 59) % 90) + Math.sin(G.time * 0.9 + i * 2) * 10);
      const on = 0.5 + 0.5 * Math.sin(G.time * 1.7 + i * 1.3);
      if (on < 0.15) continue;
      fx.rect(x, y, 2, 2, i % 3 ? GOLD[3] : LIFE[3], on);
      if (i < 4 && !MAP.rectSolid(x - 3, y - 3, 8, 10)) r.addLight({ x: x + 1, y: y + 1, color: i % 3 ? [1, 0.85, 0.5] : [0.6, 1, 0.6], intensity: 0.35 * on, radius: 30, kind: 'point', soft: true, gi: 0 });
    }
  }
  /** @param {any} r */
  function drawParticles(r) {
    const fx = r.fx;
    fx.style({ blend: 'add', lit: false, gain: 1.2, z: 0 });
    for (const p of PARTS) fx.rect(Math.round(p.x), Math.round(p.y), p.s, p.s, p.c, Math.min(1, p.life / p.max * 1.4));
    fx.style({ blend: 'add', lit: false, gain: 1.3, z: 0 });
    for (const s of SHOTS) {
      if (s.kind === 'wave') {
        // a low ground shockwave: a crest of dust and light hugging the floor, its tail trailing behind
        const x = Math.round(s.x), y = Math.round(s.y) + 3, d = s.vx < 0 ? -1 : 1, c = s.color !== undefined ? s.color : EMBER[3], a = Math.min(1, s.life * 3);
        fx.rect(x - 3, y - 4, 6, 1, c, 0.55 * a); fx.rect(x - 4, y - 3, 8, 2, c, 0.75 * a); fx.rect(x - 2, y - 5, 3, 1, 0xffffff, 0.5 * a);
        fx.rect(d > 0 ? x - 16 : x + 4, y - 2, 12, 1, c, 0.35 * a); fx.rect(d > 0 ? x - 26 : x + 14, y - 1, 12, 1, c, 0.18 * a);
        r.addLight({ x, y: y - 3, color: lin(c).map((v) => Math.sqrt(v)), intensity: 0.45 * a, radius: 22, kind: 'spark' });
        continue;
      }
      if (s.color !== undefined) { const c = lin(s.color).map((v) => Math.sqrt(v)); fx.circle(Math.round(s.x), Math.round(s.y), s.r || 3, s.color, 0.8); fx.rect(Math.round(s.x) - 1, Math.round(s.y) - 1, 2, 2, 0xffffff, 0.8); r.addLight({ x: s.x, y: s.y, color: c, intensity: 0.5, radius: 24, kind: 'spark' }); continue; }
      fx.circle(Math.round(s.x), Math.round(s.y), 3, EMBER[2], 0.9); fx.rect(Math.round(s.x) - 1, Math.round(s.y) - 1, 2, 2, EMBER[4], 1); r.addLight({ x: s.x, y: s.y, color: [1, 0.5, 0.2], intensity: 0.5, radius: 24, kind: 'spark' });
    }
  }

  // ---- HUD and screens (screen px) ----
  /** the touch zones, shown for a few seconds after the first touch in play @param {any} ui */
  function drawTouchHint(ui) {
    if (!(TOUCH.hint > 0)) return;   // (counted down in update, by dt)
    const k = Math.min(1, TOUCH.hint), a = k * 0.5, y1 = Math.round(H * 0.32), y2 = Math.round(H * 0.8);
    /** a zone: its action (bold) over the gesture, centred in the zone (or from y `at`) */
    const zone = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {string} */ act, /** @type {string} */ how, /** @type {number} */ at = -1) => {
      ui.rect(x, y, w, h, UI[2], a * 0.35); ui.rect(x, y, w, 1, UI[4], a); ui.rect(x, y, 1, h, UI[4], a);
      const cx = x + Math.round(w / 2), cy = at >= 0 ? at : y + Math.round(h / 2) - 9;
      font.draw(ui, act, cx, cy, { font: FONT_BOLD, color: UI[5], alpha: k, align: 'center', shadow: UI[0] });
      font.draw(ui, how, cx, cy + 11, { font: FONT_UI, color: UI[4], alpha: k, align: 'center', shadow: UI[0] });
    };
    zone(0, 0, W, y1, 'JUMP', 'TAP - HOLD FOR HIGHER', y1 - 30);   // the lower half: toasts (room name + line) use y 20-40
    zone(0, y1, Math.round(W * 0.38), y2 - y1, 'LEFT', 'HOLD'); zone(Math.round(W * 0.62), y1, W - Math.round(W * 0.62), y2 - y1, 'RIGHT', 'HOLD');
    zone(Math.round(W * 0.38), y1, Math.round(W * 0.24), y2 - y1, 'STRIKE', 'TAP');
    zone(0, y2, Math.round(W * 0.3), H - y2, 'DASH', 'TAP'); zone(Math.round(W * 0.7), y2, W - Math.round(W * 0.7), H - y2, 'DASH', 'TAP');
    zone(Math.round(W * 0.3), y2, Math.round(W * 0.4), H - y2, 'DOWN / HEAL', 'HOLD');
  }
  /** @param {any} ui */
  function drawHud(ui) {
    const cx = W / 2, y = H - 14;
    // energy (blue) on the left, life (green) on the right, powers in the middle: the layout of the reference HUD
    // power slots: every power of the stages reached so far (and any owned beyond), centred between energy and life
    const st = stageOf(G.room);
    // (HUD_ROW slots a row; more stack upward in rows of their own, each centred on the first)
    const pw = ALL_ABILITIES.filter((k) => G.abilities[k] || STAGES.slice(0, st.id).some((s0) => s0.abilities.includes(k)));
    const n1 = Math.min(HUD_ROW, pw.length), rows = Math.ceil(pw.length / HUD_ROW);
    const spread = Math.round((Math.max(3, n1) - 3) * 4.5);
    for (let i = 0; i < 6; i++) { const on = i < hero.energy; orb(ui, cx - 26 - spread - i * 9, y, on ? CRYSTAL[3] : UI[1], on ? CRYSTAL[5] : UI[2]); }
    for (let i = 0; i < G.maxHp; i++) { const on = i < hero.hp; orb(ui, cx + 26 + spread + i * 9, y, on ? LIFE[2] : UI[1], on ? LIFE[4] : UI[2]); }
    for (let i = 0; i < pw.length; i++) {
      const k = pw[i], on = G.abilities[k], row = Math.floor(i / HUD_ROW), inRow = Math.min(HUD_ROW, pw.length - row * HUD_ROW);
      const x = cx - 13 - spread + (i % HUD_ROW) * 9 + Math.round((n1 - inRow) * 4.5), yy = y - row * 10;
      ui.rect(x - 4, yy - 4, 9, 9, UI[0], 0.7);
      const ic = /** @type {any} */ (ICONS)[k]; if (ic) drawIcon(ui, ic, x - 3, yy - 3, on ? 1 : 0.5, on ? -1 : UI[2]);
    }
    // seeds of this stage top right (keys under them)
    const seedC = seedColor(st), ns = seedsIn(st.id);
    for (let i = 0; i < st.seeds; i++) { const on = i < ns; ui.rect(W - 14 - i * 10, 8, 6, 8, UI[0], 0.6); ui.rect(W - 13 - i * 10, 9, 4, 6, on ? seedC : UI[1], 1); }
    for (let i = 0; i < G.keys; i++) { const kx = W - 15 - i * 10; ui.rect(kx, 20, 8, 5, UI[0], 0.6); ui.rect(kx + 1, 21, 3, 3, GOLD[3], 1); ui.rect(kx + 4, 22, 3, 1, GOLD[3], 1); }
    if (BOSS && BOSS.awake && !BOSS.dead) {
      const bw = 160, bx = Math.round(cx - bw / 2), byy = 40, f = Math.max(0, BOSS.hp / (BOSS.max || BOSS.maxHp || 1));
      font.draw(ui, BOSS.name, cx, byy - 10, { font: FONT_TINY, color: EMBER[3], align: 'center', shadow: UI[0] });
      ui.rect(bx - 1, byy - 1, bw + 2, 6, UI[0], 0.8); ui.rect(bx, byy, Math.round(bw * f), 4, f < 0.5 ? EMBER[3] : EMBER[2], 1); ui.rect(bx, byy, Math.round(bw * f), 1, EMBER[4], 1);
    }
    if (healingVisible()) { ui.rect(cx - 20, y - 12 - Math.max(0, rows - 1) * 10, 40 * Math.min(1, hero.healT / 0.8), 2, LIFE[3], 1); }
    if (toast.t > 0) {
      // fades in over ~0.27 s from when it was set and out over its last 0.5 s
      if (toast !== toastSeen) { toastSeen = toast; toastMax = toast.t; }
      const a = clamp(Math.min(toast.t * 2, (toastMax - toast.t) * 3 + 0.2), 0, 1);
      font.draw(ui, toast.text, cx, 20, { font: FONT_BOLD, color: UI[5], align: 'center', shadow: UI[0], alpha: a });
      if (toast.sub) font.draw(ui, toast.sub, cx, 32, { font: FONT_UI, color: UI[4], align: 'center', shadow: UI[0], alpha: a });
    }
    if (banner.t > 0) {
      ui.rect(0, 84, W, 50, UI[0], 0.55);
      font.draw(ui, banner.title, cx, 96, { font: scaledBold, color: GOLD[4], align: 'center', shadow: UI[0] });
      font.draw(ui, banner.how, cx, 118, { font: FONT_UI, color: UI[5], align: 'center', shadow: UI[0] });
    }
  }
  const healingVisible = () => hero.healT > 0;
  /** the toast last drawn and its starting time (a toast's fade-in runs from that) */
  let toastSeen = /** @type {any} */ (null), toastMax = 3;
  const scaledBold = font.scaleFont ? font.scaleFont(FONT_BOLD, 2) : FONT_BOLD;
  /** @param {any} ui @param {number} x @param {number} y @param {number} c @param {number} hi */
  function orb(ui, x, y, c, hi) { ui.rect(x - 3, y - 2, 7, 5, UI[0], 0.6); ui.rect(x - 2, y - 3, 5, 7, UI[0], 0.6); ui.rect(x - 2, y - 2, 5, 5, c, 1); ui.rect(x - 1, y - 1, 2, 2, hi, 1); }

  /** room positions for the map of a stage: a layout walked out from the stage's start room through its exits */
  /** @type {Record<number, Record<string, {x:number,y:number,w:number,h:number}>>} */
  const LAYOUTS = {};
  /** @param {any} stage */
  const layoutOf = (stage) => LAYOUTS[stage.id] || (LAYOUTS[stage.id] = (() => {
    /** @type {Record<string, {x:number,y:number,w:number,h:number}>} */
    const pos = {};
    const R0 = /** @type {any} */ (ROOMS), start = stage.start;
    if (!R0[start]) return pos;
    const q = [start], mine = new Set(stage.rooms);
    pos[start] = { x: 0, y: 0, w: R0[start].rows[0].length, h: R0[start].rows.length };
    while (q.length) {
      const id = /** @type {string} */ (q.shift()), p = pos[id], d = R0[id];
      for (const e of d.exits) {
        const t = R0[e.room]; if (!t || pos[e.room] || !mine.has(e.room)) continue;
        const tw = t.rows[0].length, th = t.rows.length, opp = { left: 'right', right: 'left', up: 'down', down: 'up' }[/** @type {'left'} */ (e.side)];
        const back = t.exits.find((/** @type {any} */ x) => x.room === id && x.side === opp) || { from: 0 };
        let x = p.x, y = p.y;
        if (e.side === 'right') { x = p.x + p.w; y = p.y + e.from - back.from; }
        if (e.side === 'left') { x = p.x - tw; y = p.y + e.from - back.from; }
        if (e.side === 'down') { y = p.y + p.h; x = p.x + e.from - back.from; }
        if (e.side === 'up') { y = p.y - th; x = p.x + e.from - back.from; }
        pos[e.room] = { x, y, w: tw, h: th }; q.push(e.room);
      }
    }
    return pos;
  })());
  /** @param {any} ui */
  function drawMap(ui) {
    ui.rect(0, 0, W, H, UI[0], 0.88);
    const stage = stageOf(G.room), LAYOUT = layoutOf(stage);
    const ids = Object.keys(LAYOUT);
    if (!ids.length) { font.draw(ui, stage.mapTitle, W / 2, 14, { font: FONT_BOLD, color: GOLD[4], align: 'center' }); return; }
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const id of ids) { const p = LAYOUT[id]; minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + p.w); maxY = Math.max(maxY, p.y + p.h); }
    const s = Math.min((W - 60) / (maxX - minX), (H - 90) / (maxY - minY));
    const ox = (W - (maxX - minX) * s) / 2 - minX * s, oy = 40 - minY * s;
    font.draw(ui, stage.mapTitle, W / 2, 14, { font: FONT_BOLD, color: GOLD[4], align: 'center' });
    for (const id of ids) {
      const p = LAYOUT[id], seen = G.visited.includes(id);
      const x = Math.round(ox + p.x * s), y = Math.round(oy + p.y * s), w = Math.max(3, Math.round(p.w * s)), h = Math.max(3, Math.round(p.h * s));
      if (!seen) { ui.rect(x, y, w, h, UI[1], 0.25); continue; }
      ui.rect(x, y, w, h, id === G.room ? UI[3] : UI[2], 0.9); ui.rect(x + 1, y + 1, w - 2, h - 2, UI[1], 0.9);
      if (id === G.room && Math.floor(tick / 15) % 2 === 0) { const hb = CTL.body; ui.rect(Math.round(x + (hb.x / 8) * s) - 1, Math.round(y + (hb.y / 8) * s) - 1, 3, 3, SPIRIT[4], 1); }
      const def = /** @type {any} */ (ROOMS)[id];
      // markers: wells, shrines, uncollected seeds and life cells in visited rooms
      def.rows.forEach((/** @type {string} */ row, /** @type {number} */ ty) => { for (let tx = 0; tx < row.length; tx++) { const ch = row[tx]; const key = `${id}:${ch}:${tx}:${ty}`;
        let c = 0; if (ch === 'S') c = CRYSTAL[4]; else if (ch === 'A') c = G.abilities[shrineAbility(id)] ? 0 : SPIRIT[4]; else if (ch === 'K' && !G.seeds.includes(key)) c = seedColor(stage); else if (ch === 'L' && !G.lifecells.includes(key)) c = LIFE[3]; else if (ch === 'T') c = GOLD[3]; else if (ch === 'k' && !G.keysGot.includes(key)) c = GOLD[4];
        if (c) ui.rect(Math.round(x + tx * s) - 1, Math.round(y + ty * s) - 1, 2, 2, c, 1); } });
    }
    const cur = /** @type {any} */ (ROOMS)[G.room];
    font.draw(ui, cur.name, W / 2, H - 44, { font: FONT_UI, color: UI[5], align: 'center' });
    const orbsGot = G.orbs.filter((k) => stageIdOfKey(k) === stage.id).length, lifeGot = G.lifecells.filter((k) => stageIdOfKey(k) === stage.id).length;
    font.draw(ui, `Seeds ${seedsIn(stage.id)}/${stage.seeds}   Life cells ${lifeGot}/${TOTALS[stage.id].life}   Spirit orbs ${orbsGot}/${TOTALS[stage.id].orbs}   Time ${fmtTime(G.time)}`, W / 2, H - 30, { font: FONT_UI, color: UI[4], align: 'center' });
    font.draw(ui, 'M / TAB close', W / 2, H - 16, { font: FONT_TINY, color: UI[3], align: 'center' });
  }
  /** @param {number} t */
  const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  /** @param {any} ui */
  function drawTitle(ui) {
    const a = Math.min(1, modeT * 0.8);
    ui.rect(0, 0, W, H, UI[0], 0.25);
    font.draw(ui, 'GLIMMERWOOD', W / 2 + 1, 62, { font: font.scaleFont(FONT_BOLD, 3), color: UI[0], align: 'center' });
    font.draw(ui, 'GLIMMERWOOD', W / 2, 60, { font: font.scaleFont(FONT_BOLD, 3), color: a > 0.5 ? SPIRIT[4] : SPIRIT[2], align: 'center' });
    font.draw(ui, 'a tale of the last light of the grove', W / 2, 92, { font: FONT_UI, color: UI[4], align: 'center', shadow: UI[0] });
    const items = hasSave() ? ['Continue', 'New Game'] : ['New Game'];
    titleSel = clamp(titleSel, 0, items.length - 1);
    items.forEach((it, i) => {
      const y = 140 + i * 16, sel = i === titleSel;
      if (sel) { ui.rect(W / 2 - 50, y - 3, 100, 13, UI[2], 0.7); }
      font.draw(ui, it, W / 2, y, { font: FONT_BOLD, color: sel ? UI[5] : UI[3], align: 'center', shadow: UI[0] });
    });
    drawHelpGrid(ui, TOUCH.used ? HELP.rows : HELP.rows.slice(0, 2), H - 30);
    font.draw(ui, TOUCH.used ? 'TAP THE MIDDLE TO START' : 'PRESS Z OR ENTER', W / 2, H - 13, { font: FONT_UI, color: Math.floor(modeT * 2) % 2 ? UI[5] : UI[3], align: 'center', shadow: UI[0] });
    if (confirmNew) drawConfirmNew(ui);
  }
  /** "start a new game?" over the title: what is lost, and No (the default) / Yes @param {any} ui */
  function drawConfirmNew(ui) {
    ui.rect(0, 0, W, H, UI[0], 0.6);
    const bw = 236, bh = 92, bx = Math.round((W - bw) / 2), by = CONFIRM_Y;
    ui.rect(bx, by, bw, bh, UI[1], 0.96);
    ui.rect(bx, by, bw, 1, UI[3], 1); ui.rect(bx, by + bh - 1, bw, 1, UI[3], 1);
    ui.rect(bx, by, 1, bh, UI[3], 1); ui.rect(bx + bw - 1, by, 1, bh, UI[3], 1);
    font.draw(ui, 'START A NEW GAME?', W / 2, by + 10, { font: FONT_BOLD, color: UI[5], align: 'center', shadow: UI[0] });
    font.draw(ui, 'Your saved progress will be lost.', W / 2, by + 26, { font: FONT_UI, color: EMBER[3], align: 'center', shadow: UI[0] });
    ['NO, KEEP MY SAVE', 'YES, START OVER'].forEach((it, i) => {
      const y = by + 48 + i * 16, sel = i === confirmSel;
      if (sel) ui.rect(W / 2 - 70, y - 3, 140, 13, i === 1 ? BLIGHT[3] : UI[2], 0.85);
      font.draw(ui, it, W / 2, y, { font: FONT_BOLD, color: sel ? UI[5] : UI[3], align: 'center', shadow: UI[0] });
    });
  }
  /**
   * The controls as a table: a header row of actions, one row per device, columns sized to their widest cell and the
   * whole table centred. `bottom` is the y of the last row.
   * @param {any} ui @param {string[][]} rows @param {number} bottom
   */
  function drawHelpGrid(ui, rows, bottom) {
    const all = [HELP.head, ...rows], LH = 10, PAD = 4;
    const y0 = bottom - (all.length - 1) * LH;
    const x0 = Math.round((W - HELP.width) / 2);
    ui.rect(x0 - PAD - 2, y0 - PAD, HELP.width + PAD * 2 + 4, (all.length - 1) * LH + 7 + PAD * 2, UI[0], 0.55);
    all.forEach((row, r) => {
      let x = x0;
      row.forEach((cell, c) => {
        const lab = c === 0, head = r === 0;
        font.draw(ui, cell, x, y0 + r * LH, { font: FONT_UI, color: head ? SPIRIT[3] : lab ? UI[3] : UI[5], shadow: UI[0] });
        x += HELP.cols[c] + HELP.gap;
      });
    });
  }
  /** @param {any} ui */
  function drawPause(ui) {
    ui.rect(0, 0, W, H, UI[0], 0.7);
    font.draw(ui, 'PAUSED', W / 2, 70, { font: font.scaleFont(FONT_BOLD, 2), color: UI[5], align: 'center' });
    const items = ['Resume', SFX.muted ? 'Sound: OFF' : 'Sound: ON', 'Save & Quit to Title'];
    items.forEach((it, i) => { const y = 110 + i * 16, sel = i === pauseSel; if (sel) ui.rect(W / 2 - 70, y - 3, 140, 13, UI[2], 0.7); font.draw(ui, it, W / 2, y, { font: FONT_BOLD, color: sel ? UI[5] : UI[3], align: 'center' }); });
    font.draw(ui, `${(/** @type {any} */ (ROOMS))[G.room].name}   deaths ${G.deaths}   time ${fmtTime(G.time)}`, W / 2, H - 30, { font: FONT_TINY, color: UI[4], align: 'center' });
  }
  /** @param {any} ui */
  function drawEnding(ui) {
    const a = Math.min(1, modeT / 2);
    ui.rect(0, 0, W, H, UI[0], 0.5 * a);
    if (modeT < 1) return;
    const END = STAGES[STAGES.length - 1].ending || { title: 'THE GROVE BREATHES AGAIN', lines: [] };
    font.draw(ui, END.title, W / 2, 52, { font: font.scaleFont(FONT_BOLD, 2), color: GOLD[4], align: 'center', shadow: UI[0] });
    END.lines.forEach((l, i) => font.draw(ui, l, W / 2, 80 + i * 12, { font: FONT_UI, color: UI[5], align: 'center', shadow: UI[0] }));
    const y0 = 86 + END.lines.length * 12;
    STAGES.forEach((st, i) => {
      const n = (/** @type {string[]} */ a) => a.filter((k) => stageIdOfKey(k) === st.id).length;
      font.draw(ui, `${st.name}:  seeds ${seedsIn(st.id)}/${st.seeds}   spirit orbs ${n(G.orbs)}/${TOTALS[st.id].orbs}   life cells ${n(G.lifecells)}/${TOTALS[st.id].life}`, W / 2, y0 + i * 11, { font: FONT_UI, color: CRYSTAL[4], align: 'center', shadow: UI[0] });
    });
    font.draw(ui, `Time ${fmtTime(G.time)}    Deaths ${G.deaths}`, W / 2, y0 + 2 + STAGES.length * 11, { font: FONT_UI, color: CRYSTAL[4], align: 'center', shadow: UI[0] });
    if (modeT > 3) font.draw(ui, 'THANK YOU FOR PLAYING  -  press ENTER', W / 2, Math.max(190, y0 + 22 + STAGES.length * 11), { font: FONT_BOLD, color: Math.floor(modeT * 2) % 2 ? UI[5] : UI[3], align: 'center', shadow: UI[0] });
  }

  /** a debug start in stage `sid`: every earlier stage is done (powers, seeds gathered and offered, altar, boss, banner seen) @param {number} sid */
  function debugStagesDone(sid) {
    for (const st of STAGES) if (st.id < sid) {
      for (const k of st.abilities) G.abilities[k] = true;
      takeStageSeeds(st);
      if (!G.bosses.includes(st.boss)) G.bosses.push(st.boss);
      if (!G.stagesSeen.includes(st.id)) G.stagesSeen.push(st.id);
    }
  }
  /** every seed of a stage gathered (its K marks' keys in G.seeds) and offered: its altar awake @param {any} st */
  function takeStageSeeds(st) {
    for (const id of st.rooms) (/** @type {any} */ (ROOMS))[id].rows.forEach((/** @type {string} */ row, /** @type {number} */ ty) => {
      for (let tx = 0; tx < row.length; tx++) if (row[tx] === 'K') { const k = `${id}:K:${tx}:${ty}`; if (!G.seeds.includes(k)) G.seeds.push(k); }
    });
    G.offered[st.id] = st.seeds; G.altars[st.id] = true;
  }

  // ---- the scene object ----
  return {
    camera: cam,
    enter() {
      const dbgRoomQ = app.param('room', ''), dbgAb = app.param('abil', '');
      if (dbgRoomQ) {   // ?room=<id>&abil=all : straight into play in that room (testing); an unknown id starts at START_ROOM
        // The rule (shared with ?stage=N, debugStagesDone): every stage before the room's is done, with its powers, its
        // seeds offered and its boss dead. ?abil grants every power; ?have=a,b adds just these (of any stage).
        const dbgRoom = knownRoom(String(dbgRoomQ));
        G = freshState(); if (dbgAb) { for (const k of ALL_ABILITIES) G.abilities[k] = true; }
        const have = String(app.param('have', '')); if (have) for (const k of have.split(/[,+ ]/)) if (k in G.abilities) G.abilities[k] = true;
        const sid = stageOf(dbgRoom).id;
        debugStagesDone(sid);
        if (app.param('seeds', 0)) takeStageSeeds(STAGES[sid - 1]);   // ?seeds=1: this stage's seeds gathered and offered too
        const bz = String(app.param('bosses', '')); if (bz) for (const k of bz.split(/[,+ ]/)) if (k && !G.bosses.includes(k)) G.bosses.push(k);
        hero.hp = G.maxHp; enterRoom(dbgRoom, null);
        const at = app.param('at', ''); if (at) { const [ax, ay] = String(at).split(',').map(Number); CTL.place(ax, ay); cam.snap(CTL.body); }
        setMode('play'); fade = 0;
        const sc = app.param('script', ''); if (sc) app.input.script.timeline(JSON.parse(String(sc)));
        return;
      }
      const dbgStage = debugStage((n, fb) => app.param(n, fb));
      if (dbgStage > 1) {   // ?stage2=1 / ?stage3=1 / ?stage=N: a fresh game at that stage's start (every earlier stage done)
        G = freshState();
        debugStagesDone(dbgStage);
        hero.dead = 0; hero.inv = 0; hero.hp = G.maxHp; hero.energy = 0;
        const S = STAGES[dbgStage - 1], start = S && S.start in ROOMS ? S.start : START_ROOM;
        enterRoom(start, null); setMode('play'); fade = 0; saveGame();
        const sc = app.param('script', ''); if (sc) app.input.script.timeline(JSON.parse(String(sc)));
        return;
      }
      if (app.param('demo', false)) {   // ?demo=1: the autopilot — a scripted run from the start cave into the Thornway (recordings)
        G = freshState(); hero.hp = G.maxHp; enterRoom(START_ROOM, null); setMode('play'); fade = 0;
        banner = { title: 'GLIMMERWOOD', how: STAGES[0].goal, t: 3.5 };
        app.input.script.timeline([{ at: 0, hold: 'right' }, { at: 120, tap: 'jump', ticks: 14 }, { at: 200, tap: 'jump', ticks: 14 }, { at: 245, tap: 'jump', ticks: 14 },
          { at: 644, tap: 'jump', ticks: 14 }, { at: 700, tap: 'jump', ticks: 14 }, { at: 806, tap: 'attack' }, { at: 822, tap: 'attack' }, { at: 866, tap: 'jump', ticks: 14 }, { at: 1000, release: 'right' }]);
        return;
      }
      titleBackdrop(); setMode('title'); SFX.music('title');
    },
    update(/** @type {number} */ dt) {
      modeT += dt; if (flash > 0) flash = Math.max(0, flash - dt);
      if (mode === 'play' && TOUCH.hint > 0) TOUCH.hint = Math.max(0, TOUCH.hint - dt);   // the touch-zone guide (drawTouchHint)
      // fades
      if (fadeDir > 0) { fade = Math.min(1, fade + dt * 5); if (fade >= 1) { fadeDir = -1; const cb = fadeCb; fadeCb = null; if (cb) cb(); } }
      else if (fadeDir < 0) fade = Math.max(0, fade - dt * 4);
      const input = app.input;
      if (input.pressed('jump') || input.pressed('confirm') || input.pressed('attack') || input.pressed('left') || input.pressed('right')) SFX.unlock();
      if (mode === 'title') {
        tick++; G.time += 0;
        const n = hasSave() ? 2 : 1;
        if (confirmNew) {
          // "start a new game?": up/down (or left/right) moves between No and Yes, confirm picks; cancel / pause /
          // map = No. No is the default, so a double press never wipes a save.
          if (input.pressed('down') || input.pressed('up') || input.pressed('left') || input.pressed('right')) { confirmSel = 1 - confirmSel; SFX.play('menu'); }
          if (input.pressed('cancel') || input.pressed('pause') || input.pressed('map')) { confirmNew = false; SFX.play('menu'); }
          else if (input.pressed('confirm')) {
            SFX.play('select'); confirmNew = false;
            if (confirmSel === 1) startFade(newGame);
          }
        } else {
          if (input.pressed('down')) { titleSel = (titleSel + 1) % n; SFX.play('menu'); }
          if (input.pressed('up')) { titleSel = (titleSel + n - 1) % n; SFX.play('menu'); }
          if (input.pressed('confirm')) {
            SFX.unlock(); SFX.play('select');
            const pick = n === 2 && titleSel === 0 ? 'continue' : 'new';
            if (pick === 'new' && n === 2) { confirmNew = true; confirmSel = 0; }   // a save exists: ask first
            else startFade(() => { if (pick === 'continue') continueGame(); else newGame(); });
          }
        }
        panT.x += dt * 14; if (panT.x > R.grid.pxW - 260) panT.x = 200;
        cam.update(dt, panT);
        return;
      }
      if (mode === 'pause') {
        if (input.pressed('down')) { pauseSel = (pauseSel + 1) % 3; SFX.play('menu'); }
        if (input.pressed('up')) { pauseSel = (pauseSel + 2) % 3; SFX.play('menu'); }
        if (input.pressed('pause') || input.pressed('cancel') && pauseSel !== 2 && !input.pressed('attack')) { setMode('play'); return; }
        if (input.pressed('confirm')) {
          SFX.play('select');
          if (pauseSel === 0) { setMode('play'); input.consume('jump'); }
          else if (pauseSel === 1) SFX.setMuted(!SFX.muted);
          else { saveGame(); startFade(() => { titleBackdrop(); setMode('title'); SFX.music('title'); }); }
        }
        return;
      }
      if (mode === 'map') { tick++; if (input.pressed('map') || input.pressed('pause') || input.pressed('cancel')) setMode('play'); return; }
      if (mode === 'ending') {
        tick++; G.time += 0;
        for (const p of PARTS) { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
        PARTS = PARTS.filter((p) => p.life > 0);
        if (tick % 2 === 0) burst(cam.x + rnd() * W, cam.y + H + 4, 1, rnd() < 0.4 ? EMBER[3] : rnd() < 0.5 ? LIFE[3] : CRYSTAL[3], 25, -40, 4);
        if (modeT > 3 && input.pressed('confirm')) { startFade(() => { titleBackdrop(); setMode('title'); SFX.music('title'); }); }
        return;
      }
      if (mode === 'play' && fadeDir <= 0) play(dt);   // nothing plays on while the screen fades out (a respawn, an exit)
    },
    render(/** @type {any} */ r) {
      // count the lights this frame adds in or near the view (drawAmbient fits the baked crystals into what is left)
      countLights(r);
      lightsAdded = 0;
      if (mode === 'ending') for (let i = 0; i < 5; i++) { const t = (modeT * 0.12 + i / 5) % 1, lx = cam.x + 50 + i * 95, ly = cam.y + H - 60 - t * (H - 70); if (MAP.rectSolid(Math.floor(lx) - 3, Math.floor(ly) - 3, 6, 6)) continue; r.addLight({ x: lx, y: ly, color: i % 2 ? [1, 0.75, 0.4] : [0.5, 1, 0.6], intensity: 0.8 * Math.sin(t * Math.PI), radius: 90, kind: 'plain', soft: true, gi: 0.5 }); }
      for (const p of PROPS) drawProp(r, p);
      drawRuntimeTiles(r);
      for (const it of ITEMS) drawItem(r, it);
      for (const e of ENEMIES) e.plug.draw(r, e, CTX);
      if (BOSS) BOSS.plug.draw(r, BOSS, CTX);
      if (mode !== 'title') drawHero(r);
      drawTrail(r);
      if (mode !== 'title') lifeCall('draw', r, LCTX);
      drawParticles(r);
      drawAmbient(r);
      drawSkyWisps(r);
      drawCorona(r);
      drawFireflies(r);
      drawWater(r);
      if (flash > 0) { r.fx.style({ blend: 'add', z: 0, lit: false }); r.fx.rect(cam.x, cam.y, W, H, 0xffffff, Math.min(0.35, flash * 1.6)); }
    },
    drawUi(/** @type {any} */ ui) {
      if (mode === 'play' || mode === 'pause') drawHud(ui);
      if (mode === 'play') drawTouchHint(ui);
      if (mode === 'title') drawTitle(ui);
      if (mode === 'pause') drawPause(ui);
      if (mode === 'map') drawMap(ui);
      if (mode === 'ending') drawEnding(ui);
      if (fade > 0) ui.rect(0, 0, W, H, 0x000000, fade);
    },
    /**
     * A touch in a menu at view px (vx, vy): the row under it (drawn 13 px tall from y-3; each row owns its 16 px pitch,
     * plus 10 px either side) becomes the selection. 'hit' = a row was picked (the caller confirms it), 'miss' = no
     * row there, null = this mode has no menu rows.
     * @param {number} vx @param {number} vy @returns {'hit' | 'miss' | null}
     */
    menuTap(vx, vy) {
      const rows = menuRows();
      if (!rows) return null;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (Math.abs(vx - W / 2) <= r.w / 2 + 10 && vy >= r.y - 4 && vy < r.y + 12) {
          if (mode === 'pause') pauseSel = i; else if (confirmNew) confirmSel = i; else titleSel = i;
          return 'hit';
        }
      }
      return 'miss';
    },
    /** is the title's "start a new game?" question open (touch: a miss there does nothing) */
    get asking() { return confirmNew; },
    inspect() {
      const b = CTL?.body;
      return { mode, room: G.room, x: b ? Math.round(b.x) : 0, y: b ? Math.round(b.y) : 0, vx: CTL ? Math.round(CTL.vx) : 0, state: CTL?.anim.state, hp: hero.hp, energy: hero.energy,
        grounded: !!CTL?.grounded, wall: !!CTL?.wallSliding, abil: Object.entries(G.abilities).filter((e) => e[1]).map((e) => e[0]).join('+'), stage: stageOf(G.room).id, seeds: G.seeds.length, stageSeeds: seedsIn(stageOf(G.room).id), orbs: G.orbs.length, life: G.lifecells.length, maxHp: G.maxHp, altars: STAGES.filter((s0) => G.altars[s0.id]).map((s0) => s0.id).join('+'), keys: G.keys, doors: G.doors.length, lifts: LIFTS.length, drafts: DRAFTS.length, bosses: G.bosses.join('+'), bossHp: BOSS ? BOSS.hp : -1, swimming: !!CTL?.swimming, gliding: !!CTL?.gliding, slamming: !!CTL?.slamming, vy: CTL ? Math.round(CTL.vy) : 0, banner: banner.t > 0 ? banner.title : '', toast: toast.t > 0 ? toast.text : '', deaths: G.deaths, enemies: ENEMIES.length, bakeMs: R ? Math.round(R.bakeMs) : 0, camX: Math.round(cam.x),
        tethered: !!CTL?.tethered, anchorNear, anchors: ANCHORS.length, veils: VEILS.length, veilOpen, charge: Math.round(hero.charge * 100) / 100, bolts: BOLTS.length,
        braziers: BRAZIERS.length, lit: BRAZIERS.filter((z) => z.lit).length, gates: GATES.length, gatesOpen: GATES.filter((g) => g.open).length, crushers: CRUSHERS.length,
        crusherY: CRUSHERS.length ? Math.round(CRUSHERS[0].y) : -1, lavas: LAVAS.length, escape: ESC ? Math.round(ESC.y) : -1, escaped: G.escaped.join('+'), dark: !!R?.def.dark,
        lifeStats: (() => { try { return lifeLayer && lifeLayer.stats ? JSON.stringify(lifeLayer.stats()) : ''; } catch { return 'err'; } })() };
    },
    boxes() { const b = CTL?.body; return b ? [{ name: 'hero', role: 'hero', x: b.x - 7, y: b.y - 8, w: 22, h: 24 }] : []; },
    // debug hooks for testing: __px.state() reads inspect(); window.GW gives direct control
    _debug: { get G() { return G; }, get enemies() { return ENEMIES; }, get doors() { return DOORS; }, get lifts() { return LIFTS; }, enterRoom, newGame, setMode, get ctl() { return CTL; }, get hero() { return hero; }, get boss() { return BOSS; } },
  };
}

/**
 * the debug stage start asked for: ?stage=N, or ?stage2=1 / ?stage3=1 … (0 = none)
 * @param {(name: string, fallback: any) => any} param  reads with a typed fallback (a boolean fallback would turn "3" into true)
 */
function debugStage(param) {
  const n = +param('stage', 0) || 0;
  if (n > 1 && n <= STAGES.length) return n;
  for (let i = STAGES.length; i >= 2; i--) if (param(`stage${i}`, false)) return i;
  return 0;
}
const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
let SCENE = /** @type {any} */ (null);

// ---- loading screen (#loading in index.html / dev.html) ---------------------------------------------------------
// The page shows it from the first paint (also while game.js downloads). Startup reports into it: the first room's
// bake in steps (most of the wait), then the renderer and the first lit frame; it fades out once that frame is up.
// No #loading element (tools, headless runs: node-run's DOM shim answers every id with a stub): every call is a
// no-op and startup runs exactly as before.
const LOADER = (() => {
  const g = /** @type {any} */ (globalThis);
  const el = !g.__PX_NODE_RUN__ && typeof document !== 'undefined' && document.getElementById ? document.getElementById('loading') : null;
  const root = el && typeof el.querySelector === 'function' && el.classList ? el : null;
  const bar = root && /** @type {HTMLElement | null} */ (root.querySelector('.loading_fill'));
  const label = root && root.querySelector('.loading_label');
  const pct = root && root.querySelector('.loading_pct');
  let shown = 0, what = 'Loading', failed = false;
  return {
    on: !!root,
    /** @param {number} f 0..1 (never goes back) @param {string} [text] the step's name (kept until the next one) */
    set(f, text) {
      if (!root || failed) return;
      shown = Math.max(shown, Math.min(1, f));
      if (text) what = text;
      const n = Math.round(shown * 100);
      if (bar) bar.style.width = `${n}%`;
      if (pct) pct.textContent = `${n}%`;
      if (label) label.textContent = what;
      root.setAttribute('aria-valuenow', String(n));
      root.setAttribute('aria-valuetext', `${what} ${n}%`);
    },
    /** a painted frame: rAF then a macrotask (the paint happens between); a frozen rAF falls back to a timer */
    pause() {
      if (typeof document !== 'undefined' && document.hidden) return Promise.resolve();   // nothing to paint: no wait
      return new Promise((res) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(res, 0));
        setTimeout(res, 120);
      });
    },
    done() {
      if (!root || failed) return;
      this.set(1, 'Ready');
      root.classList.add('loading-done');
      const drop = () => { if (root.parentNode) root.parentNode.removeChild(root); };
      // only the screen's own opacity fade removes it (a transitionend from a child would bubble up here too)
      root.addEventListener('transitionend', (e) => { if (e.target === root && e.propertyName === 'opacity') drop(); });
      setTimeout(drop, 1000);   // no transition (reduced motion, hidden tab): remove anyway
    },
    fail() {
      if (!root || failed || !root.parentNode) return;   // gone already: a later error is the game's, not the loader's
      failed = true;
      what = 'Glimmerwood could not start';
      root.classList.add('loading-failed');
      if (label) label.textContent = what;
      root.setAttribute('aria-valuetext', what);
    },
  };
})();
if (LOADER.on) {
  addEventListener('error', () => LOADER.fail());
  addEventListener('unhandledrejection', () => LOADER.fail());
}

/**
 * The room the initial scene enters first: mirrors gameScene's enter() (?room=, ?stage=N, ?demo=1, else the title backdrop),
 * read with the same parser as app.param (a miss only costs a bake without the bar; an unknown ?room is START_ROOM in both, knownRoom).
 */
function firstRoomId() {
  const search = typeof location !== 'undefined' ? String(location.search) : '';
  const r = String(readParam(search, 'room', ''));
  if (r) return knownRoom(r);
  const ds = debugStage((n, fb) => readParam(search, n, fb));
  if (ds > 1) return STAGES[ds - 1] && Object.prototype.hasOwnProperty.call(ROOMS, STAGES[ds - 1].start) ? STAGES[ds - 1].start : START_ROOM;
  return readParam(search, 'demo', false) ? START_ROOM : 'glade';
}

// startup runs in an async function (no top-level await) so the bundle can be a classic script that opens from file://
(async () => {
  if (LOADER.on) {
    // bake the first room in steps before the app exists (it needs no GPU): the bar moves while the forest grows,
    // and createApp's scene enter then takes the room straight from the cache
    LOADER.set(0.08, 'Growing the forest');
    await LOADER.pause();
    await buildRoomAsync(firstRoomId(), (done, total) => LOADER.set(0.08 + 0.74 * (done / total)), () => LOADER.pause());
    LOADER.set(0.84, 'Lighting the lanterns');
    await LOADER.pause();
  }
  const app = await createApp({ canvas, width: W, height: H, seed: 7,
    scenes: { game: (/** @type {any} */ a) => (SCENE = gameScene(a)) }, initial: 'game',
    input: { preset: 'platformer', extraActions: ['map'], extraKeys: { KeyM: ['map'], Tab: ['map'], ArrowUp: ['up', 'jump'], KeyW: ['up', 'jump'] }, padButtons: { ...DEFAULT_PAD_BUTTONS, 8: ['map'], 4: ['interact'] } },
    rendererOptions: { depth: STACK0.depth } });
  /** @type {any} */ (globalThis).GW = { app, get scene() { return SCENE; } };
  // a shared file runs on any machine: the light quality steps down on a weak GPU (?q=high pins it)
  if (app.renderer && app.renderer.setAutoQuality && !app.param('q', '')) app.renderer.setAutoQuality(true);

  // ---- fit the screen: the largest scale that keeps the 16:9 frame, centred (like a FIT + centre scale mode) ---------
  // The renderer alone shows the frame at the largest WHOLE scale that fits (crisp, even pixels), which grows in steps
  // while a window is resized and leaves wide bars. Instead the exact fitting scale is used (the renderer's
  // sharp-bilinear path: px stay sharp, only their edges blend): the frame always fills the width or the height and
  // follows a resize smoothly. ?crisp=1 keeps the whole-number scale (exact only in portrait, where whole steps waste
  // most); ?scale=<n> pins the scale and turns this off.
  // Measured on the drawing buffer itself (the renderer may cap its resolution below css × dpr, and applies a new size
  // at the start of a frame), so it is re-checked once per frame: two integer compares.
  if (app.renderer && app.renderer.setScale && !app.param('scale', 0) && typeof requestAnimationFrame === 'function') {
    const crisp = !!app.param('crisp', false);
    let bw = 0, bh = 0;
    const fit = () => {
      if (canvas.width !== bw || canvas.height !== bh) {
        bw = canvas.width; bh = canvas.height;
        const exact = Math.min(bw / W, bh / H), whole = Math.floor(exact);
        const useExact = !crisp || (bh > bw && whole >= 1 && whole / exact < 0.9);
        if (bw > 0 && bh > 0) app.renderer.setScale(useExact ? exact : 0);
      }
      requestAnimationFrame(fit);
    };
    fit();
  }

  // ---- mobile: no pinch / double-tap zoom (iOS ignores user-scalable=no) and no page scroll under the game ----------
  if (typeof document !== 'undefined' && document.addEventListener) {
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => { const t = Date.now(); if (t - lastTouch < 350) e.preventDefault(); lastTouch = t; }, { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  }

  // ---- touch controls (phones / tablets): invisible screen zones (FlashbackJS-style) --------------------------
  // In play the screen is split into zones; several fingers work at once:
  //   top band (32 %)          JUMP        (held while the finger stays: a longer press jumps higher)
  //   middle band, left/right  MOVE        (sliding a finger between the zones turns; recomputed on every move)
  //   middle band, centre      STRIKE
  //   bottom-left / -right     DASH
  //   bottom-centre            DOWN + HEAL (hold on the ground to heal; with a jump finger: drop through a branch)
  // Edge actions (jump, strike, dash) come only from the zone a finger STARTS in, so a drifting thumb never jumps.
  // In menus a tap is up (top third), down (bottom third) or confirm (middle). MAP and pause are two small buttons.
  /** @param {number} fx @param {number} fy @returns {{ edge: string[], hold: string[] }} */
  function touchZone(fx, fy) {
    if (fy < 0.32) return { edge: ['jump'], hold: [] };
    if (fy > 0.80) return fx < 0.30 || fx > 0.70 ? { edge: ['dash'], hold: [] } : { edge: [], hold: ['down', 'interact'] };
    if (fx < 0.38) return { edge: [], hold: ['left'] };
    if (fx > 0.62) return { edge: [], hold: ['right'] };
    return { edge: ['attack'], hold: [] };
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0 || app.param('touch', false)) && document.body && document.createElement) {
    const css = document.createElement('style');
    css.textContent = `.gw-top{position:fixed;top:calc(8px + env(safe-area-inset-top, 0px));right:calc(8px + env(safe-area-inset-right, 0px));z-index:5;display:flex;gap:8px;touch-action:none}
    .gw-top button{width:44px;height:32px;border-radius:8px;border:1px solid rgba(200,220,255,.35);background:rgba(40,30,70,.3);color:#e8f2ff;font:bold 12px monospace;touch-action:none}`;
    document.head.appendChild(css);
    const top = document.createElement('div'); top.className = 'gw-top';
    for (const [label, act] of [['MAP', 'map'], ['II', 'pause']]) {
      const bt = document.createElement('button'); bt.textContent = label;
      bt.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); SFX.unlock(); app.input.script.tap(act, 2); }, { passive: false });
      top.appendChild(bt);
    }
    document.body.appendChild(top);

    const S = app.input.script;
    /** fingers: id -> { edge: actions this finger pressed at its start, hold: its current zone's held actions } */
    const fingers = new Map();
    let held = new Set();
    const modeNow = () => (SCENE && SCENE.inspect ? SCENE.inspect().mode : 'title');
    // zones live in the game frame (mapped into the FIT space); a finger on the letterbox counts as the nearest zone
    const clamp01 = (/** @type {number} */ v) => (v < 0 ? 0 : v > 0.999 ? 0.999 : v);
    const zoneOf = (/** @type {Touch} */ t) => {
      const v = app.renderer && app.renderer.clientToView ? app.renderer.clientToView(t.clientX, t.clientY) : null;
      if (v && Number.isFinite(v.x)) return { fx: clamp01(v.x / W), fy: clamp01(v.y / H) };
      const r = canvas.getBoundingClientRect(); return { fx: clamp01((t.clientX - r.left) / r.width), fy: clamp01((t.clientY - r.top) / r.height) };
    };
    const sync = () => {
      const want = new Set();
      for (const f of fingers.values()) for (const a of [...f.edge, ...f.hold]) want.add(a);
      for (const a of want) if (!held.has(a)) S.hold(a);
      for (const a of held) if (!want.has(a)) { S.release(a); S.tap(a, 1); }   // a press shorter than a tick still lands
      held = want;
    };
    const start = (/** @type {TouchEvent} */ e) => {
      e.preventDefault(); SFX.unlock(); TOUCH.used = true;
      const mode = modeNow();
      for (const t of Array.from(e.changedTouches)) {
        const { fx, fy } = zoneOf(t);
        if (mode !== 'play') {
          // menus: a tap on a menu row picks that row and confirms it (pause: Resume / Sound / Save & Quit; title:
          // Continue / New Game; the new-game question: No / Yes). The map closes and the ending goes on with any tap.
          // Beside the rows: nothing in the pause menu and the question (a stray tap must not resume or answer); on
          // the title the old zones still work (top third up, bottom third down, middle = start).
          if (mode === 'map') { S.tap('map', 2); continue; }
          if (mode === 'ending') { S.tap('confirm', 2); continue; }
          const hit = SCENE && SCENE.menuTap ? SCENE.menuTap(fx * W, fy * H) : null;
          if (hit === 'hit') { S.tap('confirm', 2); continue; }
          if (hit === 'miss' && (mode === 'pause' || (SCENE && SCENE.asking))) continue;
          S.tap(fy < 0.33 ? 'up' : fy > 0.67 ? 'down' : 'confirm', 2); continue;
        }
        if (TOUCH.hint <= 0 && !TOUCH.shown) { TOUCH.hint = 4; TOUCH.shown = true; }
        const z = touchZone(fx, fy);
        fingers.set(t.identifier, { edge: z.edge, hold: z.hold });
      }
      sync();
    };
    const move = (/** @type {TouchEvent} */ e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        const f = fingers.get(t.identifier); if (!f) continue;
        const { fx, fy } = zoneOf(t);
        f.hold = touchZone(fx, fy).hold;        // movement follows the finger; edge actions stay with their start zone
      }
      sync();
    };
    const end = (/** @type {TouchEvent} */ e) => { e.preventDefault(); for (const t of Array.from(e.changedTouches)) fingers.delete(t.identifier); sync(); };
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end, { passive: false });
    canvas.addEventListener('touchcancel', end, { passive: false });
  }
  app.start();
  canvas.focus();
  addEventListener('keydown', () => SFX.unlock(), { once: false });
  addEventListener('pointerdown', () => { SFX.unlock(); canvas.focus(); });
  // the loading screen goes once the first frame is on screen (createApp drew and settled it)
  if (LOADER.on) { LOADER.set(0.97); await LOADER.pause(); LOADER.done(); }
})();
