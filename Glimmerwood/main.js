// @ts-check
// GLIMMERWOOD — a small Metroidvania on the pixelcore engine. One hero (Lumen, a lantern-moth spirit), nine rooms,
// three powers (Leap, Cling, Dash), three Ember Seeds for the Elder Tree, a boss in the Heart of the Grove.
// Every px is procedural; light is computed by the engine (deferred 2D light, bloom, haze), the palette snaps it.
import {
  createApp, readParam, STEP, setFrame, bakeScene, bakeSceneSteps, parseGrid, createTilemap, createMoverWorld, createCamera, TILE, Z, font, makeIcon, drawIcon, DEFAULT_PAD_BUTTONS,
} from './engine/pixelcore.js';
import { createHeroCtl } from './game/ctl.js';
import { ROOMS, START_ROOM } from './game/world.js';
import {
  BIOMES, buildGamePalette, biomeStack, biomeEnv, roomStages,
  ROCK, SNOW, MOSS, BARK, THORN, CRYSTAL, SPIRIT, BLIGHT, EMBER, LIFE, GOLD, STONE, WATER, UI,
} from './game/art.js';
import { createSound } from './game/sound.js';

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
  'w': [TILE.WATER, 0], '~': [TILE.WATER_SURFACE, 0], 'B': [TILE.BREAKABLE, 2], 'C': [TILE.CRUMBLE, 1],
};
const ABILITY_OF = { leapshrine: 'leap', shaft: 'cling', dashshrine: 'dash' };
const ICONS = {
  leap: makeIcon('...a.../..aaa../.a.a.a./...a.../..aaa../.a.a.a./...a...', { a: 0x8ad8ff }),
  cling: makeIcon('b......./b..a.../b.aaa../baaaaa./b.aaa../b..a.../b.......', { a: 0x9ee0b8, b: 0x52b090 }),
  dash: makeIcon('......./a..a.../.a..a../..a..a./.a..a../a..a.../.......', { a: 0xe2defa }),
};
const ABILITY_INFO = {
  leap: { name: 'SPIRIT LEAP', how: 'Press JUMP again in the air to leap once more.' },
  cling: { name: 'BARK CLING', how: 'Hold toward a wall to slide; JUMP to kick off it.' },
  dash: { name: 'WIND DASH', how: 'Press C / SHIFT to dash. Dash through bramble walls.' },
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
  return { room: START_ROOM, spawn: null, abilities: { leap: false, cling: false, dash: false }, seeds: /** @type {string[]} */ ([]),
    offered: 0, treeOpen: false, bossDead: false, lifecells: /** @type {string[]} */ ([]), orbs: /** @type {string[]} */ ([]),
    broken: /** @type {string[]} */ ([]), hintHeal: false, hints: /** @type {string[]} */ ([]), visited: /** @type {string[]} */ ([]), maxHp: 4, deaths: 0, time: 0, done: false };
}
/** @type {ReturnType<typeof freshState>} */
let G = freshState();
const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } };
function saveGame() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch { /* private mode */ } }
function loadGame() { try { const s = localStorage.getItem(SAVE_KEY); if (s) { G = { ...freshState(), ...JSON.parse(s) }; return true; } } catch { /* */ } return false; }

// totals for the map / ending
let ORB_TOTAL = 0;
for (const r of Object.values(ROOMS)) for (const row of /** @type {any} */ (r).rows) for (const ch of row) if (ch === 'o') ORB_TOTAL++;

// ---- room build and cache -----------------------------------------------------------------------------------
const STACK0 = biomeStack(BIOMES.glade);
/** @type {Map<string, any>} */
const CACHE = new Map();
/** everything a room's bake needs (grid, biome, stages): shared by buildRoom and buildRoomAsync @param {string} id */
function roomPlan(id) {
  const def = /** @type {any} */ (ROOMS)[id];
  const exits = def.exits.map((/** @type {any} */ e, /** @type {number} */ i) => ({ ...e, id: i }));
  const grid = parseGrid(def.rows, /** @type {any} */ (LEGEND), { exits, seed: hashStr(id) });
  const b = BIOMES[def.biome] || BIOMES.glade;
  const stack = biomeStack(b);
  const env = biomeEnv(b, stack);
  const out = { crystals: /** @type {any[]} */ ([]) };
  const stages = roomStages({ grid, seed: hashStr(id) }, b, out);
  return { id, def, grid, b, env, out, stages, bake: { grid, layers: stack.layers, stages, view: [W, H], seed: hashStr(id) } };
}
/** @param {ReturnType<typeof roomPlan>} p @param {any} baked @param {number} ms */
function cacheRoom(p, baked, ms) {
  const room = { id: p.id, def: p.def, grid: p.grid, biome: p.b, biomeId: p.def.biome, env: p.env, baked, lights: p.out.crystals, bakeMs: ms };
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
  const hero = { hp: 4, energy: 0, inv: 0, attackT: 0, attackCd: 0, attackDir: 'side', healT: 0, safe: { x: 0, y: 0 }, lastSafeT: 0,
    runPh: 0, landSquash: 0, dead: 0, drift: 0, driftDir: 1, trail: /** @type {Array<{x:number,y:number,a:number}>} */ ([]), blink: 0, ear: 0 };
  /** @type {any[]} */ let ENEMIES = [], SHOTS = [], ITEMS = [], PROPS = [], GHOSTS = [];
  /** @type {any} */ let BOSS = null;
  let toast = { text: '', sub: '', t: 0 }, banner = { title: '', how: '', t: 0 };
  let tick = 0, flash = 0, wind = 0;

  // ---- entering a room ----
  /** @param {string} id @param {{ x: number, y: number, vx?: number, vy?: number, facing?: number } | null} at */
  function enterRoom(id, at) {
    R = buildRoom(id); pending = null;
    G.room = id;
    if (!G.visited.includes(id)) G.visited.push(id);
    const exitOpen = (/** @type {any} */ ex) => ex.locked !== 'seeds' || G.treeOpen;
    // a sealed root door is FLOOR at the floor's level (not a lid at the bottom of the pit): the collision grid
    // fills the exit's columns from the floor row down while the Elder Tree sleeps; the baked art keeps the pit
    let cgrid = R.grid; R.seal = null;
    const lock = R.def.exits.find((/** @type {any} */ e) => e.locked === 'seeds' && e.side === 'down');
    if (lock && !G.treeOpen) {
      const rows = R.def.rows.map((/** @type {string} */ r) => r.split(''));
      const hh = rows.length, solid = (/** @type {string} */ ch) => ch === '#' || ch === '/' || ch === '\\';
      let fy = hh - 1; while (fy > 0 && solid(rows[fy - 1][lock.from - 1])) fy--;
      for (let ty = fy; ty < hh; ty++) for (let tx = lock.from; tx <= lock.to; tx++) rows[ty][tx] = '#';
      cgrid = parseGrid(rows.map((/** @type {string[]} */ r) => r.join('')), /** @type {any} */ (LEGEND), { exits: R.grid.exits, seed: R.grid.seed });
      R.seal = { x0: lock.from * 8, x1: (lock.to + 1) * 8, y: fy * 8, y1: hh * 8 };
    }
    MAP = createTilemap(cgrid, { exitOpen, breakHits: 1, crumbleDelay: 0.45, crumbleRespawn: 2.5 });
    for (const k of G.broken) { const [rid, tx, ty] = k.split(':'); if (rid === id) MAP.breakTile(+tx, +ty); }
    MAP.onChange = (/** @type {number} */ tx, /** @type {number} */ ty, /** @type {number} */ k, /** @type {number} */ pk, /** @type {string} */ why) => {
      if (why === 'crumble') { SFX.play('crumble', { gain: 0.6 }); burst(tx * 8 + 4, ty * 8 + 4, 6, ROCK[4], 40, 300, 0.6); }
      else if (why === 'shake' && rnd() < 0.5) burst(tx * 8 + 4, ty * 8 + 7, 1, ROCK[4], 10, 200, 0.4);
    };
    WORLD = createMoverWorld(MAP);
    const marks = R.grid.marks;
    let sx = 40, sy = 100;
    if (at) { sx = at.x; sy = at.y; }
    else { const p = (marks.get('P') || marks.get('S') || [{ x: 40, y: 200 }])[0]; sx = p.x - 4; sy = p.y - 16; }
    const feel = { SWIM: 1, END_MARGIN: 0,
      AIR_JUMPS: G.abilities.leap ? 1 : 0, DASH: G.abilities.dash ? 1 : 0,
      WALL_SLIDE_MAX: G.abilities.cling ? 55 : 0, WALL_JUMP_X: G.abilities.cling ? 150 : 0, WALL_JUMP_Y: 290, WALL_REACH: 2 };
    const prev = CTL;
    CTL = createHeroCtl(WORLD, sx, sy, { feel, onEvent: heroEvent });
    if (at && prev) { CTL.vx = at.vx ?? 0; CTL.vy = at.vy ?? 0; CTL.facing = at.facing ?? 1; CTL.refresh(); }
    hero.safe = { x: CTL.body.x, y: CTL.body.y };
    // entities from the marks
    ENEMIES = []; SHOTS = []; ITEMS = []; PROPS = []; BOSS = null; PARTS = []; GHOSTS = [];
    let oi = 0;
    for (const [ch, list] of marks) for (const m of list) {
      const key = `${id}:${ch}:${m.tx}:${m.ty}`;
      if (ch === 'o') { oi++; if (!G.orbs.includes(key)) ITEMS.push({ kind: 'orb', x: m.x, y: m.y - 4, key, ph: rnd() * 6 }); }
      else if (ch === 'L') { if (!G.lifecells.includes(key)) ITEMS.push({ kind: 'life', x: m.x, y: m.y - 8, key, ph: 0 }); }
      else if (ch === 'K') { if (!G.seeds.includes(key)) ITEMS.push({ kind: 'seed', x: m.x, y: m.y - 9, key, ph: 0 }); }
      else if (ch === 'A') { PROPS.push({ kind: 'shrine', x: m.x, y: m.y, ability: /** @type {any} */ (ABILITY_OF)[id] || 'leap' }); }
      else if (ch === 'S') { PROPS.push({ kind: 'well', x: m.x, y: m.y, key }); }
      else if (ch === 'T') { PROPS.push({ kind: 'tree', x: m.x, y: m.y }); }
      else if (ch === 'c') ENEMIES.push(makeEnemy('crawler', m.x, m.y));
      else if (ch === 'f') ENEMIES.push(makeEnemy('flyer', m.x, m.y - 8));
      else if (ch === 't') ENEMIES.push(makeEnemy('spitter', m.x, m.y));
      else if (ch === 'M' && !G.bossDead) BOSS = makeBoss(m.x, m.y);
      else if (ch === 'M' && G.bossDead && !G.done) { BOSS = makeBoss(m.x, m.y); BOSS.dead = true; BOSS.dieT = 2; BOSS.hp = 0; }
    }
    void oi;
    if (!R.pools) { R.pools = []; R.def.rows.forEach((/** @type {string} */ row, /** @type {number} */ ty) => { let x0 = -1; for (let tx = 0; tx <= row.length; tx++) { const on = row[tx] === '~'; if (on && x0 < 0) x0 = tx; if (!on && x0 >= 0) { let d = 0; while (ty + d < R.def.rows.length && /[~w]/.test(R.def.rows[ty + d][x0])) d++; R.pools.push({ x: x0 * 8, y: ty * 8, w: (tx - x0) * 8, h: d * 8 }); x0 = -1; } } }); }
    cam.setScene({ pxW: R.grid.pxW, pxH: R.grid.pxH });
    cam.snap(CTL.body);
    app.renderer.setEnvironment(R.env);
    app.setLayers(R.baked);
    SFX.music(BOSS ? 'cave' : musicOf(R.biomeId));
    SFX.ambience(R.biome.open ? (R.biomeId === 'canopy' ? 'wind' : 'forest') : R.biomeId === 'grotto' ? 'water' : 'cave');
    toast = { text: R.def.name, sub: '', t: 3 };
  }
  /** @param {string} b */
  const musicOf = (b) => ({ cave: 'cave', hollow: 'cave', glade: 'glade', thorn: 'thorn', canopy: 'canopy', shaft: 'shaft', grotto: 'grotto', shrine: 'shrine', heart: 'heart' })[b] || 'glade';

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
  }
  /** @param {number} x @param {number} y */
  function breakBramble(x, y) {
    const tx = Math.floor(x) >> 3, ty0 = (Math.floor(y) >> 3) - 2;
    let any = false;
    // flood the connected bramble cluster from any bramble tile touched
    const stack = [];
    for (let ty = ty0; ty <= ty0 + 3; ty++) for (let dx = -1; dx <= 1; dx++) if (MAP.kind(tx + dx, ty) === TILE.BREAKABLE) stack.push([tx + dx, ty]);
    const seen = new Set();
    while (stack.length) {
      const [cx, cy] = /** @type {number[]} */ (stack.pop()); const k = cx + ',' + cy;
      if (seen.has(k) || MAP.kind(cx, cy) !== TILE.BREAKABLE) continue; seen.add(k);
      MAP.breakTile(cx, cy); any = true; G.broken.push(`${G.room}:${cx}:${cy}`);
      burst(cx * 8 + 4, cy * 8 + 4, 4, THORN[3], 80, 200, 0.6);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    if (any) { SFX.play('bramble'); cam.addTrauma(0.35); }
  }

  // ---- enemies ----
  /** @param {string} kind @param {number} x @param {number} y */
  function makeEnemy(kind, x, y) {
    if (kind === 'crawler') return { kind, x: x - 7, y: y - 9, w: 14, h: 9, vx: 22 * (rnd() < 0.5 ? -1 : 1), vy: 0, hp: 2, hurt: 0, ph: rnd() * 6, dead: false };
    if (kind === 'flyer') return { kind, x: x - 6, y: y - 6, w: 12, h: 10, hx: x, hy: y, vx: 0, vy: 0, hp: 2, hurt: 0, ph: rnd() * 6, dead: false, aggro: 0, retreat: 0 };
    return { kind, x: x - 6, y: y - 12, w: 12, h: 12, vx: 0, vy: 0, hp: 3, hurt: 0, ph: rnd() * 6, cd: 1 + rnd() * 1.5, dead: false };
  }
  /** @param {number} x @param {number} y */
  function makeBoss(x, y) { return { kind: 'boss', x: x - 14, y: y - 12, w: 28, h: 22, hx: x, hy: y, vx: 0, vy: 0, hp: 18, max: 18, hurt: 0, ph: 0, st: 'intro', t: 0, cd: 2, dead: false, awake: false, dieT: 0 }; }
  const solidRect = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) => MAP.rectSolid(Math.floor(x), Math.floor(y), w, h);

  /** @param {any} e @param {number} dt */
  function updateEnemy(e, dt) {
    e.ph += dt; if (e.hurt > 0) e.hurt -= dt;
    const hb = CTL.body, hx = hb.x + 4, hy = hb.y + 8;
    if (e.kind === 'crawler') {
      if (e.hurt > 0.15) { const kx = e.x + e.kb * dt; if (!solidRect(kx + 1, e.y, e.w - 2, e.h - 1)) e.x = kx; }
      else {
        const nx = e.x + e.vx * dt, dir = e.vx > 0 ? 1 : -1;
        // walk up and down slopes: lift up to 3 px out of a rise, follow the ground down 3 px
        let ny = e.y;
        if (solidRect(nx + 2, ny, e.w - 4, e.h)) { let k = 1; for (; k <= 3; k++) if (!solidRect(nx + 2, ny - k, e.w - 4, e.h)) break; ny = k <= 3 ? ny - k : ny; }
        else { for (let k = 0; k < 3 && !solidRect(nx + 2, ny + 1, e.w - 4, e.h); k++) { if (solidRect(nx + 2, ny + 2, e.w - 4, e.h)) { ny += 1; break; } ny += 1; } }
        const front = dir > 0 ? nx + e.w : nx - 1;
        const wall = solidRect(nx + 2, ny, e.w - 4, e.h);
        const ground = MAP.rectSolid(Math.floor(front), Math.floor(ny + e.h), 1, 5);
        if (wall || !ground || MAP.hazardAt(Math.floor(front), Math.floor(ny + e.h - 2), 1, 3)) e.vx = -e.vx; else { e.x = nx; e.y = ny; }
      }
      // gravity onto the floor
      if (!solidRect(e.x + 2, e.y + e.h, e.w - 4, 1)) { e.vy = Math.min(200, e.vy + 600 * dt); const ny = e.y + e.vy * dt; if (!solidRect(e.x + 2, ny, e.w - 4, e.h)) e.y = ny; else e.vy = 0; } else e.vy = 0;
    } else if (e.kind === 'flyer') {
      const dx = hx - (e.x + 6), dy = hy - (e.y + 5), d = Math.hypot(dx, dy);
      if (e.retreat > 0) e.retreat -= dt;
      if (d < 96 && e.retreat <= 0 && MAP.lineOfSight(e.x + 6, e.y + 5, hx, hy)) e.aggro = 1.2; else e.aggro = Math.max(0, e.aggro - dt);
      let tx, ty;
      if (e.retreat > 0) { tx = -dx / (d || 1) * 60; ty = -Math.abs(dy) / (d || 1) * 30 - 30; }
      else if (e.aggro > 0) { tx = dx / (d || 1) * 46; ty = dy / (d || 1) * 46; }
      else { tx = (e.hx + Math.sin(e.ph * 0.7) * 24 - (e.x + 6)) * 1.2; ty = (e.hy + Math.sin(e.ph * 1.9) * 8 - (e.y + 5)) * 1.2; }
      if (e.hurt > 0.15) { tx = e.kb; ty = -20; }
      e.vx += (tx - e.vx) * Math.min(1, dt * 3); e.vy += (ty - e.vy) * Math.min(1, dt * 3);
      const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
      if (!solidRect(nx, e.y, e.w, e.h)) e.x = nx; else e.vx = -e.vx * 0.5;
      if (!solidRect(e.x, ny, e.w, e.h)) e.y = ny; else e.vy = -e.vy * 0.5;
    } else if (e.kind === 'spitter') {
      e.cd -= dt;
      const dx = hx - (e.x + 6), dy = hy - (e.y + 3), d = Math.hypot(dx, dy);
      if (e.cd <= 0 && d < 220 && MAP.lineOfSight(e.x + 6, e.y + 2, hx, hy)) {
        e.cd = 2.4; const s = 80;
        SHOTS.push({ x: e.x + 6, y: e.y + 2, vx: dx / d * s, vy: dy / d * s - 10, life: 4, r: 3, g: 0 });
        SFX.play('spit', { pan: clamp(dx / 200, -1, 1), gain: 0.6 });
      }
    }
  }

  // ---- boss: the Blightmoth ----
  /** @param {any} B @param {number} dt */
  function updateBoss(B, dt) {
    const hb = CTL.body, hx = hb.x + 4, hy = hb.y + 8;
    B.t += dt; B.ph += dt; if (B.hurt > 0) B.hurt -= dt;
    if (B.dead) { B.dieT += dt; if (rnd() < 0.5) burst(B.x + rnd() * B.w, B.y + rnd() * B.h, 3, EMBER[3], 80, 0, 0.6); if (B.dieT > 2.6 && !G.done) finishGame(); return; }
    const cx = R.grid.pxW / 2, topY = 96;
    const enraged = B.hp < B.max / 2;
    if (B.st === 'intro') { if (Math.abs(hx - B.hx) < 200) { B.awake = true; if (B.t > 0.2 && !B.roared) { B.roared = true; SFX.play('bossRoar'); SFX.music('boss'); cam.addTrauma(0.6); toast = { text: 'THE BLIGHTMOTH', sub: 'Corruption at the heart of the grove', t: 3 }; } if (B.t > 2.2) { B.st = 'hover'; B.t = 0; } } return; }
    if (B.st === 'hover') {
      const tx = cx + Math.sin(B.ph * (enraged ? 0.9 : 0.6)) * (R.grid.pxW * 0.33), ty = topY + Math.sin(B.ph * 2.1) * 14;
      B.x += (tx - 14 - B.x) * Math.min(1, dt * 1.6); B.y += (ty - 11 - B.y) * Math.min(1, dt * 1.6);
      B.cd -= dt;
      if (B.cd <= 0) {
        const r = rnd();
        if (r < 0.33) { B.st = 'fan'; B.t = 0; B.shots = 0; }
        else if (r < 0.88) { B.st = 'tell'; B.t = 0; B.tx = hx; }
        else if (ENEMIES.filter((e) => e.kind === 'flyer' && !e.dead).length < 4) { B.st = 'summon'; B.t = 0; } else { B.st = 'fan'; B.t = 0; B.shots = 0; }
      }
    } else if (B.st === 'fan') {
      if (B.t > 0.35 * (B.shots + 1) && B.shots < (enraged ? 4 : 3)) {
        B.shots++;
        const n = enraged ? 7 : 5, base = Math.atan2(hy - (B.y + 11), hx - (B.x + 14));
        for (let i = 0; i < n; i++) { const a = base + (i - (n - 1) / 2) * 0.28; SHOTS.push({ x: B.x + 14, y: B.y + 14, vx: Math.cos(a) * 85, vy: Math.sin(a) * 85, life: 5, r: 3, g: 0 }); }
        SFX.play('spit');
      }
      if (B.t > 1.6) { B.st = 'hover'; B.cd = enraged ? 1.2 : 2; }
    } else if (B.st === 'tell') {
      B.x += (B.tx - 14 - B.x) * Math.min(1, dt * 3);
      if (B.t > (enraged ? 0.5 : 0.8)) { B.st = 'dive'; B.t = 0; B.vy = 0; SFX.play('bossRoar', { gain: 0.5, pitch: 1.4 }); }
    } else if (B.st === 'dive') {
      B.vy = Math.min(420, B.vy + 1400 * dt); B.y += B.vy * dt;
      if (solidRect(B.x + 4, B.y + B.h, B.w - 8, 2) || B.y > R.grid.pxH - 40) { B.st = 'stuck'; B.t = 0; cam.addTrauma(0.7); SFX.play('land', { pitch: 0.5 }); burst(B.x + 14, B.y + B.h, 20, ROCK[4], 120, 300, 0.7);
        for (let i = 0; i < (enraged ? 6 : 4); i++) { const a = -Math.PI * (0.15 + 0.7 * i / ((enraged ? 6 : 4) - 1)); SHOTS.push({ x: B.x + 14, y: B.y + B.h - 4, vx: Math.cos(a) * 110, vy: Math.sin(a) * 160, life: 4, r: 3, g: 260 }); } }
    } else if (B.st === 'stuck') {
      if (B.t > (enraged ? 1.3 : 1.9)) { B.st = 'rise'; B.t = 0; }
    } else if (B.st === 'rise') {
      B.y += (topY - 11 - B.y) * Math.min(1, dt * 2.5);
      if (B.t > 0.9) { B.st = 'hover'; B.cd = enraged ? 1 : 1.8; }
    } else if (B.st === 'summon') {
      if (B.t > 0.6 && !B.summoned) { B.summoned = true; for (const s of [-1, 1]) { const e = makeEnemy('flyer', B.x + 14 + s * 30, B.y + 10); e.aggro = 3; ENEMIES.push(e); } burst(B.x + 14, B.y + 11, 20, BLIGHT[4], 90, 0, 0.6); }
      if (B.t > 1.2) { B.st = 'hover'; B.cd = 2; B.summoned = false; }
    }
  }
  function finishGame() {
    G.done = true; G.bossDead = true; saveGame();
    setMode('ending'); SFX.music('ending');
    // the heart blooms: more fill and a warmer key over the arena
    const e = R.env, mul = (/** @type {number[]} */ a, /** @type {number} */ k) => a.map((v) => v * k);
    app.renderer.setEnvironment({ ...e, ambient: { ...e.ambient, near: mul(e.ambient.near, 1.7), far: mul(e.ambient.far, 1.4) }, sun: { ...e.sun, intensity: (e.sun.intensity || 1) * 1.5 } });
  }

  // ---- damage ----
  /** @param {number} n @param {number} fromX @param {boolean} [respawnSafe] */
  function hurtHero(n, fromX, respawnSafe = false) {
    if (hero.inv > 0 || hero.dead !== 0 || mode !== 'play') return;
    hero.hp -= n; hero.inv = 1.1; flash = 0.12; cam.addTrauma(0.5);
    SFX.play('hurt');
    burst(CTL.body.x + 4, CTL.body.y + 8, 14, THORN[4], 90, 0, 0.5);
    if (hero.hp <= 0) { heroDie(); return; }
    if (respawnSafe) { CTL.endDash(); CTL.place(hero.safe.x, hero.safe.y); cam.snap(CTL.body); }
    else { const d = CTL.body.x + 4 < fromX ? -1 : 1; CTL.knock(d * 150, -170, 0.22); }
  }
  function heroDie() {
    hero.dead = 1.6; G.deaths++; SFX.play('die'); burst(CTL.body.x + 4, CTL.body.y + 8, 40, SPIRIT[3], 120, 0, 1.2);
  }
  function respawn() {
    // back to the last well (or the start), full health
    hero.hp = G.maxHp; hero.inv = 1; hero.dead = 0; hero.drift = 0;
    const sp = G.spawn;
    if (sp) enterRoom(sp.room, { x: sp.x - 4, y: sp.y - 16 }); else enterRoom(START_ROOM, null);
  }
  /** @param {any} e @param {number} n @param {number} dir */
  function hitEnemy(e, n, dir) {
    if (e.hurt > 0.12 || e.dead) return false;
    e.hp -= n; e.hurt = 0.3; e.kb = dir * 120; if (e.kind === 'flyer') e.retreat = 0.6;
    cam.kick(dir * (e.kind === 'boss' ? 3 : 2), 0); flash = Math.max(flash, 0.04);
    SFX.play(e.kind === 'boss' ? 'bossHit' : 'hit');
    burst(e.x + e.w / 2, e.y + e.h / 2, 8, SPIRIT[4], 90, 0, 0.35);
    if (e.hp <= 0) {
      e.dead = true;
      if (e.kind === 'boss') { G.bossDead = true; saveGame(); SFX.play('enemyDie', { pitch: 0.5 }); SFX.play('bossRoar', { pitch: 0.7 }); cam.addTrauma(1); e.dieT = 0; for (const x of ENEMIES) x.dead = true; SHOTS = []; }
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
  function newGame() { G = freshState(); hero.dead = 0; hero.drift = 0; hero.inv = 0; hero.hp = G.maxHp; hero.energy = 0; saveGame(); enterRoom(START_ROOM, null); setMode('play'); banner = { title: 'GLIMMERWOOD', how: 'The grove is fading. Find the three Ember Seeds.', t: 4.5 }; }
  function continueGame() { loadGame(); hero.dead = 0; hero.drift = 0; hero.inv = 0; hero.hp = G.maxHp; hero.energy = 0; const sp = G.spawn; if (sp) enterRoom(sp.room, { x: sp.x - 4, y: sp.y - 16 }); else enterRoom(G.room || START_ROOM, null); setMode('play'); }

  // ---- the play tick ----
  /** @param {number} dt */
  function play(dt) {
    const input = app.input;
    G.time += dt; tick++;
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
    MAP.update(dt);
    if (hero.drift > 0) { hero.drift -= dt; if (input.axisX() === 0) CTL.vx = hero.driftDir * 100; }
    CTL.update(dt, healing ? IDLE : input);
    const b = CTL.body;
    if (CTL.grounded) MAP.standOn(b.x, b.y + b.h, b.w);
    // attack
    if (hero.attackCd > 0) hero.attackCd -= dt;
    if (hero.attackT > 0) hero.attackT -= dt;
    if (input.pressed('attack') && hero.attackCd <= 0 && !CTL.dashing) {
      hero.attackT = 0.16; hero.attackCd = 0.28;
      hero.attackDir = input.down('up') ? 'up' : input.down('down') && !CTL.grounded ? 'down' : 'side';
      SFX.play('attack', { pitch: 0.95 + rnd() * 0.1 });
      const box = attackBox();
      let pogo = false;
      for (const e of ENEMIES) if (!e.dead && overlap(box, e) && hitEnemy(e, 1, CTL.facing)) pogo = true;
      if (BOSS && !BOSS.dead && BOSS.st !== 'intro' && overlap(box, BOSS) && hitEnemy(BOSS, 1, CTL.facing)) pogo = true;
      for (const s of SHOTS) if (overlap(box, { x: s.x - 3, y: s.y - 3, w: 6, h: 6 })) { s.life = 0; burst(s.x, s.y, 5, SPIRIT[3], 50); }
      if (hero.attackDir === 'down' && (pogo || MAP.hazardAt(Math.floor(box.x), Math.floor(box.y), box.w, box.h))) { CTL.vy = -250; CTL.refresh(); }
    }
    // hazards: thorns hurt and send the hero back to safe ground
    if (MAP.hazardAt(b.x + 1, b.y + 2, b.w - 2, b.h - 2)) hurtHero(1, b.x, true);
    // the last safe ground
    hero.lastSafeT -= dt;
    if (CTL.grounded && hero.lastSafeT <= 0 && !MAP.hazardAt(b.x - 10, b.y, b.w + 20, b.h + 4) && MAP.rectSolid(b.x - 4, b.y + b.h, b.w + 8, 1) && !MAP.overlapKind(b.x - 8, b.y + b.h, b.w + 16, 8, TILE.CRUMBLE)) { hero.safe = { x: b.x, y: b.y }; hero.lastSafeT = 0.25; }
    // fell out of the room bottom (no exit): back to safe ground
    if (!pending && b.y > R.grid.pxH + 24 && !MAP.exitAt(b.x, b.y, b.w, b.h)) hurtHero(1, b.x, true);
    if (hero.inv > 0) hero.inv -= dt;
    // enemies, shots, contact
    for (const e of ENEMIES) if (!e.dead) {
      updateEnemy(e, dt);
      if (overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 2 }, e)) {
        if (CTL.dashing && G.abilities.dash) hitEnemy(e, 1, CTL.dashDir); else { const was = hero.inv; hurtHero(1, e.x + e.w / 2); if (e.kind === 'flyer' && hero.inv > was) { e.retreat = 1.6; e.aggro = 0; } }
      }
    }
    ENEMIES = ENEMIES.filter((e) => !e.dead);
    if (BOSS) {
      updateBoss(BOSS, dt);
      if (!BOSS.dead && BOSS.st !== 'intro' && overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 2 }, { x: BOSS.x + 3, y: BOSS.y + 3, w: BOSS.w - 6, h: BOSS.h - 6 })) hurtHero(1, BOSS.x + 14);
    }
    for (const s of SHOTS) {
      s.vy += s.g * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (MAP.solidAt(Math.floor(s.x), Math.floor(s.y))) { s.life = 0; burst(s.x, s.y, 4, EMBER[2], 40); }
      if (s.life > 0 && overlap({ x: b.x + 1, y: b.y + 2, w: b.w - 2, h: b.h - 3 }, { x: s.x - 2, y: s.y - 2, w: 4, h: 4 })) { s.life = 0; hurtHero(1, s.x); }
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
        const f = CTL.feel;
        if (p.ability === 'leap') f.AIR_JUMPS = 1;
        if (p.ability === 'cling') { f.WALL_SLIDE_MAX = 55; f.WALL_JUMP_X = 150; }
        if (p.ability === 'dash') f.DASH = 1;
        CTL.refresh(); saveGame(); SFX.play('ability'); flash = 0.4; cam.addTrauma(0.4);
        burst(p.x, p.y - 20, 60, SPIRIT[4], 140, 0, 1.4);
        const info = /** @type {any} */ (ABILITY_INFO)[p.ability];
        banner = { title: info.name, how: info.how, t: 5 };
      }
      if (p.kind === 'tree' && Math.abs(b.x + 4 - p.x) < 34 && Math.abs(b.y + 16 - p.y) < 40) {
        if (G.seeds.length > G.offered) { G.offered = G.seeds.length; SFX.play('seed'); flash = 0.25; burst(p.x, p.y - 30, 40, EMBER[3], 80, -20, 1.2);
          if (G.offered >= 3 && !G.treeOpen) { G.treeOpen = true; R.seal0 = R.seal; { const bb = CTL.body; enterRoom(G.room, { x: bb.x, y: bb.y, vx: CTL.vx, vy: CTL.vy, facing: CTL.facing }); toast.t = 0; } SFX.play('door'); if (R.seal0) burst((R.seal0.x0 + R.seal0.x1) / 2, R.seal0.y, 40, BARK[3], 120, 300, 1); cam.addTrauma(0.9); banner = { title: 'THE ELDER TREE AWAKENS', how: 'Its roots part. Descend to the Heart of the Grove.', t: 5 }; }
          else toast = { text: `Seed offered ${G.offered} / 3`, sub: 'The Elder Tree stirs.', t: 3 };
          saveGame(); }
        else if (!G.treeOpen && p.hint !== true) { p.hint = true; toast = { text: 'The Elder Tree', sub: `It needs ${3 - G.offered} more Ember Seed${3 - G.offered === 1 ? '' : 's'}.`, t: 3 }; }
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
    if (ex && !pending && hero.dead === 0 && !(BOSS && BOSS.dead)) goThrough(ex);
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
    else if (it.kind === 'seed') { G.seeds.push(it.key); SFX.play('seed'); flash = 0.35; cam.addTrauma(0.3); burst(it.x, it.y, 50, EMBER[3], 110, 0, 1.2); banner = { title: `EMBER SEED  ${G.seeds.length} / 3`, how: G.seeds.length < 3 ? 'Bring it to the Elder Tree in Duskfall Glade.' : 'All three! Return to the Elder Tree.', t: 4.5 }; saveGame(); }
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
    const air = st === 'jump' || st === 'fall';
    B.style({ z: Z.HERO, occ: 0, emis: 40, emisGI: null, outline: null, shade: 'round' });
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
    // wings of light while airborne
    if (air || st === 'wall' || st === 'dash' || st === 'swim') {
      const flap = Math.floor(tick / 4) % 2;
      B.style({ emis: 60 });
      B.tri(x - f * 1, by - 3, x - f * (8 + flap * 2), by - 8 - flap * 3, x - f * 6, by + 1, CRYSTAL[3]);
    }
    // the light it carries
    r.addLight({ x: x + 0.5, y: by - 2, color: [0.55, 0.85, 1.0], intensity: 1.15, radius: 96, kind: 'point', important: true, name: 'lumen' });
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
  /** @param {any} r @param {any} e */
  function drawEnemy(r, e) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y);
    const hurt = e.hurt > 0.15;
    B.style({ z: Z.ACTOR, occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    if (e.kind === 'crawler') {
      const d = e.vx > 0 ? 1 : -1, step = Math.floor(e.ph * 8) % 2;
      for (let i = 0; i < 3; i++) B.rect(x + 3 + i * 4, y + 7 + ((i + step) % 2), 1, 2, BLIGHT[1]);
      B.ellipse(x + 7, y + 5, 7, 4, 0, hurt ? 0xffffff : BLIGHT[3]);
      B.style({ emis: hurt ? 120 : 0 });
      for (let i = 0; i < 4; i++) B.tri(x + 2 + i * 3, y + 3, x + 4 + i * 3, y + 3, x + 3 + i * 3 - d, y - 1 - (i % 2), THORN[3]);
      B.style({ emis: 140 });
      B.rect(x + (d > 0 ? 11 : 2), y + 4, 2, 1, EMBER[3]);
    } else if (e.kind === 'flyer') {
      const flap = Math.floor(e.ph * 12) % 2;
      B.style({ emis: hurt ? 120 : 0 });
      B.tri(x + 6, y + 4, x - 4, y - 3 + flap * 6, x + 2, y + 8, BLIGHT[2]);
      B.tri(x + 6, y + 4, x + 16, y - 3 + flap * 6, x + 10, y + 8, BLIGHT[2]);
      B.ellipse(x + 6, y + 5, 3, 5, 0, hurt ? 0xffffff : BLIGHT[3]);
      B.style({ emis: 150 });
      B.rect(x + 4, y + 3, 1, 1, EMBER[3]); B.rect(x + 7, y + 3, 1, 1, EMBER[3]);
      r.addLight({ x: x + 6, y: y + 4, color: [1, 0.4, 0.2], intensity: 0.3, radius: 20, kind: 'spark' });
    } else {
      const puff = e.cd < 0.4 ? 1 : 0;
      B.rect(x + 5, y + 6, 2, 6, MOSS[1]);
      B.tri(x, y + 12, x + 6, y + 8, x + 3, y + 12, MOSS[2]); B.tri(x + 12, y + 12, x + 6, y + 8, x + 9, y + 12, MOSS[2]);
      B.circle(x + 6, y + 4, 5 + puff, hurt ? 0xffffff : BLIGHT[4]);
      B.style({ emis: 120 + puff * 80 });
      B.rect(x + 5, y + 1, 3, 2, EMBER[2 + puff]);
      r.addLight({ x: x + 6, y: y + 2, color: [1, 0.5, 0.2], intensity: 0.4 + puff * 0.4, radius: 26, kind: 'spark' });
    }
  }
  /** @param {any} r @param {any} Bo */
  function drawBoss(r, Bo) {
    const B = r.batch, x = Math.round(Bo.x), y = Math.round(Bo.y), hurt = Bo.hurt > 0.15;
    if (Bo.dead && Bo.dieT > 2) return;
    const flap = Math.floor(Bo.ph * (Bo.st === 'dive' ? 20 : 8)) % 3;
    const tell = Bo.st === 'tell' && Math.floor(Bo.t * 16) % 2 === 0;
    B.style({ z: Z.ACTOR, occ: 0, emis: hurt || tell ? 90 : 0, emisGI: null, outline: null, shade: 'round' });
    const wy = [-10, -4, 2][flap];
    for (const s of [-1, 1]) {
      B.tri(x + 14, y + 8, x + 14 + s * 34, y + wy, x + 14 + s * 26, y + 18, BLIGHT[2]);
      B.tri(x + 14, y + 12, x + 14 + s * 26, y + 18, x + 14 + s * 14, y + 26, BLIGHT[1]);
      B.style({ emis: 90 }); B.circle(x + 14 + s * 20, y + 8 + wy * 0.4, 2, EMBER[2]); B.style({ emis: hurt || tell ? 90 : 0 });
    }
    B.ellipse(x + 14, y + 12, 7, 11, 0, hurt ? 0xffffff : BLIGHT[3]);
    B.circle(x + 14, y + 2, 6, hurt ? 0xffffff : BLIGHT[4]);
    B.style({ emis: 160 });
    B.rect(x + 10, y + 1, 3, 2, EMBER[3]); B.rect(x + 16, y + 1, 3, 2, EMBER[3]);
    B.line(x + 11, y - 3, x + 4, y - 12, 1, BLIGHT[4]); B.line(x + 17, y - 3, x + 24, y - 12, 1, BLIGHT[4]);
    r.addLight({ x: x + 14, y: y + 6, color: [1, 0.4, 0.15], intensity: 1.0, radius: 80, kind: 'point', name: 'boss' });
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
    } else if (p.kind === 'tree') {
      // the Elder Tree: an old trunk on splayed roots, a crown of dark clumps, three ember sockets in its bark
      const awake = G.treeOpen, glow = G.offered;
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
    }
  }
  /** @param {any} r */
  function drawRuntimeTiles(r) {
    const B = r.batch, x0 = Math.max(0, Math.floor(cam.x / 8) - 1), x1 = Math.min(R.grid.w - 1, Math.ceil((cam.x + W) / 8) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / 8) - 1), y1 = Math.min(R.grid.h - 1, Math.ceil((cam.y + H) / 8) + 1);
    const fx = r.fx;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const k0 = R.grid.kinds[ty * R.grid.w + tx];
      if (k0 === TILE.BREAKABLE && MAP.kind(tx, ty) === TILE.BREAKABLE) {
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
      } else if (k0 === TILE.WATER || k0 === TILE.WATER_SURFACE) {
        fx.style({ blend: 'alpha', z: 0, lit: false });
        fx.rect(tx * 8, ty * 8, 8, 8, WATER[2], 0.55);
        if (k0 === TILE.WATER_SURFACE) {
          fx.style({ blend: 'add', z: 0, lit: false });
          const wv = Math.round(Math.sin(tx * 1.3 + tick / 20) * 1);
          fx.rect(tx * 8, ty * 8 + wv + 1, 8, 1, WATER[5], 0.5);
          if ((tx + (tick >> 4)) % 5 === 0) fx.rect(tx * 8 + 2, ty * 8 + wv + 1, 3, 1, 0xffffff, 0.4);
        }
      }
    }
    // the sealed root door over the locked exit
    if (R.seal) {
      const S0 = R.seal, w0 = S0.x1 - S0.x0;
      B.style({ z: Z.SURFACE - 0.012, occ: 255, emis: 0, emisGI: null, outline: null, shade: 'round' });
      B.rect(S0.x0, S0.y + 4, w0, S0.y1 - S0.y - 4, BARK[0]);
      for (let i = 0; i < 4; i++) B.capsule(S0.x0 - 3, S0.y + 2 + i * 5, S0.x1 + 3, S0.y + 4 + ((i * 3) % 5), 2, 2, i % 2 ? BARK[2] : BARK[3]);
      B.capsule(S0.x0 + 4, S0.y, S0.x0 + 10, S0.y + 22, 2, 1, BARK[2]); B.capsule(S0.x1 - 4, S0.y, S0.x1 - 12, S0.y + 20, 2, 1, BARK[2]);
      B.style({ emis: 90 }); B.circle((S0.x0 + S0.x1) / 2, S0.y + 8, 2, EMBER[1 + Math.min(3, G.offered)]);
      R.seal0 = S0;
    }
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
    // the baked crystals and glow buds as real lights (only those in view)
    let nl = 0;
    for (const c of R.lights) {
      if (c.x < cam.x - 40 || c.x > cam.x + W + 40 || c.y < cam.y - 40 || c.y > cam.y + H + 40 || nl > 8) continue;
      nl++;
      const col = lin(c.c);
      r.addLight({ x: c.x, y: c.y, color: col.map((v) => Math.sqrt(v)), intensity: c.small ? 0.35 : 0.7, radius: c.small ? 32 : 56, kind: 'point', soft: true });
    }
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
  /** water: a rippled reflection of the play band under each pool's surface @param {any} r */
  function drawWater(r) {
    const fx = r.fx;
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
    for (const s of SHOTS) { fx.circle(Math.round(s.x), Math.round(s.y), 3, EMBER[2], 0.9); fx.rect(Math.round(s.x) - 1, Math.round(s.y) - 1, 2, 2, EMBER[4], 1); r.addLight({ x: s.x, y: s.y, color: [1, 0.5, 0.2], intensity: 0.5, radius: 24, kind: 'spark' }); }
  }

  // ---- HUD and screens (screen px) ----
  /** the touch zones, shown for a few seconds after the first touch in play @param {any} ui */
  function drawTouchHint(ui) {
    if (!(TOUCH.hint > 0)) return;
    TOUCH.hint -= 1 / 60;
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
    for (let i = 0; i < 6; i++) { const on = i < hero.energy; orb(ui, cx - 26 - i * 9, y, on ? CRYSTAL[3] : UI[1], on ? CRYSTAL[5] : UI[2]); }
    for (let i = 0; i < G.maxHp; i++) { const on = i < hero.hp; orb(ui, cx + 26 + i * 9, y, on ? LIFE[2] : UI[1], on ? LIFE[4] : UI[2]); }
    const pw = ['leap', 'cling', 'dash'];
    for (let i = 0; i < 3; i++) {
      const k = pw[i], on = G.abilities[/** @type {'leap'} */ (k)];
      const x = cx - 13 + i * 9;
      ui.rect(x - 4, y - 4, 9, 9, UI[0], 0.7);
      drawIcon(ui, ICONS[k], x - 3, y - 3, on ? 1 : 0.5, on ? -1 : UI[2]);
    }
    // seeds top right
    for (let i = 0; i < 3; i++) { const on = i < G.seeds.length; ui.rect(W - 14 - i * 10, 8, 6, 8, UI[0], 0.6); ui.rect(W - 13 - i * 10, 9, 4, 6, on ? EMBER[3] : UI[1], 1); }
    if (BOSS && BOSS.awake && !BOSS.dead) {
      const bw = 160, bx = Math.round(cx - bw / 2), byy = 40, f = Math.max(0, BOSS.hp / BOSS.max);
      font.draw(ui, 'THE BLIGHTMOTH', cx, byy - 10, { font: FONT_TINY, color: EMBER[3], align: 'center', shadow: UI[0] });
      ui.rect(bx - 1, byy - 1, bw + 2, 6, UI[0], 0.8); ui.rect(bx, byy, Math.round(bw * f), 4, BOSS.hp < BOSS.max / 2 ? EMBER[3] : EMBER[2], 1); ui.rect(bx, byy, Math.round(bw * f), 1, EMBER[4], 1);
    }
    if (healingVisible()) { ui.rect(cx - 20, y - 12, 40 * Math.min(1, hero.healT / 0.8), 2, LIFE[3], 1); }
    if (toast.t > 0) {
      const a = Math.min(1, toast.t * 2, (3 - toast.t) * 3 + 0.2);
      font.draw(ui, toast.text, cx, 20, { font: FONT_BOLD, color: UI[5], align: 'center', shadow: UI[0] });
      if (toast.sub) font.draw(ui, toast.sub, cx, 32, { font: FONT_UI, color: UI[4], align: 'center', shadow: UI[0] });
      void a;
    }
    if (banner.t > 0) {
      ui.rect(0, 84, W, 50, UI[0], 0.55);
      font.draw(ui, banner.title, cx, 96, { font: scaledBold, color: GOLD[4], align: 'center', shadow: UI[0] });
      font.draw(ui, banner.how, cx, 118, { font: FONT_UI, color: UI[5], align: 'center', shadow: UI[0] });
    }
  }
  const healingVisible = () => hero.healT > 0;
  const scaledBold = font.scaleFont ? font.scaleFont(FONT_BOLD, 2) : FONT_BOLD;
  /** @param {any} ui @param {number} x @param {number} y @param {number} c @param {number} hi */
  function orb(ui, x, y, c, hi) { ui.rect(x - 3, y - 2, 7, 5, UI[0], 0.6); ui.rect(x - 2, y - 3, 5, 7, UI[0], 0.6); ui.rect(x - 2, y - 2, 5, 5, c, 1); ui.rect(x - 1, y - 1, 2, 2, hi, 1); }

  /** room positions for the map: a layout walked out from the start room through the exits */
  const LAYOUT = (() => {
    /** @type {Record<string, {x:number,y:number,w:number,h:number}>} */
    const pos = {}; const q = [START_ROOM];
    const R0 = /** @type {any} */ (ROOMS);
    pos[START_ROOM] = { x: 0, y: 0, w: R0[START_ROOM].rows[0].length, h: R0[START_ROOM].rows.length };
    while (q.length) {
      const id = /** @type {string} */ (q.shift()), p = pos[id], d = R0[id];
      for (const e of d.exits) {
        const t = R0[e.room]; if (!t || pos[e.room]) continue;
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
  })();
  /** @param {any} ui */
  function drawMap(ui) {
    ui.rect(0, 0, W, H, UI[0], 0.88);
    const ids = Object.keys(LAYOUT);
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const id of ids) { const p = LAYOUT[id]; minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + p.w); maxY = Math.max(maxY, p.y + p.h); }
    const s = Math.min((W - 60) / (maxX - minX), (H - 90) / (maxY - minY));
    const ox = (W - (maxX - minX) * s) / 2 - minX * s, oy = 40 - minY * s;
    font.draw(ui, 'MAP OF THE GLIMMERWOOD', W / 2, 14, { font: FONT_BOLD, color: GOLD[4], align: 'center' });
    for (const id of ids) {
      const p = LAYOUT[id], seen = G.visited.includes(id);
      const x = Math.round(ox + p.x * s), y = Math.round(oy + p.y * s), w = Math.max(3, Math.round(p.w * s)), h = Math.max(3, Math.round(p.h * s));
      if (!seen) { ui.rect(x, y, w, h, UI[1], 0.25); continue; }
      ui.rect(x, y, w, h, id === G.room ? UI[3] : UI[2], 0.9); ui.rect(x + 1, y + 1, w - 2, h - 2, UI[1], 0.9);
      if (id === G.room && Math.floor(tick / 15) % 2 === 0) { const hb = CTL.body; ui.rect(Math.round(x + (hb.x / 8) * s) - 1, Math.round(y + (hb.y / 8) * s) - 1, 3, 3, SPIRIT[4], 1); }
      const def = /** @type {any} */ (ROOMS)[id];
      // markers: wells, shrines, uncollected seeds and life cells in visited rooms
      def.rows.forEach((/** @type {string} */ row, /** @type {number} */ ty) => { for (let tx = 0; tx < row.length; tx++) { const ch = row[tx]; const key = `${id}:${ch}:${tx}:${ty}`;
        let c = 0; if (ch === 'S') c = CRYSTAL[4]; else if (ch === 'A') c = G.abilities[/** @type {'leap'} */ (/** @type {any} */ (ABILITY_OF)[id])] ? 0 : SPIRIT[4]; else if (ch === 'K' && !G.seeds.includes(key)) c = EMBER[3]; else if (ch === 'L' && !G.lifecells.includes(key)) c = LIFE[3]; else if (ch === 'T') c = GOLD[3];
        if (c) ui.rect(Math.round(x + tx * s) - 1, Math.round(y + ty * s) - 1, 2, 2, c, 1); } });
    }
    const cur = /** @type {any} */ (ROOMS)[G.room];
    font.draw(ui, cur.name, W / 2, H - 44, { font: FONT_UI, color: UI[5], align: 'center' });
    const orbsGot = G.orbs.length;
    font.draw(ui, `Seeds ${G.seeds.length}/3   Life cells ${G.lifecells.length}/3   Spirit orbs ${orbsGot}/${ORB_TOTAL}   Time ${fmtTime(G.time)}`, W / 2, H - 30, { font: FONT_UI, color: UI[4], align: 'center' });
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
    font.draw(ui, 'THE GROVE BREATHES AGAIN', W / 2, 60, { font: font.scaleFont(FONT_BOLD, 2), color: GOLD[4], align: 'center', shadow: UI[0] });
    const lines = ['The Blightmoth is gone. Ember light flows', 'through every root of the Glimmerwood,', 'and Lumen rests, at last, in the Elder Tree.'];
    lines.forEach((l, i) => font.draw(ui, l, W / 2, 96 + i * 12, { font: FONT_UI, color: UI[5], align: 'center', shadow: UI[0] }));
    font.draw(ui, `Time ${fmtTime(G.time)}    Spirit orbs ${G.orbs.length}/${ORB_TOTAL}    Life cells ${G.lifecells.length}/3    Deaths ${G.deaths}`, W / 2, 150, { font: FONT_UI, color: CRYSTAL[4], align: 'center', shadow: UI[0] });
    if (modeT > 3) font.draw(ui, 'THANK YOU FOR PLAYING  -  press ENTER', W / 2, 190, { font: FONT_BOLD, color: Math.floor(modeT * 2) % 2 ? UI[5] : UI[3], align: 'center', shadow: UI[0] });
  }

  // ---- the scene object ----
  return {
    camera: cam,
    enter() {
      const dbgRoom = app.param('room', ''), dbgAb = app.param('abil', '');
      if (dbgRoom) {   // ?room=<id>&abil=all : straight into play in that room (testing)
        G = freshState(); if (dbgAb) { G.abilities = { leap: true, cling: true, dash: true }; }
        const have = String(app.param('have', '')); if (have) for (const k of have.split(/[,+ ]/)) if (k in G.abilities) G.abilities[/** @type {'leap'} */ (k)] = true;
        if (app.param('seeds', 0)) { G.treeOpen = true; G.offered = 3; }
        hero.hp = G.maxHp; enterRoom(String(dbgRoom), null);
        const at = app.param('at', ''); if (at) { const [ax, ay] = String(at).split(',').map(Number); CTL.place(ax, ay); cam.snap(CTL.body); }
        setMode('play'); fade = 0;
        const sc = app.param('script', ''); if (sc) app.input.script.timeline(JSON.parse(String(sc)));
        return;
      }
      if (app.param('demo', false)) {   // ?demo=1: the autopilot — a scripted run from the start cave into the Thornway (recordings)
        G = freshState(); hero.hp = G.maxHp; enterRoom(START_ROOM, null); setMode('play'); fade = 0;
        banner = { title: 'GLIMMERWOOD', how: 'The grove is fading. Find the three Ember Seeds.', t: 3.5 };
        app.input.script.timeline([{ at: 0, hold: 'right' }, { at: 120, tap: 'jump', ticks: 14 }, { at: 200, tap: 'jump', ticks: 14 }, { at: 245, tap: 'jump', ticks: 14 },
          { at: 644, tap: 'jump', ticks: 14 }, { at: 700, tap: 'jump', ticks: 14 }, { at: 806, tap: 'attack' }, { at: 822, tap: 'attack' }, { at: 866, tap: 'jump', ticks: 14 }, { at: 1000, release: 'right' }]);
        return;
      }
      titleBackdrop(); setMode('title'); SFX.music('title');
    },
    update(/** @type {number} */ dt) {
      modeT += dt; if (flash > 0) flash = Math.max(0, flash - dt);
      // fades
      if (fadeDir > 0) { fade = Math.min(1, fade + dt * 5); if (fade >= 1) { fadeDir = -1; const cb = fadeCb; fadeCb = null; if (cb) cb(); } }
      else if (fadeDir < 0) fade = Math.max(0, fade - dt * 4);
      const input = app.input;
      if (input.pressed('jump') || input.pressed('confirm') || input.pressed('attack') || input.pressed('left') || input.pressed('right')) SFX.unlock();
      if (mode === 'title') {
        tick++; G.time += 0;
        const n = hasSave() ? 2 : 1;
        if (input.pressed('down')) { titleSel = (titleSel + 1) % n; SFX.play('menu'); }
        if (input.pressed('up')) { titleSel = (titleSel + n - 1) % n; SFX.play('menu'); }
        if (input.pressed('confirm')) {
          SFX.unlock(); SFX.play('select');
          const pick = n === 2 && titleSel === 0 ? 'continue' : 'new';
          startFade(() => { if (pick === 'continue') continueGame(); else newGame(); });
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
      if (mode === 'ending') for (let i = 0; i < 5; i++) { const t = (modeT * 0.12 + i / 5) % 1, lx = cam.x + 50 + i * 95, ly = cam.y + H - 60 - t * (H - 70); if (MAP.rectSolid(Math.floor(lx) - 3, Math.floor(ly) - 3, 6, 6)) continue; r.addLight({ x: lx, y: ly, color: i % 2 ? [1, 0.75, 0.4] : [0.5, 1, 0.6], intensity: 0.8 * Math.sin(t * Math.PI), radius: 90, kind: 'plain', soft: true, gi: 0.5 }); }
      for (const p of PROPS) drawProp(r, p);
      drawRuntimeTiles(r);
      for (const it of ITEMS) drawItem(r, it);
      for (const e of ENEMIES) drawEnemy(r, e);
      if (BOSS) drawBoss(r, BOSS);
      if (mode !== 'title') drawHero(r);
      drawTrail(r);
      drawParticles(r);
      drawAmbient(r);
      drawSkyWisps(r);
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
    inspect() {
      const b = CTL?.body;
      return { mode, room: G.room, x: b ? Math.round(b.x) : 0, y: b ? Math.round(b.y) : 0, vx: CTL ? Math.round(CTL.vx) : 0, state: CTL?.anim.state, hp: hero.hp, energy: hero.energy,
        grounded: !!CTL?.grounded, wall: !!CTL?.wallSliding, abil: Object.entries(G.abilities).filter((e) => e[1]).map((e) => e[0]).join('+'), seeds: G.seeds.length, orbs: G.orbs.length, life: G.lifecells.length, maxHp: G.maxHp, treeOpen: G.treeOpen, bossHp: BOSS ? BOSS.hp : -1, deaths: G.deaths, enemies: ENEMIES.length, bakeMs: R ? Math.round(R.bakeMs) : 0, camX: Math.round(cam.x) };
    },
    boxes() { const b = CTL?.body; return b ? [{ name: 'hero', role: 'hero', x: b.x - 7, y: b.y - 8, w: 22, h: 24 }] : []; },
    // debug hooks for testing: __px.state() reads inspect(); window.GW gives direct control
    _debug: { get G() { return G; }, enterRoom, newGame, setMode, get ctl() { return CTL; }, get hero() { return hero; }, get boss() { return BOSS; } },
  };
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
      // only the screen's own fade (the bar's width transition bubbles up here too)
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
 * The room the initial scene enters first: mirrors gameScene's enter() (?room=, ?demo=1, else the title backdrop),
 * read with the same parser as app.param, so both pick the same room (a miss only costs a bake without the bar).
 */
function firstRoomId() {
  const search = typeof location !== 'undefined' ? String(location.search) : '';
  const r = String(readParam(search, 'room', ''));
  if (r) return Object.prototype.hasOwnProperty.call(ROOMS, r) ? r : 'glade';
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

  // ---- portrait (phones): fill the width -------------------------------------------------------------------------
  // The renderer shows the frame at the largest WHOLE scale that fits (crisp, even pixels). In portrait that can leave
  // wide black side bars (a 780 px wide buffer: scale 1 draws only 480 px). There, when the whole scale
  // wastes more than 10 % of the width, use the exact fitting scale instead (the renderer's sharp-bilinear path).
  // ?scale=<n> pins the scale and turns this off.
  // Measured on the drawing buffer itself (the renderer may cap its resolution below css × dpr, and applies a new size
  // at the start of a frame), so it is re-checked once per frame: two integer compares.
  if (app.renderer && app.renderer.setScale && !app.param('scale', 0) && typeof requestAnimationFrame === 'function') {
    let bw = 0, bh = 0;
    const fit = () => {
      if (canvas.width !== bw || canvas.height !== bh) {
        bw = canvas.width; bh = canvas.height;
        const exact = Math.min(bw / W, bh / H), whole = Math.floor(exact);
        if (bw > 0 && bh > 0) app.renderer.setScale(bh > bw && whole >= 1 && whole / exact < 0.9 ? exact : 0);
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
        if (mode !== 'play') {                 // menus: tap = up / down / confirm; the map closes on any tap
          const act = mode === 'map' ? 'map' : mode === 'ending' ? 'confirm' : fy < 0.33 ? 'up' : fy > 0.67 ? 'down' : 'confirm';
          S.tap(act, 2); continue;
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
