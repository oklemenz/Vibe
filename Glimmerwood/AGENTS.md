# Glimmerwood: technical documentation (AGENTS.md)

This file is for engineers and coding agents who extend the game, for example by adding a stage 4. Everything here was checked against the code. Citations are `file:line` at the time of writing; when a line has moved, search for the function name. **If this file and the code disagree, the code is right: fix this file.** `README.md` is the player-facing text. `DECISIONS.md` holds only the frame spec that pixelcore's `round.mjs` reads.

---

## 1. Overview

Glimmerwood is a pixel Metroidvania in 3 stages, 31 rooms and 9 powers. It runs on the bundled **pixelcore** WebGL2 engine (`engine/`). Every in-game pixel and every sound is procedural: the game loads no image or audio files (the only images are the favicons and PWA icons in `icons/`). The hero is **Lumen**, a lantern-moth spirit.

| # | Stage | Start | Powers | Seeds → altar | Boss |
|---|---|---|---|---|---|
| 1 | The Glimmerwood | `hollow` | leap, cling, dash | 3 Ember Seeds → the Elder Tree (`glade`) | the Blightmoth (`heart`) |
| 2 | The Drowned Reach | `reachgate` | glide, slam, dive | 4 Tide Seeds → the Moonwell (`lanternmire`) | the Lurelight (`maw`) |
| 3 | The Ashen Crown | `ascent` | tether, phase, flare | 5 Sun Seeds → the Crown Hearth (`hearth`) | the Hollow (`hollowstar`) |

**Story arc:**
1. The grove is fading. Lumen gathers Ember Seeds, wakes the Elder Tree and kills the Blightmoth in the Heart of the Grove.
2. The Heart splits open. Its roots plunge into a drowned sea, where Lumen wakes the Moonwell and kills the Lurelight, an abyssal angler.
3. Moonlight pours up through every root: the blight burns above, in the Elder Tree's crown. A moonlight column lifts Lumen into the Ashen Crown.
4. There the Rootforge wakes and floods with lava (the escape). Lumen's own shadow, the Hollow, stalks him as an echo.
5. In the Hollow Star the Hollow eclipses the sun. Once defeated it is not killed: it folds back into Lumen, and dawn runs down every root (`STAGES[2].ending`, game/stages.js:39).

---

## 2. Quick start

| Task | How |
|---|---|
| Build | `./build.sh` runs `npx --yes esbuild@0.24 main.js --bundle --format=iife --target=es2020 --outfile=game.js "$@"` (build.sh:5). Extra flags pass through (`./build.sh --minify`). There is no package.json. **Rebuild after every source edit:** index.html runs only `game.js`. |
| Run (bundle) | Double-click `index.html` (works from `file://`), or `./start.sh` (`python3 -m http.server 8000`) and open http://localhost:8000/index.html |
| Run (sources) | `./start.sh`, then `/dev.html`. It loads `main.js` as an ES module, so there is no build step, but it needs HTTP. |
| Headless | `node ~/.claude/skills/pixelcore/scripts/node-run.mjs main.js --ticks 30`. This runs the ES sources with a DOM stand-in, so no build is needed (§16). |
| Check rooms | `node tools/check-rooms.mjs` validates every room, exit, mark and stage count (§16). Exit 0 = OK. |

**Debug URLs** (more in §16):

| URL | Result |
|---|---|
| `?room=kiln&abil=all` | Straight into play in the `kiln` room with every power |
| `?stage=3` (or `?stage3=1`) | A fresh game at stage 3's start, with the earlier stages done. **It saves at once and overwrites the real save** (`glimmerwood.save.v1`, main.js:104, 2236). |
| `?demo=1` | The stage-1 autopilot |
| `?q=low` | Pins the light tier |
| `?scale=2` | Pins the output scale |
| `?crisp=1` | Pixel-perfect whole-number scale instead of FIT (§14) |
| `?touch=1` | Forces the touch layer |

---

## 3. Project layout

| Path | Role |
|---|---|
| `index.html` | The shipped page. It holds the `#view` canvas, the `#loading` screen and an `#err` box filled by an inline error handler. It loads `game.js` as a classic script. |
| `dev.html` | Same page, but loads `<script type="module" src="main.js">` |
| `main.js` | The whole runtime (~2.5k lines): legend, save state, room build and cache, scene (play, render, HUD, map, screens), loader, screen fit, touch, startup (`(async () => …)()`, main.js:2425) |
| `game.js` | esbuild IIFE bundle of main.js + game/ + engine/ (~2 MB). It is generated, and is meant to be committed with its sources. **Never edit it.** |
| `build.sh`, `start.sh` | Build (esbuild) and a local server on port 8000 |
| `styles.css` | Full-window layout with no `overflow:hidden`, so iOS can collapse its toolbars. Landscape safe-area inset, `image-rendering: pixelated`, loading-screen states, reduced motion. |
| `site.webmanifest`, `icons/` | PWA manifest (fullscreen, landscape) and favicons |
| `game/stages.js` | **Stage registry** `STAGES[]`, the merged `ROOMS`, `START_ROOM`, `stageOf(roomId)`, `stageOfBoss(id)` |
| `game/world.js` | One-line re-export of stages.js. main.js imports from here (main.js:12). |
| `game/core/art.js` | `BIOMES` merge, `TILE_CHARS` and `BUILTIN_MARKS` (shared with main.js, life.js and the validator), `buildGamePalette`, `biomeStack`, `biomeEnv`, `roomStages` (the bake), `RECIPES` |
| `game/core/ramps.js` | Shared ramps (ROCK … UI, LAVA, ASH). A separate module, so stage biome files can import them without a cycle. |
| `game/core/ctl.js` | `createHeroCtl`: the platformer controller with every power |
| `game/core/life.js` | `createWorldLife`: the purely visual living-world layer |
| `game/core/sound.js` | `createSound`: Web Audio SFX, generative music and ambience |
| `game/stageN/rooms.js` | `START_ROOM` and `ROOMS` (ASCII rows) |
| `game/stageN/biomes.js` | `BIOMES1/2/3` and stage-specific ramps |
| `game/stageN/music.js` | `TRACKS1/2/3` (pure data). stage1 also exports the shared `THEME` and the mode helpers. |
| `game/stageN/foes.js` | `FOES` / `BOSSES` plug-ins of every stage (stage 1: crawler, flyer, spitter and the Blightmoth). main.js has no built-in foes. |
| `engine/` | The vendored pixelcore engine. Its only public entry is `engine/pixelcore.js` (ctl.js also imports `engine/phys/mover.js` and `engine/core/math.js`). Treat it as a library. |
| `tools/check-rooms.mjs` | The room validator (`node tools/check-rooms.mjs [-q]`, §16). Node only, no dependencies. |
| `shots/`, `.t0` | Dev output of the pixelcore look rounds (§16), ignored by `.gitignore`. The game never reads them. |
| `.gitignore` | Ignores `.t0`, `shots/` and `.playwright-mcp/` (session output). |

---

## 4. Architecture

### Frame

| Item | Value |
|---|---|
| Frame | `W = 480, H = 270`, `setFrame(W, H)` (main.js:28-29) |
| Tiles | 8 px, so one view is 60×34 tiles |
| Fixed step | `STEP = 1/60` (engine/core/loop.js) |
| Scale | The exact largest scale that keeps 16:9, centred and letterboxed (FIT, §14). `?crisp=1` restores whole-number steps. |
| Palettes | `buildGamePalette()` runs once at module load (main.js:30) |

### Startup (main.js:2425-2556)

1. `LOADER.set(0.08, 'Growing the forest')`.
2. `buildRoomAsync(firstRoomId())` bakes the first room in steps. It needs no GPU, so it runs before the app exists, and the bar moves from 8 % to 82 %.
3. `LOADER.set(0.84, 'Lighting the lanterns')`.
4. `createApp({ seed: 7, input: { preset: 'platformer', extraActions: ['map'], extraKeys, padButtons } })` (main.js:2435).
5. `globalThis.GW`.
6. Auto quality, unless `?q` is set.
7. Screen fit (§14), anti-zoom handlers and the touch layer.
8. `app.start()`.
9. `LOADER.done()` after the first frame.

`firstRoomId()` (main.js:2415) mirrors the room choice of `enter()`, so the pre-baked room is a cache hit. Both resolve `?room` through `knownRoom` (main.js:165): an unknown id warns once and becomes `START_ROOM`. Without a debug param the first bake is `glade`, the title backdrop. Without a `#loading` element (headless `__PX_NODE_RUN__`), every LOADER call is a no-op.

### Room build and cache (main.js:217-295)

- `wetRows(def)` turns a mark that stands in water (water above it, or water on both sides) into `w`/`~` for collision and art. The marks themselves are still parsed from the authored rows.
- `roomPlan(id)` does the following:
  - `parseGrid(wetRows, LEGEND, { exits, seed: hashStr(id) })`;
  - takes the marks from the raw rows;
  - picks the biome; an unknown id warns once (`unknownBiome`, main.js:254) and bakes as `BIOMES.glade`;
  - builds `biomeStack` and `biomeEnv`;
  - calls `roomStages` (the bake recipe).
- `buildRoom` (sync, `bakeScene`) and `buildRoomAsync` (`bakeSceneSteps({ budgetMs: 12 })`, yielding after more than 50 ms) give the same result.
- Both land in `CACHE`, an **LRU of 3 rooms** (main.js:262). A cached room object `R` also caches `pools`, `envDark` and `envLit`.

### Scene and modes

`gameScene(app)` (main.js:319) returns `{ camera, enter, update, render, drawUi, inspect, boxes, _debug }`. The modes are `title | play | pause | map | ending`.

- `update(dt)` runs `play(dt)` only in `play` mode and when no fade-out is running (main.js:2292). It also counts down the touch hint by `dt` (main.js:2251).
- Pause, map and ending freeze the world. LIFE freezes too, because it is updated only from `play`.

### Entering a room (`enterRoom(id, at)`, main.js:436-600)

The steps run in this order:
1. A running escape is lost (`abortEscape`: its seed is un-taken, §8). Then `lifeCall('leave')` and `buildRoom`.
2. The **first** down exit that is still locked is sealed (§6). Only one per room.
3. `createTilemap(cgrid, { exitOpen, breakHits: 1, crumbleDelay: 0.45, crumbleRespawn: 2.5 })`, then saved broken tiles are replayed.
4. Doors `D` and flame gates `G` are stamped SOLID. A survived escape room's lava is turned into crust.
5. Lava runs and veil clusters are collected.
6. `createMoverWorld`, then crushers `R`, lifts `E`, updrafts `U` and the moonlight column.
7. The spawn point: `at`, else the first `P`, else `S`, else (40,200).
8. A **new controller** is built (`createHeroCtl(WORLD, sx, sy, { feel: abilityFeel(...) })`). Velocity and facing carry over.
9. Entities are created from the marks: items, props, braziers, anchors, then foes and bosses through the plug-in mark tables (`FOE_OF_MARK`, `BOSS_OF_MARK`).
10. Pools are computed (`R.pools`, once per cached room).
11. Camera, `dark` env, music (`BOSS.plug.introMusic`, else `roomMusic()` = `def.music || biome.music || 'cave'`) and ambience (`biome.ambience || 'cave'`). The `'cave'` fallbacks are only a safe default: every biome names both.
12. The name toast, and the stage banner the first time a stage is entered (this pushes `stagesSeen` and saves).
13. `lifeCall('enter', LCTX)`.
14. A room with `escape.seed === false` that is not in `G.escaped` starts its escape now (main.js:599).

Respawn, the title backdrop, an altar waking and a boss being cleared all **re-enter the room**, and that is how locks open.

### Play tick order (`play(dt)`, main.js:781-971)

| # | Step |
|---|---|
| 1 | Time, tick, wind |
| 2 | Death timer (a fade, then `respawn`), pause, map |
| 3 | Heal |
| 4 | `WORLD.update` → lifts → crushers → `MAP.update` |
| 5 | Drift, updraft, current |
| 6 | `stage3Pre`: tether attach, veils, moonlight column |
| 7 | `CTL.update`: the input is `IDLE` while healing |
| 8 | `stage3Post`, then `lifeCall('update')` |
| 9 | Slam bounce, `MAP.standOn`, strike, flare charge, bolts, braziers, gates, escape, stage-3 sounds |
| 10 | Hazards, safe ground, falling out of the room |
| 11 | Foes (each through `plug.update`, contact), then the boss (`plug.update`, music, intro roar event, `bossCleared`, contact), then `updateEclipse()` |
| 12 | Doors, shots, items, props (wells, shrines, altars) |
| 13 | First-cave hints, exits (`goThrough`; a running escape is ended or lost first, `escapeExit`), particles, trail, `cam.update`, toast and banner timers |

### Render order (`render(r)`, main.js:2294-2314)

0. `countLights(r)` wraps the renderer's `addLight` once (main.js:1849), and `lightsAdded` is reset: every light added in or near the view this frame is counted for the light budget (§10).
1. Ending lights.
2. Props.
3. `drawRuntimeTiles`: breakables, crumble, lava, veils, seal, `drawFeatures`, `drawStage3`.
4. Items, then every foe and the boss through `plug.draw`.
5. Hero (not on the title screen), then the trail.
6. **LIFE draw** (not on the title screen).
7. Particles and shots, ambient (with the baked crystal lights, which take what is left of the budget), sky wisps, corona, fireflies, water, flash.

`drawUi` (main.js:2315) draws:
- the HUD in play and pause;
- the touch hint in play;
- the title, pause, map or ending screen;
- the fade rect.

---

## 5. Stage system and how to add a stage

### `STAGES[]` fields (game/stages.js:20-40)

| Field | Use |
|---|---|
| `id` | 1-based and consecutive. Code indexes `STAGES[id-1]`. |
| `key` | Folder name. Nothing reads it. |
| `name` | Stage banner (main.js:596) and the ending stats line |
| `start` | Start room. Used for respawn without a well (main.js:738), as the map BFS root, for `?stage=N`, and by `migrate` for a save whose room no longer exists (the start of the furthest stage reached, `reachedStage`, main.js:158). |
| `rooms` | `Object.keys(ROOMSn)`. Builds `stageOf` and limits the map. |
| `seeds` | Seeds the altar needs. **Must equal the stage's `K` count** (today 3/4/5). |
| `seedName`, `seedHow?`, `seedDone?` | Seed pickup banner. The fallbacks are "Bring it to …" and "All N! …" (main.js:1251). |
| `altarName`, `altarHint` | Altar toasts (main.js:934-943) |
| `abilities` | HUD slot order. `ALL_ABILITIES = STAGES.flatMap(s => s.abilities)` (main.js:64). The HUD shows every power of the stages up to the current one, plus any owned (§13). |
| `boss` | Boss id = the `BOSSES` key of the stage's boss plug-in. Lock `bossN` is open once `STAGES[N-1].boss` is in `G.bosses`. The **last** stage's boss ends the game. `migrate` maps the old `bossDead` flag to `STAGES[0].boss`. |
| `mapTitle`, `goal` | Map header. Banner subtitle on stage entry, on a new game and in the demo (`STAGES[0].goal`). |
| `altar` | `'tree'` / `'hearth'` have their own draw code (`drawProp`, main.js:1471, 1494; `drawHearth` 1531). Anything else draws the Moonwell. |
| `seedLook` | `'sun'` / `'tide'` have their own draw code, light included (`drawItem`: sun `[1,0.86,0.5]`, tide `[0.4,0.8,1]`). Anything else draws the ember seed with the ember light `[1,0.7,0.3]`. |
| `seedRamp`, `seedShade` | Seed colour = `RAMPS[seedRamp][seedShade]`. Falls back to EMBER, shade 3 (`seedColor`, main.js:205). The ramp must be exported by art.js. |
| `seal` | Required. `{ look, ramp, shade }`: the look of the stage's sealed down exit (`'bark'` roots, anything else a stone slab; `drawRuntimeTiles`, main.js:1602-1617) and the colour of its burst when it opens (`RAMPS[ramp][shade]`, `sealBurstColor`, main.js:209). Stage 1 `{ 'bark', 'BARK', 3 }`, stages 2 and 3 `{ 'slab', 'STONE', 4 }`. Without it `sealOf` (main.js:207) uses the slab. |
| `awakenBanner` | Required. Shown when the altar wakes. |
| `clearBanner?`, `clearMusic?` | After a **non-final** boss. The fallback banner is "`<NAME>` FALLS". |
| `ending?` | Read only from the **last** stage: `{ title, lines[] }` |

- **Room ids must be unique across all stages:** the block at stages.js:41-44 throws at load (line 43).
- `ROOMS = {...ROOMS1, ...ROOMS2, ...ROOMS3}`, and `START_ROOM = START1`.
- `stageOf(id)` returns **stage 1 for unknown ids** and warns once per id (stages.js:53-58).

### Checklist: adding stage 4

1. **Rooms.** Create `game/stage4/rooms.js` exporting `START_ROOM` and `ROOMS`.
   - Use new ids only.
   - Give every exit a back exit in its target room: the opposite side, the same span (§6).
   - Use only free mark letters (§6).
2. **Registry** (game/stages.js):
   - `import { ROOMS as ROOMS4, START_ROOM as START4 }`;
   - append a `STAGES` entry with `id: 4`;
   - add `...ROOMS4` to the `ROOMS` spread;
   - **move `ending` from stage 3 to stage 4**, and give stage 3 a `clearBanner` and a `clearMusic`;
   - `seeds` must equal the number of `K` marks.
3. **Link from stage 3.** Add an exit from `hollowstar` with `locked: 'boss3'`, and the matching back exit in stage 4's start room.
   - Use a **down** exit: it is sealed until the Hollow dies (§6).
   - Or use an **up** exit: it becomes a moonlight column once open.
   - Then the Hollow's death runs `bossCleared` instead of the ending, because `finishGame` keys on the last stage's boss.
   - Note: hollowstar's existing up exit cannot be reached from inside the room (§18).
4. **Biomes.** Create `game/stage4/biomes.js` exporting `BIOMES4`, and merge it in art.js (`import`, then the `BIOMES` spread at art.js:34). Export any ramp that a `seedRamp` uses. See §10.
5. **Living world.** Add a `case` per biome to life.js `recipeOf`. Without one, the default kit applies.
6. **Music.** Create `game/stage4/music.js` exporting `TRACKS4`.
   - Merge it in sound.js (the import, then `TRACKS` at sound.js:34).
   - Add the ids to `MUSIC_TRACKS`.
   - New ambiences need `AMB`, `ambEvent` and `AMBIENCES` entries (§11).
7. **Foes and bosses.** Create `game/stage4/foes.js` exporting `FOES` and `BOSSES` (§9).
   - Import them in main.js (next to lines 13-15) and append `['stage4', FOES4, BOSSES4]` to `PLUGS` (main.js:25).
   - Add the module to the `FOES1..3` imports and the plug-in loop of `tools/check-rooms.mjs` (lines 16-18, 35), so its marks are known there.
   - Use free marks and unused keys only (§6). The load-time check (main.js:47-59) warns about a clash.
8. **Powers.**
   - Add the ids to the stage's `abilities`.
   - Add an `ICONS` entry (a 7×7 `makeIcon`) and an `ABILITY_INFO` entry (main.js:67-88).
   - Wire the behaviour into `abilityFeel` (main.js:604) and ctl.js, or add a main.js hook.
   - Give the stage's `A` shrine rooms an `ability` field (there is no fallback table; without one the shrine grants `leap`, and the validator reports it).
   - The HUD has no cap: more than 9 slots stack upward in rows of 9 (§13).
   - Consider adding the power to `HELP` and `README.md`.
9. **New looks.** A new `altar` or `seedLook` value needs draw code in main.js `drawProp`/`drawItem`, including its own `addLight` colour. Otherwise it is drawn as the Moonwell or the ember seed, with the ember light.
10. **New tile characters.** Add them to `LEGEND` (main.js:38-43) **and** to `TILE_CHARS` in art.js (art.js:36). main.js, life.js (`TILES`) and the validator import that one string. Live materials must be ≥ 4 so the bake skips them (§10). A new mark that main.js reads itself also goes into `BUILTIN_MARKS` (art.js:39).
11. **Saves.** No migration code is needed: `migrate` deep-merges `abilities`, `altars` and `offered`, and clears `done` for saves that have not beaten the new last boss (§15).
12. **Verify.**
    - Run `node tools/check-rooms.mjs` (§16): it must print `OK`. It covers exit pairing, seed, shrine, key and well counts, marks and reachability from `start` (the map relies on it).
    - Run `./build.sh`, then `?stage=4`.
    - Run the smoke sweep and the stage-1 demo regression (§16).
    - Check palette counts (≤ 224).

---

## 6. Room format

```js
ROOMS[id] = { name, biome, exits: [{ side, from, to, room, locked? }], rows: [...],
              ability?, currents?, dark?, escape?, music? }
```

| Field | Meaning |
|---|---|
| `name` | Toast on entry. Also the map and the pause footer. |
| `biome` | Key into `BIOMES`. An unknown id warns once and bakes as `glade` (`unknownBiome`, main.js:254); the validator reports it. |
| `rows` | Equal-length strings, one char per 8 px tile. The game does not check this (`tools/check-rooms.mjs` does). `parseGrid` pads short rows, but `goThrough` and the map read the width from `rows[0].length`. Sizes run from 60×34 (one view) to 180×40 and 60×90. |
| `exits` | `side` is `left\|right\|up\|down`. `from..to` is the inclusive tile range along that edge (rows for left/right, columns for up/down). `room` is the target. `locked` is optional. |
| `ability` | The power granted by this room's `A` shrine (`shrineAbility`, main.js:66). Every shrine room of every stage sets it (stage 1: leapshrine `leap`, shaft `cling`, dashshrine `dash`). Without it the shrine grants `'leap'`; the validator reports that as an error. |
| `currents` | `[{x0,y0,x1,y1,dx}]`: inclusive tile rectangles. They push a **swimmer** by `dx` px/s (main.js:800-803). |
| `dark` | `true`: ambient ×0.22/×0.3, sun ×0.12, GI sky 0. Lumen's light grows to r124. |
| `escape` | `{ seed?, speed, startRow, endRow }`: rising lava (§8). `seed` unset or `true`: taking a `K` in the room sets it off; `false`: entering the room does. The defaults are speed 18 (`speed \|\| 18`), startRow h-1, endRow 2 (`startEscape`, main.js:1150-1163). |
| `music` | Overrides the biome's music. No room sets it today. |

### Tile legend (main.js:38-43, plus the engine defaults)

| Char | TILE kind | Material | Meaning |
|---|---|---|---|
| `.` and space | EMPTY | 0 | Air. Space comes from the engine's `DEFAULT_LEGEND` (engine/world/grid.js). |
| `#` | SOLID | 1 | Rock |
| `-` | ONEWAY | 1 | Branch or ledge (DOWN+JUMP drops through) |
| `/` `\` | SLOPE_R / SLOPE_L | 1 | 45° slopes |
| `^` | HAZARD | 0 | Thorns |
| `w` / `~` | WATER / WATER_SURFACE | 0 | Water body and surface. Pools are built from `~` runs. |
| `B` | BREAKABLE | 2 | Bramble: only a dash breaks it |
| `X` | BREAKABLE | 3 | Cracked stone: only a slam breaks it |
| `C` | CRUMBLE | 1 | Gives way 0.45 s after you stand on it and comes back after 2.5 s |
| `H` | LADDER | – | Engine default. Supported by ctl.js, unused by any room. |
| `=` | ONEWAY | 4 | Rope bridge (drawn by LIFE) |
| `l` / `v` | HAZARD | 5 / 6 | Lava body and lava surface (drawn by main.js) |
| `V` | SOLID | 7 | Shade-veil: open while phase-dashing |

`TILE_CHARS = '.#-/\\^w~BCXH =lvV'` (art.js:36, imported by main.js, life.js and the validator). **Any other character is a mark**, and the tile under a mark is air (or water, see `wetRows`).

### Marks

| Mark | Effect |
|---|---|
| `P` | Spawn point when entering without a position. Only `hollow` has one. Fallback: `S`, then (40,200). |
| `S` | Spirit well: heals, saves, sets `G.spawn`. 4 s cooldown. |
| `A` | Power shrine (`def.ability`) |
| `T` | Altar of the room's stage. The look comes from `STAGES[].altar`. |
| `K` | Seed of the room's stage |
| `L` | Life cell: `maxHp+1` and a full heal |
| `o` | Spirit orb: +1 energy |
| `k` | Key: `G.keys++` |
| `D` | Key door: the bottom tile of a 3-tall SOLID gate. The two tiles above it must be clear. |
| `G` | Flame gate (3 tall). Opens when every `Z` in the room is lit. |
| `Z` | Brazier |
| `@` | Tether anchor |
| `R` | Crusher: the left tile of a 3-wide piston under the ceiling |
| `E` | Lift: the left tile of a 4-wide deck at its lower stop |
| `U` | Updraft: the bottom-centre tile of a 3-wide column |
| `c` `f` `t` / `M` | Stage-1 crawler, flyer, spitter / the Blightmoth (game/stage1/foes.js) |
| `h` `e` `g` `b` / `N` | Stage-2 toad, eel, shell, bat / the Lurelight |
| `i` `j` `q` `z` / `Y` | Stage-3 imp, golem, harrier, mimic / the Hollow |

- **Free letters for new marks:** `F I J O Q W a d m n p r s u x y`.
- The built-in marks are `BUILTIN_MARKS = 'oLKkASTZ@DGREUP'` (art.js:39).
- The `enterRoom` if-chain matches `o L K k A S T Z @` first, then the plug-in foe marks, then the boss marks. A plug-in mark that collides with one of those nine is shadowed.
- `D G R E U P` are read through `marks.get(...)` outside that chain (main.js:464, 472, 511, 520, 530, 546). A plug-in using one of them is **not** shadowed: it spawns the foe **and** builds the door, gate, crusher, lift, updraft or spawn point.
- The load-time check (main.js:47-59) warns once about each clash: a plug-in key used twice (by two stages, or in both FOES and BOSSES; the later one wins), a mark used by two plug-ins, and a plug-in mark that is a built-in mark or a tile character. The validator reports the same mark clashes as errors.

### Locks (`lockOpen`, main.js:180-188)

| `locked` | Open when |
|---|---|
| (none) | Always |
| `'seeds'` | `G.altars[stageOf(roomId).id]`: the altar of the stage that owns the room |
| `'bossN'` | `STAGES[N-1].boss` is in `G.bosses` |
| `'flag:x'` | `G.flags` includes `x` (set through `ctx.setFlag`). Unused today. |
| anything else | Stays shut and warns once |

- The tilemap closes a shut exit.
- The **first shut `down` exit is sealed** (main.js:445-455; `R.def.exits.find(...)` at 447, one `R.seal`): its columns are filled with `#` from the floor row down. A second locked down exit in the same room gets no floor fill and no seal art (the tilemap still closes it). Its look and burst colour come from the room's stage `seal` (§5): bark in stage 1, a stone slab in later stages.
- An **open `up` exit locked `bossN`** becomes a **moonlight column**: inside its span `vy ≤ -210`. It is disarmed when Lumen arrives from the top, and re-armed once he steps out (main.js:538-542, 987-991).

### Exit pairing and arrival (`goThrough`, main.js:1258-1287)

**Pairing:** the k-th exit with the same side and target pairs with the k-th exit in the target room that leads back here on the opposite side. If there is none, any exit back here is used. If there is no exit back at all, nothing happens (silently).

**Arrival position:**

| Exit side | Arrival |
|---|---|
| left/right | `x = 2` or `tw-10`; y keeps its offset into the span |
| down | Arrives at the target's top (`y = 2`, `vy ≥ 60`) |
| up | Rises out of the target's floor hole at its edge on the facing side: `y = th-20`, `vy = -380`, 0.5 s of drift |

No exit fires while a transition is pending, while Lumen is dead, or while a dead boss is still on screen (main.js:955).

**Rules every room obeys today** (all checked by `tools/check-rooms.mjs`, §16):
- every exit has a back exit of the same span;
- unlocked exit edge tiles are not `#`;
- rows are at least 60×34 and of equal length.

---

## 7. Hero and abilities

### Controller (`game/core/ctl.js`)

`createHeroCtl(world, x, y, { feel, onEvent })` (ctl.js:84) is a copy of `engine/phys/platformer.js`, extended.

- **Feel** = `PLATFORMER_FEEL` + the ctl defaults (ctl.js:86-88) + `opts.feel`. Every key is read each tick (except BODY_W/H), so powers are applied in place: `Object.assign(CTL.feel, abilityFeel())`.
- **Ctl defaults:**

  | Group | Values |
  |---|---|
  | Air jump | `AIR_JUMPS 0`, `AIR_JUMP_SPEED 260` |
  | Dash | `DASH_SPEED 330`, `DASH_TIME 0.17`, `DASH_COOL 0.3` |
  | Glide | `GLIDE_FALL 45`, `GLIDE_RISE 90` |
  | Slam | `SLAM_SPEED 420`, `SLAM_HANG 0.08` |
  | Tether | `TETHER_MIN 20`, `TETHER_MAX 84`, `TETHER_PUMP 330`, `TETHER_REEL 70`, `TETHER_BOOST 110`, `TETHER_VMAX 430`, `TETHER_DAMP 0.12` |

- **Engine values that matter:** body 8×16, RUN_MAX 120, GRAVITY 900, JUMP_SPEED 285, MAX_FALL 300, COYOTE 0.1, INPUT_BUFFER 0.1.
- **main.js passes** `{ SWIM: 1, END_MARGIN: 0, WALL_JUMP_Y: 290, WALL_REACH: 2 }` plus `abilityFeel()` (main.js:547, 604-610).
- **Tick order** (ctl.js:191): tether → dash → slam → slide → walls → ladder → water → run → jump → gravity/glide → wall slide → move.
  - Tether, dash and slam are **exclusive states**: each returns early.
  - Animation priority: `tether > dash > slam > climb > swim > slide/run/idle > wall > glide > jump/fall` (ctl.js:491).
- **Inputs the game sets each tick:** `pl.updraft` (bool) and `pl.current` (px/s).
- **API:**

  | Call | Effect |
  |---|---|
  | `knock(vx,vy,t)` | Stuns, ends dash and slam, drops the tether |
  | `attach` / `release` | Tether on / off |
  | `refresh()` | Refills the air jump and the dash |
  | `endDash`, `endSlam`, `resumeSlam` | End or resume those states |
  | `place(x,y)` | Teleports and drops the tether |

- **Events** (→ `heroEvent`, then LIFE): `jump airjump walljump land drop ladder slide wallslide water stroke dash dashhit glide slam slamland tether`. `dashhit` breaks bramble.
- **Swim:** swimming starts at a water depth of 8 px or more.
  - Without `dive`, Lumen floats and DOWN does not sink him.
  - JUMP near the surface leaps out (vy -240) and refills the air jump and dash. Deeper down, JUMP is a stroke.

### The 9 powers

| id | Name (`ABILITY_INFO`) | Input | Behaviour | Code |
|---|---|---|---|---|
| leap | SPIRIT LEAP | JUMP in the air | 1 air jump, vy -260. Refilled on the ground, by wall slide or wall jump, tether release, pogo, a swim leap. | ctl.js:351-356 |
| cling | BARK CLING | hold toward a wall; JUMP | Wall slide ≤ 55 px/s while holding toward a wall within 2 px. Wall jump vx ±150, vy -290; toward-wall input locked 0.14 s. Sliding refills dash and air jump. | main.js:607, ctl.js:379, 459-468 |
| dash | WIND DASH | dash (C/Shift/L; pad B/RB) | 330 px/s for 0.17 s with no gravity, cooldown 0.3 s, one per airtime. Hitting a wall emits `dashhit` (breaks `B`). Dashing into a **foe or a boss** deals 1 damage (`hitFrom 'dash'`) instead of hurting Lumen. A boss's own i-frames apply; only a clink (its `hit()` refuses the dash) hurts him. | ctl.js:214-229, main.js:869, 883-887 |
| glide | MOTH GLIDE | hold JUMP while falling | Fall ≤ 45 px/s. In an updraft the glider rises toward -90 px/s. An updraft does nothing for a non-glider. | ctl.js:371-377 |
| slam | STONE SLAM | in the air: DOWN + strike | Hangs 0.08 s, then plunges at 420 px/s. Landing breaks the connected `X` (≤ 48 tiles) and keeps plunging. 2 damage in a 44×26 box. Thorns or a foe under the plunge: 2 damage, bounce vy -260, refresh. | ctl.js:231-250, main.js:642-660, 811-819 |
| dive | TIDE DIVE | DOWN in water | Sinks and swims freely, faster swim numbers (sink 110, rise 90, run 90, stroke 160). With dash: `WATER_DASH`. | main.js:608-609 |
| tether | SPIRIT TETHER | dash in the air near `@` | Nearest anchor within `TETHER_REACH = 72` px in line of sight; not grounded, swimming or climbing. Pendulum: rope 20-84 px, UP/DOWN reel, LEFT/RIGHT pump. JUMP releases with vx×1.1, vy = min(vy,0)-110, refilling air jump and dash. Auto-release on a stun, water, ladder or landing. | main.js:211, 974-984, ctl.js:200-212, 421-445 |
| phase | SHADE STEP | dash | Pressing dash (or dashing) opens every `V` in the room. They close again once the dash ends and Lumen is out of every veil. Enemy shots miss while dashing. | main.js:986, 995-1008, 1048-1054, 904 |
| flare | EMBER FLARE | hold strike ≥ 0.45 s, release | Bolt at 250 px/s, life 1.6 s. Homes 3.2 rad/s on a foe within 80 px ahead. 2 damage (`hitFrom 'flare'`); lights braziers; cancels shots. No charge while dashing, slamming, swimming or healing. With flare owned, a plain strike also lights a brazier. | main.js:835, 839-844, 1091-1129 |

**How a power is granted:**
1. Touching an `A` shrine (|dx| < 14, |dy| < 20) whose power is not yet owned sets `G.abilities[k]`.
2. The feel is re-applied, the controller is refreshed and the game saves.
3. The `ABILITY_INFO` banner shows (main.js:925-932).

### Combat and health

| Topic | Rule |
|---|---|
| Strike (`attack`, main.js:824-837) | Active 0.16 s, cooldown 0.28 s; not while dashing or slamming. UP gives an up strike, DOWN in the air a down strike, otherwise a side strike. Boxes: side 26×22, up/down 24×22 (`attackBox`, main.js:1234-1239). 1 damage. Destroys the shots it overlaps. |
| Pogo | A down strike that hits a foe or a hazard: vy -250 and `refresh()` |
| `hurtHero(n, fromX, respawnSafe)` (main.js:716) | Ignored while invulnerable, dead or not in play. Then 1.1 s of invulnerability. Respawn mode (hazards, lava, falling out, squish, escape lava) places Lumen at `hero.safe`. Otherwise knockback ±150, -170. |
| Contact | Foe contact does not hurt while slamming (boss contact has no slam exception). Neither hurts while dashing with dash owned: the foe or boss takes the hit, unless the boss's `hit()` clinks it. After a foe's touch really hurt Lumen, main calls the plug's optional `contact(e, ctx)` (the flyer backs off). |
| Safe ground (main.js:858-860) | Refreshed every 0.25 s while all of these hold: grounded; not near escape lava; not under a crusher; no hazard within 10 px; solid under the body ±4 px; no crumble below. |
| Death | 1.6 s, a fade, then `respawn()`: the last well (`G.spawn`), else the stage `start`, with full hp. Dying mid-escape un-takes that escape's seed and saves (`heroDie`, main.js:729-733). |
| Heal | Hold `interact` on the ground with energy ≥ 3 and hp < max. Every 0.8 s, 3 energy becomes 1 hp. The input is `IDLE` while healing (main.js:788-792). |
| Energy | 6 max. Orb +1; each dead foe drops 2 motes (+1 each). |
| HP | Start `maxHp` is 4. Each life cell adds +1 and heals fully. |

---

## 8. Level features

| Feature | Mark / field | Behaviour | Code (main.js) |
|---|---|---|---|
| Crumble | `C` | Engine `standOn`. Never counts as safe ground. | 820, 858-860 |
| Bramble | `B` | Broken only by `dashhit`: a flood fill of the cluster, ≤ 400 tiles. Saved in `G.broken`. | 662-687 |
| Cracked stone | `X` | Broken only by a slam landing (≤ 48 tiles) | 642-660 |
| Key / door | `k` / `D` | Touching a closed door with `G.keys > 0` uses up a key and opens it for good (`G.doors`) | 463-469, 890-900 |
| Lift | `E` | A 32×6 one-way `createRide`. Rises to 3 tiles under the first solid above. Speed 50, wait 1 s, `start: 'board'`, pingpong. Reset on every room entry. | 519-527 |
| Updraft | `U` | A 3-tile column up to the first solid. Lifts a glider only. | 529-533, 800 |
| Current | `def.currents` | Summed `dx` pushes a swimmer | 800-803 |
| Lava | `l`, `v` | Hazard: 1 damage and back to safe ground. If Lumen is still invulnerable he is lifted out without damage. The surface gives light (`ctx.lightAt`). | 851-856 |
| Crusher | `R` | A 24×16 moving solid. Cycle: wait 1.4 s → tell 0.3 s → fall (2600 px/s², max 480) → down 0.5 s → rise at 46 px/s. Start stagger `-(tx·0.37 mod 2.4)`. A squish does 1 damage, sends a LIFE `boom` and respawns Lumen at safe ground. | 510-517, 550, 1056-1075, 1012-1024 |
| Braziers / flame gates | `Z` / `G` | A bolt, or a strike when flare is owned, lights a `Z` (`G.braziers`). Once every `Z` in the room burns, all its `G` open (`G.gates`). | 470-477, 1077-1090 |
| Veil | `V` | SOLID unless phasing | 1048-1054 |
| Anchor | `@` | Tether point at mark y-4 | 567 |
| Rope bridge | `=` | Static ONEWAY collision. The sag and sway are LIFE visuals only. Creak SFX. | 1026-1041 |
| Dark room | `def.dark` | Env scaled down (see §6). Braziers, flares, lava and Lumen are the light. | 583-588 |
| Escape | `def.escape` | Rising lava, set off by the room's `K` (or by entering, with `seed: false`) unless the room is in `G.escaped`. Details below. | 1145-1232, 1253, 599, 955 |
| Moonlight column | open up exit `bossN` | Lifts Lumen (see §6) | 538-542, 987-991 |
| Seal | the first locked down exit of a room | Filled with floor while locked | 445-455 |

**Escape details** (`startEscape` … `abortEscape`, main.js:1150-1232):
- When it starts:
  - `escape.seed` unset or `true`: taking a `K` in the room (`collect`, main.js:1253). `startEscape` runs **before** that seed's save.
  - `escape.seed === false`: entering the room (main.js:599). No seed is tied to it.
  - It shows the banner THE FORGE WAKES and plays `bossRoar` and `music('escape')`. LIFE gets `escape {on: true, x, y}` and a `quake`.
- **The running escape's seed is never saved** (`ESC_SEED`, main.js:122; `saveGame` filters it out, main.js:123-126). A reload or Save & Quit mid-escape finds the seed back in its room. The seed is saved only once the escape is survived.
- How the lava rises: it waits 1.2 s, then ramps up over 1.5 s, at `speed || 18` px/s.
- Touching the lava (`updateEscape`, main.js:1174):
  - not invulnerable: `lavaHiss` and `hurtHero(1, x, true)`. If the hit kills him, the escape is lost (below). Otherwise he is placed at his safe spot, and `escapeRescue` runs first only if that safe spot is within 24 px of the lava (`hero.safe.y + 16 > ESC.y - 24`, main.js:724);
  - still invulnerable: no damage, `escapeRescue` at once, then he is placed at the safe spot.
  - `escapeRescue` puts the safe spot on the nearest ledge at least 48 px above the lava (else 20 px).
  - If there is no such ledge, the lava resets to its start row and the safe spot becomes the escape's start spot (`ESC.home`: the seed's tile, or where Lumen came in with `seed: false`).
- **Survived** (`endEscape`, main.js:1219), either way:
  - once the lava has risen to `endRow`, a 2.5 s timer runs wherever Lumen is; when it passes, the forge cools if Lumen is alive with his feet more than 4 px above the surface;
  - **or he leaves through an exit the lava never reaches** (`escapeExit`, main.js:1169-1172): an `up` exit, or a side exit wholly above `endRow`, with his feet more than 4 px above the lava.
  - Then the room joins `G.escaped`, the seed is saved with it, and the lava becomes solid crust for good. LIFE gets `escape {on: false, x, y}`.
- **Lost** (`abortEscape`, main.js:1226-1232): death (`heroDie` also saves), any other exit (a `down` exit, a low side exit, or leaving with the feet in the lava), and any other room change (`enterRoom` aborts a running escape: Save & Quit, a debug jump). The seed is un-taken (it waits in its room again), and the next entry starts afresh.
- forgecore uses `{ seed: true, speed: 28, startRow: 88, endRow: 12 }` (game/stage3/rooms.js:423). Both of its exits (up to gearworks, right at rows 4-8 to kiln) are above `endRow`.

---

## 9. Foes and bosses

main.js has **no built-in foes**: every foe and boss of every stage is a plug-in of `game/stageN/foes.js`, created, updated, hit and drawn through the same contract.

### Stage-1 plug-ins (game/stage1/foes.js)

| Mark | Kind | Box | hp | Behaviour |
|---|---|---|---|---|
| `c` | crawler | 14×9 | 2 | Walks at ±22 px/s and follows slopes. Turns at walls, ledges and hazards. |
| `f` | flyer | 12×10 | 2 | Bobs around its home (the mark's tile centre, `y-8` from the mark's foot). Chases at 46 px/s within 96 px when it has line of sight. Retreats 0.6 s after a hit (its `hit()` hook, which never blocks) and 1.6 s after its touch hurt Lumen (its `contact()` hook). |
| `t` | spitter | 12×12 | 3 | Every 2.4 s, if Lumen is within 220 px and in line of sight, it shoots at 80 px/s |
| `M` | **blightmoth** (boss) | 28×22 | 18 | See below |

The stage-1 demo regression (§16) replays these foes tick for tick: changing their numbers or the order of their `ctx.rnd()` calls changes it.

**The Blightmoth:**
- Fields: `introMusic: 'cave'` (its room is quiet until it wakes), `music: false` (main starts no boss music; the moth starts `'boss'` itself at its roar), `sfxHit: 'bossHit'`, `sfxRoar: 'bossRoar'`.
- **intro:** within 200 px it wakes (`awake`). After 0.2 s it roars (`roared`), starts `music('boss')` and shows a toast; after 2.2 s it hovers.
- **hover:** picks fan 33 %, tell→dive 55 %, summon 12 % (only with fewer than 4 flyers alive, else fan).
- **fan:** 3×5 shots, or 4×7 when enraged.
- **dive:** at up to 420 px/s. On landing it is **stuck**, sends a LIFE `quake` (`ctx.event`) and fires 4 (6) arcing shots.
- **summon:** two flyers at points beside it, pushed straight into `ctx.enemies` (not `ctx.spawn`, which would take a mark's foot).
- **enraged** below half hp.
- **death:** sparks while `dieT` runs; `done` at `dieT > 2.6`, then main runs `bossCleared`.

### Plug-in contract (game/stage1/foes.js, game/stage2/foes.js, game/stage3/foes.js)

```js
export const FOES   = { kind: { mark, make(x, y, ctx), update(e, dt, ctx), draw(r, e, ctx), hit?(e, n, dir, ctx), contact?(e, ctx) } };
export const BOSSES = { id:   { mark, name, music?, introMusic?, darkMusic?, sfxHit?, sfxRoar?, make, update, draw, hit? } };
```

**Merging and marks:**
- `PLUGS` (main.js:25) lists `[stage, FOES, BOSSES]` per stage in stage order; main.js:27 merges them into one `FOES` and one `BOSSES` table. A later duplicate key wins.
- The load-time check (main.js:47-59) warns once about a key used twice, a mark used twice and a mark that is a built-in mark or a tile character (§6).
- A FOES mark always beats a BOSSES mark; a built-in mark beats both.

**The foe object:**
- Shape: `{ kind, x, y, w, h, hp, dead, hurt, kb, ph, ... }`.
- `x,y` is the **top-left** of the box. `make` gets the mark tile's **centre-bottom**, and may return null.
- `makeFoe` sets `e.kind = key` and `e.plug = def`, and defaults `hurt` and `ph` to 0 (main.js:419-428).
- `ctx.spawn(kind, x, y)` uses the same path, with `x, y` taken as a mark's centre-bottom too.

**The boss object:**
- main.js sets `kind = bossId = key`, `plug`, `name` (B.name, then def.name, then KEY), `hurt = 0` and `max = maxHp ?? hp` (main.js:574). The BOSSES key is the boss's id everywhere (`G.bosses`, `STAGES[].boss`): main reads only `bossId`, never a plug's own `id`.
- A boss spawns only if its id is not in `G.bosses`.
- The HUD bar shows `BOSS.name` while `awake && !dead`, with fill `hp/(max||maxHp)`.

**Each tick, foe** (main.js:865-873):
- main counts down `hurt` and `clinkT`, then calls `plug.update`.
- The plug advances `e.ph` and moves itself, including knockback by `e.kb` while `hurt > 0.15`.
- Contact is skipped while `e.noContact` is set. A dash (dash owned) hits the foe for 1; otherwise, unless slamming, Lumen is hurt, and if that really hurt him (his i-frames rose) main calls `plug.contact(e, ctx)` when present.
- `e.dead = true` removes the foe with no drop.

**Each tick, boss** (main.js:874-888):
- `hurt` and `clinkT` count down, then `plug.update`.
- The first tick with `awake` plays `plug.music || 'boss2'`; `music: false` plays nothing (the plug starts its own).
- The first tick with `roared` set sends a LIFE `roar` at the boss (all three bosses set `roared` at their intro roar).
- When `dead && done`, `bossCleared` runs once.
- Contact applies while `!dead && awake && st !== 'intro' && !noContact`, with a box inset by 3 px. A dash (dash owned) hits the boss for 1 through `hitEnemy` and Lumen takes nothing (the boss's i-frames can make that dash do nothing at all). Only a clink (`hit()` returned `false`, tracked in `hitBlocked`, main.js:741) lets the body hurt him. Without a dash the body hurts, even during a slam.

**`hit(e, n, dir, ctx)`** is a pre-damage hook; `dir` is −1, 0 or 1.
- Returning `false` blocks the hit: a clink, `clinkT = 0.15`, `hitBlocked = true`. The clink sound (`shellclink`), gold burst and camera kick play only when `clinkT` had run out, so a held clink does not repeat every frame. It still counts for a pogo or slam bounce.
- Otherwise main applies `hp -= n`, `hurt = 0.3`, `kb = dir*120`.
- `hitEnemy` ignores targets with `hurt > 0.12`. Plugs use `hurt = 0.13` for untouchable states with no white flash (the flash shows above 0.15).

**Death:**
- Foe: sfx `enemyDie`, a burst and 2 motes.
- Boss (main.js:762): `bossId` is pushed to `G.bosses` and the game **saves immediately**. Then `enemyDie`, then the death roar `plug.sfxRoar || 'boss2Roar'` (`false` mutes it). **main plays it exactly once; a plug must not roar again on its first dead tick.** LIFE gets a `boom` and a `roar`. Every foe dies and the shots are cleared. Exits are blocked while the boss is dead, until `bossCleared`.

**`ctx.hitFrom`:**

| Source | Value | Damage |
|---|---|---|
| Strike | `'side'` / `'up'` / `'down'` | 1 |
| Slam | `'slam'` | 2 |
| Dash contact | `'dash'` | 1 (foes and bosses) |
| Ember bolt | `'flare'` | 2 |

It is reset to `'side'` after each source.

### `ctx` (CTX, main.js:342-389)

| Field | Meaning |
|---|---|
| `MAP`, `WORLD`, `R` | Live tilemap (the only terrain access), mover world, current room record (`def`, `grid.pxW/pxH`, `pools`, `env`, `biome`) |
| `hero` | `{ body, ctl, inv, dead }`, a fresh object on every read |
| `tick`, `dt`, `hitFrom`, `enemies` | Frame counter, current step, source of the current hit, the live foe list |
| `rnd` | The game's seeded LCG. **Use only this.** |
| `hurtHero(n, fromX)`, `hitEnemy(e, n, dir)` | Damage to Lumen / main's damage routine |
| `shoot(o)` | Pushes a shot with defaults `{ r: 3, g: 0, life: 4 }` |
| `spawn(kind, x, y)` | `makeFoe` plus a push; returns the foe or null. `x, y` is a mark's centre-bottom, as in `make`. |
| `burst(x,y,n,color,spd,g,life)`, `flash(v)`, `banner(t,how,s)`, `toast(t,sub)` | Effects and text |
| `SFX`, `music(name)`, `cam` | Sound; camera (`addTrauma`, `kick`) |
| `Z`, `ramps`, `lin` | Engine depth constants, every colour array exported by art.js, hex→linear |
| `heroHp`, `abilities` | `hero.hp`, `G.abilities` |
| `braziers`, `bolts`, `lavas`, `lights` | Stage-3 lists. `lights` = lit braziers (y-20, r ≤ 88) and bolts (r72). |
| `lightAt(x,y)` | 0..1 lava light (fixed runs until the room is escaped, plus escape lava) |
| `env`, `setEnv(e)`, `resetEnv()` | The current renderer environment |
| `flag(n)`, `setFlag(n)` | Story flags (`setFlag` saves) |
| `event(type, p)` | A LIFE event (purely visual, §12) at `p = { x, y }`, e.g. `'roar'`, `'quake'`, `'boom'`. Optional for plugs: check `if (ctx.event)`. |

**Drawing:** in `draw(r, e, ctx)` use `r.batch`, `r.fx` and `r.addLight` at `ctx.Z.ACTOR`, in whole px. Animate with held steps from `e.ph`.

### Shots

- Fields: `{ x, y, vx, vy, r, g, life, kind?, color? }`.
- Collision uses a fixed **4×4 box**, so `r` is cosmetic. Shots die on solid tiles.
- They miss Lumen while he dashes with `phase`.
- A strike box or an ember bolt destroys them.
- Draw:
  - `kind: 'wave'` is drawn as a floor crest;
  - a shot with a `color` is drawn as a circle of radius `r` with a light;
  - otherwise the default ember dot.

| Kind | Source | Parameters |
|---|---|---|
| (none) | spitter, Blightmoth | Ember dot |
| `bubble` | Lurelight | r3, g220, life 3 |
| `ember` | imp lob | r2, g320, life 3 |
| `wave` | golem and Hollow slams (`shockwaves()`) | Runs both ways along the floor |
| `shadowflare` | Hollow fan | r3, life 3.5, 115 px/s (130 enraged) |

### Stage-2 plug-ins

| Mark | Kind | Box | hp | Behaviour |
|---|---|---|---|---|
| `h` | toad | 12×10 | 3 | Throat-sac tell 0.32 s, then hops in an arc toward Lumen (within 150×90 px). Avoids hazard landings. |
| `e` | eel | 16×6 | 2 | Snaps into the nearest water and never leaves it. Coils 0.38 s, then lunges at 150 px/s at a swimmer within 96 px. `dry` with no water. |
| `g` | shell | 16×10 | 3 | Walks at 14 px/s. Front side strikes clink and knock Lumen back. It can be hurt from above (down strike, slam, feet above it) or from behind. |
| `b` | bat | 10×8 | 2 | Hangs up to 96 px above its mark. Shivers 0.35 s, swoops in a sine arc, returns; cooldown 1.3 s. |
| `N` | **lurelight** (boss) | 40×26 | 24 | See below |

**The Lurelight:**
- Its arena comes from `R.pools`.
- Cycle: `intro` (within 200 px) → `lurk` → `lure` (blinking tell 0.95 s, 0.65 s enraged) → `lunge` (a leaping arc) → `surface`.
- After each lurk cooldown (game/stage2/foes.js:535-539): if enraged, `summonCd <= 0` and fewer than 2 eels are alive, it summons; else it surfaces when `cycle % 3 === 0`, or on a 35 % random roll unless the last attack was already `surface`; else it lures. `surface` fires bubble volleys 2×3, or 3×5 when enraged.
- Enraged: summons 2 eels (7 s cooldown, while fewer than 2 are alive).
- It can be hurt only in `lunge`, `surface` and `summon`.
- `music: 'boss2'`; no `sfxRoar`, so main's default `boss2Roar` is its one death roar (its first dead tick plays only `boss2Splash`).
- `shell.hit` reads only `ctx.hitFrom` for the hit's source (plus the slam state, Lumen's feet and his side); `dir` is just the knockback sign.

### Stage-3 plug-ins

| Mark | Kind | Box | hp | Behaviour |
|---|---|---|---|---|
| `i` | imp | 8×9 | 2 | Hops between ledges and flees within 44 px. Raises an ember (0.45 s tell) and lobs it if Lumen is within 170 px. |
| `j` | golem | 20×22 | 6 | Slow (9 px/s, 16 when aggressive). Raises its fists 0.5 s, then two `wave` shots at 120 px/s (reach 180). Hurt by slam, flare, a down strike, feet above it, from behind, or 0.05-0.9 s after its own slam. Otherwise it clinks. |
| `q` | harrier | 12×8 | 2 | Circles above Lumen. Screeches (aim locks at 0.3 s), dives at 230 px/s at 0.55 s. Hitting terrain stuns it for 0.55 s. |
| `z` | mimic | 8×16 | 99 | Replays Lumen's path 1.2 s behind him (128-slot ring buffer): `wait/form` → `seek` → `echo`. Any accepted hit turns it to `smoke` for 6 s and resets hp. It never dies. |
| `Y` | **hollow** (boss) | 10×18 | 30 | See below |

**The Hollow:**
- Sounds and music: `music: 'boss3'`, `darkMusic: 'boss3dark'`, `sfxHit: 'hollowHit'`, `sfxRoar: 'hollowRoar'`.
- `intro`: within 170×120 px.
- `idle` picks a move that differs from the last one:
  - dash (320/360 px/s);
  - slam (`slamUp → slamHang → slamFall`, waves at 130/150);
  - flare fan(s);
  - tether pull, then swipe;
  - glide feint;
  - blink.
- It can be hurt only in its `VULN` states.
- **Eclipse** at `hp <= maxHp/2`:
  - `B.eclipse = true`;
  - `B.light` eases to 0.12 (back to 1 when dead);
  - `B.vis` comes from Lumen's light, `ctx.lights` and `ctx.lightAt`; only its own draw reads it.
- Death: `fold`, then `done` at `dieT > 3.2`.

### Eclipse in main (`updateEclipse`, main.js:1131-1148)

1. It reads `BOSS.light` (clamped 0..1) and recomputes only when it changes.
2. `f = (1-light)/0.88`, `m = 1-0.94f`.
3. It scales ambient near/far, `sun.intensity`, `gi.sky` and `shafts.intensity` of `R.env` by `m`.
4. Real lights stay. The corona fades with `f`, and a veil at 0.92·f covers the sky (`drawCorona`).
5. The first eclipse tick plays `plug.darkMusic || 'boss3dark'`.

### Boss lifecycle

1. **Spawn** on room entry.
   - Room music: `introMusic || def.music || biome.music || 'cave'`.
   - The Blightmoth's room starts with `'cave'` (its `introMusic`).
2. **Awake:** `plug.music` (`false`: the plug starts its own; the Blightmoth plays `'boss'` at its roar). The intro roar is a LIFE `roar`.
3. **Killing blow:** saved at once; one death roar, LIFE `boom` and `roar`.
4. **Death animation**, then `done`.
5. **`bossCleared`** (main.js:689-703):
   - The last stage's boss runs `finishGame()`: `G.done`, mode `ending`, music `'ending'`, a brighter env.
   - Any other boss: save, re-enter the room where Lumen stands (opening `bossN` locks), the door sfx, `clearMusic`, the seal's burst in `sealBurstColor`, `clearBanner` (else "`<NAME>` FALLS").

---

## 10. Art

### Modules and flow

- `ramps.js` holds the shared ramps.
- `stageN/biomes.js` holds `BIOMESn` plus that stage's own ramps.
- `art.js` merges `BIOMES = {...BIOMES1, ...BIOMES2, ...BIOMES3}` and adds the alias `BIOMES.cave = BIOMES.hollow` (art.js:34, 40). It also exports `TILE_CHARS` (art.js:36) and `BUILTIN_MARKS` (art.js:39), the one copy of the legend characters and built-in marks. It re-exports the shared, stage-1 and stage-3 ramps, but **not the stage-2 ramps**.
- main.js builds `RAMPS` from every colour array that art.js exports (main.js:202-203). These are the plug-ins' `ctx.ramps` and the `seedRamp` / `seal.ramp` lookups.

### Biomes (16 ids + the alias `cave`)

| Stage | id | Look | `trees` (recipe) | open | music / ambience | Rooms |
|---|---|---|---|---|---|---|
| 1 | glade | dusk forest of pines | pine | yes | glade / forest | glade |
| 1 | thorn | dusk forest of thorny trunks | trunk | yes | thorn / forest | thorns |
| 1 | canopy | cold snowy canopy | pine | yes | canopy / wind | canopy |
| 1 | hollow (`cave`) | root cave with crystal specks | roots | no | cave / cave | hollow (as `cave`) |
| 1 | shaft | vertical root shaft, light shafts from above | roots | no | shaft / cave | shaft |
| 1 | grotto | crystal grotto with water | crystal | no | grotto / water | grotto |
| 1 | shrine | stone shrine with crystals | crystal | no | shrine / cave | leapshrine, dashshrine |
| 1 | heart | the grove's heart, thorn caps | roots | no | heart / cave | heart |
| 2 | mire | cavern marsh, glowing fungus caps, hanging roots, deep pools | fungus | no | mire / mire | reachgate, lanternmire, reliquary |
| 2 | temple | flooded sand-gold ruins, pillars, deep blue water, gloss | ruins | no | temple / water | atrium, bellstone, nave |
| 2 | spire | windswept sea-cliff spire under a stormy moonlit sky | cliffs | yes | spire / wind | galecliffs, galespire |
| 2 | abyss | near-black deep cave, faint blue bioluminescence | ribs | no | abyss / deep | depths, maw |
| 3 | cinder | obsidian root caverns over magma, ash, embers | basalt | no | cinder / fire | ascent, kiln, slagfall, embervault |
| 3 | forge | bronze root-machinery: gears, chains, pistons, furnace light | gears | no | forge / forge | phaseshrine, gearworks, forgecore |
| 3 | skyroot | above the clouds at dawn, floating root islands, banners, rope bridges | isles | yes | skyroot / sky | hearth, galebraid, tethershrine, cloudroost |
| 3 | eclipse | black sun with a burning corona in a star void, mirror floor | void | no | eclipse / deep | hollowstar |

### Biome fields (typedef at art.js:21-31)

| Field | Read by / effect |
|---|---|
| Required: `open sky haze glow far(3) mid(3) near(4) rock(≥6) cap capMax key amb ambFar trees crystals snow spores` | Stack, env, palette, terrain |
| `open` | Sky GI and an extra key shaft. Sky wisps need **≥ 8 `sky` tones**. Fireflies need `open` + `spores`. LIFE gives open biomes stronger wind. |
| `trees` | Picks `RECIPES[trees]` (fungus ruins cliffs ribs basalt gears isles void). Stage-1 values (pine, trunk, roots, crystal) use the built-in path. |
| `glowRamp`, `glowColor` | Emitters of every recipe. The recipes fungus, ruins, ribs, basalt, gears, isles and void dereference it **with no fallback**. |
| `water` / `waterKey` | WATER in the palette / the key-lit WATER slice |
| `deepWater`, `waterTones` | Baked deep-water bodies (`bakeWater`) |
| `crystals`, `snow`, `spores` | Emissive speck density (real lights) / snow caps and motes / glow buds (non-recipe biomes only) and fireflies (open biomes only). The mire sets `spores: 0`: as a closed recipe biome it would have no effect; its spores come from life.js `recipeOf('mire')`. |
| `ledge`, `ledgeBody`, `ledgeGrain`, `rockLight`, `strand`, `shafts`, `lava`, `extra`, `env` | Slab ledges, rock material, strands, light shafts, the bake-only lava glow, extra palette ramps, a LightEnv patch |
| `stalk` (mire) | The fungus recipe (art.js:618) and life.js `recipeOf` (life.js:55, the mire reeds) |
| `moon` (spire), `clouds` (skyroot), `stars` + `mirror` (eclipse) | Read only by their own recipes in art.js |
| `music`, `ambience` | main.js:592-593, 602. Every biome names both; main's `'cave'` fallback is only a safe default. `ambience` is one of `AMBIENCES` (sound.js:1155). |

### Budgets

| Budget | Limit | Today |
|---|---|---|
| Palette per biome (`pal-<id>`) | **Throws above 256** (engine buildPalette). 224 is the engine's soft limit (`paletteBudget`), but the game discards that message: check `PALETTE_COUNTS` yourself. | glade 121, thorn 120, canopy 120, hollow 114, shaft 123, grotto 117, shrine 115, heart 117, mire 144, **temple 147** (max), spire 143, abyss 128, cinder 135, forge 140, skyroot 142, eclipse 121 |
| Material rows | 32 (engine `MAT_MAX`, props quantised to 1/16) | 7 after baking all 31 rooms |
| Lights | Engine shows 12 in full (`POINT_BUDGET`) and warns once per dropped light | `LIGHT_BUDGET = 12` (main.js:213) and the caps below |

**The light budget (main.js:1842-1903):**
- `countLights` wraps the renderer's `addLight` once per renderer (tracked in a WeakSet, so a later wrapper by a tool is never wrapped again). It counts every light whose radius reaches the view; `render` resets the count each frame.
- `drawAmbient` runs after the props, items, foes, boss, hero and LIFE have added theirs. The baked crystals then get `clamp(LIGHT_BUDGET - lightsAdded - reserve, 0, MAX_BAKED_LIGHTS)` lights, where `reserve` keeps 1 for the corona and 4 for fireflies (open biomes with `spores`) still to come, and `MAX_BAKED_LIGHTS = 9`.
- The crystals within 40 px of the view are sorted by distance to the view centre when there are more than the cap; the nearest are lit.
- A crystal that falls out of or into the cap fades at `CRYSTAL_FADE = 1/6` per frame (main.js:215) instead of switching at full strength. A crystal first seen in a room starts at its target, so a room never fades in on entry. The weights reset on a room change, and crystals that leave the view are dropped.
- The crystals give way first. Only the corona and fireflies add lights after them, and both are reserved. If the lights before the crystals already pass 12 (a crowded view), the crystals get none and the engine still drops and warns about the rest.

**Light caps in the game (per frame):**

| Source | Cap |
|---|---|
| Lumen | 1 (`important`; r96, r124 in dark rooms) |
| Baked crystals in view | ≤ 9, and only what the budget leaves (above) |
| Lava surface | ≤ 4 (every 72 px) |
| Escape lava | 3 |
| Braziers | ≤ 4 |
| Veils | ≤ 2 |
| Anchors | ≤ 3 |
| Fireflies | ≤ 4 |
| LIFE light kits | ≤ 4 (`maxLights`) |
| Corona | 1 |
| Rope, bolts, shots, props | 1 or 2 each |

### Bake (`roomStages`, art.js:137-420)

- The stages are **sky, far, mid, near, terrain, fore**.
- A recipe supplies `far`, `mid` and `near` (required), and optionally `sky`, `terrain`, `fore` and `rockPattern`.
- The shared terrain pass always runs: rock, caps, strands, boughs/ledges, thorns on `^`, crystals, spore buds (non-recipe only), `R2.terrain`, lava rock, `bakeWater`, occlusion.
- **Live tiles (material ≥ 4: `=`, `l`, `v`, `V`) are never baked as rock.**
  - main.js draws lava and veils.
  - LIFE draws bridges.
  - main.js also draws `B`, `X` and crumble.

### Runtime art in main.js

| Function | Draws |
|---|---|
| `drawProp` / `drawHearth` | Well, shrine, the altar (tree / moonwell / hearth) |
| `drawRuntimeTiles` | Breakables, crumble, lava (EMBER/GOLD, cooled = BLIGHT crust), veils, the exit seal |
| `drawFeatures` | Doors, lifts, updrafts |
| `drawStage3` | Lava lights, escape lava, crushers, braziers, gates, anchors, rope, bolts |
| `drawAmbient`, `drawSkyWisps`, `drawFireflies`, `drawCorona`, `drawWater` | Ambient layers and water |

### Adding a biome

1. Define it in `game/stageN/biomes.js`:
   - use ramps from `rampFrom` and import the shared ones from `../core/ramps.js`;
   - give it a unique id, every required field, `music` and `ambience`;
   - if it is open, give it at least 8 sky tones.
2. Spread it into `BIOMES` in art.js. Export any ramp that stages.js or main.js must reach.
3. Pick a recipe (supply `glowRamp`) or add a `RECIPES` entry.
   - A new entry needs at least `far`, `mid` and `near`.
   - It must skip `run.mat >= 4`.
   - It pushes real lights to `out.crystals`.
4. Add a `case` to life.js `recipeOf`.
5. Music and ambience (§11).
6. Check `PALETTE_COUNTS` ≤ 224.
7. Rooms use `biome: '<id>'`. A typo bakes as glade with one console warning; `tools/check-rooms.mjs` reports it as an error.

---

## 11. Sound

All audio is synthesized live with Web Audio. The engine's audio module is not used: `const SFX = createSound()` (main.js:32). Without an `AudioContext` (Node), it returns a no-op API.

**API:**

| Call | Behaviour |
|---|---|
| `unlock()` | Builds the graph on first use and resumes the context. Called on key, pointer and touch events. |
| `play(name, {pitch, gain, pan})` | Looks up `SFX[name]`, then `SFX[SFX_ALIAS[name]]`. Unknown names do nothing. |
| `music(id)` | An unknown id means silence. A request made before unlock is kept and applied on unlock. |
| `ambience(kind)` | Same pattern |
| `setVolume`, `setMuted`, `muted` | Master gain is `0.5·volume`. The pause menu toggles mute, which is **not saved**. |

**Audio graph:**
- master → compressor → destination.
- Buses: sfx 0.9, music 0.6 (reverb send 0.5), ambience 0.4 (send 0.3).
- Reverb: a convolver with a 2.6 s generated IR.
- The scheduler runs every 100 ms, with a 0.3 s look-ahead (1.5 s when the tab is hidden).

**SFX:**
- Each entry is `SFX[name] = [fn(out, t, pitch), reverbSend]`.
- Voice limits: `LIMITS[name] = [maxVoices, minGap, voiceLen]`, default `[4, 0.03, 0.6]`, plus a global cap of 40 (`play`, sound.js:1083-1110). An alias plays its target's recipe but limits under **its own name**: `LIMITS[name] || LIMITS[target] || LIMITS._`, and its own voice pool and retrigger gap, so a foe's cue never loses a voice to another foe's or Lumen's sound.

| Group | Names |
|---|---|
| Stage 1 / core | jump doublejump land step walljump dash attack hit enemyDie hurt die orb lifecell seed ability save heal bramble crumble splash spit bossHit bossRoar door menu select pause |
| Stage 2 | key lift glide slam slamland dive bubble toad eel shellclink bat lure boss2Roar boss2Hit boss2Splash |
| Stage 3 | tether tetherRelease phase flareCharge flare brazier gate crusher crusherTell lava lavaHiss bridge imp golemSlam shockwave harrier mimic hollowRoar hollowHit eclipse fold |

- Aliases (`SFX_ALIAS`, sound.js:1135): emberLob, golem, harrierDive, mimicForm, mimicDispel, hollowDash, hollowBlink, hollowFlare, hollowSlam, hollowFold, flarehit.
- Stage-3 foes play through `sfx()` (stage3/foes.js:37-39), which passes the name straight to `ctx.SFX.play`, so the aliases resolve as listed (golem→golemSlam, harrierDive→harrier, hollowDash/hollowBlink→phase, hollowFlare→flare, hollowSlam→slamland, …).
- Randomness: stage-1 SFX recipes use `Math.random`. Stage-2 SFX recipes use `srnd` (mulberry32 0x9e1d, sound.js:288), and stage-3 SFX recipes and the stage-3 ambience events (`fire`, `forge`, `sky`) use `s3` (0x3a5c, sound.js:289). Each seeded stage has its own stream, so adding sounds never changes an earlier stage. Still on `Math.random`: the stage-1 and stage-2 ambience events (`forest cave water wind mire deep`, `R = Math.random` at sound.js:942), every bed's event timing (sound.js:932, 1011), the noise buffer and the reverb IR.

**Music engine** (`makePlayer`, `scheduleStep`, sound.js:722-905):
- One step is an eighth note, a bar is 8 steps, and a loop is 8 bars. Randomness is seeded by `cfg.seed`.
- Switching: a 2 s crossfade, reviving a track that is still fading, at most 2 fading players.
- Track fields:
  - **core:** `bpm root seed vol prog chordBars padType padCut padVol bassVol`;
  - **melody:** `theme` + `themeRoot` / `themeType` (else `melType`, else bells), or a generative `scale` + `melRoot` / `density` / `melType`;
  - **drums:** `true` = stage 1's fixed pattern (kick, odd-step hats, snare); a pattern object `{ kick, snare, hat?, fill? }` plays hats only with `hat: 'all'` or `hat: 'odd'` (sound.js:846). boss2 and escape use `'all'`, boss3 `'odd'`, boss3dark none;
  - **layers:** stage-2 layers are documented in stage2/music.js:5-15 and stage-3 layers in stage3/music.js:12-20.
- `THEME` (stage1/music.js) is the 8-bar motif that every stage quotes.

**Tracks (`MUSIC_TRACKS`):**

| Stage file | Tracks |
|---|---|
| stage 1 | title, ending, cave, glade, thorn, canopy, shaft, grotto, shrine, heart, boss |
| stage 2 | mire, temple, spire, abyss, boss2, stage2 (played after the Blightmoth) |
| stage 3 | cinder, forge, skyroot, eclipse, escape, boss3, boss3dark, stage3 (played after the Lurelight) |

**How music is chosen:**

| Situation | Track |
|---|---|
| Room entry | `def.music \|\| biome.music \|\| 'cave'` (`roomMusic`, main.js:602; the `'cave'` is only a safe default) |
| Boss rooms | See §9 |
| Boss awake | `plug.music \|\| 'boss2'`; the Blightmoth (`music: false`) starts `boss` itself at its roar |
| Eclipse | `darkMusic` |
| After a boss | `clearMusic` |
| Escape | `escape`; the room's music returns when it ends |
| Title | `title` |
| Ending | `ending` |

**Ambience beds** (`AMB`): forest, cave, water, wind, mire, deep, fire, forge, sky. Each is filtered noise with an LFO plus random events, with a 1.5 s fade.

**Adding sound:**
- **A track:** add it to `TRACKSn` and `MUSIC_TRACKS`. Ids must be globally unique (a later spread silently wins). New layer fields need code in `scheduleStep`, and must use only its `r1-r3` draws so existing tracks stay deterministic.
- **An SFX:** add an `SFX` entry built from the primitives with its own seeded rng, optionally a `LIMITS` row, and **append the name to `SOUND_NAMES`**.

---

## 12. Living-world layer (game/core/life.js)

LIFE is **purely visual**: collision and progression stay in main.js.

**Structure and seeding:**
- One pixelcore `createLife` per room: one wind, particles (capacity 640), a collider, and `maxLights: 4`.
- It is seeded by `hashStr(room id)`, so new rooms get life without any data changes.

**API (`createWorldLife({ app, W, H })`):**

| Member | What it does |
|---|---|
| `enter(ctx)` | Builds the kits from `R.def.rows` and the biome, then pre-warms them (40 life ticks and 180 particle ticks) |
| `update(dt, ctx)` | Feeds the hero, at most 6 nearby foes and the boss as actors, plus the bridge loads |
| `draw(r, ctx)` | Back pass, front pass, particles, fx, lights, env areas |
| `event(type, p)` | Needs a finite `p.x` and `p.y` |
| `leave()` | Drops the layer |
| `stats()` | Exposed as `inspect().lifeStats` |

**Event types:** `land slam slamland hit dashhit dash roar quake boom crush brazier altar flare hurt jump walljump airjump`.

**Who sends them:** the hero's controller events (`heroEvent`), `hurt`, `hit`, `crush` (a crusher's slam), `brazier`, `flare`, `altar`, and:
- `roar`: a boss's intro roar (the first tick with `BOSS.roared`, main.js:879) and its death (main.js:762);
- `boom`: a boss's death and a crusher squish of Lumen (main.js:550);
- `quake`: the Blightmoth's dive landing (through `ctx.event`) and the forge waking (`startEscape`);
- `escape {on, x, y}`: an escape starts or ends. life.js has no branch for it, so it has no effect today.

**Hook points in main.js:**
- `enterRoom` calls `lifeCall('leave')` first and `lifeCall('enter', LCTX)` last.
- `play()` calls `lifeCall('update')` after the controller.
- `render` calls `lifeCall('draw')`, but not on the title screen.

**Context:** `LCTX` (main.js:404-408). The layer itself is main's `lifeLayer` (main.js:409), which keeps the name `LIFE` free for the colour ramp imported from art.js. life.js reads only `R, MAP, cam, hero, foes, boss, env`.

**Safety:**
- Every public method catches errors. One failure turns the layer off for that room with one warning.
- `lifeCall` never throws.
- LIFE bursts use their own LCG (`rndL`), so the game's `rnd()` sequence is never shifted.

**Grid scan:**
- Floors are `#` with 2 empty tiles above. Ceilings are `#` with 2 empty tiles below. Neither counts if one of those tiles holds a busy mark (`DEGRUZPA`).
- Lava runs and `=` bridge runs are found the same way.
- `TILES` is art.js `TILE_CHARS`, imported (life.js:23).
- Pools come only from `R.pools`, which main.js fills before `lifeCall('enter')`.

**Kits per biome** (`recipeOf`, life.js:53-150):

| Biome | Kit |
|---|---|
| glade, thorn | Grass, vines, birds, petals |
| canopy | Snow sprouts, icicles, birds |
| cave / hollow | Sprouts, roots, moss fringe, bats |
| shaft | Roots, icicle fringe, bats |
| grotto | Glowing crystal beads, bats, glowing fish |
| shrine | Gold insects |
| heart | Thorn roots |
| mire | Reeds, glowing beads, insects, spores |
| temple | Sprouts, moss fringe |
| spire | Tall stiff grass, birds, strong wind |
| abyss | Glowing beads, fish |
| cinder | Ember sprouts, roots, bats, ash, lava embers |
| forge | Chains, ≤ 3 lanterns (real lights), ≤ 3 banners |
| skyroot | Gold grass, roots, birds, petals, 2 banner poles |
| eclipse | Almost still |
| default | Grass and birds if open; sprouts and roots if closed |

**Budgets:** 34 grass patches, 22 hangers, 8 fringes per room. The engine culls kits by view.

**Rope bridges:**
- Each `=` run is a fixed one-way line for collision.
- The drawn deck is a sprung load curve (3 Hz, damping 0.3, -1..3.2 px).
- Two verlet `createSpan` rails; the front rail sits in front of the hero.
- Kicks: land `2+fall/18`, slam 9, jump 1.5.

---

## 13. HUD, map and screens

**HUD** (`drawHud`, main.js:2025-2063):
- 6 energy orbs (CRYSTAL) on the left; `G.maxHp` life orbs on the right, in the `LIFE` colour ramp (green).
- In the middle, the power slots: every power of stages 1..current plus any owned, in `ALL_ABILITIES` order. Unowned icons are dimmed.
  - There is no cap: `HUD_ROW = 9` slots a row (main.js:213). A 10th power starts a new row 10 px higher, each extra row centred on the first, and the heal bar moves up with the rows.
  - The energy and life orbs move outward with the width of the first row (`spread`). With 9 slots the row runs from cx-44 to cx+37, clear of both.
- Top right: the current stage's seed slots in `seedColor`, with the keys below.
- The boss bar shows `BOSS.name` while `awake && !dead`.
- Heal bar, toast and banner. The toast fades in over about 0.27 s from when it was set (`toastSeen`/`toastMax`, main.js:2066-2067) and out over its last 0.5 s.

**Map** (`layoutOf` / `drawMap`, main.js:2076-2128), opened with M, Tab, Select or the MAP button:
- A BFS from `stage.start` through exits inside `stage.rooms`. A room that cannot be reached is not drawn.
- Visited rooms show markers for wells, unclaimed shrines, untaken seeds and life cells, altars and ungot keys.
- A blinking hero dot.
- The footer shows totals from `TOTALS[stage.id]`.

**Title** (`drawTitle`, main.js:2132):
- `GLIMMERWOOD` over a backdrop that pans across `glade`.
- Continue (only when a save exists) and New Game. With a save, New Game asks for confirmation first (§15).
- The `HELP` grid (main.js:90-101) lists one main binding per device. The TOUCH row appears once a touch has happened.

**Pause:** Resume, Sound ON/OFF, Save & Quit to Title. The footer shows the room, deaths and time.

**Ending:** the last stage's `ending` text, one stats line per stage, time and deaths. ENTER is accepted after 3 s.

### 13.1 Input mapping (main.js:2437, engine/core/input.js platformer preset)

| Action | Keys | Pad | Touch (play) |
|---|---|---|---|
| left / right | ←/→, A/D | stick, D-pad | middle band, x < 0.38 / x > 0.62 (hold) |
| up (also jump) | ↑, W | D-pad up | – |
| down | ↓, S | D-pad down | bottom centre (with heal) |
| jump | Z, Space, K (these three also confirm), ↑, W | A (0, also confirm) | top band y < 0.32 |
| attack (strike, flare, slam) | X (also cancel), J | X (2) | middle centre |
| dash (also tether, phase) | C, Left Shift, L | B (1, also cancel), RB (5) | bottom corners (y > 0.80, x < 0.30 or > 0.70) |
| interact = heal (hold) | E, Enter | Y (3), LB (4) | bottom centre |
| map | M, Tab | Select (8) | MAP button |
| pause | Esc, P | Start (9) | II button |

**Touch layer details** (main.js:2471-2550):
- Each finger keeps the edge actions (jump, strike, dash) of the zone it **started** in. Its hold actions follow it.
- In menus a tap on a menu row picks that row and confirms it (`menuTap` and `menuRows`, which mirror where `drawPause`, `drawTitle` and `drawConfirmNew` draw the rows). Beside the rows a tap does nothing in the pause menu and in the new-game question. On the title the old zones still work: top third up, bottom third down, middle confirm ("TAP THE MIDDLE TO START"). In the map any tap closes it; in the ending any tap goes on.
- **Moving a menu row** means updating `menuRows` too, or touch hits the wrong row.
- The first touch shows a 4 s zone hint (`drawTouchHint`), counted down by `dt` in `update` while playing (main.js:2251).
- Anti-zoom: `gesture*` events, double taps within 350 ms and multi-touch moves are blocked.

---

## 14. Screen fit and quality

- **FIT by default:** the frame is always shown at the exact largest scale that keeps its 16:9 aspect ratio, centred, with even bars only on the leftover axis. It follows a window resize smoothly, with no whole-number steps.
- A rAF loop compares the canvas drawing buffer with its last size and calls `renderer.setScale(min(bw/W, bh/H))`, the renderer's sharp-bilinear path (pixels stay sharp; only their edges blend). It measures the buffer itself, because the renderer may cap its resolution below CSS size × DPR.
- `?crisp=1` keeps the pixel-perfect whole-number scale (`setScale(0)`), except in portrait when the whole scale wastes more than 10 % of the width.
- `?scale=<n>` pins the scale and disables the fit.
- Auto quality is on unless `?q` is set.
- Input mapping is unaffected: touch and pointer go through `renderer.clientToView`, which reads the current layout.

## 15. Save state and migration (main.js:103-158)

The save is `localStorage['glimmerwood.save.v1']` = `JSON.stringify(G)`, except that the seed of a running escape (`ESC_SEED`) is left out of `seeds` (`saveGame`, main.js:123-126; §8). Errors are swallowed.

| Field | Default | Meaning |
|---|---|---|
| `room`, `spawn` | `'hollow'`, `null` | Current room; last well `{room,x,y}` |
| `abilities` | all `false` | The 9 powers |
| `seeds`, `orbs`, `lifecells`, `keysGot`, `doors`, `braziers`, `gates` | `[]` | Room-scoped keys `room:ch:tx:ty` |
| `broken` | `[]` | `room:tx:ty` (no char) |
| `escaped` | `[]` | Room ids |
| `altars` / `offered` | per stage id `false` / `0` | Altar awake / seeds offered |
| `bosses` | `[]` | `blightmoth`, `lurelight`, `hollow` |
| `keys` | `0` | Keys in hand |
| `stagesSeen` | `[1]` | Stages whose banner has shown |
| `flags`, `hints`, `visited`, `hintHeal` | `[]` / `false` | Story flags, tutorial toasts, rooms seen (map) |
| `maxHp`, `deaths`, `time`, `done` | `4, 0, 0, false` | `done` = the final ending has played |

- **Not saved:** hp, energy, mute, lifts, foes, crumble tiles, a running escape (and its seed).
- **When it saves:** wells, shrines, altar offerings, seeds, life cells, keys, doors, braziers, boss deaths, the ending, the first entry into a stage (also through `?room=` into a stage-2/3 room), the end of an escape or a death during one, Save & Quit, New Game and `?stage=`. Room transitions, orbs and broken tiles ride along with the next save.
- **`migrate(o)`** lays any old save over `freshState()`:
  - It deep-merges `abilities`, `altars` and `offered`.
  - It converts stage-1 fields (`treeOpen`, a numeric `offered`, `bossDead`).
  - It clears `done` unless the **last** stage's boss is in `bosses`, so a new final stage reopens finished saves.
  - It forces the list fields to be arrays.
  - A `room` the game no longer has warns and becomes the start of the furthest stage reached (`reachedStage`: the last stage whose earlier bosses are all dead). A `spawn` in an unknown room is dropped (main.js:145-146).
  - A seed-set escape room whose `<id>:K:` seed is in `seeds` but which is not in `escaped` is added to `escaped` (main.js:147-152). This repairs saves written before the escape kept its seed out of the save; without it such a save could never run the escape again.
  - Renaming or deleting a room id still loses progress keyed on it (`seeds`, `orbs`, …). **Do not rename room ids.**
- **Continue** enters at `G.spawn` (the last well), or at `G.room` if no well was ever used.
- **New Game** with a save present first asks "START A NEW GAME?" (`confirmNew` / `drawConfirmNew`). "No, keep my save" is the default; up/down or left/right toggles, confirm picks, cancel/pause/map answer No. Only "Yes, start over" overwrites the save. With no save it starts at once.

---

## 16. Debug and testing

### URL parameters (`enter()`, main.js:2212-2248)

**The rule** (main.js:2215-2216, shared by `?room` and `?stage` through `debugStagesDone` / `takeStageSeeds`, main.js:2193-2207): every stage **before** the target stage is fully done. Its powers are granted, its seeds are in `G.seeds` and offered, its altar is awake, its boss is in `G.bosses` and it is in `stagesSeen`. The target stage itself starts fresh unless `seeds=1` is given.

| Param | Effect |
|---|---|
| `room=<id>` | Fresh state, then play in that room, with the rule above. An unknown id warns once (`knownRoom`) and plays in `START_ROOM` (`hollow`). No save is written up front for a stage-1 room. A stage-2/3 room shows its stage banner on entry, which saves at once. Any later save overwrites the real one. Wins over `stage`. |
| `abil=<anything>` | With `room`: every power. String fallback, so even `abil=0` grants them. |
| `have=a,b` | With `room`: adds the listed powers (of any stage) on top of the earlier stages' powers. Unknown ids are ignored. |
| `seeds=1` | With `room`: the room's own stage's seeds are gathered and offered too, so its altar is awake (e.g. `room=reachgate&seeds=1` gives 7 seeds and `altars=1+2`). |
| `bosses=a,b` | With `room`: adds boss ids (e.g. `bosses=lurelight` opens the Maw's column) |
| `at=x,y` | With `room`: `CTL.place` at the body's top-left px |
| `script=<JSON>` | `app.input.script.timeline([...])`. Only with `room` or `stage`. |
| `stage=N`, `stageN=1` | For N ≥ 2: a fresh game at `STAGES[N-1].start` with the rule above, and the stage banner. **Saves immediately.** `stage=1` (or N out of range) is ignored and the title screen shows (`debugStage`, main.js:2343). |
| `demo=1` | Stage-1 autopilot from `hollow` into `thorns`, with the `STAGES[0].goal` banner |
| `q`, `scale`, `crisp`, `touch` | See §14 and §13.1 |
| Engine: `seed paused t cam view nohud nopasses nofx noair baketime env` | Handled by engine/app/app.js. `mute` is parsed there too, but has **no effect** on game audio. |

**Debug URLs overwrite the save on that origin.** Use a private origin or port.

### Hooks

| Hook | Contents |
|---|---|
| `globalThis.GW = { app, scene }` | `GW.scene._debug` has the getters `G enemies doors lifts ctl hero boss` and the calls `enterRoom(id, at)`, `newGame()`, `setMode(m)` |
| `__px.state()` | Returns `inspect()` (main.js:2324): mode, room, x, y, hp, energy, abil, stage, seeds, stageSeeds, altars (the awake altars' stage ids, e.g. `"1+2"`), keys, bosses, bossHp, banner, toast, escape (lava y, -1 none), escaped, lifeStats, … These are also the headless trace fields. |
| `boxes()` | The hero box |

### Scripts (pixelcore, `~/.claude/skills/pixelcore/scripts/`)

- **Headless run:**
  ```
  node node-run.mjs main.js --params "room=forgecore&abil=all" --ticks 400 --trace 10 --fields hp,escape,y [--until "s.room==='kiln'"] [--hold right] [--state] [--json f]
  ```
  Exit codes: 0 ok, 1 threw, 2 bad arguments, 137 hung.
- **Stage-1 demo regression:** `--params demo=1 --ticks 1100 --trace 100 --fields room,x,y,hp` must give:

  | Tick | room | x | hp |
  |---|---|---|---|
  | 100 | hollow | 227 | 4 |
  | 200 | hollow | 378 | 3 |
  | 300 | hollow | 532 | 3 |
  | 400 | glade | 76 | 3 |
  | 600 | glade | 476 | 4 |
  | 900 | glade | 992 | 3 |
  | 1000 | thorns | 56 | 3 |
  | 1100 | thorns | 60 | 3 |

  Drift at any of these ticks means the feel or the level timing changed.
- **Smoke sweep:** for every room, `room=<id>&abil=all --ticks 240` must end in `mode=play` with exit code 0 and no console warning (the load-time plug-in check, unknown biomes, rooms and stages all warn).
- **Screenshots:**
  ```
  node shot.mjs "file:///<abs>/index.html?room=kiln&abil=all" --out shots/kiln.png
  ```
  **Run `./build.sh` first**, because index.html runs the bundle. Avoid the shared default `http://localhost:8080`: it is shared by other projects and its localStorage is shared too. Use `serve.mjs --port <free> --root . --detach` for dev.html.
- **Look rounds:** `round.mjs --start --budget N` writes `.t0` (`<epoch s> <budget min>`). Rounds land in `shots/rounds/rNN/` and `shots/LOG.md`. round.mjs reads `DECISIONS.md` (Deliverable, Anchor, frame spec).

### Room validator (`tools/check-rooms.mjs`)

```
node tools/check-rooms.mjs        # every error and warning; exit 1 on any error, else 0
node tools/check-rooms.mjs -q     # errors only
```

It imports game/stages.js, art.js (`BIOMES`, `TILE_CHARS`, `BUILTIN_MARKS`) and every `stageN/foes.js` directly, so it needs no build and no browser. Today it prints `OK 31 rooms (stage 1: 9 rooms, 3 seeds, 0/0 keys/doors; stage 2: 10 rooms, 4 seeds, 2/2 keys/doors; stage 3: 12 rooms, 5 seeds, 2/2 keys/doors)`. Run it after any room, stage or foe edit.

It checks:
- **Marks:** each plug-in mark is one character, not a tile character, and clashes with no built-in mark or other plug-in mark.
- **Registry:** room ids unique across stages, every stage room in `ROOMS`, each `start` exists and belongs to its stage, `START_ROOM` exists, `STAGES[i].id === i+1`.
- **Each room:**
  - rows of equal length, at least 60×34;
  - a known biome;
  - every character a tile or a known mark;
  - an `A` shrine has an `ability` field (and an `ability` has a shrine), one `A` per room;
  - a room with flame gates `G` has a brazier `Z`;
  - every `=` bridge tile has air below it;
  - currents inside the room;
  - escape fields as `startEscape` reads them (`startRow`/`endRow` in range, end above start, `speed || 18` > 0, a `K` unless `seed: false`).
- **Each exit:** a valid side, a span inside the edge, a known lock (`seeds`, `bossN` with N ≤ the stage count, `flag:…`), no `#` edge tile when unlocked, a target that exists, and a back exit paired as `goThrough` pairs them (k-th with k-th, opposite side) with the same span.
- **Each stage:** `K` count equals `seeds`, exactly one shrine per stage power and no shrine for another stage's power, keys `k` ≥ doors `D`, at least one well `S`, and every room reachable from `start` through exits inside the stage (locks ignored, like the map).
- Warnings: a room without a `name`, the Blightmoth mark `M` outside stage 1.

It does **not** check the clearances needed by `D`, `G`, `E` and `R`, or that cross-stage exits use only `bossN` locks.

---

## 17. Conventions and rules

**pixelcore rules that apply here:**
- **Frame and pixels:** a fixed 480×270 frame and 8 px tiles. Draw at whole px only. The output scale is the exact FIT scale (sharp-bilinear); `?crisp=1` gives pixel-perfect whole-number scales (§14).
- **No bitmaps or sprite sheets:** every sprite, plate and icon is procedural (`makeIcon` strings, batch shapes, the bake). Do not copy another game's art, levels or names.
- **Light is computed** by the engine: deferred 2D light, bloom, haze. Every glow is a real light within the budgets in §10. The palette snaps the result, with one palette per biome.
- **Seeded randomness only**, in game logic and visuals:
  - main.js `rnd()` (an LCG, main.js:302), which plug-ins get as `ctx.rnd`;
  - LIFE's `rndL`;
  - art.js and life.js `rngOf`;
  - room seeds from `hashStr(id)`.

  Never call `Math.random` in logic or art. Audio is the one exception: the stage-1 SFX recipes, the stage-1/2 ambience events, bed timing, the noise buffer and the reverb IR use `Math.random`; the stage-2/3 SFX recipes and the stage-3 ambience events use seeded streams (§11).
- **Fixed tick:** gameplay runs at `STEP = 1/60` and foes animate from `e.ph`. Keep frame-rate-dependent code out of draw functions.
- **file:// build:** the bundle is a classic IIFE script (no top-level await; startup is an async IIFE), so `index.html` opens by double-click. Keep it that way: no `fetch` of local files and no dynamic `import()`.
- **`// @ts-check` + JSDoc** is used in main.js, art.js, ctl.js, life.js, ramps.js, the biome files, game/stage1/foes.js and tools/check-rooms.mjs. It is **not** used in sound.js, stages.js, world.js, the rooms and music files or the stage-2/3 foes files. New modules should use it.

**Code organisation:**
- Per-stage words and looks belong in stages.js, not as stage-number literals in main.js. Per-stage foes and bosses belong in `game/stageN/foes.js`. The few literals left are listed in §18.
- Plug-ins reach the game only through `ctx`: terrain through `ctx.MAP`, randomness through `ctx.rnd`.
- `engine/` is vendored, so do not change it for game needs. ctl.js is the game's own copy of the engine platformer.
- Keep `game.js` in sync (`./build.sh`) and commit the sources it is built from.

---

## 18. Known gaps and open issues

These are real code issues, left unchanged on purpose. Fix them deliberately and run the regression (§16).

**Level design**
- **cloudroost:** the updraft plus air jump plus dash reach the phaseshrine ledge without the tether, so its anchors are optional. This does not break progression.
- **hollowstar:** its only exit (up, to `hearth`) cannot be reached from inside the room (there is no anchor or updraft). This is not a softlock: death goes to the well, and the boss ends the game.
- **Lifts reset** to their lower stop on every room entry.
- **Opened doors** leave no visual trace.

**Stage literals and defaults left in main.js**
- Plug-in defaults: boss music `'boss2'` (main.js:878), boss hit `'boss2Hit'` (756), death roar `'boss2Roar'` (762), dark music `'boss3dark'` (1133). The Lurelight relies on the hit and roar defaults; the other bosses set their own. Every clink plays `shellclink` (749), with no per-plug sound.
- The title backdrop and the default first bake are `'glade'` (main.js:770, 2421), and an unknown biome bakes as `BIOMES.glade`.
- The escape's words (THE FORGE WAKES, The forge cools) and its `bossRoar` cue are in main.js, not in the room's `escape` data.
- The first-cave tutorial hints are keyed on `START_ROOM` and fixed x positions (main.js:946-952).
- The seed lights are per `seedLook` in `drawItem`, not stage data (§5).

**Robustness**
- `stageOf(unknown)` answers stage 1 and warns once. Callers that pass a room id from a save or a URL go through `isRoom` / `knownRoom` first.
- The game does not check row sizes or exit pairing at runtime: run `tools/check-rooms.mjs` (§16).
- Renaming a room id loses the room-scoped keys (`seeds`, `orbs`, `broken`, …) saved under the old id; `migrate` only fixes `room` and `spawn`.
- `tools/check-rooms.mjs` does not check the `D` / `G` / `E` / `R` clearances or the cross-stage lock rule (§16).

**Living-world layer**
- main.js sends `escape {on, x, y}`, but life.js `event()` has no branch for it, so it does nothing.

---

## 19. World reference

`[a-b]` = exit tile range: rows for left/right exits, columns for up/down exits. Sizes are tiles (w×h). The Contents column lists the marks `P S T A K k D L E U @ R Z G` and the bosses; regular foes and orbs are left out.

### Stage 1: The Glimmerwood

Start `hollow` · 3 Ember Seeds · powers leap / cling / dash · boss the Blightmoth (`M`, in `heart`) · 99 orbs, 3 life cells, 7 wells.

| id | Name | Biome | Size | Exits | Contents |
|---|---|---|---|---|---|
| hollow | Rootsleep Hollow | cave | 80×34 | R[23-27]→glade | P |
| glade | Duskfall Glade | glade | 140×34 | L→hollow, R→thorns, U[110-115]→canopy, D[70-74]→heart (`seeds`) | T (Elder Tree), S |
| thorns | Thornway | thorn | 160×34 | L→glade, R→leapshrine | K, S |
| leapshrine | Shrine of Leaping | shrine | 60×34 | L→thorns | A leap, L, S |
| canopy | Snowbough Canopy | canopy | 160×34 | D[10-15]→glade, R[6-10]→shaft | K, L, S |
| shaft | Rootshaft | shaft | 60×80 | L[3-7]→canopy, D[48-53]→grotto | A cling, S |
| grotto | Glimmer Grotto | grotto | 160×40 | U[10-15]→shaft, R[24-28]→dashshrine | K, L, S |
| dashshrine | Shrine of the Swift Wind | shrine | 60×34 | L→grotto | A dash, S |
| heart | Heart of the Grove | heart | 70×34 | U[32-36]→glade, D[50-54]→reachgate (`boss1`) | M |

**Critical path:**
1. hollow → glade → thorns (K) → leapshrine (leap).
2. glade ↑ canopy (K) → shaft (cling) → grotto (K) → dashshrine (dash).
3. Offer 3 seeds at the glade's Elder Tree, which opens `seeds`.
4. heart: kill the Blightmoth, which opens `boss1`, and drop to reachgate.

### Stage 2: The Drowned Reach

Start `reachgate` · 4 Tide Seeds · powers glide / slam / dive · boss the Lurelight (`N`, in `maw`) · 66 orbs, 3 life cells, 9 wells, 2 keys / 2 doors.

| id | Name | Biome | Size | Exits | Contents |
|---|---|---|---|---|---|
| reachgate | Mirefall Descent | mire | 60×50 | U[28-32]→heart, R[40-44]→lanternmire | S, U |
| lanternmire | Lanternmire | mire | 170×40 | L[31-35]→reachgate, L[10-14]→atrium, R[31-35]→galecliffs, R[12-14]→reliquary, D[134-137]→depths, D[90-94]→maw (`seeds`) | T (Moonwell), D, E, S |
| galecliffs | Galewrack Cliffs | spire | 180×40 | L→lanternmire, R→galespire | A glide, U×3, S |
| galespire | Gale Spire | spire | 60×90 | L[81-85]→galecliffs | K, L, U×3, S |
| atrium | Drowned Atrium | temple | 160×40 | R→lanternmire, L[29-31]→bellstone, D[9-12]→nave | k, D, S |
| bellstone | Bellstone Sanctum | temple | 60×34 | R→atrium | A slam, S |
| nave | Sunken Nave | temple | 120×40 | U→atrium, R[30-33]→depths | A dive, K, E, S |
| depths | Gloomwater Depths | abyss | 180×40 | L→nave, U[150-153]→lanternmire | K, k, L, E, S×2, currents |
| reliquary | Moonroot Reliquary | mire | 60×34 | L→lanternmire | K, L, U |
| maw | The Abyssal Maw | abyss | 120×40 | U[52-56]→lanternmire, U[111-114]→ascent (`boss2`, moonlight column) | N |

**Critical path:**
1. reachgate → lanternmire.
2. Collect glide (galecliffs), slam (bellstone), dive (nave) and 4 K (galespire, nave, depths, reliquary). The keys in atrium and depths open the doors in lanternmire and atrium.
3. Offer at the Moonwell, which opens `seeds` down to the maw.
4. Kill the Lurelight, which opens the `boss2` moonlight column up to ascent.

### Stage 3: The Ashen Crown

Start `ascent` · 5 Sun Seeds · powers tether / phase / flare · boss the Hollow (`Y`, in `hollowstar`; its defeat runs the ending) · 68 orbs, 3 life cells, 13 wells, 2 keys / 2 doors.

| id | Name | Biome | Size | Exits | Contents |
|---|---|---|---|---|---|
| ascent | Moonrise Ascent | cinder | 60×64 | D[28-31]→maw, R[6-10]→hearth | S |
| hearth | The Crown Hearth | skyroot | 160×40 | L[27-31]→ascent, L[33-36]→slagfall, R→galebraid, D[86-90]→hollowstar (`seeds`) | T (Crown Hearth), @×2, E, S |
| galebraid | Galebraid Span | skyroot | 180×40 | L→hearth, U[30-33]→tethershrine, R[19-23]→cloudroost | K, @×5, S |
| tethershrine | Shrine of the Bound Light | skyroot | 60×34 | D→galebraid | A tether, L, @×2, S |
| cloudroost | The Cloudroost | skyroot | 60×80 | L[70-74]→galebraid, R[4-8]→phaseshrine | K, @×2, U×2, S |
| phaseshrine | Shrine of the Shade Step | forge | 60×34 | L→cloudroost, R→gearworks | A phase, S |
| gearworks | The Gearworks | forge | 170×40 | L→phaseshrine, D[160-163]→forgecore | k, L, R×4, E, S |
| forgecore | The Rootforge Heart | forge | 60×90 | U[8-11]→gearworks, R[4-8]→kiln | K, @×3, U, S×2, **escape** {28, 88, 12} |
| kiln | The Lightless Kiln | cinder | 150×40 | L→forgecore, R[32-34]→slagfall | A flare, **dark**, k, L, Z×3, G, S |
| slagfall | Slagfall Mere | cinder | 170×40 | L→kiln, R[26-29]→hearth, D[138-141]→embervault | K, D, Z×3, G, @, S×2 |
| embervault | The Embervault | cinder | 100×40 | U→slagfall | K, D, G, Z×2, R×4, S |
| hollowstar | The Hollow Star | eclipse | 80×40 | U[38-42]→hearth | Y, Z×4 |

**Critical path:**
1. ascent → hearth → galebraid (K) ↑ tethershrine (tether).
2. cloudroost (K) → phaseshrine (phase) → gearworks (key) ↓ forgecore (K, survive the escape) → kiln (flare and a key; light 3 Z to open G).
3. slagfall (K) ↓ embervault (K). slagfall loops back to hearth.
4. Offer 5 seeds at the Crown Hearth, which opens `seeds` down to hollowstar.
5. The Hollow: eclipse, fold, then `finishGame()`.

**Totals:** 31 rooms (9 / 10 / 12) · 12 seeds · 9 life cells · 233 orbs · 9 powers · 3 bosses.
