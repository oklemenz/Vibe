# Glimmerwood — 2.5D proof of concept ("The Waking Grove")

One demo room in Three.js (no pixel rendering) to feel how far a modern, luminous 2.5D Metroidvania can go in a browser.
Original Glimmerwood world and hero (Lumen, the lantern-moth spirit); genre-inspired, nothing copied from any existing game.

- Play: open `index.html` (works from `file://`), or serve the folder. Build: `./build.sh` (installs three, bundles `src/` into `game.js`).
- Controls: ←/→ or A/D move · Z/Space/↑/W jump (hold = higher, again in the air = double jump, hold while falling = glide)
  · C/Shift dash · against a wall: slide, jump = wall jump · gamepad (A jump, B/RB dash) · touch (left side drag = move,
  right side tap/hold = jump, swipe = dash).
- Autopilot / end-to-end check: `?demo=1` plays the whole room through real input (`src/autopilot.js`; result in
  `POC.demo` = `{ phase, log, done, failed }`, `[demo] … AUTOPILOT OK` on the console). `&speed=3` fast-forwards the sim,
  `&from=<phase>` jumps to a phase. Playwright checks in `tools/pw-*.js` (demo beats, bloom, perf, collision overlay).
- Render scale: capped at 1.5 (high) / 1.25 (mid) / 1 (low) × devicePixelRatio, then lowered in 0.125 steps while frames
  run under ~55 fps (`POC.renderScale`); `?pr=<n>` pins it.
- Debug: `?q=low|mid|high` quality · `globalThis.POC` = the shared context · `POC.input.script.hold('right')` / `.tap('jump')`.

## The room (x grows to the right, y up; Lumen is 1.3 units tall)

| beat | x | what |
|---|---|---|
| 1 Awakening | 0–18 | cinematic: the camera cranes down through the canopy onto Lumen asleep in a glowing bloom; he wakes, the title card fades |
| 2 Glowmoss slope | 0–30 | gentle slopes/steps, tall luminous grass that parts around Lumen, fireflies that drift toward him |
| 3 Root bridge | 30–50 | a gnarled root arch over a chasm; a waterfall far behind; giant bounce caps (mushrooms) that launch him |
| 4 Moonpool | 50–66 | a reflective pool (swim, splash, ripples, glowing fish), light shafts through mist |
| 5 Vine shaft | 66–76 | a tall shaft: wall-slide/wall-jump up between mossy trunks, hanging glowing vines |
| 6 Canopy run | 76–116 | high branches that sway and dip, petals in gusts, spirit orbs to collect, a dash gap |
| 7 Elder Tree | 116–140 | a colossal ancient tree holding a dormant Ember Seed; touching it: THE GROVE WAKES — a wave of light sweeps the room, every plant blooms and glows, music swells, the camera pulls back wide |

## Contracts (all modules get the shared `ctx`; see src/main.js)

- **Units / axes:** world units; play plane z = 0; x right, y up. Fixed step 1/120 s (`ctx.dt`), `ctx.time` seconds.
- **ctx:** `{ THREE, renderer, scene, camera, bus, quality ('low'|'mid'|'high'), params, time, dt, alpha, input, ui, audio, level, hero, fx, view }`.
- **input (done):** `held(a)`, `pressed(a)` (edge since the last step), `axisX()`; actions `left right up down jump dash attack`.
- **bus (done):** `on(type, fn)`, `emit(type, payload)`. Events: `jump airjump walljump land{speed} step dash{dir} glide{on}
  splash{speed} swim collect{kind} bounce bloom brush{vx} intro{phase} wake` — all with `x, y` where they happen.
- **level = createLevel(ctx)** (src/level.js): builds the whole world (geometry, materials, lights, foliage, water) and owns
  interactives. Returns
  `{ solids: [{x,y,w,h}] (AABB, x,y = bottom-left), oneways: [{x,y,w}] (top surfaces), slopes: [{x0,y0,x1,y1}] (walkable lines),
  bouncers: [{x,y,w,power}], water: [{x0,x1,y0,y1}] (y1 = surface), spawn:{x,y}, bounds:{x0,x1,y0,y1},
  cameraZones: [{x0,x1, dist, offY, fov?, lookAhead?}], seed:{x,y}, woken: boolean, wakeT: number,
  windAt(x,y,t) → number, update(dt) }`.
  It reads `ctx.hero` (x, y, vx, vy) for foliage push, orb pickup, bouncers, the seed; emits `collect`, `bounce`, `bloom`.
- **hero = createHero(ctx)** (src/hero.js): the controller + Lumen's body and light. Fields `x, y` (feet centre), `vx, vy`,
  `w = 0.7, h = 1.3`, `facing (±1)`, `grounded`, `wall (-1|0|1)`, `inWater`, `state` (`'sleep'|'wake'|'idle'|'run'|'jump'|'fall'|'wall'|'dash'|'glide'|'swim'`),
  `root` (THREE.Object3D), `light` (THREE.PointLight), `update(dt)`, `bounce(power)` (called by the level), `locked` (true
  during the intro). Emits the movement events.
- **fx = createFX(ctx)** (src/fx.js): GPU particles and trails: ambient life (fireflies, spores, motes in shafts, petals),
  hero trail, bursts for every bus event, the bloom wave. `update(dt)`, `burst(type, x, y, opts)`.
- **view = createView(ctx)** (src/view.js + src/ui.js): camera rig (smooth follow, look-ahead, vertical framing, zone
  blending from `level.cameraZones`, screen shake on events, the intro crane and the wake pull-back) and the post chain
  (render → bloom → grade: ACES, vignette, slight chromatic aberration, film grain, colour lift; depth-of-field feel).
  `update(dt)`, `render(dt)`, `resize(w,h)`, `shake(amount)`. ui: title card, contextual hints, orb counter (DOM in `#ui`).
- **audio = createAudio(ctx)** (src/audio.js): procedural Web Audio: an ambient score that swells at the bloom, ambience
  (wind, water, night insects), sfx for every bus event. Unlocks on the first key/pointer/touch. Never throws headless.

## Rules
- Procedural only: no image, model or sound files (generated canvas textures are fine). Three.js from npm, bundled.
- Classic IIFE bundle (`game.js`) so `index.html` opens by double-click. No `fetch`, no dynamic `import()`.
- 60 fps target on a laptop at `q=high`; `q=mid` for phones (fewer particles, no shadows above 1024, half-res bloom).
