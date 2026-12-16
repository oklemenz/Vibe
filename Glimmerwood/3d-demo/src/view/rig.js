// @ts-check
// Camera rig: critically damped follow with an eased look-ahead, stable vertical framing (re-centres on ground,
// when climbing high or falling far), a soft dead zone, smooth camera-zone blending, idle breathing, velocity yaw,
// world-bounds clamping, trauma screen shake, the intro crane and the bloom pull-back.

/** Unity-style SmoothDamp (critically damped spring). s = {v} keeps the velocity. */
function smoothDamp(cur, target, s, smoothTime, dt) {
  smoothTime = Math.max(0.0001, smoothTime);
  const omega = 2 / smoothTime, x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (s.v + omega * change) * dt;
  s.v = (s.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, t) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// cheap smooth 1D noise for shake
const noise = (t, k) => Math.sin(t * 13.1 + k * 7.3) * 0.5 + Math.sin(t * 21.7 + k * 3.1) * 0.3 + Math.sin(t * 37.3 + k * 11.9) * 0.2;

export const DEFAULT_ZONE = { dist: 23.5, offY: 2.2, fov: 32, lookAhead: 3.2 };
export const INTRO_T = 6.8;
// view-side framing: every zone's offY is raised so the ground line sits ~25 % up the frame (not mid-height)
const OFFY_LIFT = 1.7, CAM_RISE = 0.4;
// the vine shaft (x 65-77): framed by vertical motion only, unless the level's zones define their own lockX
const SHAFT = { x0: 65, x1: 77, lockX: 71, offY: 4 };
// the bloom wide shot: rise 2.2 s, hold 4.5 s, return 2 s
// aimed left of the seed so the Elder Tree (trunk x 134, crown 119-149) sits on the right third and the ground line
// falls ~22 % up the frame; the far-right boundary wall stays a thin strip at the edge
const WIDE_DX = -13.5, WIDE_DY = 9.4, WIDE_K = 2.15;
const WIDE_IN = 2.2, WIDE_HOLD = 4.5, WIDE_OUT = 2.0, WIDE_END = WIDE_IN + WIDE_HOLD + WIDE_OUT;
// hitstop: ctx.timeScale (main multiplies the sim's real time by it) dips to 0.1 and eases back to 1
const HITSTOP = { dash: 0.04, bounce: 0.04, bloom: 0.06 };

/** @param {any} ctx */
export function createRig(ctx) {
  const { camera, bus } = ctx;
  const hero = () => ctx.hero || { x: 0, y: 0, vx: 0, vy: 0, facing: 1, grounded: true };
  const level = () => ctx.level || {};
  const h0 = hero();

  const P = { ...DEFAULT_ZONE };               // blended zone params
  const fx = { x: h0.x, v: 0 }, fy = { x: h0.y + P.offY, v: 0 };
  let goalX = h0.x, anchorY = h0.y, anchorTrack = false;
  const lead = { x: 0, v: 0 };
  let vxS = 0, vyS = 0, lookDown = 0, fovKick = 0, lock = 0, lockX = 0, stopT = 0, stopLen = 0;
  ctx.timeScale = 1;
  const hitstop = (secs) => { if (secs > stopT) { stopT = secs; stopLen = secs; } };
  let trauma = 0, t = 0;
  let wideT = -1, wideAt = { x: 0, y: 0 };
  const intro = { on: !(ctx.params && (ctx.params.has('nointro') || ctx.params.has('skip'))), t: 0, skip: false, done: false, titled: false, prompt: false };
  const out = { focus: 22, x: 0, y: 0, wide: -1, heroSX: 0, heroSY: 0 };
  const V3 = new ctx.THREE.Vector3();

  /** zone params for the hero x, softly blended across 3-unit edges */
  function zoneTarget(x) {
    const zones = level().cameraZones || [];
    let wsum = 0; const acc = { dist: 0, offY: 0, fov: 0, lookAhead: 0, lock: 0, lockX: 0 };
    const hasLock = zones.some((z) => z.lockX !== undefined);
    for (const z0 of zones) {
      const z = !hasLock && z0.x0 <= SHAFT.x0 + 0.5 && z0.x1 >= SHAFT.x1 - 0.5 && z0.x1 - z0.x0 < 20 ? { ...z0, lockX: SHAFT.lockX, offY: Math.max(z0.offY ?? 0, SHAFT.offY) } : z0;
      const w = smooth(-3, 0, Math.min(x - z.x0, z.x1 - x));
      if (w <= 0) continue;
      wsum += w;
      acc.dist += w * (z.dist ?? DEFAULT_ZONE.dist); acc.offY += w * (z.offY ?? DEFAULT_ZONE.offY);
      acc.fov += w * (z.fov ?? DEFAULT_ZONE.fov); acc.lookAhead += w * (z.lookAhead ?? DEFAULT_ZONE.lookAhead);
      if (z.lockX !== undefined) { acc.lock += w; acc.lockX += w * z.lockX; }
    }
    const lock = clamp(acc.lock, 0, 1), lockX = acc.lock > 0 ? acc.lockX / acc.lock : 0;
    if (wsum < 1) {
      const r = 1 - wsum; wsum = 1;
      acc.dist += r * DEFAULT_ZONE.dist; acc.offY += r * DEFAULT_ZONE.offY; acc.fov += r * DEFAULT_ZONE.fov; acc.lookAhead += r * DEFAULT_ZONE.lookAhead;
    }
    return { dist: acc.dist / wsum, offY: acc.offY / wsum + OFFY_LIFT, fov: acc.fov / wsum, lookAhead: acc.lookAhead / wsum, lock, lockX };
  }

  // trauma from gameplay
  const add = (n) => { trauma = clamp(trauma + n, 0, 1); };
  // landing: the camera does not dip or bounce with Lumen (the body squash sells the impact); only a very hard
  // fall adds a little shake
  bus.on('land', (p) => {
    const s = Math.abs(p.speed || 0), k = clamp((s - 16) / 24, 0, 0.18);
    if (k > 0) add(k);
  });
  bus.on('dash', () => { add(0.18); fovKick = Math.max(fovKick, 2.2); hitstop(HITSTOP.dash); });
  bus.on('bounce', () => { add(0.28); fovKick = Math.max(fovKick, 3); hitstop(HITSTOP.bounce); });
  bus.on('walljump', () => add(0.04));
  bus.on('splash', (p) => { if (Math.abs(p.speed || 0) > 10) add(0.12); });
  bus.on('bloom', (p) => { add(0.65); wideT = 0; hitstop(HITSTOP.bloom); const s = level().seed || p || hero(); wideAt = { x: (p && p.x) ?? s.x, y: (p && p.y) ?? s.y }; });
  bus.on('hurt', () => add(0.35));

  const skip = () => { if (intro.on && !intro.done && intro.t > 0.15) intro.skip = true; };
  addEventListener('keydown', skip); addEventListener('pointerdown', skip); addEventListener('touchstart', skip);

  if (intro.on) { const h = hero(); h.locked = true; bus.emit('intro', { phase: 'start', x: h.x, y: h.y }); }

  /** @param {number} dt real frame time */
  function update(dt) {
    dt = Math.min(dt, 0.1);            // same clamp as the sim (main.js)
    t += dt;
    const h = hero(), lv = level();
    // hitstop: hold 0.1 for most of the beat, then ease back to 1 over its last third
    if (stopT > 0) { stopT = Math.max(0, stopT - dt); const r = stopT / stopLen; ctx.timeScale = r > 0.33 ? 0.1 : 1 - 0.9 * smooth(0, 0.33, r); }
    else ctx.timeScale = 1;
    // follow the interpolated render position (what the player sees), not the raw sim step
    if (typeof h.sync === 'function') h.sync();
    const rp = h.root && h.root.position;
    const hx = rp ? rp.x : h.x, hy = rp ? rp.y : h.y;
    const aspect = camera.aspect || 16 / 9;

    // zone params: slow, smooth transitions
    const zt = zoneTarget(hx);
    lock = damp(lock, zt.lock, 2.2, dt); if (zt.lock > 0) lockX = zt.lockX;
    P.dist = damp(P.dist, zt.dist, 1.6, dt); P.offY = damp(P.offY, zt.offY, 1.6, dt);
    P.fov = damp(P.fov, zt.fov, 1.6, dt); P.lookAhead = damp(P.lookAhead, zt.lookAhead, 1.6, dt);
    // keep about the same horizontal framing on narrow screens
    const dist = P.dist * Math.pow(Math.max(1, (16 / 9) / aspect), 0.6);

    // --- horizontal: eased look-ahead + soft dead zone + critically damped follow
    vxS = damp(vxS, h.vx || 0, 5, dt); vyS = damp(vyS, h.vy || 0, 6, dt);
    const moving = clamp(Math.abs(vxS) / 7, 0, 1);
    const dir = Math.abs(vxS) > 0.4 ? Math.sign(vxS) : (h.facing || 1);
    // lead: at least ~a quarter of the half-frame ahead (zones may ask for more), so a steady run puts Lumen
    // about a third of the screen behind centre
    const halfW0 = dist * Math.tan((P.fov * Math.PI) / 360) * aspect;
    const leadGoal = dir * Math.max(P.lookAhead, 0.27 * halfW0 + 0.5) * (0.3 + 0.7 * moving);
    lead.x = smoothDamp(lead.x, leadGoal, lead, 0.8, dt);
    // velocity feedforward cancels the follow lag (v * smoothTime), so the lead really puts space ahead of him
    let tx = hx + lead.x + vxS * 0.30;
    const dz = 0.5;
    tx += (lockX - tx) * lock;
    const d = tx - goalX; if (Math.abs(d) > dz) goalX += d - Math.sign(d) * dz;
    fx.x = smoothDamp(fx.x, goalX, fx, 0.4, dt);

    // --- vertical: stable during jumps
    const settled = h.grounded || h.wall || h.inWater || h.state === 'wall' || h.state === 'swim' || h.locked;
    const vy = h.vy || 0;
    // The anchor is the ground line. A normal jump (up to UP_BAND above it) leaves the camera where it is; only the
    // part of a climb above the band is followed, softly. Small ground changes (steps, slope wobble) are ignored
    // until they add up (GROUND_HYST), so the frame does not ripple while running over uneven moss.
    const UP_BAND = 3.2, GROUND_HYST = 0.45, FALL_BAND = 1.2;
    if (settled) {
      // once the ground line has moved past the hysteresis, track it all the way (no residual offset)
      if (Math.abs(hy - anchorY) > GROUND_HYST || h.inWater || h.state === 'wall') anchorTrack = true;
      if (anchorTrack) { anchorY = damp(anchorY, hy, 3, dt); if (Math.abs(hy - anchorY) < 0.02) anchorTrack = false; }
    } else {
      anchorTrack = false;
      if (hy > anchorY + UP_BAND) anchorY = damp(anchorY, hy - UP_BAND, 3, dt);  // a big climb: follow the excess
      // the descent of an ordinary jump back to the same ground changes nothing; only a fall BELOW the ground line
      // is followed (and a long one led a little, so the landing spot comes into view)
      if (hy < anchorY - FALL_BAND) anchorY = Math.min(anchorY, hy + FALL_BAND + (vy < -10 ? vy * 0.08 : 0));
    }
    lookDown = damp(lookDown, 0, 2.5, dt);
    const fallingFast = vy < -10 && !settled;
    fy.x = smoothDamp(fy.x, anchorY + P.offY + lookDown, fy, fallingFast ? 0.32 : 0.75, dt);

    let focusX = fx.x, focusY = fy.x, camDist = dist, fov = P.fov;

    // --- hard safety band (a last resort: normal framing never touches it): Lumen's centre stays inside screen y [-0.85, 0.75]
    {
      const halfH = camDist * Math.tan((fov * Math.PI) / 360), hc = hy + 0.65;
      focusY = clamp(focusY, hc - halfH * 0.75, hc + halfH * 0.85);   // keep Lumen's centre inside screen y [-0.85, 0.75]
    }

    // --- clamp the framed rectangle at the play plane into the world bounds
    const b = lv.bounds;
    if (b) {
      const halfH = camDist * Math.tan((fov * Math.PI) / 360), halfW = halfH * aspect;
      focusX = b.x1 - b.x0 > halfW * 2 ? clamp(focusX, b.x0 + halfW, b.x1 - halfW) : (b.x0 + b.x1) / 2;
      focusY = b.y1 - b.y0 > halfH * 2 ? clamp(focusY, b.y0 + halfH, b.y1 - halfH) : (b.y0 + b.y1) / 2;
    }

    // --- bloom pull-back: a composed wide shot on the Elder Tree (after the bounds clamp: it may look past x1)
    if (wideT >= 0) {
      wideT += dt;
      const e = ease(smooth(0, WIDE_IN, wideT)) * (1 - ease(smooth(WIDE_IN + WIDE_HOLD, WIDE_END, wideT)));
      const shot = lv.bloomShot || { x: wideAt.x + WIDE_DX, y: wideAt.y + WIDE_DY, dist: P.dist * WIDE_K };
      focusX += (shot.x - focusX) * e; focusY += (shot.y - focusY) * e;
      camDist += ((shot.dist ?? camDist) - camDist) * e; fov += 3 * e;
      if (wideT > WIDE_END) wideT = -1;
    }
    out.wide = wideT >= 0 ? wideT : -1;

    // --- idle breathing + velocity yaw / tilt (depth parallax)
    const idle = 1 - clamp(Math.abs(vxS) / 3, 0, 1);
    const sway = 0.35 + 0.65 * idle;
    let cx = focusX - vxS * 0.06 + Math.sin(t * 0.37) * 0.08 * sway;
    let cy = focusY + CAM_RISE + Math.sin(t * 0.53 + 1.3) * 0.05 * sway;
    let cz = camDist + Math.sin(t * 0.29) * 0.08 * sway;
    let lx = focusX, ly = focusY, lz = 0;

    // --- intro crane: high & wide among the canopy → down onto Lumen asleep
    if (intro.on && !intro.done) {
      intro.t += dt * (intro.skip ? 4 : 1);
      const it = intro.t;
      const u = ease(smooth(0.3, INTRO_T - 0.5, it));
      const sx = h.x + 7, sy = h.y + 24;
      cx = sx - 8 + (cx - sx + 8) * u; cy = sy + 6 + (cy - sy - 6) * u; cz = 42 + (cz - 42) * u;
      lx = sx + (lx - sx) * u; ly = sy - 3 + (ly - sy + 3) * u; lz = -6 * (1 - u);
      fov = 40 + (fov - 40) * u;
      if (ctx.ui) {
        if (!intro.titled && it > 1.6 && !intro.skip) { intro.titled = true; ctx.ui.title('GLIMMERWOOD', 'The Waking Grove', 3.6); }
        if (!intro.prompt && it > 0.6) { intro.prompt = true; ctx.ui.prompt(true); }
        if (intro.skip) { if (ctx.ui.titleOff) ctx.ui.titleOff(); ctx.ui.prompt(false); }
      }
      if (it >= INTRO_T) {
        intro.done = true; h.locked = false;
        if (ctx.ui) ctx.ui.prompt(false);
        bus.emit('intro', { phase: 'end', x: h.x, y: h.y });
        bus.emit('wake', { x: h.x, y: h.y });
      }
    }

    // --- trauma shake (squared, smooth noise), dash FOV punch
    trauma = Math.max(0, trauma - dt * 1.25);
    fovKick = damp(fovKick, 0, 5, dt);
    const sh = trauma * trauma;
    const st = t * 2.2;
    cx += noise(st, 1) * sh * 0.55; cy += noise(st, 2) * sh * 0.45;
    lx += noise(st, 1) * sh * 0.4; ly += noise(st, 2) * sh * 0.35;

    camera.position.set(cx, cy, cz);
    camera.lookAt(lx, ly, lz);
    camera.rotateZ(noise(st, 3) * sh * 0.035 - vxS * 0.0012);
    const f = fov + fovKick;
    if (Math.abs(camera.fov - f) > 1e-4) { camera.fov = f; camera.updateProjectionMatrix(); }

    out.focus = Math.hypot(cx - lx, cy - ly, cz);   // distance to the play plane point
    out.x = lx; out.y = ly;
    // Lumen's projected screen position (NDC -1..1), for the UI and for tests
    camera.updateMatrixWorld();
    V3.set(hx, hy + 0.65, 0).project(camera);
    out.heroSX = V3.x; out.heroSY = V3.y;
  }

  return {
    update,
    /** @param {number} n 0..1 trauma */ shake(n) { add(n); },
    intro, params: P, out,
    get trauma() { return trauma; },
    skipIntro() { intro.skip = true; },
  };
}
