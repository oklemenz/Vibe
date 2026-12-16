# Glimmerwood

A small pixel Metroidvania in three worlds. Guide Lumen, a little lantern-moth spirit, through 31 connected rooms:
down through a dusk forest, a drowned underworld and up into a burning crown above the clouds. In each world you
gather its seeds, wake its altar and face the creature at its heart: the Blightmoth, the Lurelight and, at last,
the Hollow.

- Play: [Click to Start](./index.html) 
  - open `index.html` in any browser
  - run `./start.sh` and visit http://localhost:8000
- Play 3D demo: [Click to Start](./3d-demo/index.html)

## Controls

| Action | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move | Arrows / A D | Stick / D-pad | Hold left or right side |
| Jump (hold = higher, again in air = double jump) | Z / Space / Up / W | A | Tap top of screen |
| Glide (once found: hold Jump while falling) | hold Z / Space | hold A | Hold top of screen |
| Strike (hold Up / Down to aim) | X / J | X | Tap centre |
| Stone Slam (once found: in the air) | Down + X | Down + X | Bottom centre + tap centre |
| Ember Flare (once found: hold, then release) | hold X | hold X | Hold centre |
| Dash (also: Spirit Tether near an anchor in the air, Shade Step through veils) | C / Shift / L | B / RB | Bottom-left or bottom-right corner |
| Dive (once found: in water) | Down | Down | Hold bottom centre |
| Heal (hold, costs 3 spirit light) | E / Enter | LB / Y | Hold bottom centre |
| Drop through a branch | Down + Jump | Down + A | Hold bottom centre + tap top |
| Map | M / Tab | Select | MAP button |
| Pause (sound on/off is in the pause menu) | Esc / P | Start | II button |

## The game

- Three worlds:
  - The Glimmerwood: 9 rooms, 3 Ember Seeds for the Elder Tree.
  - The Drowned Reach: 10 rooms, 4 Tide Seeds for the Moonwell.
  - The Ashen Crown: 12 rooms, 5 Sun Seeds for the Crown Hearth.
- Nine powers, three per world:
  - Spirit Leap (double jump)
  - Bark Cling (wall slide and wall jump)
  - Wind Dash (breaks bramble walls; dashing into a foe or a boss strikes it)
  - Moth Glide (updrafts lift you)
  - Stone Slam (breaks cracked stone)
  - Tide Dive (swim under water)
  - Spirit Tether (swing from spirit anchors)
  - Shade Step (dash through shade-veils and enemy shots)
  - Ember Flare (a homing bolt that lights braziers)
- Collectibles: 12 seeds, 9 life cells, 233 spirit orbs, keys for sealed gates.
- Along the way:
  - lifts, updrafts, water currents, crumbling ledges, rope bridges, crushers, lava;
  - braziers that open flame gates;
  - a lightless kiln;
  - a forge that floods with rising lava.
- Spirit wells heal you and set your return point. Progress is saved in the browser at wells and whenever you find
  something important.
- Procedural pixel art, 2D lighting and generative music: the game loads no image or sound files (only the page icons are images).


## Credits

- Built with [pixelcore](https://github.com/xikhar/pixelcore), an agent skill for pixel-art games and animations (bundled WebGL2 engine in `engine/`, MIT)
