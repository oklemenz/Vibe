// The stages of Glimmerwood: one folder per stage (game/stageN/: rooms, biomes, music, foes) and this registry.
// Room ids are unique across stages; ROOMS merges every stage's rooms, stageOf(roomId) answers which stage a room is in.
// Everything main.js says or draws differently per stage lives in the stage's entry here (add no stage-number literals to
// main.js): the altar's, seed's and sealed exit's looks, the banners, the music, the ending. Its foes and boss are the
// plug-ins of game/stageN/foes.js (`boss` is the BOSSES key of its boss).
import { ROOMS as ROOMS1, START_ROOM as START1 } from './stage1/rooms.js';
import { ROOMS as ROOMS2, START_ROOM as START2 } from './stage2/rooms.js';
import { ROOMS as ROOMS3, START_ROOM as START3 } from './stage3/rooms.js';

/**
 * @typedef {{ title: string, how: string }} Banner
 * @typedef {{ look: 'bark'|'slab', ramp: string, shade: number }} Seal  a sealed down exit: root bark or a stone slab; its burst colour (ramp + shade)
 * @typedef {{ id: number, key: string, name: string, start: string, rooms: string[], seeds: number, seedName: string,
 *   altarName: string, abilities: string[], boss: string, mapTitle: string, goal: string,
 *   altar: 'tree'|'moonwell'|'hearth', seedLook: 'ember'|'tide'|'sun', seedRamp: string, seedShade: number,
 *   seedLight: number[], seedHow?: string, seedDone?: string, altarHint: string,
 *   awakenBanner: Banner, clearBanner?: Banner, clearMusic?: string, seal: Seal, ending?: { title: string, lines: string[] } }} Stage
 */
/** @type {Stage[]} */
export const STAGES = [
  { id: 1, key: 'stage1', name: 'The Glimmerwood', start: START1, rooms: Object.keys(ROOMS1), seeds: 3, seedName: 'EMBER SEED',
    altarName: 'the Elder Tree', abilities: ['leap', 'cling', 'dash'], boss: 'blightmoth', mapTitle: 'MAP OF THE GLIMMERWOOD',
    goal: 'The grove is fading. Find the three Ember Seeds.',
    altar: 'tree', seedLook: 'ember', seedRamp: 'EMBER', seedShade: 3, seedLight: [1, 0.7, 0.3], seal: { look: 'bark', ramp: 'BARK', shade: 3 },
    seedHow: 'Bring it to the Elder Tree in Duskfall Glade.', seedDone: 'All three! Return to the Elder Tree.', altarHint: 'The Elder Tree stirs.',
    awakenBanner: { title: 'THE ELDER TREE AWAKENS', how: 'Its roots part. Descend to the Heart of the Grove.' },
    clearBanner: { title: 'THE BLIGHTMOTH FALLS', how: 'The Heart splits. Its roots plunge into a drowned sea below.' }, clearMusic: 'stage2' },
  { id: 2, key: 'stage2', name: 'The Drowned Reach', start: START2, rooms: Object.keys(ROOMS2), seeds: 4, seedName: 'TIDE SEED',
    altarName: 'the Moonwell', abilities: ['glide', 'slam', 'dive'], boss: 'lurelight', mapTitle: 'MAP OF THE DROWNED REACH',
    goal: 'The roots drink a drowned sea. Find the four Tide Seeds.',
    altar: 'moonwell', seedLook: 'tide', seedRamp: 'CRYSTAL', seedShade: 4, seedLight: [0.4, 0.8, 1], seal: { look: 'slab', ramp: 'STONE', shade: 4 }, altarHint: 'The Moonwell brightens.',
    awakenBanner: { title: 'THE MOONWELL AWAKENS', how: 'Its light pierces the deep. The way to the Maw is open.' },
    clearBanner: { title: 'THE LURELIGHT FALLS', how: 'Moonlight pours UP through every root. The blight burns above.' }, clearMusic: 'stage3' },
  { id: 3, key: 'stage3', name: 'The Ashen Crown', start: START3, rooms: Object.keys(ROOMS3), seeds: 5, seedName: 'SUN SEED',
    altarName: 'the Crown Hearth', abilities: ['tether', 'phase', 'flare'], boss: 'hollow', mapTitle: 'MAP OF THE ASHEN CROWN',
    goal: 'The crown burns above the clouds. Find the five Sun Seeds.',
    altar: 'hearth', seedLook: 'sun', seedRamp: 'GOLD', seedShade: 4, seedLight: [1, 0.88, 0.55], seal: { look: 'slab', ramp: 'STONE', shade: 4 }, altarHint: 'The Crown Hearth flares.',
    awakenBanner: { title: 'THE CROWN HEARTH BURNS', how: 'Its fire climbs the crown. The Hollow Star waits above.' },
    ending: { title: 'DAWN OVER THE THREE WORLDS', lines: ['The Hollow was never a foe: it was every light Lumen took.', 'It folds back into him, and the Crown Hearth kindles.', 'Dawn runs down every root, from the crown to the drowned sea.'] } },
];
{   // room ids are unique across all stages
  /** @type {Record<string, number>} */ const seen = {};
  for (const s of STAGES) for (const id of s.rooms) { if (id in seen) throw new Error(`stages: room id "${id}" is used by stages ${seen[id]} and ${s.id}`); seen[id] = s.id; }
}
/** every room of every stage */
export const ROOMS = { ...ROOMS1, ...ROOMS2, ...ROOMS3 };
export const START_ROOM = START1;
/** @type {Record<string, number>} */
const STAGE_OF = {};
for (const s of STAGES) for (const r of s.rooms) STAGE_OF[r] = s.id;
const STAGE_WARNED = new Set();
/** the stage a room belongs to; an unknown id is warned once and answered with stage 1 @param {string} roomId @returns {Stage} */
export function stageOf(roomId) {
  const n = Object.prototype.hasOwnProperty.call(STAGE_OF, roomId) ? STAGE_OF[roomId] : 0;
  if (n) return STAGES[n - 1];
  if (!STAGE_WARNED.has(roomId)) { STAGE_WARNED.add(roomId); console.warn(`stageOf: unknown room "${roomId}" (taken as stage 1)`); }
  return STAGES[0];
}
/** the stage whose boss is `bossId` (undefined for none) @param {string} bossId */
export function stageOfBoss(bossId) { return STAGES.find((s) => s.boss === bossId); }
