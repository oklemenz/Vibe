# Glimmerwood — decisions

Deliverable: game
Anchor: none

## Frame spec (all three stages)

```
FRAME      480×270 (Lumen 8×16 body, ~10×18 drawn: 6.7 % of the short side); 8 px tiles (60×34 view); exact FIT output scale, 16:9 kept and centred (sharp-bilinear; ?crisp=1 = whole-number scale); scene camera, side view
OPENING VIEW  title over Duskfall Glade (glade); a new game opens in Rootsleep Hollow (hollow); stage 2 opens in Mirefall Descent (reachgate) under the Heart; stage 3 opens in Moonrise Ascent (ascent) above the Abyssal Maw
INPUT      the user's own game: grid (8 px tiles, 60×34 view), palette per biome, Z bands, HUD, fonts, sfx/music style are the authority
PLANES     per biome: sky · far (bg3) · mid (bg2) · near-back (bg1) · SURFACE (play, finish) · FORE/NEAR ink; biomeStack(); darkest dark in fore ink, lightest light in emitters
SHAPES     rock masses from the grid (surface strata); per-biome recipe dressing (pines/trunks/roots/crystals · fungus/ruins/cliffs/ribs · basalt/gears/isles/void), never stamped twice; water bodies; doors, lifts, updraft columns; lava, veils, crushers, braziers, gates, anchors, rope bridges
FORMS      ground: relief strata; trunks/pillars round; caps round; water flat + reflect; the eclipse floor a mirror
MATERIALS  per biome ramps (rock, cap, near, sky); wet stone gloss in the temple; translucent glow caps/stalks in the mire; glossy obsidian/bronze rock in cinder/forge; mirror floor in the eclipse
LIGHT      key per biome (env), spirit fill on the hero (r96, r124 in dark rooms), every glow a real light (crystals, caps, lure, seeds, wells, lava, braziers, flares, lanterns, the corona); dark rooms and the Hollow's eclipse drop the ambient so light is the gameplay
MOTION     wind (one per room), water surface + reflections, living-world kits (grass, vines, chains, banners, critters, ash/embers), rope bridges, updraft streaks, lifts and crushers on fixed tick, rising escape lava, foes on fixed tick
PALETTE    one palette per biome (16 biomes, max 147 colours; keep ≤ 224, 256 throws), common ramps shared, WATER in every stage-2 biome
FORMAT     single-file game.js (esbuild IIFE), index.html from file:// · BANNED: sprite sheets, Math.random in game logic and art (audio is exempt: stage-1 SFX recipes, stage-1/2 ambience events, bed timing, noise buffer and reverb IR use it; stage-2/3 SFX and stage-3 ambience use seeded streams), copying any existing game's art/levels/names · QA: hero at 1×, water reads as water, lava/veils/gates read, doors/lifts read, every boss reads, the eclipse stays readable by Lumen's light
```

Everything else (architecture, contracts, stages, rooms, foes, art, sound, save state, testing, known gaps) is in **AGENTS.md**.
