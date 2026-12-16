// @ts-check
// HERO: Lumen, the lantern-moth spirit. The platformer controller (fixed 1/120 s step, frame-rate independent)
// plus the procedural body (src/hero/body.js). Contract (README "Contracts"):
//   x, y (feet centre) · vx, vy · w = 0.7, h = 1.3 · facing (±1) · grounded · wall (-1|0|1) · inWater · state
//   ('sleep'|'wake'|'idle'|'run'|'jump'|'fall'|'wall'|'dash'|'glide'|'swim') · root (Object3D) · light (PointLight)
//   update(dt) · bounce(power) · locked (true during the intro / while asleep)
// Extras: sync() (render-frame interpolation; also run automatically before each scene render), place(x, y),
//   wakeUp() (start the wake animation), P (the tuning table), wakeP (0..1 progress of the wake animation).
// Events on ctx.bus (all with x, y): jump airjump walljump{dir} land{speed} step dash{dir} glide{on} splash{speed} swim
// Waking: state 'sleep' until the view's intro emits 'wake' (or 3 s pass with no 'intro' event, or a key is pressed
// with no intro running), then the 'wake' animation (1.8 s), then 'idle'. ?awake=1 / ?herotest=1 skip the sleep.
import { createLumenBody } from './hero/body.js';
import { createHeroTestLevel } from './hero/testlevel.js';

/** tuning (world units, seconds) */
const P = {
  runMax: 7.2, accel: 62, decel: 80, turn: 125, airAccel: 44, airDecel: 14, overDecel: 22,
  gravity: 40, fallMult: 1.55, apexMult: 0.45, apexBand: 2.6, maxFall: 17, fastFall: 25, fastMult: 1.7,
  jumpV: 15.2, airJumpV: 13.4, cut: 0.48, coyote: 0.1, buffer: 0.12,
  wallSlide: 2.6, wallJumpX: 8.6, wallJumpY: 14.4, wallLock: 0.16, wallCoyote: 0.1,
  dashV: 19.5, dashT: 0.18, dashCool: 0.32, dashCarry: 1.05,
  glideFall: 2.2, glideMax: 6.2, glideDelay: 0.08,
  swimMax: 4.4, swimAccel: 20, stroke: 5.4, swimLeap: 13.0, floatDepth: 0.82, swimEvery: 0.5,
  stepUp: 0.36, stick: 0.42, corner: 0.24, wakeTime: 1.8,
};
const EPS = 1e-4;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));

/** @param {any} ctx */
export function createHero(ctx) {
  const { bus, input, params } = ctx;
  const test = params && params.get('herotest') === '1';
  const awakeParam = test || (params && params.get('awake') === '1');
  const geoT = test ? createHeroTestLevel(ctx) : null;
  const G = () => {
    const L = geoT || ctx.level || {};
    return { solids: L.solids || [], oneways: L.oneways || [], slopes: L.slopes || [], water: L.water || [], bounds: L.bounds || null, bouncers: L.bouncers || [] };
  };
  const spawn = (geoT && geoT.spawn) || (ctx.level && ctx.level.spawn) || { x: 0, y: 0 };

  const h = /** @type {any} */ ({
    x: spawn.x, y: spawn.y, vx: 0, vy: 0, w: 0.7, h: 1.3, facing: 1, grounded: false, wall: 0, inWater: false,
    state: awakeParam ? 'idle' : 'sleep', locked: !awakeParam, root: null, light: null, P, wakeP: 0, runPhase: 0,
  });

  // controller state
  let px = h.x, py = h.y;                 // previous step position (render interpolation)
  let coyoteT = 0, bufferT = 0, wallT = 0, lastWall = 0, wallLockT = 0, dropT = 0, dashT = 0, dashCd = 0, dashDir = 1;
  let airJumps = 1, dashAvail = true, cutOK = false, airT = 0, gliding = false, sliding = false, swimT = 0;
  let ground = /** @type {any} */ (null), gRefX = 0, gRefY = 0, safe = { x: h.x, y: h.y }, safeT = 0;
  let introSeen = false, sleepT = 0, waterRef = /** @type {any} */ (null), bounceLock = 0, ownBounceT = 0;
  let jumpHeldPrev = false, leapT = 0, glideArm = false;

  bus.on('intro', () => { introSeen = true; });
  bus.on('wake', () => wakeUp());
  function wakeUp() { if (h.state === 'sleep') { h.state = 'wake'; h.wakeP = 0; } }
  const emit = (type, extra) => bus.emit(type, Object.assign({ x: h.x, y: h.y }, extra || {}));

  // ---------------------------------------------------------------- collision helpers
  const overlaps = (s, x, y) => x + h.w / 2 > s.x && x - h.w / 2 < s.x + s.w && y + h.h > s.y && y < s.y + s.h;
  const freeAt = (solids, x, y) => { for (const s of solids) if (overlaps(s, x, y)) return false; return true; };
  const slopeY = (sl, x) => { const t = (x - sl.x0) / ((sl.x1 - sl.x0) || 1e-6); return sl.y0 + (sl.y1 - sl.y0) * clamp(t, 0, 1); };
  const inSlope = (sl, x) => x >= Math.min(sl.x0, sl.x1) - 0.05 && x <= Math.max(sl.x0, sl.x1) + 0.05;
  const topOf = (g) => (g.y0 !== undefined ? slopeY(g, h.x) : g.h !== undefined ? g.y + g.h : g.y);

  function moveX(geo, d) {
    if (!d) return;
    h.x += d;
    for (const s of geo.solids) {
      if (!overlaps(s, h.x, h.y)) continue;
      const top = s.y + s.h;
      if (h.grounded && top - h.y <= P.stepUp && top - h.y > 0 && freeAt(geo.solids, h.x, top + EPS)) { h.y = top + EPS; continue; }
      h.x = d > 0 ? s.x - h.w / 2 - EPS : s.x + s.w + h.w / 2 + EPS;
      h.vx = 0;
    }
  }
  /** @returns {{landed:boolean, g:any}} */
  function moveY(geo, d, prevFeet, wasGrounded) {
    let landed = false, g = null;
    h.y += d;
    for (const s of geo.solids) {
      if (!overlaps(s, h.x, h.y)) continue;
      if (d <= 0) { h.y = s.y + s.h; landed = true; g = s; }
      else {
        // corner correction: slip past a ceiling corner instead of bonking
        const oL = h.x + h.w / 2 - s.x, oR = s.x + s.w - (h.x - h.w / 2);
        if (oL < P.corner && freeAt(geo.solids, s.x - h.w / 2 - EPS, h.y)) { h.x = s.x - h.w / 2 - EPS; continue; }
        if (oR < P.corner && freeAt(geo.solids, s.x + s.w + h.w / 2 + EPS, h.y)) { h.x = s.x + s.w + h.w / 2 + EPS; continue; }
        h.y = s.y - h.h - EPS; h.vy = Math.min(0, h.vy); cutOK = false;
      }
    }
    if (h.vy <= 0.01) {
      // one-way tops
      if (dropT <= 0) for (const o of geo.oneways) {
        if (h.x + h.w * 0.45 > o.x && h.x - h.w * 0.45 < o.x + o.w && prevFeet >= o.y - 0.02 && h.y < o.y + (wasGrounded && ground === o ? P.stick : 0) && h.y > o.y - 1) {
          if (!landed || o.y > h.y) { h.y = o.y; landed = true; g = o; }
        }
      }
      // slopes (walkable lines): land, walk up, stick when walking down
      let best = -Infinity, bestS = null;
      for (const sl of geo.slopes) {
        if (!inSlope(sl, h.x)) continue;
        const sy = slopeY(sl, h.x), psy = slopeY(sl, px);
        const tol = wasGrounded ? P.stick : 0.0;
        if (h.y <= sy + tol && prevFeet >= psy - 0.08 - (wasGrounded ? P.stepUp : 0) && h.y > sy - 1.2 && sy > best) { best = sy; bestS = sl; }
      }
      if (bestS && (!landed || best >= h.y)) { h.y = best; landed = true; g = bestS; }
      // stick to solid ground for small step-downs while running
      if (!landed && wasGrounded && dropT <= 0) {
        for (const s of geo.solids) {
          const top = s.y + s.h;
          if (h.x + h.w / 2 > s.x && h.x - h.w / 2 < s.x + s.w && h.y < top + 0.2 && h.y > top - 0.05) { h.y = top; landed = true; g = s; }
        }
      }
    }
    return { landed, g };
  }
  function onGroundProbe(geo) {
    for (const s of geo.solids) if (h.x + h.w / 2 > s.x + EPS && h.x - h.w / 2 < s.x + s.w - EPS && Math.abs(h.y - (s.y + s.h)) < 0.01) return s;
    return null;
  }
  function wallProbe(geo) {
    for (const s of geo.solids) {
      if (!(s.y < h.y + h.h - 0.2 && s.y + s.h > h.y + 0.3)) continue;
      if (Math.abs(s.x - (h.x + h.w / 2)) < 0.06) return 1;
      if (Math.abs(s.x + s.w - (h.x - h.w / 2)) < 0.06) return -1;
    }
    return 0;
  }
  function findWater(geo) {
    const cy = h.y + h.h * 0.45;
    const m = h.inWater ? 0.4 : 0;     // hysteresis: bobbing at the surface does not toggle in/out
    for (const w of geo.water) if (h.x > w.x0 && h.x < w.x1 && cy < w.y1 + m && h.y + h.h > w.y0 - 0.5) return w;
    return null;
  }

  // ---------------------------------------------------------------- public
  h.bounce = (power) => {
    h.vy = power || 20; h.grounded = false; ground = null; coyoteT = 0; airJumps = 1; dashAvail = true; dashT = 0;
    cutOK = false; bounceLock = 0.12; airT = 0.2; h.state = 'jump'; body.impulse('bounce');
  };
  h.place = (x, y) => { h.x = px = x; h.y = py = y; h.vx = h.vy = 0; ground = null; body.reset(); };
  h.wakeUp = wakeUp;

  h.update = (dt) => {
    px = h.x; py = h.y;
    const geo = G();
    // ---- sleep / wake
    if (h.state === 'sleep') {
      sleepT += dt;
      const anyKey = ['left', 'right', 'jump', 'dash', 'up', 'down'].some((a) => input.pressed(a));
      if ((!introSeen && (sleepT > 3 || anyKey)) || sleepT > 30) wakeUp();
    }
    if (h.state === 'wake') {
      h.wakeP = Math.min(1, h.wakeP + dt / P.wakeTime);
      if (h.wakeP >= 1) { h.state = 'idle'; h.locked = false; }
    }
    const asleep = h.state === 'sleep' || h.state === 'wake';
    const lock = h.locked || asleep;

    // ---- moving platforms carry
    if (h.grounded && ground) {
      const gx = ground.x !== undefined ? ground.x : ground.x0, gy = topOf(ground);
      const dx = gx - gRefX, dy = gy - gRefY;
      if ((dx || dy) && Math.abs(dx) < 1 && Math.abs(dy) < 1) { h.x += dx; h.y = gy; body.carry(dx, dy); }
    }

    const ax = lock ? 0 : input.axisX();
    const jumpP = !lock && input.pressed('jump'), jumpH = !lock && input.held('jump');
    const dashP = !lock && input.pressed('dash'), down = !lock && input.held('down'), up = !lock && input.held('up');
    if (jumpP) bufferT = P.buffer; else bufferT = Math.max(0, bufferT - dt);
    coyoteT = h.grounded ? P.coyote : Math.max(0, coyoteT - dt);
    wallLockT -= dt; dropT -= dt; dashCd -= dt; bounceLock -= dt; ownBounceT -= dt;
    const wasGrounded = h.grounded;

    // ---- water
    leapT -= dt;
    const w = leapT > 0 ? null : findWater(geo);
    if (w) glideArm = false;
    if (w && !h.inWater) { h.inWater = true; waterRef = w; emit('splash', { speed: Math.abs(h.vy) }); body.impulse('splash'); dashT = 0; h.vy *= 0.35; }
    else if (!w && h.inWater) { h.inWater = false; if (h.vy > 1) emit('splash', { speed: Math.abs(h.vy) * 0.5 }); }

    // ---- dash
    if (dashP && dashCd <= 0 && dashAvail && !h.inWater && dashT <= 0 && !asleep) {
      dashDir = Math.abs(ax) > 0.2 ? Math.sign(ax) : h.facing;
      h.facing = dashDir; dashT = P.dashT; dashAvail = false; h.vy = 0; cutOK = false;
      emit('dash', { dir: dashDir }); body.impulse('dash');
    }

    sliding = false;
    const wasGliding = gliding; gliding = false;
    if (dashT > 0) {
      dashT -= dt; h.vx = dashDir * P.dashV; h.vy = 0;
      if (dashT <= 0) { h.vx = dashDir * P.runMax * P.dashCarry; dashCd = P.dashCool; }
      if (bufferT > 0 && (h.grounded || coyoteT > 0)) { dashT = 0; dashCd = P.dashCool; groundJump(); }
    } else if (h.inWater) {
      const surf = waterRef ? waterRef.y1 : h.y;
      h.vx = approach(h.vx, ax * P.swimMax, P.swimAccel * dt);
      if (Math.abs(ax) > 0.2) h.facing = Math.sign(ax);
      const floatY = surf - P.floatDepth;
      if (down) h.vy = approach(h.vy, -3.2, 14 * dt);
      else if (up && h.y < floatY - 0.1) h.vy = approach(h.vy, 3.2, 14 * dt);
      else { h.vy += (floatY - h.y) * 26 * dt; h.vy *= Math.exp(-4.2 * dt); h.vy = Math.min(h.vy, 3.5 + Math.max(0, floatY - h.y)); }
      if (bufferT > 0) {
        bufferT = 0;
        if (h.y > surf - 1.25) { h.vy = P.swimLeap; h.inWater = false; leapT = 0.3; cutOK = false; airT = 0; emit('jump'); emit('splash', { speed: 6 }); body.impulse('jump'); }
        else { h.vy += P.stroke; emit('swim'); body.impulse('stroke'); }
      }
      swimT -= dt;
      if (Math.abs(h.vx) > 1 && swimT <= 0) { swimT = P.swimEvery; emit('swim'); }
      airJumps = 1; dashAvail = true;
    } else {
      // glide is armed only by a deliberate press in the air: while already falling, or with the air jump spent
      if (jumpP && !h.grounded && coyoteT <= 0 && (h.vy < 0 || airJumps === 0)) glideArm = true;
      // horizontal
      const gl = glideArm && !h.grounded && jumpH && h.vy < -0.5 && airT > P.glideDelay && !down && bounceLock <= 0;
      const max = gl ? P.glideMax : P.runMax;
      let target = ax * max;
      let a;
      if (h.grounded) a = Math.abs(ax) < 0.05 ? P.decel : (Math.sign(ax) !== Math.sign(h.vx) && Math.abs(h.vx) > 0.3 ? P.turn : P.accel);
      else a = Math.abs(ax) < 0.05 ? P.airDecel : P.airAccel;
      if (Math.abs(h.vx) > max && Math.sign(target) === Math.sign(h.vx) && Math.abs(target) <= Math.abs(h.vx)) a = P.overDecel;
      if (wallLockT > 0) { if (Math.sign(ax) === lastWall) target = h.vx; a *= 0.25; }
      h.vx = approach(h.vx, target, a * dt);
      if (Math.abs(ax) > 0.2 && wallLockT <= 0) h.facing = Math.sign(ax);

      // walls
      h.wall = h.grounded ? 0 : wallProbe(geo);
      if (h.wall) { wallT = P.wallCoyote; lastWall = h.wall; } else wallT = Math.max(0, wallT - dt);

      // jumps
      if (bufferT > 0) {
        const onOneway = h.grounded && ground && ground.w !== undefined && ground.h === undefined;
        if (h.grounded && down && onOneway) { dropT = 0.25; bufferT = 0; h.grounded = false; ground = null; h.y -= 0.02; }
        else if (h.grounded || coyoteT > 0) groundJump();
        else if (wallT > 0) {
          const dir = -lastWall;
          h.vx = dir * P.wallJumpX; h.vy = P.wallJumpY; h.facing = dir; wallLockT = P.wallLock; wallT = 0; bufferT = 0; cutOK = true;
          airJumps = 1; emit('walljump', { dir }); body.impulse('walljump');
        } else if (airJumps > 0) {
          airJumps--; h.vy = P.airJumpV; bufferT = 0; cutOK = true; emit('airjump'); body.impulse('airjump');
        }
      }
      // variable height: releasing jump while rising cuts the jump
      if (cutOK && !jumpH && h.vy > 0) { h.vy *= P.cut; cutOK = false; }
      if (h.vy <= 0) cutOK = false;

      // gravity
      let g = P.gravity, maxF = P.maxFall;
      if (h.vy < 0) g *= P.fallMult;
      if (!h.grounded && Math.abs(h.vy) < P.apexBand && jumpH) g *= P.apexMult;
      if (down && h.vy < 0 && !h.grounded) { g *= P.fastMult; maxF = P.fastFall; }
      sliding = !h.grounded && h.wall !== 0 && ax * h.wall > 0.2 && h.vy < 0;
      if (sliding) { h.facing = -h.wall; airJumps = 1; dashAvail = true; }
      if (h.wall || sliding) glideArm = false;
      gliding = gl && !sliding && h.vy < -0.5;
      h.vy -= g * dt;
      if (sliding) h.vy = Math.max(h.vy, -P.wallSlide);
      else if (gliding) h.vy = Math.max(h.vy, approach(h.vy, -P.glideFall, 90 * dt));
      h.vy = Math.max(h.vy, -maxF);
    }
    if (gliding !== wasGliding) emit('glide', { on: gliding });

    // ---- integrate + collide
    const vyBefore = h.vy, prevFeet = h.y;
    moveX(geo, h.vx * dt);
    const r = moveY(geo, h.vy * dt, prevFeet, wasGrounded);
    if (r.landed) {
      h.vy = 0; h.grounded = true; ground = r.g;
    } else {
      const s = h.vy <= 0 ? onGroundProbe(geo) : null;
      if (s) { h.grounded = true; ground = s; h.vy = Math.max(0, h.vy); } else { h.grounded = false; ground = null; }
    }
    if (h.inWater) { h.grounded = false; }
    if (ground) { gRefX = ground.x !== undefined ? ground.x : ground.x0; gRefY = topOf(ground); }
    if (h.grounded && !wasGrounded) {
      airJumps = 1; dashAvail = true; airT = 0;
      emit('land', { speed: Math.max(0, -vyBefore) }); body.impulse('land', Math.max(0, -vyBefore));
    }
    if (h.grounded) glideArm = false;
    if (h.grounded) { airJumps = 1; if (dashT <= 0) dashAvail = true; airT = 0; } else airT += dt;
    if (!h.grounded) h.wall = wallProbe(geo); else h.wall = 0;

    // ---- test-mode bouncers (the real level calls bounce() itself)
    if (geoT && ownBounceT <= 0) for (const b of geo.bouncers) {
      if (h.vy <= 0 && h.x > b.x && h.x < b.x + b.w && h.y <= b.y + 0.4 && h.y >= b.y - 0.1) { ownBounceT = 0.3; h.y = b.y + 0.4; h.bounce(b.power); emit('bounce'); }
    }

    // ---- bounds + safety
    const B = geo.bounds;
    if (B) {
      h.x = clamp(h.x, B.x0 + h.w / 2, B.x1 - h.w / 2);
      if (h.y < B.y0) { h.place(safe.x, safe.y); emit('hurt'); }
    }
    safeT -= dt;
    if (h.grounded && ground && ground.h !== undefined && safeT <= 0 && h.x - h.w > ground.x && h.x + h.w < ground.x + ground.w) { safe = { x: h.x, y: h.y }; safeT = 0.3; }

    // ---- run cycle + steps
    if (h.grounded && Math.abs(h.vx) > 0.4 && dashT <= 0) {
      const before = Math.floor(h.runPhase / Math.PI);
      h.runPhase += dt * (4 + Math.abs(h.vx) * 1.55);
      if (Math.floor(h.runPhase / Math.PI) !== before) emit('step');
    }

    // ---- state
    if (asleep) {} else if (dashT > 0) h.state = 'dash';
    else if (h.inWater) h.state = 'swim';
    else if (h.grounded) h.state = Math.abs(h.vx) > 0.4 || Math.abs(ax) > 0.2 ? 'run' : 'idle';
    else if (sliding) h.state = 'wall';
    else if (gliding) h.state = 'glide';
    else h.state = h.vy > 0 ? 'jump' : 'fall';
    jumpHeldPrev = jumpH;

    body.step(dt);
  };
  function groundJump() {
    h.vy = P.jumpV; h.grounded = false; ground = null; coyoteT = 0; bufferT = 0; cutOK = true; airT = 0;
    emit('jump'); body.impulse('jump');
  }

  // ---------------------------------------------------------------- render sync
  let stamp = -1;
  h.sync = () => {
    const a = clamp(ctx.alpha || 0, 0, 1);
    const st = (ctx.time || 0) + a * 1e-6;
    if (st === stamp) return; stamp = st;
    body.frame(px + (h.x - px) * a, py + (h.y - py) * a);
  };
  const r = ctx.renderer;
  if (r && typeof r.render === 'function') {
    const orig = r.render.bind(r);
    r.render = (scene, camera) => { if (scene === ctx.scene) h.sync(); return orig(scene, camera); };
  }

  const body = createLumenBody(ctx, h);
  h.root = body.root; h.light = body.light; h.body = body;
  body.step(0);
  body.frame(h.x, h.y);
  return h;
}
