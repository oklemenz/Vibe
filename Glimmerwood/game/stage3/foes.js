// Stage 3 foes and boss — the Ashen Crown. Same contract as game/stage2/foes.js (AGENTS.md "Foes and bosses").
//
//   FOES   { imp 'i', golem 'j', harrier 'q', mimic 'z' }   BOSSES { hollow 'Y' }
//   each: make(x, y, ctx) (x, y = the mark's centre-bottom px), update(e, dt, ctx), draw(r, e, ctx),
//   hit(e, n, dir, ctx) — a PRE-damage hook (ctx.hitFrom: side/up/down/slam/dash/flare): false = blocked (clink).
//
// Style (matches stages 1-2): dark bodies with glowing accents — ember/furnace light on the crown's creatures, a
// near-black violet for the Hollow and its echoes. Held-step animation from e.ph on the fixed tick, whole-px drawing,
// every attack telegraphed (tell + blink), i-frames via e.hurt, knockback via e.kb. Terrain only through ctx.MAP.
// Seeded: ctx.rnd() only.
//
// The Hollow exposes for main.js:  B.eclipse (bool, phase 2: kill the arena lights), B.light (0..1: the arena
// light level it wants, eases 1 → 0.12 in the eclipse and back to 1 while it folds into Lumen), B.vis (0..1: how
// visible it is right now; read only by its own draw). In the eclipse it is lit only by Lumen's own light and by
// `ctx.lights` ({ x, y, radius }: braziers, flares) or `ctx.lightAt(x, y)` (0..1, lava).
import { Z as Z0 } from '../../engine/pixelcore.js';

const FALLBACK = {
  EMBER: [0x5a1a08, 0xb04812, 0xf08a2a, 0xffc860, 0xfff0c0, 0xfff0c0],
  GOLD: [0x4a3008, 0x9a6a14, 0xe0aa3a, 0xffe08a, 0xfff8e0],
  STONE: [0x1a1828, 0x34304a, 0x545070, 0x7a7698, 0xa8a4c4, 0xd0ccec],
  BLIGHT: [0x08040c, 0x1c0c22, 0x3a1638, 0x5e2448, 0x8a3a5a, 0xb05a78],
  UI: [0x0a0814, 0x241c3c, 0x4a3a70, 0x9a8ac8, 0xf2eaff, 0xffffff],
  BARK: [0x120a18, 0x26142a, 0x40223e, 0x60364e, 0x8a5466, 0xb07a88],
  THORN: [0x16040e, 0x3e0c24, 0x781e40, 0xc04a6c, 0xf8a0b4, 0xffd0dc],
  SPIRIT: [0x24406e, 0x4a7ab8, 0x8cc4f0, 0xcdeeff, 0xffffff, 0xffffff],
  CRYSTAL: [0x0c2448, 0x1a5a96, 0x3aa0e0, 0x8ad8ff, 0xe8fbff, 0xffffff],
};
/** @param {any} ctx @param {string} k @returns {number[]} */
const ramp = (ctx, k) => (ctx && ctx.ramps && ctx.ramps[k]) || FALLBACK[k];
/** @param {any} ctx */
const zActor = (ctx) => (ctx && ctx.Z && ctx.Z.ACTOR != null ? ctx.Z.ACTOR : Z0.ACTOR);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sgn = (v) => (v < 0 ? -1 : 1);
// plays by name; sound.js resolves its SFX_ALIAS names (golem → golemSlam, hollowDash → phase, …) and their LIMITS
/** @param {any} ctx @param {string} name @param {any} [o] */
function sfx(ctx, name, o) {
  if (ctx.SFX && ctx.SFX.play) ctx.SFX.play(name, o);
}
/** @param {any} ctx @param {number} x */
function panOf(ctx, x) { const c = heroC(ctx); return clamp((x - c.x) / 200, -1, 1); }
/** hero centre @param {any} ctx */
function heroC(ctx) {
  const h = ctx.hero, b = h && h.body;
  if (!b) return { x: -9999, y: -9999, b: null, h };
  return { x: b.x + (b.w || 8) / 2, y: b.y + (b.h || 16) / 2, b, h };
}
const heroAlive = (c) => !!(c.b && c.h && !c.h.dead);
/** @param {any} ctx @param {number} x @param {number} y @param {number} w @param {number} h */
const solid = (ctx, x, y, w, h) => ctx.MAP.rectSolid(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
function groundAt(ctx, x, y, w) {
  const xi = Math.floor(x), yi = Math.floor(y), wi = Math.max(1, Math.round(w));
  if (ctx.MAP.rectSolid(xi, yi, wi, 1)) return true;
  return !!(ctx.MAP.oneWayAt && ctx.MAP.oneWayAt(xi, yi, wi));
}
const hazard = (ctx, x, y, w, h) => !!(ctx.MAP.hazardAt && ctx.MAP.hazardAt(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))));
function burst(ctx, x, y, n, c, spd, g, life) { if (ctx.burst) ctx.burst(x, y, n, c, spd, g, life); }
function trauma(ctx, v) { if (ctx.cam && ctx.cam.addTrauma) ctx.cam.addTrauma(v); }
function tickCommon(e, dt) { e.ph += dt; return e.hurt > 0.15; }
function keepIn(e, ctx) {
  const W = ctx.MAP.pxW, H = ctx.MAP.pxH;
  if (!Number.isFinite(e.x)) e.x = e.homeX || 0;
  if (!Number.isFinite(e.y)) e.y = e.homeY || 0;
  e.x = clamp(e.x, 0, W - e.w); e.y = clamp(e.y, -e.h, H);
  if (!Number.isFinite(e.vx)) e.vx = 0;
  if (!Number.isFinite(e.vy)) e.vy = 0;
}
/** per-pixel vertical step with gravity; true when grounded */
function fallStep(e, dt, ctx, g = 600, maxV = 240) {
  e.vy = Math.min(maxV, e.vy + g * dt);
  const dy = e.vy * dt, dir = sgn(dy);
  e.fy = (e.fy || 0) + Math.abs(dy);
  let landed = false;
  while (e.fy >= 1) {
    e.fy -= 1;
    if (dir > 0) {
      if (groundAt(ctx, e.x, e.y + e.h, e.w)) { landed = true; e.fy = 0; break; }
      e.y += 1;
    } else {
      if (solid(ctx, e.x, e.y - 1, e.w, 1)) { e.vy = 0; e.fy = 0; break; }
      e.y -= 1;
    }
  }
  if (dir > 0 && !landed && groundAt(ctx, e.x, e.y + e.h, e.w)) landed = true;
  if (landed) e.vy = 0;
  return landed;
}
/** horizontal step; climbs up to `climb` px; false when blocked */
function walkStep(e, dx, ctx, climb = 2) {
  if (!dx) return true;
  const nx = e.x + dx;
  if (nx < 0 || nx + e.w > ctx.MAP.pxW) return false;
  if (!solid(ctx, nx, e.y, e.w, e.h)) { e.x = nx; return true; }
  for (let up = 1; up <= climb; up++) if (!solid(ctx, nx, e.y - up, e.w, e.h)) { e.x = nx; e.y -= up; return true; }
  return false;
}
/** pushed into a solid (a door stamped shut, a crusher): climb out, else snap home */
function unstick(e, ctx) {
  if (!solid(ctx, e.x, e.y, e.w, e.h)) return;
  for (let up = 1; up <= 24; up++) if (!solid(ctx, e.x, e.y - up, e.w, e.h)) { e.y -= up; return; }
  if (e.homeX != null) { e.x = e.homeX; e.y = e.homeY; }
}
/** simulate a hop: where does a body leaving with (vx, vy) land, and is that safe? */
function planHop(ctx, e, vx, vy, g) {
  let x = e.x, y = e.y; const st = 1 / 60, W = ctx.MAP.pxW;
  for (let i = 0; i < 110; i++) {
    vy += g * st;
    const nx = x + vx * st;
    if (nx < 0 || nx + e.w > W || solid(ctx, nx, y, e.w, e.h)) vx = 0; else x = nx;
    const ny = y + vy * st;
    if (vy < 0) { if (solid(ctx, x, ny, e.w, e.h)) vy = 0; else y = ny; continue; }
    if (groundAt(ctx, x, ny + e.h, e.w) || solid(ctx, x, ny, e.w, e.h)) {
      return { x, y, ok: !hazard(ctx, x - 2, y, e.w + 4, e.h + 4) && y - e.y < 56 };
    }
    y = ny;
  }
  return { x, y, ok: false };
}
/** floor shockwaves both ways from (x, floorY): real shots (low, jumpable) + their own ground-glow visuals in `list` */
function shockwaves(ctx, list, x, floorY, speed, color, reach = 200) {
  sfx(ctx, 'shockwave', { gain: 0.7 });
  for (const d of [-1, 1]) {
    // run along the floor until a wall or the floor ends
    let dist = 0;
    for (; dist < reach; dist += 2) {
      const px = x + d * (dist + 4);
      if (px < 2 || px > ctx.MAP.pxW - 2) break;
      if (solid(ctx, px - 2, floorY - 6, 4, 5)) break;
      if (!groundAt(ctx, px - 1, floorY, 2)) break;
    }
    if (dist < 8) continue;
    const life = dist / speed;
    if (ctx.shoot) ctx.shoot({ x: x + d * 4, y: floorY - 3, vx: d * speed, vy: 0, r: 2, g: 0, life, kind: 'wave', color });
    list.push({ x: x + d * 4, y: floorY, vx: d * speed, life, max: life, color });
  }
}
function tickWaves(list, dt, ctx) {
  for (const w of list) {
    w.x += w.vx * dt; w.life -= dt;
    w.dust = (w.dust || 0) + dt;
    if (w.dust > 0.06 && w.life > 0) { w.dust = 0; burst(ctx, w.x, w.y - 1, 2, ramp(ctx, 'STONE')[3], 40, 200, 0.3); }
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
}
function drawWaves(r, list) {
  if (!list.length || !r.fx) return;
  const fx = r.fx;
  fx.style({ blend: 'add', lit: false, gain: 1.4, z: 0 });
  for (const w of list) {
    const a = clamp(w.life / Math.max(0.01, w.max) * 2, 0, 1), x = Math.round(w.x), y = Math.round(w.y), d = sgn(w.vx);
    fx.tri(x + d * 3, y, x - d * 2, y, x - d * 1, y - 6, w.color, 0.75 * a);
    fx.line(x - d * 14, y - 1, x, y - 1, 1, w.color, 0.35 * a);
    fx.rect(x - 1, y - 3, 2, 2, 0xffffff, 0.5 * a);
  }
}

// ============================================================================================================
// IMP — Cinderling: a small fire imp; hops ledge to ledge, lobs ember arcs, flees when Lumen comes close
// ============================================================================================================
const imp = {
  mark: 'i',
  make(x, y, ctx) {
    return { kind: 'imp', x: x - 4, y: y - 9, w: 8, h: 9, vx: 0, vy: 0, hp: 2, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'idle', t: 0, cd: 0.8 + ctx.rnd(), hopCd: 1 + ctx.rnd(), dir: ctx.rnd() < 0.5 ? -1 : 1,
      homeX: x - 4, homeY: y - 9, squash: 0 };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.squash > 0) e.squash -= dt;
    const c = heroC(ctx), ex = e.x + 4, ey = e.y + 4, dx = c.x - ex, dy = c.y - ey;
    const alive = heroAlive(c), dist = Math.hypot(dx, dy);
    const sees = alive && dist < 170 && ctx.MAP.lineOfSight(ex, ey, c.x, c.y);
    const hop = (dir, big) => {
      const vx = dir * (big ? 95 : 70), vy = big ? -240 : -200, p = planHop(ctx, e, vx, vy, 640);
      if (!p.ok) return false;
      e.st = 'air'; e.t = 0; e.vx = vx; e.vy = vy; e.dir = dir;
      sfx(ctx, 'imp', { pan: panOf(ctx, ex), gain: 0.35, pitch: 1.4 });
      return true;
    };
    if (sliding && e.st !== 'air') walkStep(e, (e.kb || 0) * 0.6 * dt, ctx);
    if (e.st === 'idle') {
      e.vx = 0;
      if (sees) e.dir = sgn(dx);
      e.cd -= dt; e.hopCd -= dt;
      if (!sliding) {
        if (alive && Math.abs(dx) < 44 && Math.abs(dy) < 28 && e.hopCd < 0.6) {      // too close: flee
          if (hop(-sgn(dx), true) || hop(-sgn(dx), false)) e.hopCd = 0.9; else e.hopCd = 0.4;
        } else if (sees && e.cd <= 0) { e.st = 'tell'; e.t = 0; }
        else if (e.hopCd <= 0) {
          // wander ledge to ledge around its mark
          const home = e.homeX - e.x, d = Math.abs(home) > 48 ? sgn(home) : ctx.rnd() < 0.5 ? -1 : 1;
          if (!hop(d, ctx.rnd() < 0.4) && !hop(-d, false)) e.hopCd = 0.6; else e.hopCd = 1.4 + ctx.rnd() * 0.8;
        }
      }
    } else if (e.st === 'tell') {                         // the ember swells overhead and blinks
      e.vx = 0; if (alive) e.dir = sgn(dx);
      if (e.t > 0.45) {
        const T = clamp(dist / 150, 0.6, 1.1), g = 320;
        const vx = clamp(dx / T, -170, 170), vy = clamp((dy - 0.5 * g * T * T) / T, -300, 60);
        if (ctx.shoot) ctx.shoot({ x: ex, y: e.y - 3, vx, vy, r: 2, g, life: 3, kind: 'ember', color: ramp(ctx, 'EMBER')[3] });
        sfx(ctx, 'emberLob', { pan: panOf(ctx, ex), gain: 0.5 });
        e.st = 'throw'; e.t = 0;
      }
    } else if (e.st === 'throw') {
      if (e.t > 0.3) { e.st = 'idle'; e.t = 0; e.cd = 1.5 + ctx.rnd() * 0.8; e.hopCd = Math.min(e.hopCd, 0.5); }
    }
    if (e.st === 'air') {
      if (!walkStep(e, e.vx * dt, ctx, 0)) e.vx = 0;
      if (sliding) walkStep(e, (e.kb || 0) * 0.5 * dt, ctx, 0);
      if (fallStep(e, dt, ctx, 640) && e.t > 0.05) { e.st = 'idle'; e.t = 0; e.vx = 0; e.squash = 0.1; }
    } else {
      if (!groundAt(ctx, e.x + 1, e.y + e.h, e.w - 2)) { e.st = 'air'; e.t = 0; e.vx = 0; }
      else fallStep(e, dt, ctx, 640);
    }
    unstick(e, ctx);
    if (e.y > ctx.MAP.pxH + 8 || hazard(ctx, e.x + 1, e.y + 2, e.w - 2, e.h - 3) && e.st !== 'air') { e.dead = true; burst(ctx, ex, ey, 10, ramp(ctx, 'EMBER')[3], 70, -30, 0.5); }
    keepIn(e, ctx);
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const EMBER = ramp(ctx, 'EMBER'), BARK = ramp(ctx, 'BARK'), GOLD = ramp(ctx, 'GOLD');
    const tell = e.st === 'tell', air = e.st === 'air', blink = tell && Math.floor(e.t * 16) % 2 === 0;
    const sq = e.squash > 0 ? 1 : 0, cx = x + 4, bob = air ? 0 : Math.floor(e.ph * 4) % 2;
    const fl = Math.floor(e.ph * 10) % 3;                 // 3-step flame flicker
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    // legs (tucked in the air)
    if (air) { B.rect(cx - 3, y + 7, 2, 1, BARK[1]); B.rect(cx + 1, y + 7, 2, 1, BARK[1]); }
    else { B.rect(cx - 3, y + 7, 1, 2, BARK[1]); B.rect(cx + 2, y + 7, 1, 2, BARK[1]); }
    // tail with an ember tip
    B.line(cx - d * 3, y + 6, cx - d * 6, y + 4 - bob, 1, BARK[2]);
    // body: a charred coal with glowing cracks
    B.ellipse(cx, y + 5 + sq, 3, 3 - sq * 0.5, 0, hurt ? 0xffffff : EMBER[0]);
    B.circle(cx + d, y + 2 + sq, 2.5, hurt ? 0xffffff : BARK[3]);
    B.tri(cx - 2 + d, y + 0 + sq, cx - 3 + d, y - 3 + sq, cx - 1 + d, y + 0 + sq, BARK[3]);   // horns
    B.tri(cx + 2 + d, y + 0 + sq, cx + 3 + d, y - 3 + sq, cx + 1 + d, y + 0 + sq, BARK[3]);
    B.style({ emis: hurt ? 140 : 90 });
    B.rect(cx - 1, y + 5 + sq, 1, 2, EMBER[2]); B.rect(cx + 1, y + 4 + sq, 1, 2, EMBER[2]); B.rect(cx - 2, y + 7 + sq, 4, 1, EMBER[1]);
    B.rect(cx - d * 6 + (d > 0 ? 0 : -1), y + 3 - bob, 1, 1, EMBER[3]);
    // flame crest
    B.style({ emis: 170 });
    B.tri(cx - 2 + d, y + sq, cx + 3 + d, y + sq, cx + d - fl + 1, y - 5 - (fl === 1 ? 1 : 0) + sq, EMBER[2 + (fl === 2 ? 1 : 0)]);
    B.rect(cx + d, y - 1 + sq, 1, 1, EMBER[4]);
    // eyes
    B.style({ emis: 180 });
    B.rect(cx + d * 2 + (d > 0 ? 0 : -1), y + 2 + sq, 1, 1, GOLD[4]);
    // the ember it is about to lob, held overhead
    let glow = 0.35;
    if (tell || e.st === 'throw') {
      const s = tell ? 1 + Math.min(1, e.t / 0.3) : 1;
      B.style({ emis: 200 });
      if (tell) B.circle(cx + d, y - 5, s, blink ? EMBER[4] : EMBER[3]);
      glow = tell ? (blink ? 1 : 0.7) : 0.5;
      if (r.fx && tell) { r.fx.style({ blend: 'add', lit: false, gain: 1.2, z: 0 }); r.fx.circle(cx + d, y - 5, s + 2, EMBER[2], blink ? 0.5 : 0.3); }
    }
    r.addLight({ x: cx, y: y + 1, color: [1, 0.55, 0.22], intensity: glow + 0.2, radius: 28, kind: 'spark' });
  },
};

// ============================================================================================================
// GOLEM — Forge golem: big, slow, armoured front; fists raised (tell) → ground slam → two shockwaves
// ============================================================================================================
const GW = 20, GH = 22;
const golem = {
  mark: 'j',
  make(x, y, ctx) {
    return { kind: 'golem', x: x - GW / 2, y: y - GH, w: GW, h: GH, vx: 0, vy: 0, hp: 6, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'walk', t: 0, cd: 1, dir: ctx.rnd() < 0.5 ? -1 : 1, clink: 0, waves: [], step: 0,
      homeX: x - GW / 2, homeY: y - GH };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.cd > 0) e.cd -= dt; if (e.clink > 0) e.clink -= dt;
    tickWaves(e.waves, dt, ctx);
    const M = ctx.MAP, c = heroC(ctx), ex = e.x + GW / 2, dx = c.x - ex, dy = c.y - (e.y + GH / 2);
    const alive = heroAlive(c), aggro = alive && Math.abs(dx) < 130 && Math.abs(dy) < 48;
    if (sliding) walkStep(e, (e.kb || 0) * 0.15 * dt, ctx, 2);      // heavy: barely budges
    if (e.st === 'walk') {
      if (aggro && sgn(dx) !== e.dir && e.t > 0.5) { e.dir = sgn(dx); e.t = 0; }
      const sp = (aggro ? 16 : 9) * e.dir * dt;
      const front = e.dir > 0 ? e.x + GW : e.x - 1;
      const ledge = !groundAt(ctx, front, e.y + GH, 1) && !groundAt(ctx, front, e.y + GH + 3, 1);
      const haz = hazard(ctx, clamp(front - (e.dir > 0 ? 0 : 3), 0, M.pxW - 4), e.y, 4, GH + 2);
      if (!sliding && !(aggro && Math.abs(dx) < 20)) {
        if (ledge || haz || !walkStep(e, sp, ctx, 3)) { if (!aggro) e.dir = -e.dir; }
        else if (!groundAt(ctx, e.x + 2, e.y + GH, GW - 4)) for (let i = 0; i < 3 && !groundAt(ctx, e.x + 2, e.y + GH, GW - 4); i++) e.y += 1;
      }
      // heavy footfalls
      const stp = Math.floor(e.ph * 2.2);
      if (stp !== e.step) { e.step = stp; if (Math.abs(dx) < 220) { sfx(ctx, 'golem', { pan: panOf(ctx, ex), gain: 0.25, pitch: 0.55 }); } }
      if (aggro && Math.abs(dx) < 64 && e.cd <= 0 && !sliding) { e.st = 'raise'; e.t = 0; e.dir = sgn(dx); }
    } else if (e.st === 'raise') {                        // the tell: fists up, furnace blazing, 0.5 s
      if (e.t > 0.5) {
        e.st = 'slam'; e.t = 0;
        const fx = ex + e.dir * 8, fy = e.y + GH;
        shockwaves(ctx, e.waves, fx, fy, 120, ramp(ctx, 'EMBER')[3], 180);
        sfx(ctx, 'golemSlam', { pan: panOf(ctx, ex) }); trauma(ctx, 0.45);
        burst(ctx, fx, fy - 2, 16, ramp(ctx, 'STONE')[3], 90, 300, 0.5);
        burst(ctx, fx, fy - 2, 10, ramp(ctx, 'EMBER')[3], 80, 120, 0.4);
      }
    } else if (e.st === 'slam') {                         // fists buried: open to strikes from the front too
      if (e.t > 0.9) { e.st = 'walk'; e.t = 0; e.cd = 1.6 + ctx.rnd() * 0.6; }
    }
    fallStep(e, dt, ctx, 600, 220);
    unstick(e, ctx);
    if (e.y > M.pxH + 8) e.dead = true;
    keepIn(e, ctx);
  },
  /** armour: a side strike or dash into its face clinks; slam, flare, down-strike, behind, or the buried-fists window hurt */
  hit(e, n, dir, ctx) {
    const c = heroC(ctx), ctl = (ctx.hero && ctx.hero.ctl) || {};
    const ad = typeof dir === 'string' ? dir : ctx.hitFrom;
    const feet = c.b ? c.b.y + (c.b.h || 16) : -1e9;
    if (ad === 'slam' || ad === 'flare' || ad === 'down' || ctl.slamming || feet <= e.y + 4) return true;
    if ((c.x - (e.x + GW / 2)) * e.dir < 0) return true;               // behind
    if (e.st === 'slam' && e.t > 0.05) return true;                     // fists in the ground
    e.clink = 0.25;
    if (typeof ctl.knock === 'function') ctl.knock(sgn(c.x - (e.x + GW / 2)) * 150, -70, 0.14);
    return false;
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const EMBER = ramp(ctx, 'EMBER'), GOLD = ramp(ctx, 'GOLD'), STONE = ramp(ctx, 'STONE'), BARK = ramp(ctx, 'BARK');
    const raise = e.st === 'raise', slam = e.st === 'slam', clink = e.clink > 0;
    const blink = raise && Math.floor(e.t * 16) % 2 === 0;
    const stp = Math.floor(e.ph * 2.2) % 2, cx = x + 10;
    const lift = raise ? Math.min(1, e.t / 0.25) : 0;
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    // legs: two short pillars that step
    B.rect(cx - 7, y + 16 + (e.st === 'walk' && stp ? -1 : 0), 5, 6 - (e.st === 'walk' && stp ? -1 : 0) - 1, STONE[1]);
    B.rect(cx + 2, y + 16 + (e.st === 'walk' && !stp ? -1 : 0), 5, 6 - (e.st === 'walk' && !stp ? -1 : 0) - 1, STONE[1]);
    B.rect(cx - 8, y + 21, 7, 1, STONE[0]); B.rect(cx + 1, y + 21, 7, 1, STONE[0]);
    // torso: a bronze furnace barrel, back plate darker
    B.ellipse(cx - d, y + 11, 9, 7, 0, hurt ? 0xffffff : BARK[2]);
    B.rect(cx - 9, y + 9, 18, 6, hurt ? 0xffffff : STONE[1]);
    // the armoured front: a thick bronze shield-plate with rivets
    B.style({ emis: clink ? 150 : hurt ? 120 : 0 });
    const px = d > 0 ? cx + 3 : cx - 9;
    B.rect(px, y + 5, 6, 13, clink ? GOLD[4] : GOLD[1]);
    B.rect(px + (d > 0 ? 5 : 0), y + 6, 1, 11, clink ? GOLD[4] : GOLD[2]);
    B.style({ emis: clink ? 160 : 20 });
    for (let i = 0; i < 3; i++) B.rect(px + 2, y + 7 + i * 4, 1, 1, GOLD[3]);
    // head: a squat helm sunk between the shoulders, a slit eye
    B.style({ emis: hurt ? 120 : 0 });
    B.ellipse(cx + d * 2, y + 4, 5, 4, 0, hurt ? 0xffffff : STONE[2]);
    B.rect(cx + d * 2 - 5, y + 4, 10, 2, STONE[1]);
    B.style({ emis: 190 });
    B.rect(cx + d * 3 - (d > 0 ? 0 : 3), y + 3, 4, 1, raise ? (blink ? EMBER[4] : EMBER[3]) : EMBER[2]);
    // furnace core: glowing grate in the chest (behind the plate edge)
    const heat = raise ? (blink ? 1.3 : 1) : slam ? 0.8 : 0.45 + 0.1 * Math.sin(e.ph * 3);
    B.style({ emis: Math.round(110 + heat * 70) });
    const gx = cx - d * 3 - 2;
    B.rect(gx, y + 10, 4, 4, EMBER[1]);
    B.rect(gx + 1, y + 10, 1, 4, EMBER[3]); B.rect(gx + 3, y + 10, 1, 4, EMBER[2]);
    // fists: hang at the sides, raised above the head in the tell, buried in the floor after the slam
    B.style({ emis: hurt ? 120 : clink ? 80 : 0 });
    for (const s of [-1, 1]) {
      let fxp = cx + s * 11, fyp = y + 13;
      if (raise) { fxp = cx + s * (9 - lift * 3) + d * 2; fyp = y + 13 - Math.round(lift * 15) - (blink ? 1 : 0); }
      if (slam) { fxp = cx + d * 9 + s * 4; fyp = y + 19; }
      B.line(cx + s * 7, y + 9, fxp, fyp, 3, STONE[2]);                     // arm
      B.rect(fxp - 3, fyp - 2, 6, 5, hurt ? 0xffffff : STONE[3]);           // fist
      B.rect(fxp - 3, fyp - 2, 6, 1, GOLD[2]);                              // bronze knuckle band
      if (raise || slam) { B.style({ emis: 170 }); B.rect(fxp - 1, fyp + 2, 2, 1, blink || slam ? EMBER[4] : EMBER[3]); B.style({ emis: hurt ? 120 : 0 }); }
    }
    // steam puffs from the shoulders
    if (r.fx && (raise || Math.floor(e.ph * 1.5) % 3 === 0)) {
      r.fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
      const a = raise ? 0.22 : 0.1, k = (e.ph * 6) % 4;
      r.fx.circle(cx - d * 8, Math.round(y + 2 - k), 2, STONE[4], a); r.fx.circle(cx - d * 6, Math.round(y - 1 - k), 1, STONE[4], a * 0.7);
    }
    r.addLight({ x: gx + 2, y: y + 12, color: [1, 0.55, 0.2], intensity: 0.35 + heat * 0.45, radius: 30 + heat * 14, kind: 'spark' });
    if (clink) r.addLight({ x: px + 3, y: y + 10, color: [1, 0.85, 0.45], intensity: 0.7, radius: 26, kind: 'spark' });
    drawWaves(r, e.waves);
  },
};

// ============================================================================================================
// HARRIER — Sky harrier: circles high, screeches (tell), dives in a straight line at Lumen, climbs back
// ============================================================================================================
const harrier = {
  mark: 'q',
  make(x, y, ctx) {
    const w = 12, h = 8;
    // the nearest free height (room for the circle's bob): under a low ceiling it drops, on a floor it rises
    // (drop first on a tie; a perch right on the floor once sank 28 px into the ground and never attacked)
    const y0 = y - h - 4, free = (yy) => !solid(ctx, x - w / 2, yy - 10, w, h + 20);
    let hy = y0;
    for (let d = 0; d <= 40; d++) { if (free(y0 + d)) { hy = y0 + d; break; } if (free(y0 - d)) { hy = y0 - d; break; } }
    return { kind: 'harrier', x: x - w / 2, y: hy, w, h, vx: 0, vy: 0, hp: 2, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'circle', t: 0, cd: 1.5 + ctx.rnd(), dir: 1, ang: ctx.rnd() * 6.28,
      homeX: x - w / 2, homeY: hy, ccx: x - w / 2, tx: 0, ty: 0, dv: [0, 0] };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.cd > 0) e.cd -= dt;
    const M = ctx.MAP, c = heroC(ctx), ex = e.x + e.w / 2, ey = e.y + e.h / 2, dx = c.x - ex, dy = c.y - ey;
    const alive = heroAlive(c);
    const fly = (vx, vy, through) => {            // free flight; slides along walls, phases if stuck for long
      const nx = e.x + vx * dt, ny = e.y + vy * dt;
      let blocked = false;
      if (!solid(ctx, nx, e.y, e.w, e.h) || through) e.x = nx; else blocked = true;
      if (!solid(ctx, e.x, ny, e.w, e.h) || through) e.y = ny; else blocked = true;
      return blocked;
    };
    if (sliding && e.st === 'dive') { e.st = 'climb'; e.t = 0; }
    if (e.st === 'circle') {
      // the circle's centre drifts above Lumen, never far from its perch
      const want = alive && Math.abs(dx) < 220 ? clamp(c.x - e.w / 2, e.homeX - 110, e.homeX + 110) : e.homeX;
      e.ccx += (want - e.ccx) * Math.min(1, dt * 0.8);
      e.ang += dt * 1.9;
      const tx = e.ccx + Math.cos(e.ang) * 34, ty = e.homeY + Math.sin(e.ang) * 9;
      const k = Math.min(1, dt * 3);
      e.vx += ((tx - e.x) * 3 - e.vx) * k; e.vy += ((ty - e.y) * 3 - e.vy) * k;
      if (sliding) { e.vx = e.kb || 0; e.vy = -30; }
      fly(e.vx, e.vy, e.t > 3 && solid(ctx, e.x, e.y, e.w, e.h));
      if (Math.abs(e.vx) > 6) e.dir = sgn(e.vx);
      if (e.cd <= 0 && alive && dy > 16 && dy < 170 && Math.abs(dx) < 150 && M.lineOfSight(ex, ey, c.x, c.y)) {
        e.st = 'screech'; e.t = 0; e.dir = sgn(dx);
        sfx(ctx, 'harrier', { pan: panOf(ctx, ex), gain: 0.6 });
      }
    } else if (e.st === 'screech') {              // the tell: hovers, wings flared, beak open; aim locks at 0.3 s
      e.vx *= 0.85; e.vy = (e.homeY - 4 - e.y) * 2;
      fly(e.vx, e.vy, false);
      if (e.t < 0.3 && alive) { e.tx = c.x; e.ty = c.y; e.dir = sgn(dx || e.dir); }
      if (e.t > 0.55) {
        const vx = e.tx - ex, vy = e.ty - ey, d = Math.hypot(vx, vy) || 1;
        e.dv = [vx / d * 230, vy / d * 230]; e.dist = d + 40;
        e.st = 'dive'; e.t = 0; e.run = 0; e.dir = sgn(vx);
        sfx(ctx, 'harrierDive', { pan: panOf(ctx, ex), gain: 0.5, pitch: 1.3 });
      }
    } else if (e.st === 'dive') {
      e.vx = e.dv[0]; e.vy = e.dv[1];
      e.run += 230 * dt;
      const hit = fly(e.vx, e.vy, false) || e.x <= 0 || e.x + e.w >= M.pxW || e.y + e.h >= M.pxH;
      if (hit) { e.st = 'stun'; e.t = 0; burst(ctx, ex, ey, 8, ramp(ctx, 'STONE')[3], 60, 200, 0.35); trauma(ctx, 0.15); }
      else if (e.run > e.dist || e.t > 1.4) { e.st = 'climb'; e.t = 0; }
    } else if (e.st === 'stun') {                 // bonked into the ground: dazed (a chance to strike)
      e.vx = 0; e.vy = 0;
      if (e.t > 0.55) { e.st = 'climb'; e.t = 0; }
    } else if (e.st === 'climb') {
      const tx = e.ccx + Math.cos(e.ang) * 34 - e.x, ty = e.homeY - e.y, d = Math.hypot(tx, ty);
      let vx = d > 1 ? tx / d * 80 : 0, vy = d > 1 ? ty / d * 80 : 0;
      if (sliding) { vx = e.kb || 0; vy = -40; }
      e.vx = vx; e.vy = vy; if (Math.abs(vx) > 5) e.dir = sgn(vx);
      fly(vx, vy, e.t > 2.2);
      if (d < 6 || e.t > 5) { e.st = 'circle'; e.t = 0; e.cd = 1.6 + ctx.rnd() * 0.8; }
    }
    keepIn(e, ctx);
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const BARK = ramp(ctx, 'BARK'), GOLD = ramp(ctx, 'GOLD'), THORN = ramp(ctx, 'THORN'), EMBER = ramp(ctx, 'EMBER'), STONE = ramp(ctx, 'STONE');
    const scr = e.st === 'screech', dive = e.st === 'dive', stun = e.st === 'stun';
    const blink = scr && Math.floor(e.t * 16) % 2 === 0;
    const cx = x + 6, cy = y + 4;
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    if (dive) {
      // folded into a dart along the dive line
      const a = Math.atan2(e.vy, e.vx), ca = Math.cos(a), sa = Math.sin(a);
      const P = (u, v) => [Math.round(cx + ca * u - sa * v), Math.round(cy + sa * u + ca * v)];
      const t0 = P(-8, 0), t1 = P(5, 0), w0 = P(-3, -3), w1 = P(-3, 3), bk = P(8, 0);
      B.tri(t0[0], t0[1], w0[0], w0[1], t1[0], t1[1], BARK[2]); B.tri(t0[0], t0[1], w1[0], w1[1], t1[0], t1[1], BARK[1]);
      B.ellipse(cx, cy, 3, 2, a, hurt ? 0xffffff : THORN[2]);
      B.style({ emis: 120 }); B.line(t1[0], t1[1], bk[0], bk[1], 1, GOLD[3]);
      if (r.fx) { r.fx.style({ blend: 'add', lit: false, gain: 1, z: 0 }); r.fx.line(Math.round(cx - ca * 18), Math.round(cy - sa * 18), cx, cy, 1, GOLD[2], 0.35); }
      r.addLight({ x: cx, y: cy, color: [1, 0.75, 0.5], intensity: 0.3, radius: 18, kind: 'spark' });
      return;
    }
    const flap = stun ? 2 : Math.floor(e.ph * (scr ? 22 : 9)) % 3, wy = scr ? [-7, -6, -7][flap] : [-6, -1, 3][flap];
    // wings: long rose-and-ash feathers with gold tips
    for (const s of [-1, 1]) {
      const sp = scr ? 10 : 9;
      B.tri(cx, cy - 1, cx + s * sp, cy + wy, cx + s * 4, cy + 2, BARK[2]);
      B.tri(cx + s * 3, cy, cx + s * sp, cy + wy, cx + s * (sp - 2), cy + wy + 3, THORN[2]);
      B.style({ emis: 60 }); B.rect(cx + s * sp - (s < 0 ? 0 : 1), cy + wy, 1, 1, GOLD[3]); B.style({ emis: hurt ? 120 : 0 });
    }
    // tail fan
    B.tri(cx - d * 3, cy + 1, cx - d * 8, cy + 3, cx - d * 7, cy - 1, BARK[1]);
    // body + head
    B.ellipse(cx, cy + 1, 4, 2.5, 0, hurt ? 0xffffff : BARK[2]);
    B.ellipse(cx - d, cy + 2, 3, 1.5, 0, THORN[3]);                             // rose breast
    B.circle(cx + d * 4, cy - 1, 2, hurt ? 0xffffff : BARK[3]);
    // beak (gapes in the screech) + crest
    B.style({ emis: 80 });
    B.tri(cx + d * 5, cy - 2, cx + d * 9, cy - 1 - (scr ? 1 : 0), cx + d * 5, cy, GOLD[2]);
    if (scr) B.tri(cx + d * 5, cy, cx + d * 8, cy + 1, cx + d * 5, cy + 1, GOLD[1]);
    B.tri(cx + d * 3, cy - 2, cx + d * 1, cy - 6, cx + d * 4, cy - 3, EMBER[2]);
    B.style({ emis: 170 });
    B.rect(cx + d * 4 + (d > 0 ? 0 : -1), cy - 2, 1, 1, blink ? EMBER[4] : stun ? STONE[3] : GOLD[4]);
    if (scr && r.fx) {       // the screech: rings off the beak
      r.fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
      const k = (e.t * 3) % 1;
      r.fx.ring(cx + d * 9, cy - 1, 2 + k * 8, 1, GOLD[3], 0.4 * (1 - k));
    }
    r.addLight({ x: cx, y: cy, color: [1, 0.75, 0.5], intensity: scr ? (blink ? 0.8 : 0.5) : 0.2, radius: 20, kind: 'spark' });
  },
};

// ============================================================================================================
// THE SHADE — shared drawing of the Hollow's body: a dark Lumen (feet centre fx, fy), optionally with cloak + horns
// ============================================================================================================
/** @typedef {{ pose: string, f: number, k: number, horns?: boolean, cloak?: boolean, eye?: number, hurt?: boolean, ph: number, lit?: number }} ShadeOpt */
function drawShade(r, ctx, fx0, fy0, o) {
  const B = r.batch, BLIGHT = ramp(ctx, 'BLIGHT'), UI = ramp(ctx, 'UI');
  const f = o.f, x = Math.round(fx0), y = Math.round(fy0), st = o.pose, k = o.k || 0;
  const dark = o.hurt ? 0xffffff : BLIGHT[1], mid = o.hurt ? 0xffffff : UI[1];
  const air = st === 'air' || st === 'glide' || st === 'dive';
  B.style({ z: zActor(ctx), occ: 0, emis: o.hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
  if (st === 'ball') {                                    // slam: tucked into a ball of shadow, horns forward
    const cy = y - 7;
    B.ellipse(x + 0.5, cy, 4, 4, 0, dark);
    if (o.horns) { B.tri(x - 3, cy - 2, x - 6, cy - 9, x - 1, cy - 4, mid); B.tri(x + 4, cy - 2, x + 7, cy - 9, x + 2, cy - 4, mid); }
    B.style({ emis: 140 }); B.rect(x + (f > 0 ? 1 : -2), cy - 1, 1, 1, UI[3]); B.rect(x + (f > 0 ? 1 : -2) + f * 3, cy - 1, 1, 1, UI[3]);
    return;
  }
  // legs
  const L = (dx, top, len) => B.rect(x + dx, y - top, 2, len, dark);
  const run = st === 'run' ? Math.floor(o.ph * 10) % 4 : 0;
  if (st === 'run') { const q = [[-3, 1], [-1, 0], [1, -1], [-1, 0]][run]; L(q[0] * f - 1, 4 + (run % 2), 4); L(-q[0] * f, 4, 4 - (run % 2)); }
  else if (air) { L(-2, 5, 3); L(1, 4, 2); }
  else if (st === 'dash') { L(-f * 3, 4, 2); L(-f * 1, 4, 2); }
  else if (st === 'crouch') { L(-3, 3, 3); L(2, 3, 3); }
  else { L(-2, 4, 4); L(1, 4, 4); }
  const crouch = st === 'crouch' ? 2 : 0, bob = st === 'idle' ? Math.floor(o.ph * 1.6) % 2 : st === 'pant' ? Math.floor(o.ph * 5) % 2 : 0;
  const by = y - 6 - bob + crouch;
  // cloak: a tattered shadow cape that streams with motion (the hero's cape of light, inverted)
  const stream = st === 'dash' || st === 'dive' ? 1 : st === 'run' ? 0.6 : 0.15;
  if (o.cloak) {
    const flut = Math.floor(o.ph * 8) % 3;
    const tail = 6 + Math.round(stream * 7);
    B.tri(x - f * 1, by - 7, x - f * (tail + 2), by + 3 - Math.round(stream * 3), x + f * 2, by + 3, BLIGHT[0]);
    // tatters: ragged points along the hem
    for (let i = 0; i < 3; i++) {
      const hx = x - f * (1 + i * 3 + Math.round(stream * i * 2)), hy = by + 3 - Math.round(stream * i);
      B.tri(hx, hy - 2, hx - f * 2, hy - 2, hx - f * 1 + (i === flut ? f : 0), hy + 2 + ((i + flut) % 2), BLIGHT[0]);
    }
    // inner lining: a plum-violet fold so the cape reads against the dark
    B.tri(x - f * 1, by - 6, x - f * (tail - 1), by + 1 - Math.round(stream * 3), x, by + 2, BLIGHT[2]);
  } else {
    B.tri(x - f * 1, by - 5, x - f * (4 + Math.round(stream * 5)), by + 2 - Math.round(stream * 2), x + f * 1, by + 2, BLIGHT[0]);
  }
  // body
  B.style({ emis: o.hurt ? 120 : 0 });
  B.ellipse(x + 0.5, by - 1, 3, 4, 0, dark);
  // head: the same soft dome as Lumen's
  const hy = by - 9;
  B.ellipse(x + 0.5 + f, hy, 5, 4, 0, mid);
  B.rect(x - 3 + f, hy + 2, 8, 2, mid);
  // horns of shadow (boss) or Lumen's own feathered antennae, drooping (echo)
  if (o.horns) {
    for (const s of [0, 1]) {
      const ax = x + f * (s ? -2 : 2) + (s ? 0 : 1), ay = hy - 3;
      B.tri(ax - 1, ay + 1, ax + 1, ay + 1, ax - f * (3 + s * 2), ay - 7 - s, BLIGHT[2]);
      B.tri(ax - f * (3 + s * 2), ay - 7 - s, ax - f * (2 + s * 2), ay - 5 - s, ax - f * (7 + s * 2), ay - 9 - s, BLIGHT[3]);
    }
  } else {
    for (const s of [0, 1]) {
      const ax = x + f * (s ? -1 : 1), ay = hy - 3, mx = ax - f * (2 + s), my = ay - 3 - s, tx = ax - f * (6 + s * 2), ty = ay - 3 - s;
      B.line(ax, ay, mx, my, 1, mid); B.line(mx, my, tx, ty, 1, mid);
    }
  }
  // wings: spread dark in the glide, one flicking in the air
  if (st === 'glide') {
    for (const s of [-1, 1]) { B.tri(x + s, by - 4, x + s * 12, by - 7, x + s * 10, by, BLIGHT[0]); B.tri(x + s, by - 2, x + s * 10, by, x + s * 5, by + 2, UI[1]); }
  } else if (air || st === 'dash') {
    const flap = Math.floor(o.ph * 15) % 2;
    B.tri(x - f * 1, by - 3, x - f * (8 + flap * 2), by - 8 - flap * 3, x - f * 6, by + 1, BLIGHT[0]);
  }
  // arm forward: flare charge / tether cast
  if (st === 'cast') B.line(x + f * 2, by - 2, x + f * 7, by - 4, 2, dark);
  // eyes: always a faint violet glow, the only part that never goes dark
  const ex = x + (f > 0 ? 1 : -2), eye = o.eye != null ? o.eye : 1;
  B.style({ emis: Math.round(90 + 110 * eye) });
  const ec = eye > 1.2 ? UI[4] : UI[3];
  B.rect(ex, hy - 1, 1, 2, ec); B.rect(ex + f * 3, hy - 1, 1, 2, ec);
  if (r.fx) {
    r.fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
    r.fx.rect(ex, hy - 1, 1, 2, UI[3], 0.25 * eye); r.fx.rect(ex + f * 3, hy - 1, 1, 2, UI[3], 0.25 * eye);
  }
  void k;
}
/** a dark after-image (alpha blend: it darkens what is behind it) */
function drawGhost(r, ctx, fx0, fy0, f, a) {
  if (!r.fx || a <= 0.01) return;
  const fx = r.fx, BLIGHT = ramp(ctx, 'BLIGHT'), x = Math.round(fx0), y = Math.round(fy0);
  fx.style({ blend: 'alpha', lit: false, gain: 1, z: zActor(ctx) });
  fx.ellipse(x + 0.5, y - 7, 3, 4, BLIGHT[0], a);
  fx.ellipse(x + 0.5 + f, y - 15, 5, 4, BLIGHT[0], a);
  fx.rect(x - 2, y - 4, 5, 4, BLIGHT[0], a * 0.8);
}

// ============================================================================================================
// MIMIC — the Hollow's echo: replays Lumen's own path 1.2 s behind; touch hurts; one strike dispels it (6 s)
// ============================================================================================================
const ECHO_N = 128, ECHO_DELAY = 1.2, REFORM = 6;
const mimic = {
  mark: 'z',
  make(x, y, ctx) {
    return { kind: 'mimic', x: x - 4, y: y - 16, w: 8, h: 16, vx: 0, vy: 0, hp: 99, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'wait', t: 0, homeX: x - 4, homeY: y - 16, f: 1, air: false, noContact: true,
      buf: new Float32Array(ECHO_N * 4), head: 0, n: 0, trail: [], trailT: 0, puffT: 0 };
  },
  update(e, dt, ctx) {
    e.ph += dt; e.t += dt;
    const c = heroC(ctx), alive = heroAlive(c), b = c.b;
    // record Lumen (x, y, facing, airborne) in the ring buffer every tick
    if (b) {
      const ctl = c.h.ctl || {}, i = e.head * 4;
      e.buf[i] = b.x; e.buf[i + 1] = b.y; e.buf[i + 2] = ctl.facing || 1; e.buf[i + 3] = ctl.grounded === false ? 1 : 0;
      e.head = (e.head + 1) % ECHO_N; if (e.n < ECHO_N) e.n++;
    }
    const lag = Math.min(ECHO_N - 1, Math.max(1, Math.round(ECHO_DELAY / Math.max(dt, 1 / 240))));
    const ready = e.n > lag;
    const j = ((e.head - 1 - lag) % ECHO_N + ECHO_N) % ECHO_N * 4;
    const px = ready ? e.buf[j] : e.homeX, py = ready ? e.buf[j + 1] : e.homeY;
    const near = alive && Math.abs(c.x - (e.homeX + 4)) < 180 && Math.abs(c.y - (e.homeY + 8)) < 120;
    const ox = e.x, oy = e.y;
    if (e.st === 'wait' || e.st === 'form') e.hurt = Math.max(e.hurt, 0.13);   // not there yet: strikes pass through (no clink)
    if (e.st === 'wait') {
      e.noContact = true; e.x = e.homeX; e.y = e.homeY;
      if (near && ready) { e.st = 'form'; e.t = 0; sfx(ctx, 'mimicForm', { pan: panOf(ctx, e.x), gain: 0.4, pitch: 0.6 }); }
    } else if (e.st === 'form') {                // rises out of a pool of shadow at its mark
      e.noContact = true; e.x = e.homeX; e.y = e.homeY;
      if (e.t > 0.8) { e.st = 'seek'; e.t = 0; }
    } else if (e.st === 'seek') {                // glides (through anything: it is a shadow) onto the echo path
      e.noContact = false;
      const dx = px - e.x, dy = py - e.y, d = Math.hypot(dx, dy);
      const sp = 150 * dt;
      if (d <= sp + 0.5) { e.x = px; e.y = py; e.st = 'echo'; e.t = 0; }
      else { e.x += dx / d * sp; e.y += dy / d * sp; }
      if (ready) e.f = e.buf[j + 2] || e.f;
      e.air = true;
    } else if (e.st === 'echo') {               // replays the recorded path exactly
      e.noContact = false;
      if (Math.abs(px - e.x) > 40 || Math.abs(py - e.y) > 40) { e.st = 'seek'; e.t = 0; }   // Lumen respawned / teleported
      else { e.x = px; e.y = py; e.f = e.buf[j + 2] || 1; e.air = e.buf[j + 3] > 0.5; }
      if (!near && !alive) { e.st = 'wait'; e.t = 0; }
    } else if (e.st === 'smoke') {              // dispelled: re-forms at its mark after 6 s
      e.noContact = true; e.hurt = Math.max(e.hurt, 0.13); e.hp = 99;
      e.x = e.homeX; e.y = e.homeY;
      if (e.t > REFORM) { e.st = near && ready ? 'form' : 'wait'; e.t = 0; if (e.st === 'form') sfx(ctx, 'mimicForm', { pan: panOf(ctx, e.x), gain: 0.4, pitch: 0.6 }); }
    }
    e.vx = (e.x - ox) / Math.max(dt, 1e-4); e.vy = (e.y - oy) / Math.max(dt, 1e-4);
    if (e.st === 'smoke' || e.st === 'wait') e.vx = e.vy = 0;
    // the dark trail: a few after-images
    e.trailT += dt;
    if ((e.st === 'echo' || e.st === 'seek') && e.trailT > 0.05) {
      e.trailT = 0; e.trail.push({ x: e.x + 4, y: e.y + 16, f: e.f, a: 0.35 });
      if (e.trail.length > 6) e.trail.shift();
    }
    for (const g of e.trail) g.a -= dt * 0.9;
    while (e.trail.length && e.trail[0].a <= 0) e.trail.shift();
    if (e.st === 'wait' || e.st === 'smoke') {
      e.puffT += dt;
      if (e.puffT > 0.5) { e.puffT = 0; burst(ctx, e.homeX + 4, e.homeY + 15, 2, ramp(ctx, 'UI')[1], 14, -24, 0.9); }
    }
    keepIn(e, ctx);
  },
  /** one strike dispels it into smoke (it is never really killed: it re-forms) */
  hit(e, n, dir, ctx) {
    if (e.st !== 'echo' && e.st !== 'seek') return false;
    e.st = 'smoke'; e.t = 0; e.noContact = true; e.hp = 99 + (n || 1); e.trail.length = 0;
    const UI = ramp(ctx, 'UI');
    burst(ctx, e.x + 4, e.y + 8, 22, UI[1], 70, -30, 0.9);
    burst(ctx, e.x + 4, e.y + 6, 8, UI[3], 60, -10, 0.5);
    sfx(ctx, 'mimicDispel', { pan: panOf(ctx, e.x + 4), pitch: 0.7 });
    return true;
  },
  draw(r, e, ctx) {
    const UI = ramp(ctx, 'UI'), BLIGHT = ramp(ctx, 'BLIGHT');
    for (const g of e.trail) drawGhost(r, ctx, g.x, g.y, g.f, g.a);
    const fx = r.fx;
    if (e.st === 'wait' || e.st === 'smoke' || e.st === 'form') {
      // a slow pool of shadow at its mark; in 'form' the silhouette rises out of it
      if (fx) {
        fx.style({ blend: 'alpha', lit: false, gain: 1, z: zActor(ctx) });
        const w = 5 + Math.round(Math.sin(e.ph * 2) * 1);
        fx.ellipse(Math.round(e.homeX + 4), Math.round(e.homeY + 15), w, 1.5, BLIGHT[0], 0.6);
        fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
        fx.rect(Math.round(e.homeX + 2), Math.round(e.homeY + 14), 1, 1, UI[3], 0.18 + 0.1 * Math.sin(e.ph * 3));
        fx.rect(Math.round(e.homeX + 5), Math.round(e.homeY + 14), 1, 1, UI[3], 0.18 + 0.1 * Math.sin(e.ph * 3));
      }
      if (e.st !== 'form') return;
      const u = Math.min(1, e.t / 0.8);
      if (u < 0.45) return;
    }
    const pose = e.st === 'form' ? 'crouch' : e.air ? (e.vy > 0 ? 'air' : 'air') : Math.abs(e.vx) > 20 ? 'run' : 'idle';
    drawShade(r, ctx, e.x + 4, e.y + 16, { pose, f: e.f, k: 0, ph: e.ph, eye: 0.7, hurt: false });
    if (fx) {                                    // a cold violet edge so it reads against the dark
      fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
      fx.ellipse(Math.round(e.x + 4.5 + e.f), Math.round(e.y + 1), 5, 4, UI[2], 0.08);
    }
    r.addLight({ x: e.x + 4, y: e.y + 6, color: [0.55, 0.4, 0.85], intensity: 0.12, radius: 14, kind: 'spark' });
  },
};

export const FOES = { imp, golem, harrier, mimic };

// ============================================================================================================
// BOSS — THE HOLLOW: Lumen's shadow, grown from every light he took. It mirrors his powers.
//   intro → idle ⇄ dashT→dash→recover | blinkOut→blinkIn→(glide→feintT→feint→recover | idle | flareT)
//          | slamUp→slamHang→slamFall→recover | flareT→flare | tetherT→tether→swipe→recover
//   < 50 % hp: eclipseT (B.eclipse = true, B.light → 0.12) · death: 'fold' — it drifts into Lumen, B.done after ~3.2 s
// ============================================================================================================
const HW = 10, HH = 18;
function findArena(ctx, x, y) {
  const M = ctx.MAP;
  let fy = Math.floor(y);
  while (fy < M.pxH - 1 && !groundAt(ctx, x - 4, fy, 8)) fy++;
  const ry = fy - 10;
  let x0 = Math.floor(x), x1 = Math.floor(x);
  while (x0 > 1 && !M.solidAt(x0 - 1, ry) && x - x0 < 280) x0--;
  while (x1 < M.pxW - 1 && !M.solidAt(x1, ry) && x1 - x < 280) x1++;
  let cy = fy - HH - 2;
  while (cy > 1 && !M.solidAt(x, cy - 1) && fy - cy < 200) cy--;
  return { x0, x1, floor: fy, ceil: cy };
}
/** visibility 0..1 of a point under the current light: Lumen's own light + optional CORE light sources */
function lightAt(ctx, x, y, eclipse) {
  if (!eclipse) return 1;
  const c = heroC(ctx);
  let v = c.b ? clamp(1 - (Math.hypot(c.x - x, c.y - y) - 26) / 70, 0, 1) : 0;
  try {
    if (typeof ctx.lightAt === 'function') v = Math.max(v, clamp(+ctx.lightAt(x, y) || 0, 0, 1));
    const L = ctx.lights;
    if (L && L.length) for (const l of L) { if (!l) continue; const rr = l.radius || 48; v = Math.max(v, clamp(1 - Math.hypot(l.x - x, l.y - y) / rr, 0, 1) * 1.2); }
  } catch (err) { /* light is optional */ }
  return clamp(v, 0, 1);
}
const VULN = new Set(['idle', 'dashT', 'dash', 'recover', 'glide', 'feintT', 'feint', 'slamUp', 'slamHang', 'slamFall', 'flareT', 'flare', 'tetherT', 'tether', 'swipe', 'walk']);
const hollow = {
  mark: 'Y',
  name: 'THE HOLLOW',
  music: 'boss3',
  darkMusic: 'boss3dark',
  sfxHit: 'hollowHit',
  sfxRoar: 'hollowRoar',
  make(x, y, ctx) {
    const A = findArena(ctx, x, y);
    const B = { kind: 'hollow', bossId: 'hollow', name: 'THE HOLLOW', x: clamp(x - HW / 2, A.x0, A.x1 - HW), y: A.floor - HH,
      w: HW, h: HH, vx: 0, vy: 0, hp: 30, maxHp: 30, max: 30, dead: false, hurt: 0, kb: 0, ph: 0,
      st: 'intro', t: 0, cd: 1.2, awake: false, dieT: 0, done: false, roared: false, arena: A, face: -1,
      eclipse: false, light: 1, vis: 1, noContact: true, ghosts: [], ghostT: 0, waves: [], shots: 0, last: '', cycle: 0,
      next: 'idle', tgt: { x: 0, y: 0 }, rope: 0, homeX: clamp(x - HW / 2, A.x0, A.x1 - HW), homeY: A.floor - HH };
    return B;
  },
  update(B, dt, ctx) {
    B.ph += dt; B.t += dt;
    const A = B.arena, c = heroC(ctx), alive = heroAlive(c), cx = B.x + HW / 2, cy = B.y + HH / 2;
    const enr = B.eclipse;
    const setSt = (s) => { B.st = s; B.t = 0; };
    const minX = A.x0 + 2, maxX = Math.max(A.x0 + 2, A.x1 - HW - 2);
    tickWaves(B.waves, dt, ctx);
    // ghosts (after-images) of dashes and dives
    B.ghostT += dt;
    if ((B.st === 'dash' || B.st === 'feint' || B.st === 'slamFall' || B.st === 'swipe' || B.st === 'blinkOut') && B.ghostT > 0.035) {
      B.ghostT = 0; B.ghosts.push({ x: cx, y: B.y + HH, f: B.face, a: 0.45 }); if (B.ghosts.length > 10) B.ghosts.shift();
    }
    for (const g of B.ghosts) g.a -= dt * 1.3;
    while (B.ghosts.length && B.ghosts[0].a <= 0) B.ghosts.shift();
    // the arena light level it wants (main.js updateEclipse reads B.light)
    const want = B.dead ? 1 : B.eclipse ? 0.12 : 1;
    B.light += (want - B.light) * Math.min(1, dt * (B.dead ? 0.9 : 1.4));
    B.vis = lightAt(ctx, cx, cy, B.eclipse && !B.dead);
    // ---- death: the fold — it is taken back, not killed ---------------------------------------------------
    if (B.dead || B.hp <= 0) {
      if (B.st !== 'fold') {
        B.dead = true; B.hp = 0; setSt('fold'); B.dieT = 0; B.noContact = true; B.vx = B.vy = 0; B.eclipse = false;
        B.waves.length = 0;
        sfx(ctx, 'hollowFold'); trauma(ctx, 0.6);
        burst(ctx, cx, cy, 30, ramp(ctx, 'UI')[2], 80, -20, 1);
      }
      B.dieT += dt;
      // drift (slowly, then faster) into Lumen's light
      if (c.b) {
        const dx = c.x - cx, dy = c.y - cy, d = Math.hypot(dx, dy);
        const sp = (8 + B.dieT * 26) * dt;
        if (d > 1) { B.x += dx / d * Math.min(sp, d); B.y += dy / d * Math.min(sp, d); }
        if (Math.abs(dx) > 1) B.face = sgn(dx);
      }
      const k = Math.floor(B.dieT * 8);
      if (k !== Math.floor((B.dieT - dt) * 8) && c.b) {
        // motes: shadow peeling off, turning to light as it reaches him
        const SP = ramp(ctx, 'SPIRIT'), UI = ramp(ctx, 'UI');
        burst(ctx, cx + (ctx.rnd() - 0.5) * 10, cy + (ctx.rnd() - 0.5) * 14, 4, B.dieT < 1.6 ? UI[2] : SP[3], 30, -30, 0.7);
      }
      if (B.dieT > 2.6 && !B.flashed) {
        B.flashed = true; trauma(ctx, 0.5);
        burst(ctx, c.x, c.y, 50, ramp(ctx, 'SPIRIT')[4], 140, 20, 1.2);
        burst(ctx, c.x, c.y, 24, ramp(ctx, 'GOLD')[3], 100, -20, 1);
      }
      if (B.dieT > 3.2) B.done = true;
      B.x = clamp(B.x, 0, ctx.MAP.pxW - HW); B.y = clamp(B.y, 0, ctx.MAP.pxH - HH);
      return;
    }
    const dx = c.x - cx, adx = Math.abs(dx);
    if (alive && !['dash', 'feint', 'swipe', 'slamFall', 'fold'].includes(B.st)) B.face = sgn(dx || B.face);
    B.noContact = B.st === 'intro' || B.st === 'blinkOut' || B.st === 'blinkIn' || B.st === 'eclipseT' || B.st === 'tetherT';
    // invulnerable while it is smoke: a strike passes through without a clink
    if (B.st === 'blinkOut' || B.st === 'blinkIn' || B.st === 'eclipseT') B.hurt = Math.max(B.hurt, 0.13);   // > 0.12: main skips the hit; < 0.15: no flash
    const ground = () => { fallStep(B, dt, ctx, 900, 420); };
    const toIdle = (cd) => { setSt('idle'); B.cd = cd; };
    const arenaPts = () => [minX + 16, (minX + maxX) / 2, maxX - 16];
    // phase 2
    if (!B.eclipse && B.hp <= B.maxHp / 2 && B.st !== 'intro' && B.st !== 'eclipseT') {
      setSt('eclipseT'); B.waves.length = 0; B.ghosts.length = 0;
    }
    switch (B.st) {
      case 'intro': {
        ground();
        if (alive && adx < 170 && Math.abs(c.y - cy) < 120) {
          B.awake = true;
          if (B.t > 0.2 && !B.roared) {
            B.roared = true;
            sfx(ctx, 'hollowRoar'); if (ctx.music) ctx.music('boss3'); trauma(ctx, 0.6);
            if (ctx.toast) ctx.toast('THE HOLLOW', 'Your own shadow, grown from every light you took');
            burst(ctx, cx, B.y + HH, 24, ramp(ctx, 'UI')[1], 70, -40, 1);
          }
          if (B.t > 2.6) toIdle(0.6);
        } else if (!B.awake) B.t = 0;
        break;
      }
      case 'idle': {
        // keeps a duelling distance, mirrors Lumen's footwork
        let mv = 0;
        if (alive) { if (adx > 110) mv = sgn(dx); else if (adx < 44) mv = -sgn(dx); }
        if (mv) {
          const nx = B.x + mv * (enr ? 58 : 46) * dt;
          if (nx > minX && nx < maxX && groundAt(ctx, nx + (mv > 0 ? HW : -1), B.y + HH, 1)) walkStep(B, mv * (enr ? 58 : 46) * dt, ctx, 3);
        }
        B.walking = !!mv;
        ground();
        B.cd -= dt;
        if (B.cd <= 0 && alive) {
          B.cycle++;
          const opts = ['dashT', 'slamUp', 'flareT', 'tetherT', 'glide', 'blink'].filter((s) => s !== B.last);
          let pick = opts[Math.floor(ctx.rnd() * opts.length) % opts.length];
          if (pick === 'tetherT' && (adx < 50 || !ctx.MAP.lineOfSight(cx, cy, c.x, c.y))) pick = 'dashT';
          if (pick === 'dashT' && Math.abs(c.y - cy) > 30) pick = 'slamUp';
          B.last = pick;
          if (pick === 'glide') { B.next = 'glide'; setSt('blinkOut'); sfx(ctx, 'hollowBlink', { pan: panOf(ctx, cx) }); }
          else if (pick === 'blink') { B.next = ctx.rnd() < 0.5 ? 'flareT' : 'dashT'; setSt('blinkOut'); sfx(ctx, 'hollowBlink', { pan: panOf(ctx, cx) }); }
          else { setSt(pick); if (pick === 'slamUp') { B.vy = -330; B.tgt.x = clamp(c.x - HW / 2, minX, maxX); } }
          if (pick === 'flareT') sfx(ctx, 'hollowFlare', { pan: panOf(ctx, cx), gain: 0.4, pitch: 0.6 });
        }
        break;
      }
      // ---- shadow dash strike: crouch (tell), then a streak across the arena -----------------------------
      case 'dashT': {
        ground();
        if (B.t > (enr ? 0.42 : 0.55)) { setSt('dash'); B.vx = B.face * (enr ? 360 : 320); B.run = 0; sfx(ctx, 'hollowDash', { pan: panOf(ctx, cx) }); }
        break;
      }
      case 'dash': {
        const step = B.vx * dt;
        const ok = B.x + step > minX - 1 && B.x + step < maxX + 1 && walkStep(B, step, ctx, 4);
        B.run += Math.abs(step);
        ground();
        if (!ok || B.run > 220 || B.t > 0.8) { B.vx = 0; setSt('recover'); B.rest = enr ? 0.45 : 0.65; burst(ctx, cx, B.y + HH - 2, 8, ramp(ctx, 'UI')[2], 60, 120, 0.4); }
        break;
      }
      // ---- blink: folds into smoke, re-forms at another arena point ---------------------------------------
      case 'blinkOut': {
        if (B.t > 0.32) {
          if (B.next === 'glide' && alive) {
            B.x = clamp(c.x - HW / 2 + (ctx.rnd() < 0.5 ? -30 : 30), minX, maxX);
            B.y = clamp(c.y - 80, A.ceil + 2, A.floor - HH - 40);
          } else {
            const pts = arenaPts().filter((p) => Math.abs(p - B.x) > 24 && (!alive || Math.abs(p + HW / 2 - c.x) > 40));
            const p = pts.length ? pts[Math.floor(ctx.rnd() * pts.length) % pts.length] : arenaPts()[1];
            B.x = clamp(p, minX, maxX); B.y = A.floor - HH;
          }
          unstickBoss(B, ctx, A);
          setSt('blinkIn'); burst(ctx, B.x + HW / 2, B.y + HH / 2, 14, ramp(ctx, 'UI')[1], 60, 0, 0.6);
        }
        break;
      }
      case 'blinkIn': {
        if (B.next !== 'glide') ground();
        if (B.t > 0.3) { const n = B.next; B.next = 'idle'; if (n === 'idle') toIdle(0.5); else setSt(n); if (n === 'flareT') sfx(ctx, 'hollowFlare', { pan: panOf(ctx, cx), gain: 0.4, pitch: 0.6 }); }
        break;
      }
      // ---- glide feint: drifts down above Lumen on shadow wings, flickers (tell), darts diagonally ---------
      case 'glide': {
        const off = Math.sin(B.ph * 2.4) * 22;
        const tx = clamp(c.x - HW / 2 + off, minX, maxX);
        B.x += (tx - B.x) * Math.min(1, dt * 2.5);
        B.y += 28 * dt;
        if (B.y + HH >= A.floor - 2) { B.y = A.floor - HH; toIdle(0.5); break; }
        if (B.t > (enr ? 0.85 : 1.1) || (alive && c.y - (B.y + HH) < 34)) { setSt('feintT'); }
        break;
      }
      case 'feintT': {
        if (B.t > 0.26) {
          // the feint: it darts from the side it was NOT drifting toward
          const side = Math.sin(B.ph * 2.4) > 0 ? -1 : 1;
          const tx = (alive ? c.x : cx) + side * 6, ty = alive ? c.y + 6 : A.floor;
          const vx = tx - cx, vy = Math.max(20, ty - cy), d = Math.hypot(vx, vy) || 1;
          B.vx = vx / d * 280; B.vy = vy / d * 280; B.face = sgn(B.vx);
          setSt('feint'); sfx(ctx, 'hollowDash', { pan: panOf(ctx, cx), pitch: 1.2 });
        }
        break;
      }
      case 'feint': {
        const nx = clamp(B.x + B.vx * dt, minX, maxX);
        if (!solid(ctx, nx, B.y, HW, HH)) B.x = nx;
        let landed = false;
        const ny = B.y + B.vy * dt;
        if (groundAt(ctx, B.x, ny + HH, HW) || ny + HH >= A.floor) {
          // settle on the first ground below
          let yy = Math.floor(B.y); for (let i = 0; i < 40 && !groundAt(ctx, B.x, yy + HH, HW); i++) yy++;
          B.y = yy; landed = true;
        } else B.y = ny;
        if (landed || B.t > 1.2) { B.vx = B.vy = 0; setSt('recover'); B.rest = enr ? 0.4 : 0.6; burst(ctx, cx, B.y + HH - 1, 10, ramp(ctx, 'UI')[2], 70, 200, 0.4); }
        break;
      }
      // ---- slam: leaps above Lumen, hangs (tell), plunges, shockwaves both ways ---------------------------
      case 'slamUp': {
        B.x += (clamp(B.tgt.x, minX, maxX) - B.x) * Math.min(1, dt * 4);
        B.vy += 700 * dt;
        const ny = B.y + B.vy * dt;
        if (ny < A.ceil + 2 || solid(ctx, B.x, ny, HW, 2)) B.vy = 0; else B.y = ny;
        if (B.vy >= 0 || B.t > 0.7) { B.vy = 0; setSt('slamHang'); }
        break;
      }
      case 'slamHang': {
        if (alive) B.tgt.x = clamp(c.x - HW / 2, minX, maxX);
        B.x += (B.tgt.x - B.x) * Math.min(1, dt * 3);
        if (B.t > (enr ? 0.3 : 0.4)) { setSt('slamFall'); B.vy = 440; }
        break;
      }
      case 'slamFall': {
        B.vy = 460;
        if (fallStep(B, dt, ctx, 0, 460) || B.y + HH >= A.floor + 1 || B.t > 1.5) {
          shockwaves(ctx, B.waves, cx, B.y + HH, enr ? 150 : 130, ramp(ctx, 'UI')[3], 240);
          sfx(ctx, 'hollowSlam', { pan: panOf(ctx, cx) }); trauma(ctx, 0.55);
          burst(ctx, cx, B.y + HH - 1, 18, ramp(ctx, 'UI')[2], 100, 260, 0.5);
          setSt('recover'); B.rest = enr ? 0.55 : 0.8; B.vy = 0;
        }
        break;
      }
      // ---- shadow-flare volley: charges a dark ember in its hand, releases a fan -----------------------------
      case 'flareT': {
        ground();
        if (B.t > (enr ? 0.5 : 0.7)) { setSt('flare'); B.shots = 0; }
        break;
      }
      case 'flare': {
        ground();
        const vol = enr ? 2 : 1, gap = 0.32;
        if (B.shots < vol && B.t >= B.shots * gap) {
          B.shots++;
          const mx = cx + B.face * 7, my = B.y + 7, n = enr ? 5 : 3;
          const base = Math.atan2(c.y - my, c.x - mx);
          for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * 0.24, sp = enr ? 130 : 115;
            if (ctx.shoot) ctx.shoot({ x: mx, y: my, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 3, g: 0, life: 3.5, kind: 'shadowflare', color: ramp(ctx, 'UI')[3] });
          }
          sfx(ctx, 'hollowFlare', { pan: panOf(ctx, mx) });
          burst(ctx, mx, my, 6, ramp(ctx, 'UI')[3], 60, 0, 0.3);
        }
        if (B.t > vol * gap + 0.45) toIdle(enr ? 0.6 : 0.9);
        break;
      }
      // ---- tether-pull: a rope of shadow lashes out to Lumen and drags him in, then a swipe ----------------
      case 'tetherT': {
        ground();
        B.rope = Math.min(1, B.t / 0.5);
        if (B.t > 0.55) {
          const d = Math.hypot(c.x - cx, c.y - cy);
          if (alive && d < 190 && ctx.MAP.lineOfSight(cx, cy - 2, c.x, c.y)) {
            const ctl = c.h.ctl;
            if (ctl && typeof ctl.knock === 'function') ctl.knock(-sgn(dx) * clamp(d * 1.1, 120, 210), -90, 0.22);
            sfx(ctx, 'tether', { pan: panOf(ctx, cx), pitch: 0.7 });
            setSt('tether');
          } else { B.rope = 0; toIdle(0.5); }
        }
        break;
      }
      case 'tether': {
        ground();
        B.rope = 1 - B.t / 0.35;
        if (B.t > 0.35) { B.rope = 0; setSt('swipe'); B.vx = B.face * 200; }
        break;
      }
      case 'swipe': {
        const step = B.vx * dt;
        if (!(B.x + step > minX && B.x + step < maxX && walkStep(B, step, ctx, 3))) B.vx = 0;
        B.vx *= Math.pow(0.02, dt);
        ground();
        if (B.t > 0.3) { setSt('recover'); B.rest = 0.55; }
        break;
      }
      case 'recover': {
        ground();
        if (B.t > (B.rest || 0.6)) toIdle(enr ? 0.45 : 0.75);
        break;
      }
      // ---- the eclipse: rises, the black sun closes, the lights die ----------------------------------------
      case 'eclipseT': {
        B.y += ((A.floor - HH - 26) - B.y) * Math.min(1, dt * 2);
        if (B.t > 0.6 && !B.eclipse) {
          B.eclipse = true;
          sfx(ctx, 'eclipse'); sfx(ctx, 'hollowRoar', { pitch: 0.8 }); trauma(ctx, 0.8);
          if (ctx.toast) ctx.toast('ECLIPSE', 'Light reveals it');
          burst(ctx, cx, cy, 40, ramp(ctx, 'UI')[1], 120, 0, 1.2);
        }
        if (B.t > 2.2) { B.next = 'idle'; setSt('blinkOut'); }
        break;
      }
      default: toIdle(0.5);
    }
    B.x = clamp(B.x, Math.max(0, minX - 2), Math.min(ctx.MAP.pxW - HW, maxX + 2));
    B.y = clamp(B.y, 0, ctx.MAP.pxH - HH);
    if (!Number.isFinite(B.x) || !Number.isFinite(B.y) || !Number.isFinite(B.vx) || !Number.isFinite(B.vy)) {
      B.x = B.homeX; B.y = B.homeY; B.vx = B.vy = 0; toIdle(0.5);
    }
    if (['idle', 'recover', 'dashT', 'flareT', 'flare', 'tetherT', 'tether'].includes(B.st)) unstickBoss(B, ctx, A);
  },
  /** smoke (blink, eclipse rise, intro) cannot be struck */
  hit(B, n, dir, ctx) {
    if (B.dead) return false;
    return VULN.has(B.st);
  },
  draw(r, B, ctx) {
    const UI = ramp(ctx, 'UI'), BLIGHT = ramp(ctx, 'BLIGHT'), SPIRIT = ramp(ctx, 'SPIRIT');
    const fx = r.fx, cx = B.x + HW / 2, feetY = B.y + HH, f = B.face;
    const eclipse = B.eclipse && !B.dead, vis = eclipse ? B.vis : 1;
    // after-images
    for (const g of B.ghosts) drawGhost(r, ctx, g.x, g.y, g.f, g.a * (eclipse ? 0.3 + vis * 0.7 : 1));
    drawWaves(r, B.waves);
    // the fold: shrinking, unravelling into light
    if (B.st === 'fold') {
      const u = clamp(B.dieT / 3.2, 0, 1);
      if (u < 0.82) {
        if (u < 0.45) drawShade(r, ctx, cx, feetY, { pose: 'idle', f, k: 0, ph: B.ph, horns: true, cloak: true, eye: 1 - u });
        if (fx) {
          fx.style({ blend: 'add', lit: false, gain: 1.2, z: 0 });
          const n = 10;
          for (let i = 0; i < n; i++) {
            const a = B.ph * 3 + i / n * 6.283, rr = (1 - u) * 12 + 2;
            fx.rect(Math.round(cx + Math.cos(a) * rr), Math.round(B.y + 9 + Math.sin(a) * rr * 1.3), 1, 1, i % 2 ? SPIRIT[3] : UI[3], 0.3 + u * 0.6);
          }
          fx.style({ blend: 'alpha', lit: false, gain: 1, z: zActor(ctx) });
          if (u >= 0.45) fx.ellipse(Math.round(cx), Math.round(B.y + 9), Math.max(1, 6 * (1 - u)), Math.max(1, 9 * (1 - u)), BLIGHT[0], 0.7 * (1 - u));
        }
      }
      r.addLight({ x: cx, y: B.y + 9, color: [0.7, 0.85, 1], intensity: 0.3 + u * 1.2, radius: 40 + u * 60, kind: 'point', name: 'boss' });
      return;
    }
    // smoke states
    const st = B.st;
    if (st === 'blinkOut' || st === 'blinkIn' || (st === 'intro' && !B.roared)) {
      const u = st === 'blinkOut' ? 1 - clamp(B.t / 0.32, 0, 1) : st === 'blinkIn' ? clamp(B.t / 0.3, 0, 1) : 0.25 + 0.1 * Math.sin(B.ph * 2);
      if (fx) {
        fx.style({ blend: 'alpha', lit: false, gain: 1, z: zActor(ctx) });
        fx.ellipse(Math.round(cx), Math.round(feetY - 9 + (1 - u) * 4), 4 + Math.round((1 - u) * 4), Math.max(1, Math.round(9 * u)), BLIGHT[0], 0.55 + 0.3 * u);
        fx.ellipse(Math.round(cx), Math.round(feetY - 1), 7, 1.5, BLIGHT[0], 0.5);
        fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
        const ex = Math.round(cx + (f > 0 ? 0 : -3)), ey = Math.round(feetY - 16 + (1 - u) * 6);
        fx.rect(ex, ey, 1, 2, UI[3], 0.5); fx.rect(ex + f * 3, ey, 1, 2, UI[3], 0.5);
      }
      if (u > 0.6 && st !== 'intro') drawShade(r, ctx, cx, feetY, { pose: 'crouch', f, k: 0, ph: B.ph, horns: true, cloak: true, eye: 1 });
      return;
    }
    // in the eclipse: in darkness only the eyes and a faint edge (the scene light does the rest)
    if (eclipse && vis < 0.18) {
      if (fx) {
        fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
        const ex = Math.round(cx + (f > 0 ? 1 : -2)), ey = Math.round(feetY - 16);
        fx.rect(ex, ey, 1, 2, UI[3], 0.45); fx.rect(ex + f * 3, ey, 1, 2, UI[3], 0.45);
        fx.ellipse(Math.round(cx + f), Math.round(feetY - 15), 5, 4, UI[2], 0.03 + vis * 0.2);
      }
      return;
    }
    let pose = 'idle', eye = 1;
    const tellBlink = Math.floor(B.t * 16) % 2 === 0;
    if (st === 'intro') pose = B.t < 1.2 ? 'crouch' : 'idle';
    else if (st === 'idle') pose = B.walking ? 'run' : 'idle';
    else if (st === 'dashT') { pose = 'crouch'; eye = tellBlink ? 1.6 : 1.1; }
    else if (st === 'dash' || st === 'swipe') pose = 'dash';
    else if (st === 'glide') pose = 'glide';
    else if (st === 'feintT') { pose = 'glide'; eye = tellBlink ? 1.7 : 1; }
    else if (st === 'feint') pose = 'dive';
    else if (st === 'slamUp') pose = 'air';
    else if (st === 'slamHang' || st === 'slamFall') { pose = 'ball'; eye = st === 'slamHang' && tellBlink ? 1.7 : 1.2; }
    else if (st === 'flareT' || st === 'flare' || st === 'tetherT' || st === 'tether') { pose = 'cast'; eye = st === 'flareT' || st === 'tetherT' ? (tellBlink ? 1.5 : 1.1) : 1; }
    else if (st === 'recover') pose = 'pant';
    else if (st === 'eclipseT') { pose = 'air'; eye = 1.8; }
    const hurt = B.hurt > 0.15 && VULN.has(st);
    drawShade(r, ctx, cx, feetY, { pose, f, k: 0, ph: B.ph, horns: true, cloak: true, eye, hurt });
    if (fx) {
      // a cold violet rim on the side toward Lumen's light (strongest in the eclipse, where it IS the read)
      const c = heroC(ctx), side = c.b ? sgn(c.x - cx) : f;
      fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
      const ra = eclipse ? 0.22 * vis : 0.08;
      fx.line(Math.round(cx + side * 4), Math.round(feetY - 18), Math.round(cx + side * 4), Math.round(feetY - 3), 1, UI[3], ra);
      // flare charge: a dark ember in its hand, swelling
      if (st === 'flareT') {
        const s = 1 + Math.min(3, B.t * 4);
        fx.circle(Math.round(cx + f * 8), Math.round(feetY - 10), Math.round(s), UI[3], tellBlink ? 0.6 : 0.35);
        fx.style({ blend: 'alpha', lit: false, gain: 1, z: 0 });
        fx.circle(Math.round(cx + f * 8), Math.round(feetY - 10), Math.max(1, Math.round(s) - 1), BLIGHT[0], 0.8);
      }
      // the shadow tether
      if ((st === 'tetherT' || st === 'tether') && B.rope > 0 && c.b) {
        const hx = cx + f * 7, hy = feetY - 12, tx = hx + (c.x - hx) * B.rope, ty = hy + (c.y - hy) * B.rope;
        fx.style({ blend: 'alpha', lit: false, gain: 1, z: 0 });
        fx.line(Math.round(hx), Math.round(hy), Math.round(tx), Math.round(ty), 2, BLIGHT[0], 0.85);
        fx.style({ blend: 'add', lit: false, gain: 1, z: 0 });
        fx.line(Math.round(hx), Math.round(hy), Math.round(tx), Math.round(ty), 1, UI[3], st === 'tetherT' && tellBlink ? 0.5 : 0.25);
        fx.rect(Math.round(tx) - 1, Math.round(ty) - 1, 2, 2, UI[4], 0.6);
      }
      // the slam tell: a dark column under it
      if (st === 'slamHang') {
        fx.style({ blend: 'alpha', lit: false, gain: 1, z: zActor(ctx) });
        fx.ellipse(Math.round(cx), Math.round(B.arena.floor - 1), 8, 1.5, BLIGHT[0], tellBlink ? 0.7 : 0.45);
      }
    }
    // a faint violet presence (not a lamp: it is darkness that glows a little)
    r.addLight({ x: cx, y: feetY - 14, color: [0.55, 0.35, 0.9], intensity: st === 'eclipseT' ? 0.6 : 0.16, radius: st === 'eclipseT' ? 60 : 18, kind: 'spark', name: 'boss' });
  },
};
/** a boss body inside a solid (an uneven arena): rise out of it, else back to the arena's middle floor */
function unstickBoss(B, ctx, A) {
  if (!solid(ctx, B.x, B.y, HW, HH)) return;
  for (let up = 1; up <= 30; up++) if (!solid(ctx, B.x, B.y - up, HW, HH)) { B.y -= up; return; }
  B.x = clamp((A.x0 + A.x1) / 2 - HW / 2, 0, ctx.MAP.pxW - HW); B.y = A.floor - HH;
}

export const BOSSES = { hollow };
