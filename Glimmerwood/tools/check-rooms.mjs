#!/usr/bin/env node
// @ts-check
// Room validator for every stage in game/stages.js. No dependencies: `node tools/check-rooms.mjs [-q]`.
// Prints each error (and a few warnings) and exits with 1 when there is an error, otherwise 0.
//
// Checks: rows of equal length, at least 60x34 tiles; room ids unique across stages, every stage room in ROOMS, the
// stage start exists; a known biome; exits inside the edge, a valid lock, a target room that exists, paired with a
// back exit on the opposite side (k-th with k-th, like main.js goThrough) of the same span, open edge tiles (no '#')
// when unlocked; every character a tile or a known mark (main.js's built-in marks + every stageN/foes.js FOES/BOSSES
// mark), with no plug-in mark clashing with a built-in one or another plug-in; per stage: K count == stage.seeds,
// exactly one A shrine per stage power (def.ability; main.js falls back to 'leap' without one), keys k >= doors D, at least one
// well S; every room with a flame gate G has a brazier Z; escape fields sane (rows in range, start below end, speed > 0,
// a K in the room unless escape.seed === false); every '=' bridge tile has air below it; every stage room reachable from the stage start.
import { STAGES, ROOMS, START_ROOM } from '../game/stages.js';
import { BIOMES, TILE_CHARS, BUILTIN_MARKS } from '../game/core/art.js';
import * as FOES1 from '../game/stage1/foes.js';
import * as FOES2 from '../game/stage2/foes.js';
import * as FOES3 from '../game/stage3/foes.js';

const quiet = process.argv.includes('-q');
/** marks main.js handles itself (art.js BUILTIN_MARKS, the same string main.js checks plug-ins against) */
const BUILTIN = BUILTIN_MARKS;
const OPP = { left: 'right', right: 'left', up: 'down', down: 'up' };
const MIN_W = 60, MIN_H = 34;

/** @type {string[]} */ const errors = [];
/** @type {string[]} */ const warnings = [];
const err = (/** @type {string} */ m) => errors.push(m);
const warn = (/** @type {string} */ m) => warnings.push(m);
/** @type {Record<string, any>} */ const R = ROOMS;

// ---- marks: built-in + plug-ins ------------------------------------------------------------------------------
/** @type {Map<string, string>} mark -> who */
const MARKS = new Map([...BUILTIN].map((c) => [c, 'main.js']));
for (const [file, mod] of [['stage1/foes.js', FOES1], ['stage2/foes.js', FOES2], ['stage3/foes.js', FOES3]]) {
  for (const group of ['FOES', 'BOSSES']) {
    const defs = /** @type {any} */ (mod)[group] || {};
    for (const [k, d] of Object.entries(defs)) {
      const m = d && d.mark;
      if (typeof m !== 'string' || m.length !== 1) { err(`${file} ${group}.${k}: mark must be one character (got ${JSON.stringify(m)})`); continue; }
      if (TILE_CHARS.includes(m)) err(`${file} ${group}.${k}: mark '${m}' is a tile character`);
      const who = `${file} ${group}.${k}`;
      if (MARKS.has(m)) err(`${who}: mark '${m}' clashes with ${MARKS.get(m)}`);
      else MARKS.set(m, who);
    }
  }
}

// ---- registry ------------------------------------------------------------------------------------------------
/** @type {Record<string, number>} */ const stageOfRoom = {};
for (const s of STAGES) {
  for (const id of s.rooms) {
    if (id in stageOfRoom) err(`room id '${id}' is in stage ${stageOfRoom[id]} and stage ${s.id}`);
    stageOfRoom[id] = s.id;
    if (!R[id]) err(`stage ${s.id}: room '${id}' is not in ROOMS`);
  }
  if (!R[s.start]) err(`stage ${s.id}: start room '${s.start}' does not exist`);
  else if (stageOfRoom[s.start] !== s.id) err(`stage ${s.id}: start room '${s.start}' is not one of its rooms`);
}
if (!R[START_ROOM]) err(`START_ROOM '${START_ROOM}' does not exist`);
STAGES.forEach((s, i) => { if (s.id !== i + 1) err(`STAGES[${i}].id is ${s.id}, expected ${i + 1}`); });

// ---- per room ------------------------------------------------------------------------------------------------
/** @param {any} def @param {number} tx @param {number} ty */
const at = (def, tx, ty) => def.rows[ty][tx];
/** @param {any} def @param {string} side @param {number} i  the edge tile i of an exit side */
function edgeTile(def, side, i) {
  const w = def.rows[0].length, h = def.rows.length;
  if (side === 'left') return at(def, 0, i);
  if (side === 'right') return at(def, w - 1, i);
  if (side === 'up') return at(def, i, 0);
  return at(def, i, h - 1);
}
/** @param {string} lock */
function lockOk(lock) {
  if (lock === undefined || lock === 'seeds') return true;
  const m = /^boss(\d+)$/.exec(lock);
  if (m) return +m[1] >= 1 && +m[1] <= STAGES.length;
  return /^flag:.+/.test(lock);
}
const isAir = (/** @type {string} */ c) => c === '.' || c === ' ' || !TILE_CHARS.includes(c);   // a mark stands in air (or water)

/** @type {Record<number, { K: number, k: number, D: number, S: number, A: Record<string, string[]> }>} */
const COUNT = {};
for (const s of STAGES) COUNT[s.id] = { K: 0, k: 0, D: 0, S: 0, A: {} };

for (const [id, def] of Object.entries(R)) {
  const sid = stageOfRoom[id];
  if (!sid) { err(`${id}: not listed in any stage`); continue; }
  const rows = def.rows;
  if (!Array.isArray(rows) || !rows.length) { err(`${id}: no rows`); continue; }
  const w = rows[0].length, h = rows.length;
  let rowsOk = true;
  rows.forEach((r, y) => { if (typeof r !== 'string' || r.length !== w) { err(`${id}: row ${y} is ${r && r.length} wide, row 0 is ${w}`); rowsOk = false; } });
  if (w < MIN_W || h < MIN_H) err(`${id}: ${w}x${h} is smaller than ${MIN_W}x${MIN_H}`);
  if (!rowsOk) continue;
  if (!def.biome || !BIOMES[def.biome]) err(`${id}: unknown biome '${def.biome}' (main.js would bake it as glade)`);
  if (!def.name) warn(`${id}: no name`);

  // characters and counts
  const C = COUNT[sid];
  /** @type {Record<string, number>} */ const n = {};
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const c = rows[ty][tx];
    if (TILE_CHARS.includes(c)) {
      if (c === '=' && ty + 1 < h && !isAir(rows[ty + 1][tx])) err(`${id}: bridge '=' at ${tx},${ty} has '${rows[ty + 1][tx]}' below it, not air`);
      continue;
    }
    if (!MARKS.has(c)) { err(`${id}: unknown character '${c}' at ${tx},${ty}`); continue; }
    n[c] = (n[c] || 0) + 1;
  }
  C.K += n.K || 0; C.k += n.k || 0; C.D += n.D || 0; C.S += n.S || 0;
  if (n.A) {
    const ab = def.ability;
    if (!ab) err(`${id}: has an A shrine but no ability field (main.js falls back to 'leap')`);
    else (C.A[ab] = C.A[ab] || []).push(id + (n.A > 1 ? ` x${n.A}` : ''));
    if (n.A > 1) err(`${id}: ${n.A} A shrines (one room grants one power)`);
  } else if (def.ability) err(`${id}: ability '${def.ability}' but no A shrine`);
  if (n.G && !n.Z) err(`${id}: has flame gates G but no brazier Z (the gates never open)`);
  if (n.M && sid !== 1) warn(`${id}: the Blightmoth mark M outside stage 1`);

  // escape
  if (def.escape) {
    const e = def.escape, sr = e.startRow ?? h - 1, er = e.endRow ?? 2, sp = e.speed || 18;   // as main.js startEscape
    if (!Number.isInteger(sr) || sr < 0 || sr >= h) err(`${id}: escape.startRow ${sr} is outside 0..${h - 1}`);
    if (!Number.isInteger(er) || er < 0 || er >= h) err(`${id}: escape.endRow ${er} is outside 0..${h - 1}`);
    if (!(er < sr)) err(`${id}: escape.endRow ${er} must be above startRow ${sr}`);
    if (!(typeof sp === 'number' && sp > 0)) err(`${id}: escape.speed ${sp} must be > 0`);
    if (!n.K && e.seed !== false) err(`${id}: escape but no K seed (the escape never starts; seed: false starts it on entry)`);
  }

  // currents
  for (const c of def.currents || []) {
    if (!(c.x0 <= c.x1 && c.y0 <= c.y1 && c.x0 >= 0 && c.y0 >= 0 && c.x1 < w && c.y1 < h)) err(`${id}: current ${JSON.stringify(c)} is outside the room or inverted`);
  }

  // exits
  const exits = def.exits || [];
  exits.forEach((/** @type {any} */ x, /** @type {number} */ i) => {
    const tag = `${id}: exit ${i} (${x.side} ${x.from}-${x.to} -> ${x.room})`;
    if (!(x.side in OPP)) { err(`${tag}: bad side`); return; }
    const len = x.side === 'left' || x.side === 'right' ? h : w;
    if (!(Number.isInteger(x.from) && Number.isInteger(x.to) && x.from <= x.to && x.from >= 0 && x.to < len)) { err(`${tag}: span outside 0..${len - 1}`); return; }
    if (!lockOk(x.locked)) err(`${tag}: unknown lock '${x.locked}'`);
    if (!x.locked) for (let t = x.from; t <= x.to; t++) if (edgeTile(def, x.side, t) === '#') { err(`${tag}: edge tile ${t} is '#'`); break; }
    const T = R[x.room];
    if (!T) { err(`${tag}: target room does not exist`); return; }
    // pairing as in main.js goThrough: the k-th exit (same side + target) pairs with the k-th back exit on the opposite side
    const k = exits.slice(0, i).filter((/** @type {any} */ y) => y.side === x.side && y.room === x.room).length;
    const back = (T.exits || []).filter((/** @type {any} */ y) => y.room === id && y.side === OPP[/** @type {'left'} */ (x.side)]);
    const b = back[k];
    if (!b) { err(`${tag}: no ${k + 1}. back exit '${OPP[/** @type {'left'} */ (x.side)]}' in ${x.room}`); return; }
    if (b.to - b.from !== x.to - x.from) err(`${tag}: span ${x.to - x.from + 1} but its back exit in ${x.room} spans ${b.to - b.from + 1}`);
  });
}

// ---- per stage -----------------------------------------------------------------------------------------------
for (const s of STAGES) {
  const C = COUNT[s.id];
  if (C.K !== s.seeds) err(`stage ${s.id}: ${C.K} K seeds, stage.seeds is ${s.seeds}`);
  if (C.k < C.D) err(`stage ${s.id}: ${C.k} keys k for ${C.D} doors D`);
  if (!C.S) err(`stage ${s.id}: no spirit well S`);
  for (const ab of s.abilities) {
    const where = C.A[ab] || [];
    if (where.length !== 1) err(`stage ${s.id}: power '${ab}' has ${where.length} shrines${where.length ? ` (${where.join(', ')})` : ''}`);
  }
  for (const ab of Object.keys(C.A)) if (!s.abilities.includes(ab)) err(`stage ${s.id}: shrine for '${ab}' (${C.A[ab].join(', ')}) is not a power of this stage`);
  // reachability (the map's BFS: exits inside the stage, locks ignored)
  const seen = new Set([s.start]), queue = [s.start];
  while (queue.length) {
    const id = /** @type {string} */ (queue.shift());
    for (const x of (R[id] && R[id].exits) || []) if (stageOfRoom[x.room] === s.id && !seen.has(x.room)) { seen.add(x.room); queue.push(x.room); }
  }
  for (const id of s.rooms) if (!seen.has(id)) err(`stage ${s.id}: room '${id}' is not reachable from ${s.start}`);
}

// ---- report --------------------------------------------------------------------------------------------------
if (!quiet) for (const m of warnings) console.log('warn  ' + m);
for (const m of errors) console.log('ERROR ' + m);
const nRooms = Object.keys(R).length;
if (errors.length) { console.log(`FAIL ${errors.length} error(s) in ${nRooms} rooms`); process.exit(1); }
const per = STAGES.map((s) => `stage ${s.id}: ${s.rooms.length} rooms, ${COUNT[s.id].K} seeds, ${COUNT[s.id].k}/${COUNT[s.id].D} keys/doors`).join('; ');
console.log(`OK ${nRooms} rooms (${per})`);
