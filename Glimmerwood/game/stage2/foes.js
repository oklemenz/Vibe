// Stage 2 foes and boss — the Drowned Reach. Contract and ctx: AGENTS.md "Foes and bosses".
//
//   FOES   { toad 'h', eel 'e', shell 'g', bat 'b' }   BOSSES { lurelight 'N' }
//   each: make(x, y, ctx) (x, y = the mark's centre-bottom px), update(e, dt, ctx), draw(r, e, ctx),
//   hit(e, n, dir, ctx) — a PRE-damage hook (ctx.hitFrom says side/up/down/slam/dash/flare): false = the strike is blocked (main then skips the damage);
//   anything else = main applies its usual damage (hp -= n, hurt, kb, death).
//
// Style (matches stage 1): dark bodies with glowing accents — here water-teal and moon-gold instead of the
// blight's ember, held-step animation from e.ph on the fixed tick, whole-px drawing, every attack telegraphed
// (tell + blink), i-frames via e.hurt, knockback via e.kb. Terrain only through ctx.MAP. Seeded: ctx.rnd() only.
import { Z as Z0 } from '../../engine/pixelcore.js';

// fallback ramps (the same values game/core/art.js exports) — used only if ctx.ramps lacks one
const FALLBACK = {
  WATER: [0x061426, 0x0c2a44, 0x16486a, 0x2a7098, 0x60a8cc, 0x9ad0e8],
  CRYSTAL: [0x0c2448, 0x1a5a96, 0x3aa0e0, 0x8ad8ff, 0xe8fbff, 0xffffff],
  GOLD: [0x4a3008, 0x9a6a14, 0xe0aa3a, 0xffe08a, 0xfff8e0],
  MOSS: [0x0c2228, 0x174a4c, 0x2a7a6c, 0x52b090, 0x9ee0b8, 0xd0f4e0],
  STONE: [0x1a1828, 0x34304a, 0x545070, 0x7a7698, 0xa8a4c4, 0xd0ccec],
  BLIGHT: [0x08040c, 0x1c0c22, 0x3a1638, 0x5e2448, 0x8a3a5a, 0xb05a78],
};
/** @param {any} ctx @param {string} k @returns {number[]} */
const ramp = (ctx, k) => (ctx && ctx.ramps && ctx.ramps[k]) || FALLBACK[k];
/** @param {any} ctx */
const zActor = (ctx) => (ctx && ctx.Z && ctx.Z.ACTOR != null ? ctx.Z.ACTOR : Z0.ACTOR);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sgn = (v) => (v < 0 ? -1 : 1);
/** @param {any} ctx @param {string} name @param {any} [o] */
function sfx(ctx, name, o) { if (ctx.SFX && ctx.SFX.play) ctx.SFX.play(name, o); }
/** @param {any} ctx @param {number} x */
function panOf(ctx, x) { const c = heroC(ctx); return clamp((x - c.x) / 200, -1, 1); }
/** hero centre @param {any} ctx */
function heroC(ctx) {
  const b = ctx.hero && ctx.hero.body;
  if (!b) return { x: -9999, y: -9999, b: null };
  return { x: b.x + (b.w || 8) / 2, y: b.y + (b.h || 16) / 2, b };
}
const heroAlive = (ctx) => !!(ctx.hero && ctx.hero.body && !ctx.hero.dead);
/** @param {any} ctx @param {number} x @param {number} y @param {number} w @param {number} h */
const solid = (ctx, x, y, w, h) => ctx.MAP.rectSolid(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
/** is a box fully in water (5 probes, inset 1 px) */
function inWater(ctx, x, y, w, h) {
  const M = ctx.MAP;
  return M.waterAt(x + 1, y + 1) && M.waterAt(x + w - 1, y + 1) && M.waterAt(x + 1, y + h - 1) &&
    M.waterAt(x + w - 1, y + h - 1) && M.waterAt(x + w / 2, y + h / 2);
}
/** standing on something under the span [x, x+w) at row y (solids or one-way tops; `floats`: a water surface too) */
function groundAt(ctx, x, y, w, floats = false) {
  const xi = Math.floor(x), yi = Math.floor(y), wi = Math.max(1, Math.round(w));
  if (ctx.MAP.rectSolid(xi, yi, wi, 1)) return true;
  if (floats) { const cx = xi + wi / 2; if (ctx.MAP.waterAt(cx, yi) && !ctx.MAP.waterAt(cx, yi - 1)) return true; }
  return !!(ctx.MAP.oneWayAt && ctx.MAP.oneWayAt(xi, yi, wi));
}
function burst(ctx, x, y, n, c, spd, g, life) { if (ctx.burst) ctx.burst(x, y, n, c, spd, g, life); }
/** common header: phase; returns true while the knockback slide is active (main.js counts e.hurt down) */
function tickCommon(e, dt) {
  e.ph += dt;
  return e.hurt > 0.15;
}
/** keep a body inside the room */
function keepIn(e, ctx) {
  const W = ctx.MAP.pxW, H = ctx.MAP.pxH;
  e.x = clamp(e.x, 0, W - e.w); e.y = clamp(e.y, -e.h, H);
  if (!Number.isFinite(e.vx)) e.vx = 0;
  if (!Number.isFinite(e.vy)) e.vy = 0;
}
/** walker vertical step with gravity: per-pixel so it lands on whole px; returns true when grounded */
function fallStep(e, dt, ctx, g = 600, maxV = 220) {
  e.vy = Math.min(maxV, e.vy + g * dt);
  let dy = e.vy * dt;
  const dir = sgn(dy);
  e.fy = (e.fy || 0) + Math.abs(dy);
  let landed = false;
  while (e.fy >= 1) {
    e.fy -= 1;
    if (dir > 0) {
      if (groundAt(ctx, e.x, e.y + e.h, e.w, e.floats)) { landed = true; e.fy = 0; break; }
      e.y += 1;
    } else {
      if (solid(ctx, e.x, e.y - 1, e.w, 1)) { e.vy = 0; e.fy = 0; break; }
      e.y -= 1;
    }
  }
  if (dir > 0 && !landed && groundAt(ctx, e.x, e.y + e.h, e.w, e.floats)) landed = true;
  if (landed) e.vy = 0;
  return landed;
}
/** horizontal step; climbs up to `climb` px; returns false when blocked */
function walkStep(e, dx, ctx, climb = 2) {
  if (!dx) return true;
  const nx = e.x + dx;
  if (nx < 0 || nx + e.w > ctx.MAP.pxW) return false;
  if (!solid(ctx, nx, e.y, e.w, e.h)) { e.x = nx; return true; }
  for (let up = 1; up <= climb; up++) if (!solid(ctx, nx, e.y - up, e.w, e.h)) { e.x = nx; e.y -= up; return true; }
  return false;
}

// ============================================================================================================
// TOAD — Glowtoad: sits, swells its glowing throat sac (tell), hops in arcs toward Lumen every ~1.4 s
// ============================================================================================================
const toad = {
  mark: 'h',
  make(x, y, ctx) {
    return { kind: 'toad', x: x - 6, y: y - 10, w: 12, h: 10, vx: 0, vy: 0, hp: 3, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'sit', t: 0, floats: true, cd: 0.6 + ctx.rnd() * 1.2, dir: ctx.rnd() < 0.5 ? -1 : 1, squash: 0 };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.squash > 0) e.squash -= dt;
    const c = heroC(ctx), dx = c.x - (e.x + 6), dy = c.y - (e.y + 5);
    const near = heroAlive(ctx) && Math.abs(dx) < 150 && Math.abs(dy) < 90;
    if (sliding && e.st !== 'air') walkStep(e, (e.kb || 0) * 0.6 * dt, ctx);
    if (e.st === 'sit') {
      e.vx = 0;
      if (near) e.dir = sgn(dx);
      e.cd -= dt * (near ? 1 : 0.45);
      if (e.cd <= 0 && !sliding) { e.st = 'crouch'; e.t = 0; }
    } else if (e.st === 'crouch') {                       // the tell: sac swells and blinks
      if (e.t > 0.32) {
        const span = near ? clamp(Math.abs(dx), 16, 72) : 18 + ctx.rnd() * 14;
        if (!near && ctx.rnd() < 0.5) e.dir = -e.dir;
        e.st = 'air'; e.t = 0; e.vy = near ? -230 : -170; e.vx = e.dir * span * 1.25;
        if (near) sfx(ctx, 'toad', { pan: panOf(ctx, e.x + e.w / 2), gain: 0.6 });
        // do not hop off into hazards: shorten the hop if the landing zone is a hazard
        const lx = Math.floor(e.x + e.vx * 0.75);
        if (ctx.MAP.hazardAt(clamp(lx, 0, ctx.MAP.pxW - e.w), Math.floor(e.y), e.w, e.h + 8)) e.vx *= 0.3;
        sfx(ctx, 'toad', { pan: panOf(ctx, e.x), gain: 0.5 });
      }
    }
    if (e.st === 'air') {
      if (!walkStep(e, e.vx * dt, ctx, 0)) e.vx = -e.vx * 0.3;
      if (sliding) walkStep(e, (e.kb || 0) * 0.5 * dt, ctx, 0);
      if (fallStep(e, dt, ctx, 600) && e.t > 0.05) { e.st = 'sit'; e.t = 0; e.vx = 0; e.squash = 0.12; e.cd = 1.15 + ctx.rnd() * 0.5; }
    } else if (!groundAt(ctx, e.x + 1, e.y + e.h, e.w - 2, true)) {   // walked off / knocked off a ledge
      e.st = 'air'; e.t = 0; e.vx = 0;
    }
    if (e.y > ctx.MAP.pxH + 8) e.dead = true;
    keepIn(e, ctx);
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const WATER = ramp(ctx, 'WATER'), MOSS = ramp(ctx, 'MOSS'), GOLD = ramp(ctx, 'GOLD');
    const crouch = e.st === 'crouch', air = e.st === 'air', sq = crouch || e.squash > 0 ? 1 : 0;
    const blink = crouch && Math.floor(e.t * 16) % 2 === 0;
    const breathe = Math.floor(e.ph * 3) % 2;             // held 2-step idle breathing
    const sac = crouch ? 2 : air ? 1 : breathe;
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const cx = x + 6;
    // legs
    if (air) {
      B.line(cx - d * 3, y + 7, cx - d * 7, y + 10, 2, WATER[1]);
      B.rect(cx + d * 2 - 1, y + 8, 2, 2, WATER[1]);
    } else {
      B.ellipse(cx - d * 3, y + 8, 3, 2 - sq * 0.5, 0, WATER[1]);
      B.rect(cx + d * 3 - 1, y + 8, 2, 2, WATER[1]);
    }
    // body + head hump
    B.ellipse(cx, y + 6 + sq, 6, 4 - sq, 0, hurt ? 0xffffff : WATER[2]);
    B.circle(cx + d * 3, y + 3 + sq, 3, hurt ? 0xffffff : WATER[2]);
    B.style({ emis: hurt ? 120 : 30 });
    B.rect(cx - d * 3, y + 4 + sq, 1, 1, MOSS[3]); B.rect(cx - d * 1, y + 3 + sq, 1, 1, MOSS[3]);
    // throat sac + eye (glow)
    B.style({ emis: 110 + sac * 50 + (blink ? 60 : 0) });
    B.ellipse(cx + d * 4, y + 7 + sq, 1 + sac, 1 + sac * 0.6, 0, blink ? MOSS[5] || MOSS[4] : MOSS[4]);
    B.style({ emis: 150 });
    B.rect(cx + d * 3 + (d > 0 ? 0 : -1), y + 1 + sq, 1, 1, GOLD[3]);
    r.addLight({ x: cx + d * 4, y: y + 7, color: [0.35, 1, 0.75], intensity: 0.3 + sac * 0.22, radius: 22, kind: 'spark' });
  },
};

// ============================================================================================================
// EEL — Mire eel: patrols its water, lunges at Lumen when he is in its water; never leaves water
// ============================================================================================================
/** nearest spot (top-left of a w×h box) fully in water around (x, y), or null */
function findWater(ctx, x, y, w, h) {
  for (let rad = 0; rad <= 64; rad += 4) {
    for (let a = 0; a < 16; a++) {
      const ox = rad ? Math.round(Math.cos(a / 16 * Math.PI * 2) * rad) : 0, oy = rad ? Math.round(Math.sin(a / 16 * Math.PI * 2) * rad) : 0;
      const px = Math.round(x - w / 2 + ox), py = Math.round(y - h / 2 + oy);
      if (inWater(ctx, px, py, w, h)) return { x: px, y: py };
      if (!rad) break;
    }
  }
  return null;
}
const eel = {
  mark: 'e',
  make(x, y, ctx) {
    const w = 16, h = 6;
    // the mark's own tile is not water (marks parse as empty): look for water below, then around
    let at = null;
    for (let dy = 0; dy <= 48 && !at; dy += 2) if (inWater(ctx, x - w / 2, y + dy - h, w, h)) at = { x: x - w / 2, y: y + dy - h };
    if (!at) at = findWater(ctx, x, y - 4, w, h);
    const e = { kind: 'eel', x: at ? at.x : x - w / 2, y: at ? at.y : y - h, w, h, vx: 0, vy: 0, hp: 2, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'swim', t: 0, cd: 0, dir: ctx.rnd() < 0.5 ? -1 : 1, dry: !at, homeY: 0, wob: ctx.rnd() * 6 };
    e.homeY = e.y;
    return e;
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.cd > 0) e.cd -= dt;
    if (e.dry) { e.vx = e.vy = 0; return; }            // stranded (no water near its mark): lies still
    const M = ctx.MAP, c = heroC(ctx);
    const ex = e.x + e.w / 2, ey = e.y + e.h / 2, dx = c.x - ex, dy = c.y - ey;
    const heroWet = heroAlive(ctx) && M.waterAt(c.x, c.y);
    const close = heroWet && Math.hypot(dx, dy) < 96 && M.lineOfSight(ex, ey, c.x, c.y);
    let tvx = 0, tvy = 0, rate = 3;
    if (e.st === 'swim') {
      tvx = e.dir * 26; tvy = (e.homeY + Math.sin(e.ph * 1.3 + e.wob) * 3 - e.y) * 2;
      if (close && e.cd <= 0) { e.st = 'tell'; e.t = 0; e.dir = sgn(dx); }
    } else if (e.st === 'tell') {                         // coils back, eyes blink
      tvx = -e.dir * 10; tvy = 0;
      if (e.t > 0.38) {
        const d = Math.hypot(dx, dy) || 1;
        e.st = 'lunge'; e.t = 0; e.vx = dx / d * 150; e.vy = dy / d * 150; e.dir = sgn(e.vx);
        sfx(ctx, 'eel', { pan: panOf(ctx, ex), gain: 0.6 });
      }
    } else if (e.st === 'lunge') {
      tvx = e.vx; tvy = e.vy; rate = 0;
      if (e.t > 0.5) { e.st = 'swim'; e.t = 0; e.cd = 1.3; e.homeY = e.y; }
    }
    if (sliding) { tvx = e.kb || 0; tvy = 0; rate = 8; }
    if (rate) { const k = Math.min(1, dt * rate); e.vx += (tvx - e.vx) * k; e.vy += (tvy - e.vy) * k; }
    // per-axis moves that only ever end fully in water
    const nx = e.x + e.vx * dt;
    if (inWater(ctx, nx, e.y, e.w, e.h)) e.x = nx;
    else { if (e.st === 'swim') e.dir = -e.dir; e.vx = -e.vx * 0.3; if (e.st === 'lunge') { e.st = 'swim'; e.t = 0; e.cd = 1.1; } }
    const ny = e.y + e.vy * dt;
    if (inWater(ctx, e.x, ny, e.w, e.h)) e.y = ny;
    else { e.vy = 0; if (e.st === 'swim') e.homeY = e.y; }
    if (e.st === 'swim' && Math.abs(e.vx) > 4) e.dir = sgn(e.vx);
    if (!Number.isFinite(e.vx)) e.vx = 0;
    if (!Number.isFinite(e.vy)) e.vy = 0;
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const WATER = ramp(ctx, 'WATER'), CRYSTAL = ramp(ctx, 'CRYSTAL'), GOLD = ramp(ctx, 'GOLD');
    const tell = e.st === 'tell', blink = tell && Math.floor(e.t * 16) % 2 === 0;
    const step = Math.floor(e.ph * (e.st === 'lunge' ? 14 : 8)) % 4;  // held 4-step undulation
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const head = d > 0 ? x + 13 : x + 3;
    // body: 5 segments from tail to head, each offset by the travelling wave
    const segs = [];
    for (let i = 0; i < 5; i++) {
      const sx = d > 0 ? x + 1 + i * 3 : x + 15 - i * 3;
      const wave = tell ? (i % 2 ? 1 : -1) : [0, 1, 0, -1][(step + i) % 4];
      segs.push([sx, y + 3 + wave * (i < 4 ? 1 : 0)]);
    }
    B.tri(segs[0][0] - d * 3, segs[0][1] - 2, segs[0][0] - d * 3, segs[0][1] + 2, segs[0][0] + d, segs[0][1], WATER[2]); // tail fin
    for (let i = 0; i < 5; i++) B.circle(segs[i][0], segs[i][1], i === 4 ? 3 : 2, hurt ? 0xffffff : i === 4 ? WATER[2] : WATER[1]);
    B.line(segs[1][0], segs[1][1] - 2, segs[3][0], segs[3][1] - 2, 1, WATER[3]);   // dorsal ridge
    // glowing lateral dots + eye
    B.style({ emis: 120 + (blink ? 80 : 0) });
    for (let i = 1; i < 4; i++) B.rect(segs[i][0], segs[i][1], 1, 1, blink ? CRYSTAL[4] : CRYSTAL[3]);
    B.style({ emis: 160 });
    B.rect(head + (d > 0 ? 0 : -1), segs[4][1] - 1, 1, 1, GOLD[3]);
    if (e.st === 'lunge') { B.style({ emis: 60 }); B.rect(head + d * 2, segs[4][1] + 1, 1, 1, WATER[4]); }
    r.addLight({ x: x + 8, y: y + 3, color: [0.3, 0.8, 1], intensity: 0.22 + (tell ? 0.35 : 0), radius: 18, kind: 'spark' });
  },
};

// ============================================================================================================
// SHELL — Shellback: armoured crawler; the shell turns side strikes from the front (clink)
// ============================================================================================================
const shell = {
  mark: 'g',
  make(x, y, ctx) {
    return { kind: 'shell', x: x - 8, y: y - 10, w: 16, h: 10, vx: 0, vy: 0, hp: 3, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, dir: ctx.rnd() < 0.5 ? -1 : 1, turnT: 0, clink: 0 };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    if (e.clink > 0) e.clink -= dt;
    if (e.turnT > 0) e.turnT -= dt;
    const M = ctx.MAP, c = heroC(ctx), dx = c.x - (e.x + 8), dy = c.y - (e.y + 5);
    // it turns its armoured face toward a Lumen on its own level (after a short lag): go over it or behind it
    if (heroAlive(ctx) && Math.abs(dx) < 72 && Math.abs(dy) < 18 && sgn(dx) !== e.dir && e.turnT <= 0) { e.turnT = 0.7; e.pendTurn = 0.45; }
    if (e.pendTurn > 0) { e.pendTurn -= dt; if (e.pendTurn <= 0) e.dir = -e.dir; }
    if (sliding) walkStep(e, (e.kb || 0) * 0.4 * dt, ctx);
    else if (!(e.pendTurn > 0)) {
      const sp = 14 * e.dir * dt;
      const front = e.dir > 0 ? e.x + e.w : e.x - 1;
      const ledge = !groundAt(ctx, front, e.y + e.h, 1) && !groundAt(ctx, front, e.y + e.h + 3, 1);
      const haz = M.hazardAt(Math.floor(clamp(front - (e.dir > 0 ? 0 : 3), 0, M.pxW - 4)), Math.floor(e.y), 4, e.h + 2);
      if (ledge || haz || !walkStep(e, sp, ctx, 3)) { e.dir = -e.dir; e.turnT = 0.4; }
      // follow the ground down slopes
      else if (!groundAt(ctx, e.x + 1, e.y + e.h, e.w - 2)) for (let i = 0; i < 3 && !groundAt(ctx, e.x + 1, e.y + e.h, e.w - 2); i++) e.y += 1;
    }
    e.vx = 14 * e.dir;
    fallStep(e, dt, ctx, 600, 200);
    if (e.y > M.pxH + 8) e.dead = true;
    keepIn(e, ctx);
  },
  /** blocked when struck from the front at the side: hurt only from above (down-strike, slam) or from behind */
  hit(e, n, dir, ctx) {
    const c = heroC(ctx), h = ctx.hero || {}, ctl = h.ctl || {};
    const ad = ctx.hitFrom;           // side/up/down/slam/dash/flare (dir is only the -1/0/1 knockback sign)
    const feet = c.b ? c.b.y + (c.b.h || 16) : -1e9;
    const fromAbove = ad === 'down' || ad === 'slam' || !!ctl.slamming || feet <= e.y + 4;
    const behind = (c.x - (e.x + e.w / 2)) * e.dir < 0;
    if (fromAbove || behind) return true;
    e.clink = 0.25;                   // main.js plays the clink + sparks for a refused hit
    if (typeof ctl.knock === 'function') ctl.knock(sgn(c.x - (e.x + e.w / 2)) * 130, -60, 0.12);
    return false;
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const WATER = ramp(ctx, 'WATER'), GOLD = ramp(ctx, 'GOLD'), STONE = ramp(ctx, 'STONE'), CRYSTAL = ramp(ctx, 'CRYSTAL');
    const step = Math.floor(e.ph * 6) % 2, clink = e.clink > 0;
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    for (let i = 0; i < 3; i++) B.rect(x + 3 + i * 4, y + 8 + ((i + step) % 2), 2, 2 - ((i + step) % 2), WATER[1]);
    // head peeking out at the front
    B.ellipse(x + 8 + d * 7, y + 7, 3, 2, 0, hurt ? 0xffffff : WATER[2]);
    // the dome: dark plates with a gold rim and a seam of teal glow
    B.style({ emis: clink ? 140 : hurt ? 120 : 0 });
    B.ellipse(x + 8 - d, y + 5, 7, 5, 0, hurt ? 0xffffff : clink ? GOLD[3] : STONE[1]);
    B.rect(x + 1 - d, y + 7, 14, 2, clink ? GOLD[4] : GOLD[1]);
    B.style({ emis: clink ? 160 : 30 });
    for (let i = 0; i < 3; i++) B.tri(x + 3 + i * 4 - d, y + 2 + (i === 1 ? -1 : 0), x + 6 + i * 4 - d, y + 2 + (i === 1 ? -1 : 0), x + 4 + i * 4 - d * 2, y - 1 + (i === 1 ? -1 : 0), GOLD[2]);
    B.style({ emis: 120 });
    B.line(x + 3 - d, y + 5, x + 13 - d, y + 5, 1, CRYSTAL[2]);
    B.style({ emis: 160 });
    B.rect(x + 8 + d * 8 + (d > 0 ? 0 : -1), y + 6, 1, 1, GOLD[3]);
    r.addLight({ x: x + 8, y: y + 4, color: clink ? [1, 0.85, 0.4] : [0.3, 0.75, 1], intensity: clink ? 0.7 : 0.18, radius: clink ? 28 : 16, kind: 'spark' });
  },
};

// ============================================================================================================
// BAT — Gale bat: hangs from a ceiling, drops (tell), swoops in an arc at Lumen, flies home
// ============================================================================================================
const bat = {
  mark: 'b',
  make(x, y, ctx) {
    const w = 10, h = 8;
    let hy = y - 8 - h;                                    // no ceiling found: hovers above its mark
    for (let py = y - 1; py > y - 96 && py > 0; py--) if (ctx.MAP.solidAt(x, py)) { hy = py + 1; break; }
    return { kind: 'bat', x: x - w / 2, y: hy, w, h, vx: 0, vy: 0, hp: 2, dead: false, hurt: 0, kb: 0,
      ph: ctx.rnd() * 6, st: 'hang', t: 0, cd: 0.5, homeX: x - w / 2, homeY: hy, dir: 1, sw: null };
  },
  update(e, dt, ctx) {
    const sliding = tickCommon(e, dt);
    e.t += dt; if (e.cd > 0) e.cd -= dt;
    const M = ctx.MAP, c = heroC(ctx), ex = e.x + e.w / 2, ey = e.y + e.h / 2, dx = c.x - ex, dy = c.y - ey;
    if (sliding && e.st !== 'hang' && e.st !== 'return') { e.st = 'return'; e.t = 0; }
    if (e.st === 'hang') {
      e.x = e.homeX; e.y = e.homeY;
      if (e.cd <= 0 && heroAlive(ctx) && Math.abs(dx) < 88 && dy > 8 && dy < 130 && M.lineOfSight(ex, ey + 6, c.x, c.y)) {
        e.st = 'drop'; e.t = 0; e.dir = sgn(dx);
        sfx(ctx, 'bat', { pan: panOf(ctx, ex), gain: 0.55 });
      }
    } else if (e.st === 'drop') {                           // the tell: shivers on the perch, then lets go
      if (e.t > 0.35) {
        const tdx = clamp(dx, -70, 70), depth = clamp(dy + 4, 16, 110);
        e.sw = { x0: e.x, y0: e.y, span: Math.max(48, Math.abs(tdx) * 2) * sgn(tdx || e.dir), depth, T: 0.7 + depth / 260 };
        e.st = 'swoop'; e.t = 0;
      }
    } else if (e.st === 'swoop') {
      const s = e.sw, u = Math.min(1, e.t / s.T);
      const nx = s.x0 + s.span * u, ny = s.y0 + s.depth * Math.sin(Math.PI * u);
      e.vx = (nx - e.x) / Math.max(dt, 1e-4); e.vy = (ny - e.y) / Math.max(dt, 1e-4); e.dir = sgn(s.span);
      if (solid(ctx, nx, ny, e.w, e.h) || nx < 0 || nx + e.w > M.pxW) { e.st = 'return'; e.t = 0; }
      else { e.x = nx; e.y = ny; }
      if (u >= 1) { e.st = 'return'; e.t = 0; }
    } else if (e.st === 'return') {
      const tx = e.homeX - e.x, ty = e.homeY - e.y, d = Math.hypot(tx, ty);
      const sp = sliding ? 0 : 62;
      if (d < 2) { e.x = e.homeX; e.y = e.homeY; e.st = 'hang'; e.t = 0; e.cd = 1.3; e.vx = e.vy = 0; }
      else {
        let vx = tx / d * sp, vy = ty / d * sp;
        if (sliding) { vx = e.kb || 0; vy = -20; }
        e.vx = vx; e.vy = vy; if (Math.abs(vx) > 3) e.dir = sgn(vx);
        // flies home; slides along walls, phases through if truly stuck (bats never jam)
        const nx = e.x + vx * dt, ny = e.y + vy * dt;
        if (!solid(ctx, nx, e.y, e.w, e.h)) e.x = nx; else if (e.t > 2.5) e.x = nx;
        if (!solid(ctx, e.x, ny, e.w, e.h)) e.y = ny; else if (e.t > 2.5) e.y = ny;
        if (e.t > 6) { e.x = e.homeX; e.y = e.homeY; }
      }
    }
    keepIn(e, ctx);
  },
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, d = e.dir;
    const WATER = ramp(ctx, 'WATER'), STONE = ramp(ctx, 'STONE'), GOLD = ramp(ctx, 'GOLD'), CRYSTAL = ramp(ctx, 'CRYSTAL');
    B.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const cx = x + 5;
    if (e.st === 'hang' || e.st === 'drop') {
      const sh = e.st === 'drop' ? (Math.floor(e.t * 20) % 2 ? 1 : -1) : 0;
      const blink = e.st === 'drop' && Math.floor(e.t * 16) % 2 === 0;
      // folded, upside down: feet on the ceiling, wings wrapped
      B.rect(cx - 2, y, 1, 1, STONE[1]); B.rect(cx + 1, y, 1, 1, STONE[1]);
      B.ellipse(cx + sh, y + 4, 3, 4, 0, hurt ? 0xffffff : WATER[1]);
      B.tri(cx - 3 + sh, y + 1, cx - 4 + sh, y + 6, cx - 1 + sh, y + 7, STONE[1]);
      B.tri(cx + 3 + sh, y + 1, cx + 4 + sh, y + 6, cx + 1 + sh, y + 7, STONE[1]);
      B.style({ emis: 140 + (blink ? 80 : 0) });
      B.rect(cx - 2 + sh, y + 5, 1, 1, blink ? GOLD[4] : GOLD[3]); B.rect(cx + 1 + sh, y + 5, 1, 1, blink ? GOLD[4] : GOLD[3]);
      r.addLight({ x: cx, y: y + 5, color: [1, 0.8, 0.4], intensity: blink ? 0.5 : 0.15, radius: 16, kind: 'spark' });
      return;
    }
    const flap = Math.floor(e.ph * (e.st === 'swoop' ? 10 : 14)) % 3, wy = [-5, -1, 3][flap];
    for (const s of [-1, 1]) {
      B.tri(cx, y + 3, cx + s * 9, y + wy, cx + s * 6, y + 6, WATER[2]);
      B.line(cx + s * 2, y + 3, cx + s * 9, y + wy, 1, STONE[2]);
    }
    B.ellipse(cx, y + 4, 2, 3, 0, hurt ? 0xffffff : WATER[1]);
    B.tri(cx - 2, y + 1, cx - 1, y - 2, cx, y + 1, WATER[1]); B.tri(cx, y + 1, cx + 1, y - 2, cx + 2, y + 1, WATER[1]);
    B.style({ emis: 110 });
    B.rect(cx - 2, y - 2, 1, 1, CRYSTAL[3]); B.rect(cx + 1, y - 2, 1, 1, CRYSTAL[3]);   // glowing ear tips
    B.style({ emis: 160 });
    B.rect(cx - 1 + (d > 0 ? 1 : 0), y + 2, 1, 1, GOLD[3]);
    r.addLight({ x: cx, y: y + 3, color: [0.6, 0.85, 1], intensity: 0.25, radius: 18, kind: 'spark' });
  },
};

export const FOES = { toad, eel, shell, bat };

// ============================================================================================================
// BOSS — THE LURELIGHT: abyssal angler in the Maw's deep pool. The lure is a real light; its pulse is the tell.
//   intro → lurk ⇄ (lure → lunge → surface[rest]) | surface[bubble volleys] | summon (enraged) ; dead → done
// ============================================================================================================
/** the arena pool around the mark: { x0, x1, surf, bottom } in px */
function findPool(ctx, x, y) {
  const pools = (ctx.R && ctx.R.pools) || [];
  let best = null, bd = 1e9;
  for (const p of pools) {
    const dx = x < p.x ? p.x - x : x > p.x + p.w ? x - p.x - p.w : 0, dy = Math.abs(p.y - y);
    const d = dx + dy * 0.5 - p.h * 0.25;
    if (d < bd) { bd = d; best = p; }
  }
  if (best && bd < 160) {
    let x0 = best.x, x1 = best.x + best.w, bottom = best.y + best.h;
    // merge the neighbours on the same surface row (the mark's own tile splits the '~' run)
    for (let k = 0; k < 4; k++) for (const p of pools) if (p.y === best.y && p.x <= x1 + 16 && p.x + p.w >= x0 - 16) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x + p.w); bottom = Math.max(bottom, p.y + p.h); }
    return { x0, x1, surf: best.y, bottom };
  }
  // fallback: scan the map for water below / around the mark
  const M = ctx.MAP;
  for (let py = y - 8; py < Math.min(M.pxH, y + 120); py += 4) {
    for (const ox of [0, -16, 16, -32, 32]) {
      if (!M.waterAt(x + ox, py)) continue;
      const surf = M.waterSurfaceY ? M.waterSurfaceY(x + ox, py) : py;
      const ry = (Number.isFinite(surf) ? surf : py) + 4;
      let x0 = x + ox, x1 = x + ox;
      while (x0 > 0 && M.waterAt(x0 - 1, ry)) x0--;
      while (x1 < M.pxW && M.waterAt(x1 + 1, ry)) x1++;
      let bottom = ry;
      while (bottom < M.pxH && M.waterAt(x + ox, bottom + 1)) bottom++;
      return { x0, x1: x1 + 1, surf: Number.isFinite(surf) ? surf : py, bottom: bottom + 1 };
    }
  }
  return { x0: x - 60, x1: x + 60, surf: y, bottom: y + 40 };   // no water at all: a dry stand-in (still playable)
}
const BW = 40, BH = 26;
/** y (top) of each pose relative to the pool */
function poseY(B, pose) {
  const P = B.pool;
  if (pose === 'lurk') return Math.min(P.surf + 8, Math.max(P.surf - 6, P.bottom - BH));
  if (pose === 'surface') return P.surf - 13;
  return P.surf - 8;
}
/** lure bulb position (world px) */
function lurePos(B) {
  const cx = B.x + BW / 2, sway = Math.round(Math.sin(B.ph * 1.7) * 2);
  return { x: Math.round(cx + B.face * 13 + sway), y: Math.round(B.y - 12 + Math.round(Math.sin(B.ph * 2.3) * 1.5)) };
}
function liveEels(B) {
  let n = 0;
  for (const o of B.eels) if (o && typeof o === 'object' ? !o.dead : o > 0) n++;
  return n;
}
const lurelight = {
  mark: 'N',
  name: 'THE LURELIGHT',
  music: 'boss2',
  make(x, y, ctx) {
    const pool = findPool(ctx, x, y);
    const B = { kind: 'lurelight', bossId: 'lurelight', name: 'THE LURELIGHT', x: clamp(x - BW / 2, pool.x0, Math.max(pool.x0, pool.x1 - BW)), y: 0,
      w: BW, h: BH, vx: 0, vy: 0, hp: 24, maxHp: 24, max: 24, dead: false, hurt: 0, kb: 0, ph: 0,
      st: 'intro', t: 0, cd: 2, awake: false, dieT: 0, done: false, roared: false, pool, face: -1,
      shots: 0, cycle: 0, summonCd: 0, eels: [], tx: x, glow: 0, noContact: true };
    B.y = poseY(B, 'lurk');
    return B;
  },
  update(B, dt, ctx) {
    B.ph += dt; B.t += dt;            // (main.js counts B.hurt down)
    const P = B.pool, c = heroC(ctx), cx = B.x + BW / 2, enr = B.hp < B.maxHp / 2;
    const setSt = (s) => { B.st = s; B.t = 0; };
    const minX = P.x0 - 4, maxX = Math.max(P.x0 - 4, P.x1 - BW + 4);
    const ease = (ty, k) => { B.y += (ty - B.y) * Math.min(1, dt * k); };
    // ---- death -----------------------------------------------------------------------------------------
    if (B.dead || B.hp <= 0) {
      if (B.st !== 'dead') {
        B.dead = true; B.hp = 0; setSt('dead'); B.dieT = 0; B.noContact = true; B.vx = B.vy = 0;
        sfx(ctx, 'boss2Splash', { pitch: 0.7 });   // (main.js plays the death roar on the killing blow)
        if (ctx.cam && ctx.cam.addTrauma) ctx.cam.addTrauma(1);
        burst(ctx, cx, B.y + BH / 2, 50, ramp(ctx, 'GOLD')[3], 160, 60, 1);
        burst(ctx, cx, P.surf, 30, ramp(ctx, 'WATER')[4], 120, 300, 0.8);
      }
      B.dieT += dt;
      ease(B.dieT < 1.6 ? P.surf - 10 : P.surf + 10, 2);    // floats up belly-first, then the Maw takes it
      if (Math.floor(B.dieT * 7) !== Math.floor((B.dieT - dt) * 7) && B.dieT < 2.2) {
        burst(ctx, B.x + 6 + ctx.rnd() * (BW - 12), B.y + 4 + ctx.rnd() * (BH - 8), 8, ctx.rnd() < 0.5 ? ramp(ctx, 'GOLD')[3] : ramp(ctx, 'CRYSTAL')[3], 90, -20, 0.6);
      }
      if (B.dieT > 2 && !B.bigBurst) {
        B.bigBurst = true; burst(ctx, cx, B.y + BH / 2, 70, ramp(ctx, 'CRYSTAL')[4], 200, 40, 1.2);
        sfx(ctx, 'boss2Splash'); if (ctx.cam && ctx.cam.addTrauma) ctx.cam.addTrauma(0.6);
      }
      if (B.dieT > 2.6) B.done = true;
      return;
    }
    B.noContact = B.st === 'intro';
    if (B.summonCd > 0) B.summonCd -= dt;
    if (heroAlive(ctx) && B.st !== 'lunge') B.face = sgn(c.x - cx);
    // ---- intro ------------------------------------------------------------------------------------------
    if (B.st === 'intro') {
      ease(poseY(B, 'lurk'), 2);
      if (heroAlive(ctx) && Math.abs(c.x - cx) < 200) {
        B.awake = true;
        if (B.t > 0.2 && !B.roared) {
          B.roared = true;
          sfx(ctx, 'boss2Roar'); if (ctx.music) ctx.music('boss2');
          if (ctx.cam && ctx.cam.addTrauma) ctx.cam.addTrauma(0.6);
          if (ctx.toast) ctx.toast('THE LURELIGHT', 'The blight\'s first root');
          burst(ctx, lurePos(B).x, P.surf, 20, ramp(ctx, 'WATER')[4], 90, 260, 0.6);
        }
        if (B.t > 2.4) { setSt('lurk'); B.cd = 1.4; }
      } else B.t = 0;
      return;
    }
    // ---- lurk: only the lure shows above the water, drifting toward Lumen ------------------------------------
    if (B.st === 'lurk') {
      const tx = clamp(c.x - BW / 2 + Math.sin(B.ph * 0.8) * 30, minX, maxX);
      B.x += clamp(tx - B.x, -1, 1) * (enr ? 42 : 30) * dt * Math.min(1, Math.abs(tx - B.x) / 8);
      ease(poseY(B, 'lurk') + Math.sin(B.ph * 1.6) * 2, 3);
      B.cd -= dt;
      if (B.cd <= 0) {
        B.cycle++;
        if (enr && B.summonCd <= 0 && liveEels(B) < 2) setSt('summon');
        else if (B.cycle % 3 === 0 || (ctx.rnd() < 0.35 && B.lastAtk !== 'surface')) { setSt('surface'); B.rest = false; B.shots = 0; B.lastAtk = 'surface'; }
        else { setSt('lure'); B.lastAtk = 'lure'; sfx(ctx, 'lure', { pan: panOf(ctx, cx) }); }
      }
    }
    // ---- lure: the light swells and blinks (the tell), the body lines up under Lumen ----------------------
    else if (B.st === 'lure') {
      const tx = clamp(c.x - BW / 2, minX, maxX);
      B.x += (tx - B.x) * Math.min(1, dt * 2.2);
      ease(poseY(B, 'lurk') + 2, 3);
      if (B.t > (enr ? 0.65 : 0.95)) {
        // leap: an arc whose apex reaches Lumen's height, landing back in the pool beyond him
        const g = enr ? 820 : 700, rise = clamp(P.surf - c.y + 24, 44, 120);
        const vy0 = -Math.sqrt(2 * g * rise), T = 2 * -vy0 / g;
        const land = clamp(c.x - BW / 2 + B.face * 28, minX, maxX);
        B.vx = clamp((land - B.x) / T, -240, 240); B.vy = vy0; B.g = g; B.y = Math.min(B.y, poseY(B, 'lunge'));
        setSt('lunge');
        sfx(ctx, 'boss2Splash', { pan: panOf(ctx, cx) });
        burst(ctx, cx, P.surf, 24, ramp(ctx, 'WATER')[4], 110, 320, 0.7);
      }
    }
    // ---- lunge: out of the water in an arc (vulnerable) --------------------------------------------------
    else if (B.st === 'lunge') {
      B.vy += (B.g || 700) * dt;
      const nx = clamp(B.x + B.vx * dt, minX, maxX);
      if (solid(ctx, nx, B.y + 4, BW, BH - 8)) B.vx = 0; else B.x = nx;
      const ny = B.y + B.vy * dt;
      if (B.vy < 0 && solid(ctx, B.x + 4, ny, BW - 8, 2)) B.vy = 0; else B.y = ny;
      if (B.y < 0) { B.y = 0; B.vy = Math.max(0, B.vy); }
      if (B.vy > 0 && B.y >= poseY(B, 'surface')) {
        B.y = poseY(B, 'surface'); B.vx = B.vy = 0;
        sfx(ctx, 'boss2Splash', { pan: panOf(ctx, B.x + BW / 2), pitch: 0.8 });
        if (ctx.cam && ctx.cam.addTrauma) ctx.cam.addTrauma(0.6);
        burst(ctx, B.x + BW / 2, P.surf, 30, ramp(ctx, 'WATER')[4], 140, 340, 0.8);
        setSt('surface'); B.rest = true; B.shots = 0;
      }
      if (B.t > 4) { setSt('surface'); B.rest = true; B.y = poseY(B, 'surface'); B.vx = B.vy = 0; }
    }
    // ---- surface: half out of the water (vulnerable); volleys of arcing bubbles unless resting -----------
    else if (B.st === 'surface') {
      ease(poseY(B, 'surface') + Math.round(Math.sin(B.ph * 2) * 1), 4);
      const volleys = B.rest ? 0 : enr ? 3 : 2, gap = enr ? 0.5 : 0.65;
      if (B.shots < volleys && B.t > 0.55 + B.shots * gap) {
        B.shots++;
        const mx = B.x + BW / 2 + B.face * 16, my = B.y + 12, n = enr ? 5 : 3, T = 1.1, g = 220;
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * 22;
          const vx = clamp((c.x + off - mx) / T, -150, 150), vy = clamp((c.y - my - 0.5 * g * T * T) / T, -260, 40);
          if (ctx.shoot) ctx.shoot({ x: mx, y: my, vx, vy, r: 3, g, life: 3, kind: 'bubble', color: ramp(ctx, 'WATER')[4] });
        }
        sfx(ctx, 'bubble', { pan: panOf(ctx, mx) });
      }
      const stay = B.rest ? (enr ? 1.2 : 1.7) : 0.55 + volleys * gap + (enr ? 0.5 : 0.8);
      if (B.t > stay) { setSt('lurk'); B.cd = enr ? 1.0 : 1.7; sfx(ctx, 'boss2Splash', { gain: 0.5, pitch: 1.2 }); }
    }
    // ---- summon (enraged): the lure flares and calls eels out of the deep --------------------------------
    else if (B.st === 'summon') {
      ease(poseY(B, 'surface') + 4, 3);
      if (B.t > 0.6 && !B.summoned) {
        B.summoned = true; B.summonCd = 7;
        sfx(ctx, 'lure', { pitch: 0.6 });
        for (const s of [-1, 1]) {
          const ex = clamp(B.x + BW / 2 + s * 40, P.x0 + 10, P.x1 - 10), ey = Math.min(P.bottom - 2, P.surf + 22);
          const o = ctx.spawn ? ctx.spawn('eel', ex, ey) : null;
          B.eels.push(o && typeof o === 'object' ? o : 30);        // no handle returned: assume it lives ~30 s
          burst(ctx, ex, ey, 14, ramp(ctx, 'CRYSTAL')[3], 60, -40, 0.6);
        }
      }
      if (B.t > 1.2) { B.summoned = false; setSt('lurk'); B.cd = 1.2; }
    }
    for (let i = 0; i < B.eels.length; i++) if (typeof B.eels[i] === 'number') B.eels[i] -= dt;
    B.eels = B.eels.filter((o) => (typeof o === 'number' ? o > 0 : !o.dead));
    B.x = clamp(B.x, 0, ctx.MAP.pxW - BW);
    if (!Number.isFinite(B.x) || !Number.isFinite(B.y)) { B.x = clamp(P.x0, 0, ctx.MAP.pxW - BW); B.y = poseY(B, 'lurk'); B.vx = B.vy = 0; setSt('lurk'); }
  },
  /** only a surfaced (or leaping) Lurelight can be struck; under the water the strike is turned aside */
  hit(B, n, dir, ctx) {
    if (B.dead) return false;
    return B.st === 'lunge' || B.st === 'surface' || B.st === 'summon';
  },
  draw(r, B, ctx) {
    const Bt = r.batch, x = Math.round(B.x), y = Math.round(B.y), hurt = B.hurt > 0.15, f = B.face;
    const WATER = ramp(ctx, 'WATER'), GOLD = ramp(ctx, 'GOLD'), CRYSTAL = ramp(ctx, 'CRYSTAL'), STONE = ramp(ctx, 'STONE'), BLIGHT = ramp(ctx, 'BLIGHT');
    const L = lurePos(B);
    const tell = B.st === 'lure' || (B.st === 'summon' && B.t < 0.6);
    const blink = tell && Math.floor(B.t * 16) % 2 === 0;
    const dying = B.dead, fade = dying ? Math.max(0, 1 - B.dieT / 2) : 1;
    // lure pulse: slow breathing while lurking, a bright stutter in the tell, a flare at the leap
    let pulse = 0.55 + 0.25 * Math.sin(B.ph * 3);
    if (tell) pulse = blink ? 2.2 : 1.3;
    if (B.st === 'lunge') pulse = 1.4;
    if (B.st === 'intro' && B.roared) pulse = 1 + 0.6 * (Math.floor(B.t * 6) % 2);
    pulse *= fade;
    if (!(dying && B.dieT > 2)) {
      const cx = x + 20, cy = y + 14, open = B.st === 'lunge' || (B.st === 'surface' && !B.rest && B.t > 0.4) || B.st === 'summon';
      const step = Math.floor(B.ph * (B.st === 'lunge' ? 12 : 5)) % 2;
      const sub = B.st === 'lurk' || B.st === 'lure' || B.st === 'intro';   // submerged: a dim silhouette
      const bodyC = hurt ? 0xffffff : sub ? WATER[0] : BLIGHT[2];
      Bt.style({ z: zActor(ctx), occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
      // tail + fins
      Bt.tri(cx - f * 17, cy, cx - f * 26, cy - 8 + step * 2, cx - f * 26, cy + 8 - step * 2, sub ? WATER[0] : WATER[1]);
      Bt.tri(cx - f * 4, cy - 9, cx - f * 14, cy - 15 + step, cx - f * 12, cy - 6, sub ? WATER[0] : WATER[1]);
      Bt.tri(cx, cy + 9, cx - f * 9, cy + 15 - step, cx - f * 10, cy + 7, sub ? WATER[0] : WATER[1]);
      // body
      Bt.ellipse(cx, cy, 18, 11, 0, bodyC);
      if (!sub && !hurt) {
        Bt.ellipse(cx - f * 2, cy + 5, 13, 5, 0, WATER[2]);                       // pale belly
        for (let i = 0; i < 4; i++) Bt.tri(cx - f * (12 - i * 5), cy - 9 + (i % 2), cx - f * (9 - i * 5), cy - 10, cx - f * (13 - i * 5), cy - 14 + (i % 2), BLIGHT[3]);  // dorsal spines
      }
      // jaw: the head end, a wide underbite with needle teeth
      const jy = open ? 5 : 2;
      Bt.tri(cx + f * 8, cy + 1, cx + f * 20, cy - 2, cx + f * 19, cy + jy + 2, bodyC);
      Bt.ellipse(cx + f * 13, cy + jy + 3, 7, 3, 0, hurt ? 0xffffff : sub ? WATER[0] : BLIGHT[3]);
      if (open && !sub) Bt.ellipse(cx + f * 15, cy + jy / 2 + 1, 4, jy / 2 + 1, 0, BLIGHT[0]);   // the maw
      if (!sub) {
        Bt.style({ emis: hurt ? 120 : 40 });
        for (let i = 0; i < 4; i++) {
          const tx = cx + f * (11 + i * 2.5);
          Bt.tri(tx, cy - 1, tx + f * 1, cy - 1, tx + f * 0.5, cy + 2 + (open ? 1 : 0), STONE[4]);
          Bt.tri(tx, cy + jy + 2, tx + f * 1, cy + jy + 2, tx + f * 0.5, cy + jy - 1, STONE[3]);
        }
        // glowing dots along the flank (teal) — dimmed when hurt
        Bt.style({ emis: Math.round(130 * fade) });
        for (let i = 0; i < 5; i++) Bt.rect(cx - f * (12 - i * 5), cy + 1 - (i % 2), 1, 1, CRYSTAL[3]);
        // eye: a gold ring with a dark pupil
        Bt.style({ emis: (dying ? 40 : 170) });
        Bt.rect(cx + f * 9 + (f > 0 ? 0 : -3), cy - 6, 3, 3, dying ? STONE[2] : GOLD[3]);
        Bt.style({ emis: 0 });
        Bt.rect(cx + f * 10 + (f > 0 ? 0 : -1), cy - 5, 1, 1, BLIGHT[0]);
      }
      // the stalk: from the brow, arching forward to the bulb
      Bt.style({ emis: sub ? 30 : 0 });
      const sx = cx + f * 6, sy = cy - 9, mx = Math.round((sx + L.x) / 2 - f * 3), my = Math.min(sy, L.y) - 4;
      Bt.line(sx, sy, mx, my, 1, sub ? WATER[2] : BLIGHT[3]);
      Bt.line(mx, my, L.x, L.y - 1, 1, sub ? WATER[2] : BLIGHT[3]);
      // the bulb
      Bt.style({ emis: Math.round((120 + 60 * pulse) * Math.max(0.3, fade)) });
      Bt.circle(L.x, L.y, tell && blink ? 3 : 2, blink ? GOLD[4] : pulse > 1 ? GOLD[4] : GOLD[3]);
      Bt.rect(L.x, L.y - 1, 1, 1, CRYSTAL[4]);
    }
    if (r.fx && pulse > 0.05) r.fx.circle(L.x, L.y, 2 + Math.round(pulse), GOLD[3], Math.min(0.6, 0.18 * pulse));
    if (pulse > 0.02) r.addLight({ x: L.x, y: L.y, color: tell ? [1, 0.9, 0.55] : [0.85, 0.95, 0.7], intensity: pulse, radius: 56 + pulse * 30, kind: 'point', name: 'boss' });
  },
};

export const BOSSES = { lurelight };
