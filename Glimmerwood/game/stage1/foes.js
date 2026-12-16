// @ts-check
// Stage 1 foes and boss — the Glimmerwood. Contract and ctx: AGENTS.md "Foes and bosses" (the same plug-in shape as
// game/stage2/foes.js and game/stage3/foes.js).
//
//   FOES   { crawler 'c', flyer 'f', spitter 't' }   BOSSES { blightmoth 'M' }
//
// These were main.js built-ins; the numbers, the drawing, the sounds and the order of every ctx.rnd() draw are the
// ones main.js used, so the recorded stage-1 runs replay exactly. Optional hooks used here besides the contract's:
//   contact(e, ctx)  (FOES) called after the foe's touch hurt Lumen (the flyer backs off)
//   music: false     (BOSSES) main starts no boss music on waking: the plug starts its own (the Blightmoth at its roar)
//   ctx.event(type, p) a living-world event (LIFE) at a point (the Blightmoth's dive landing is a 'quake')

/** @param {any} ctx @param {number} x @param {number} y @param {number} w @param {number} h */
const solidRect = (ctx, x, y, w, h) => ctx.MAP.rectSolid(Math.floor(x), Math.floor(y), w, h);
const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => (v < a ? a : v > b ? b : v);
/** the hero's centre (main.js used body.x + 4, body.y + 8) @param {any} ctx */
const heroAt = (ctx) => { const hb = ctx.hero.body; return { hx: hb.x + 4, hy: hb.y + 8 }; };

// ---- crawler: walks the ground at ±22 px/s, follows slopes, turns at walls, ledges and hazards ----
const crawler = {
  mark: 'c',
  /** @param {number} x @param {number} y @param {any} ctx */
  make(x, y, ctx) { return { kind: 'crawler', x: x - 7, y: y - 9, w: 14, h: 9, vx: 22 * (ctx.rnd() < 0.5 ? -1 : 1), vy: 0, hp: 2, hurt: 0, ph: ctx.rnd() * 6, dead: false }; },
  /** @param {any} e @param {number} dt @param {any} ctx */
  update(e, dt, ctx) {
    e.ph += dt;   // (main.js counts e.hurt down)
    const MAP = ctx.MAP;
    if (e.hurt > 0.15) { const kx = e.x + e.kb * dt; if (!solidRect(ctx, kx + 1, e.y, e.w - 2, e.h - 1)) e.x = kx; }
    else {
      const nx = e.x + e.vx * dt, dir = e.vx > 0 ? 1 : -1;
      // walk up and down slopes: lift up to 3 px out of a rise, follow the ground down 3 px
      let ny = e.y;
      if (solidRect(ctx, nx + 2, ny, e.w - 4, e.h)) { let k = 1; for (; k <= 3; k++) if (!solidRect(ctx, nx + 2, ny - k, e.w - 4, e.h)) break; ny = k <= 3 ? ny - k : ny; }
      else { for (let k = 0; k < 3 && !solidRect(ctx, nx + 2, ny + 1, e.w - 4, e.h); k++) { if (solidRect(ctx, nx + 2, ny + 2, e.w - 4, e.h)) { ny += 1; break; } ny += 1; } }
      const front = dir > 0 ? nx + e.w : nx - 1;
      const wall = solidRect(ctx, nx + 2, ny, e.w - 4, e.h);
      const ground = MAP.rectSolid(Math.floor(front), Math.floor(ny + e.h), 1, 5);
      if (wall || !ground || MAP.hazardAt(Math.floor(front), Math.floor(ny + e.h - 2), 1, 3)) e.vx = -e.vx; else { e.x = nx; e.y = ny; }
    }
    // gravity onto the floor
    if (!solidRect(ctx, e.x + 2, e.y + e.h, e.w - 4, 1)) { e.vy = Math.min(200, e.vy + 600 * dt); const ny = e.y + e.vy * dt; if (!solidRect(ctx, e.x + 2, ny, e.w - 4, e.h)) e.y = ny; else e.vy = 0; } else e.vy = 0;
  },
  /** @param {any} r @param {any} e @param {any} ctx */
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, { BLIGHT, THORN, EMBER } = ctx.ramps;
    B.style({ z: ctx.Z.ACTOR, occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const d = e.vx > 0 ? 1 : -1, step = Math.floor(e.ph * 8) % 2;
    for (let i = 0; i < 3; i++) B.rect(x + 3 + i * 4, y + 7 + ((i + step) % 2), 1, 2, BLIGHT[1]);
    B.ellipse(x + 7, y + 5, 7, 4, 0, hurt ? 0xffffff : BLIGHT[3]);
    B.style({ emis: hurt ? 120 : 0 });
    for (let i = 0; i < 4; i++) B.tri(x + 2 + i * 3, y + 3, x + 4 + i * 3, y + 3, x + 3 + i * 3 - d, y - 1 - (i % 2), THORN[3]);
    B.style({ emis: 140 });
    B.rect(x + (d > 0 ? 11 : 2), y + 4, 2, 1, EMBER[3]);
  },
};

// ---- flyer: bobs round its home, chases at 46 px/s within 96 px in line of sight, backs off after a hit or a touch ----
/** a flyer hovering round (x, y) (its home: the mark's tile centre for a placed one) @param {number} x @param {number} y @param {any} ctx */
const flyerAt = (x, y, ctx) => ({ kind: 'flyer', x: x - 6, y: y - 6, w: 12, h: 10, hx: x, hy: y, vx: 0, vy: 0, hp: 2, hurt: 0, ph: ctx.rnd() * 6, dead: false, aggro: 0, retreat: 0 });
const flyer = {
  mark: 'f',
  /** @param {number} x @param {number} y @param {any} ctx */
  make(x, y, ctx) { return flyerAt(x, y - 8, ctx); },
  /** @param {any} e @param {number} dt @param {any} ctx */
  update(e, dt, ctx) {
    e.ph += dt;
    const MAP = ctx.MAP, { hx, hy } = heroAt(ctx);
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
    if (!solidRect(ctx, nx, e.y, e.w, e.h)) e.x = nx; else e.vx = -e.vx * 0.5;
    if (!solidRect(ctx, e.x, ny, e.w, e.h)) e.y = ny; else e.vy = -e.vy * 0.5;
  },
  /** struck: it backs off for 0.6 s (never blocks) @param {any} e */
  hit(e) { e.retreat = 0.6; },
  /** its touch hurt Lumen: it backs off for 1.6 s @param {any} e */
  contact(e) { e.retreat = 1.6; e.aggro = 0; },
  /** @param {any} r @param {any} e @param {any} ctx */
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, { BLIGHT, EMBER } = ctx.ramps;
    B.style({ z: ctx.Z.ACTOR, occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const flap = Math.floor(e.ph * 12) % 2;
    B.style({ emis: hurt ? 120 : 0 });
    B.tri(x + 6, y + 4, x - 4, y - 3 + flap * 6, x + 2, y + 8, BLIGHT[2]);
    B.tri(x + 6, y + 4, x + 16, y - 3 + flap * 6, x + 10, y + 8, BLIGHT[2]);
    B.ellipse(x + 6, y + 5, 3, 5, 0, hurt ? 0xffffff : BLIGHT[3]);
    B.style({ emis: 150 });
    B.rect(x + 4, y + 3, 1, 1, EMBER[3]); B.rect(x + 7, y + 3, 1, 1, EMBER[3]);
    r.addLight({ x: x + 6, y: y + 4, color: [1, 0.4, 0.2], intensity: 0.3, radius: 20, kind: 'spark' });
  },
};

// ---- spitter: every 2.4 s, with Lumen within 220 px in line of sight, an ember shot at 80 px/s ----
const spitter = {
  mark: 't',
  /** @param {number} x @param {number} y @param {any} ctx */
  make(x, y, ctx) { return { kind: 'spitter', x: x - 6, y: y - 12, w: 12, h: 12, vx: 0, vy: 0, hp: 3, hurt: 0, ph: ctx.rnd() * 6, cd: 1 + ctx.rnd() * 1.5, dead: false }; },
  /** @param {any} e @param {number} dt @param {any} ctx */
  update(e, dt, ctx) {
    e.ph += dt;
    e.cd -= dt;
    const { hx, hy } = heroAt(ctx);
    const dx = hx - (e.x + 6), dy = hy - (e.y + 3), d = Math.hypot(dx, dy);
    if (e.cd <= 0 && d < 220 && ctx.MAP.lineOfSight(e.x + 6, e.y + 2, hx, hy)) {
      e.cd = 2.4; const s = 80;
      ctx.shoot({ x: e.x + 6, y: e.y + 2, vx: dx / d * s, vy: dy / d * s - 10, life: 4, r: 3, g: 0 });
      ctx.SFX.play('spit', { pan: clamp(dx / 200, -1, 1), gain: 0.6 });
    }
  },
  /** @param {any} r @param {any} e @param {any} ctx */
  draw(r, e, ctx) {
    const B = r.batch, x = Math.round(e.x), y = Math.round(e.y), hurt = e.hurt > 0.15, { BLIGHT, MOSS, EMBER } = ctx.ramps;
    B.style({ z: ctx.Z.ACTOR, occ: 0, emis: hurt ? 120 : 0, emisGI: null, outline: null, shade: 'round' });
    const puff = e.cd < 0.4 ? 1 : 0;
    B.rect(x + 5, y + 6, 2, 6, MOSS[1]);
    B.tri(x, y + 12, x + 6, y + 8, x + 3, y + 12, MOSS[2]); B.tri(x + 12, y + 12, x + 6, y + 8, x + 9, y + 12, MOSS[2]);
    B.circle(x + 6, y + 4, 5 + puff, hurt ? 0xffffff : BLIGHT[4]);
    B.style({ emis: 120 + puff * 80 });
    B.rect(x + 5, y + 1, 3, 2, EMBER[2 + puff]);
    r.addLight({ x: x + 6, y: y + 2, color: [1, 0.5, 0.2], intensity: 0.4 + puff * 0.4, radius: 26, kind: 'spark' });
  },
};

export const FOES = { crawler, flyer, spitter };

// ---- the Blightmoth (boss): hover → fan / tell → dive → stuck → rise / summon; enraged below half hp ----
const blightmoth = {
  mark: 'M',
  name: 'THE BLIGHTMOTH',
  introMusic: 'cave',     // its room is quiet until it wakes
  music: false,           // it starts 'boss' itself, at its roar
  sfxHit: 'bossHit',
  sfxRoar: 'bossRoar',
  /** @param {number} x @param {number} y */
  make(x, y) { return { kind: 'blightmoth', name: 'THE BLIGHTMOTH', x: x - 14, y: y - 12, w: 28, h: 22, hx: x, hy: y, vx: 0, vy: 0, hp: 18, max: 18, hurt: 0, ph: 0, st: 'intro', t: 0, cd: 2, dead: false, awake: false, dieT: 0, done: false }; },
  /** @param {any} B @param {number} dt @param {any} ctx */
  update(B, dt, ctx) {
    const { hx, hy } = heroAt(ctx), R = ctx.R, { EMBER, ROCK, BLIGHT } = ctx.ramps, rnd = ctx.rnd;
    B.t += dt; B.ph += dt;   // (main.js counts B.hurt down)
    if (B.dead) { B.dieT += dt; if (rnd() < 0.5) ctx.burst(B.x + rnd() * B.w, B.y + rnd() * B.h, 3, EMBER[3], 80, 0, 0.6); if (B.dieT > 2.6) B.done = true; return; }
    const cx = R.grid.pxW / 2, topY = 96;
    const enraged = B.hp < B.max / 2;
    if (B.st === 'intro') {
      if (Math.abs(hx - B.hx) < 200) {
        B.awake = true;
        if (B.t > 0.2 && !B.roared) { B.roared = true; ctx.SFX.play('bossRoar'); ctx.music('boss'); ctx.cam.addTrauma(0.6); ctx.toast('THE BLIGHTMOTH', 'Corruption at the heart of the grove'); }
        if (B.t > 2.2) { B.st = 'hover'; B.t = 0; }
      }
      return;
    }
    if (B.st === 'hover') {
      const tx = cx + Math.sin(B.ph * (enraged ? 0.9 : 0.6)) * (R.grid.pxW * 0.33), ty = topY + Math.sin(B.ph * 2.1) * 14;
      B.x += (tx - 14 - B.x) * Math.min(1, dt * 1.6); B.y += (ty - 11 - B.y) * Math.min(1, dt * 1.6);
      B.cd -= dt;
      if (B.cd <= 0) {
        const r = rnd();
        if (r < 0.33) { B.st = 'fan'; B.t = 0; B.shots = 0; }
        else if (r < 0.88) { B.st = 'tell'; B.t = 0; B.tx = hx; }
        else if (ctx.enemies.filter((/** @type {any} */ e) => e.kind === 'flyer' && !e.dead).length < 4) { B.st = 'summon'; B.t = 0; } else { B.st = 'fan'; B.t = 0; B.shots = 0; }
      }
    } else if (B.st === 'fan') {
      if (B.t > 0.35 * (B.shots + 1) && B.shots < (enraged ? 4 : 3)) {
        B.shots++;
        const n = enraged ? 7 : 5, base = Math.atan2(hy - (B.y + 11), hx - (B.x + 14));
        for (let i = 0; i < n; i++) { const a = base + (i - (n - 1) / 2) * 0.28; ctx.shoot({ x: B.x + 14, y: B.y + 14, vx: Math.cos(a) * 85, vy: Math.sin(a) * 85, life: 5, r: 3, g: 0 }); }
        ctx.SFX.play('spit');
      }
      if (B.t > 1.6) { B.st = 'hover'; B.cd = enraged ? 1.2 : 2; }
    } else if (B.st === 'tell') {
      B.x += (B.tx - 14 - B.x) * Math.min(1, dt * 3);
      if (B.t > (enraged ? 0.5 : 0.8)) { B.st = 'dive'; B.t = 0; B.vy = 0; ctx.SFX.play('bossRoar', { gain: 0.5, pitch: 1.4 }); }
    } else if (B.st === 'dive') {
      B.vy = Math.min(420, B.vy + 1400 * dt); B.y += B.vy * dt;
      if (solidRect(ctx, B.x + 4, B.y + B.h, B.w - 8, 2) || B.y > R.grid.pxH - 40) {
        B.st = 'stuck'; B.t = 0; ctx.cam.addTrauma(0.7); ctx.SFX.play('land', { pitch: 0.5 }); ctx.burst(B.x + 14, B.y + B.h, 20, ROCK[4], 120, 300, 0.7);
        if (ctx.event) ctx.event('quake', { x: B.x + 14, y: B.y + B.h });
        for (let i = 0; i < (enraged ? 6 : 4); i++) { const a = -Math.PI * (0.15 + 0.7 * i / ((enraged ? 6 : 4) - 1)); ctx.shoot({ x: B.x + 14, y: B.y + B.h - 4, vx: Math.cos(a) * 110, vy: Math.sin(a) * 160, life: 4, r: 3, g: 260 }); }
      }
    } else if (B.st === 'stuck') {
      if (B.t > (enraged ? 1.3 : 1.9)) { B.st = 'rise'; B.t = 0; }
    } else if (B.st === 'rise') {
      B.y += (topY - 11 - B.y) * Math.min(1, dt * 2.5);
      if (B.t > 0.9) { B.st = 'hover'; B.cd = enraged ? 1 : 1.8; }
    } else if (B.st === 'summon') {
      if (B.t > 0.6 && !B.summoned) {
        B.summoned = true;
        // two flyers hover round points beside it (built as ctx.spawn would, but at their hover point, not a mark's foot)
        for (const s of [-1, 1]) { const e = /** @type {any} */ (flyerAt(B.x + 14 + s * 30, B.y + 10, ctx)); e.plug = flyer; e.aggro = 3; ctx.enemies.push(e); }
        ctx.burst(B.x + 14, B.y + 11, 20, BLIGHT[4], 90, 0, 0.6);
      }
      if (B.t > 1.2) { B.st = 'hover'; B.cd = 2; B.summoned = false; }
    }
  },
  /** @param {any} r @param {any} Bo @param {any} ctx */
  draw(r, Bo, ctx) {
    const B = r.batch, x = Math.round(Bo.x), y = Math.round(Bo.y), hurt = Bo.hurt > 0.15, { BLIGHT, EMBER } = ctx.ramps;
    if (Bo.dead && Bo.dieT > 2) return;
    const flap = Math.floor(Bo.ph * (Bo.st === 'dive' ? 20 : 8)) % 3;
    const tell = Bo.st === 'tell' && Math.floor(Bo.t * 16) % 2 === 0;
    B.style({ z: ctx.Z.ACTOR, occ: 0, emis: hurt || tell ? 90 : 0, emisGI: null, outline: null, shade: 'round' });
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
  },
};

export const BOSSES = { blightmoth };
