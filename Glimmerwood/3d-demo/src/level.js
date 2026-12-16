// LEVEL: "The Waking Grove" — the whole demo room: collision contract + every world visual + the interactives.
// Builders live in src/world/*. The collision layout (src/world/layout.js) is the single source of truth; the
// terrain meshes are generated to match its top surfaces exactly. `?debug=1` draws the collision on top.
import * as THREE from 'three';
import { collision, SPAWN, SEED, BOUNDS, CAMERA_ZONES } from './world/layout.js';
import { U, clamp, lerp } from './world/util.js';
import { buildSky } from './world/sky.js';
import { buildTerrain } from './world/terrain.js';
import { buildFlora } from './world/flora.js';
import { buildWater } from './world/water.js';
import { buildProps } from './world/props.js';

const FOG = 0x1b2442;

export function createLevel(ctx) {
  const { scene, bus, renderer } = ctx;
  const q = ctx.quality || 'high';
  const C = collision();

  scene.background = new THREE.Color(0x05070f);
  scene.fog = new THREE.FogExp2(FOG, 0.0165);
  U.uFogColor.value.set(FOG); U.uFogDensity.value = scene.fog.density;

  const sky = buildSky(scene, q);
  const terrain = buildTerrain(scene, q);
  const flora = buildFlora(scene, q);
  const water = buildWater(scene, q, renderer);
  const props = buildProps(scene, q, ctx);
  water.reflectSkip.push(flora.grass, flora.fern, flora.flowers);

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0x5d6fb8, 0x0c1418, 0.55); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xa9c0ff, 1.25);
  moon.position.copy(U.uMoonDir.value).multiplyScalar(40);
  if (q !== 'low') {
    moon.castShadow = true;
    const S = q === 'high' ? 2048 : 1024; moon.shadow.mapSize.set(S, S);
    const cam = moon.shadow.camera; cam.left = -22; cam.right = 22; cam.top = 16; cam.bottom = -14; cam.near = 1; cam.far = 90;
    moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.03; moon.shadow.radius = 4;
  }
  scene.add(moon, moon.target);
  const rim = new THREE.DirectionalLight(0x6a4cff, 0.35); rim.position.set(10, 6, -20); scene.add(rim);   // violet back rim

  // accent point lights: a fixed pool (constant light count = no shader recompiles), assigned to the nearest anchors
  const anchors = [...terrain.lights, ...props.lights].map((a) => ({ ...a, w: 0, c: new THREE.Color(a.color) }));
  // lights that only appear when the grove wakes
  for (let x = 4; x < 138; x += 11) anchors.push({ x, y: 3 + (x % 3), z: -1.5, c: new THREE.Color(x % 2 ? 0xffb066 : 0xff7fd0), i: 0.9, w: 0, wake: true });
  const NL = q === 'low' ? 6 : 12;
  const pool = [];
  for (let i = 0; i < NL; i++) { const l = new THREE.PointLight(0xffffff, 0, 9, 2); l.userData.a = null; scene.add(l); pool.push(l); }

  // ---------------------------------------------------------------- state
  let woken = false, wakeT = 0;
  const level = {
    solids: C.solids, oneways: C.oneways, slopes: C.slopes, bouncers: C.bouncers, water: C.water,
    spawn: { ...SPAWN }, bounds: { ...BOUNDS }, cameraZones: CAMERA_ZONES.map((z) => ({ ...z })), seed: { ...SEED },
    get woken() { return woken; }, get wakeT() { return wakeT; },
    orbs: { get total() { return props.orbs.length; }, get got() { return props.got; } },
    /** Wind strength at a point (same formula as the GLSL `windAt`, so particles and foliage agree). */
    windAt(x, y, t = ctx.time) {
      return (Math.sin(x * 0.21 - t * 1.3) * 0.5 + Math.sin(x * 0.57 + y * 0.3 - t * 2.1) * 0.25 + 0.35) * (0.55 + gust(t));
    },
    groundAt: (x) => { let best = null; for (const s of C.solids) if (x >= s.x && x <= s.x + s.w) best = Math.max(best ?? -1e9, s.y + s.h); for (const s of C.slopes) if (x >= s.x0 && x <= s.x1) best = Math.max(best ?? -1e9, lerp(s.y0, s.y1, (x - s.x0) / (s.x1 - s.x0))); return best; },
    shafts: props.shafts,
    /** The Elder Tree's frame box (x = trunk centre, y = ground, w/h in units) for the view's wake framing. */
    tree: { ...terrain.tree },
    /** The per-zone colour grade (read-only): `fog`, `tint` (a post multiplier the view may apply), `zone` name. */
    grade: { fog: new THREE.Color(FOG), tint: new THREE.Color(1, 1, 1), zone: 'slope' },
    wake, update, ripple: (x, z, s) => water.ripple(x, z, s), meshes: { sky, terrain, flora, water, props, moon, pool },
  };
  const gust = (t) => Math.max(0, Math.sin(t * 0.23) * Math.sin(t * 0.61 + 1)) * 0.9 + (woken ? 0.15 : 0);

  function wake() {
    if (woken) return; woken = true; wakeT = 0;
    bus.emit('bloom', { x: SEED.x, y: SEED.y });
  }

  // ripples from the hero's own events
  bus.on('splash', (p) => water.ripple(p.x, 0, Math.min(2, 0.6 + (p.speed || 6) * 0.08)));
  bus.on('swim', (p) => water.ripple(p.x, 0, 0.5));

  // ---------------------------------------------------------------- colour script (per-zone grade by hero x)
  // fog, hemisphere sky/ground, hemi intensity, moon intensity, post tint
  const ZONES = [
    { name: 'slope', x: 0, fog: [0.07, 0.15, 0.16], sky: [0.30, 0.50, 0.52], gnd: [0.04, 0.09, 0.07], hi: 0.55, moon: 1.2, tint: [0.96, 1.04, 0.98] },
    { name: 'bridge', x: 30, fog: [0.07, 0.11, 0.26], sky: [0.30, 0.40, 0.78], gnd: [0.03, 0.05, 0.10], hi: 0.55, moon: 1.3, tint: [0.94, 0.98, 1.08] },
    { name: 'moonpool', x: 50, fog: [0.03, 0.16, 0.24], sky: [0.18, 0.58, 0.78], gnd: [0.02, 0.09, 0.12], hi: 0.6, moon: 1.35, tint: [0.9, 1.04, 1.08] },
    { name: 'shaft', x: 66, fog: [0.045, 0.045, 0.14], sky: [0.22, 0.22, 0.52], gnd: [0.02, 0.02, 0.06], hi: 0.4, moon: 0.85, tint: [0.92, 0.9, 1.06] },
    { name: 'canopy', x: 77, fog: [0.13, 0.11, 0.27], sky: [0.48, 0.40, 0.82], gnd: [0.05, 0.04, 0.09], hi: 0.6, moon: 1.4, tint: [1.02, 0.97, 1.06] },
    { name: 'elder', x: 116, fog: [0.07, 0.075, 0.1], sky: [0.28, 0.30, 0.38], gnd: [0.03, 0.03, 0.04], hi: 0.42, moon: 1.0, tint: [0.92, 0.92, 0.94] },
  ];
  const WAKE = { fog: [0.13, 0.11, 0.2], sky: [0.46, 0.42, 0.62], gnd: [0.08, 0.06, 0.05], hi: 0.62, moon: 1.25, tint: [1.06, 1.0, 0.94] };
  const BLEND = 3.5;   // half-width of the cross-fade at each zone border
  const gCur = { fog: [...ZONES[0].fog], sky: [...ZONES[0].sky], gnd: [...ZONES[0].gnd], hi: ZONES[0].hi, moon: ZONES[0].moon, tint: [...ZONES[0].tint] };
  let gInit = false;
  function zoneMix(x) {
    const out = { fog: [0, 0, 0], sky: [0, 0, 0], gnd: [0, 0, 0], hi: 0, moon: 0, tint: [0, 0, 0] };
    let i = 0; while (i < ZONES.length - 1 && x >= ZONES[i + 1].x) i++;
    let a = ZONES[i], b = a, k = 0;
    if (i < ZONES.length - 1 && x > ZONES[i + 1].x - BLEND) { b = ZONES[i + 1]; k = smoothT((x - (ZONES[i + 1].x - BLEND)) / (2 * BLEND)); }
    else if (i > 0 && x < ZONES[i].x + BLEND) { b = ZONES[i - 1]; k = smoothT(((ZONES[i].x + BLEND) - x) / (2 * BLEND)); }
    for (const f of ['fog', 'sky', 'gnd', 'tint']) for (let c = 0; c < 3; c++) out[f][c] = lerp(a[f][c], b[f][c], k);
    out.hi = lerp(a.hi, b.hi, k); out.moon = lerp(a.moon, b.moon, k);
    level.grade.zone = k < 0.5 ? a.name : b.name;
    return out;
  }
  const smoothT = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  function applyGrade(hx, e, dt) {
    const z = zoneMix(hx);
    const k = gInit ? Math.min(1, dt * 1.8) : 1; gInit = true;   // temporal ease: no snaps on respawn / teleport
    for (const f of ['fog', 'sky', 'gnd', 'tint']) for (let c = 0; c < 3; c++) gCur[f][c] += (lerp(z[f][c], WAKE[f][c], e) - gCur[f][c]) * k;
    gCur.hi += (lerp(z.hi, WAKE.hi, e) - gCur.hi) * k; gCur.moon += (lerp(z.moon, WAKE.moon, e) - gCur.moon) * k;
    scene.fog.color.setRGB(...gCur.fog); U.uFogColor.value.copy(scene.fog.color); level.grade.fog.copy(scene.fog.color);
    hemi.color.setRGB(...gCur.sky); hemi.groundColor.setRGB(...gCur.gnd); hemi.intensity = gCur.hi;
    moon.intensity = gCur.moon; level.grade.tint.setRGB(...gCur.tint);
    const pu = ctx.view && ctx.view.post && ctx.view.post.uniforms;   // optional: the view's grade may take a tint
    if (pu && pu.tint && pu.tint.value && pu.tint.value.setRGB) pu.tint.value.setRGB(...gCur.tint);
  }

  let lastHX = null, lastHY = null, rippleT = 0, brushT = 0;
  const tmp = new THREE.Vector3();

  function update(dt) {
    const t = ctx.time; const hero = ctx.hero;
    U.uTime.value = t; U.uWind.value = gust(t);
    const hx = hero ? hero.x : SPAWN.x, hy = hero ? hero.y : SPAWN.y;
    if (lastHX === null) { lastHX = hx; lastHY = hy; }
    U.uHero.value.set(hx, hy, 0);
    const vx = hero ? hero.vx || 0 : 0, vy = hero ? hero.vy || 0 : 0;
    U.uHeroVel.value.set(lerp(U.uHeroVel.value.x, vx, 0.2), lerp(U.uHeroVel.value.y, vy, 0.2));

    // wake wave
    if (woken && wakeT < 1) wakeT = Math.min(1, wakeT + dt / 4);
    const e = 1 - Math.pow(1 - wakeT, 2.2);
    U.uWake.value = woken ? Math.max(0.002, e) : 0;
    U.uWakeX.value = woken ? SEED.x + 6 - e * 170 : 999;
    U.uTreeWake.value = woken ? Math.min(20, U.uTreeWake.value + dt) : 0;
    applyGrade(hx, e, dt);
    if (terrain.haze) terrain.haze.material.color.setRGB(lerp(0.22, 0.42, e), lerp(0.17, 0.27, e), lerp(0.2, 0.16, e));

    // keep the play plane clear when the camera pulls far back (bloom wide shot): exp² fog grows with distance²
    { const cz = Math.max(1, ctx.camera.position.z); const d = 0.0165 * Math.min(1, Math.pow(27 / cz, 0.85)); scene.fog.density = d; U.uFogDensity.value = d; }
    // moon shadow follows the hero
    moon.target.position.set(hx, hy, 0); moon.position.set(hx, hy, 0).addScaledVector(U.uMoonDir.value, 40);
    sky.update(ctx.camera);

    // bouncers: falling onto a cap → hero.bounce(power), squash spring
    for (const B of props.bouncers) {
      const b = B.b; B.cd -= dt;
      if (hero && B.cd <= 0 && vy <= 0 && Math.abs(hx - b.x) < b.w / 2 + 0.25 && lastHY >= b.y - 0.05 && hy <= b.y + 0.08) {
        hero.y = b.y;
        if (typeof hero.bounce === 'function') hero.bounce(b.power); else hero.vy = b.power;
        B.v -= 9 + Math.min(10, -vy * 0.4); B.cd = 0.2;
        bus.emit('bounce', { x: hx, y: b.y, power: b.power });
      }
      B.v += (-B.s * 220 - B.v * 9) * dt; B.s += B.v * dt;
      const s = clamp(B.s, -0.6, 0.6);
      B.g.scale.set(1 - s * 0.35, 1 + s * 0.7, 1 - s * 0.35);
    }

    // orbs: drift, magnetize, pop
    for (const o of props.orbs) {
      if (o.state === 2) continue;
      if (o.state === 1) {   // popping
        o.t += dt; const k = o.t / 0.35; o.halo.scale.setScalar(1.3 + k * 3); o.halo.material.opacity = 0.85 * (1 - k); o.g.children[0].scale.setScalar(1 - k);
        if (k >= 1) { o.state = 2; o.g.visible = false; }
        continue;
      }
      const dx = hx - o.x, dy = hy + 0.65 - o.y; const d = Math.hypot(dx, dy);
      if (d < 2.8) { const f = (1 - d / 2.8) * 70 + 6; o.vx += dx / d * f * dt; o.vy += dy / d * f * dt; }
      else { o.vx += (o.hx - o.x) * 3 * dt; o.vy += (o.hy + Math.sin(t * 1.6 + o.ph) * 0.18 - o.y) * 3 * dt; }
      o.vx *= 1 - dt * 3.5; o.vy *= 1 - dt * 3.5; o.x += o.vx * dt; o.y += o.vy * dt;
      o.g.position.set(o.x + Math.sin(t * 0.9 + o.ph) * 0.06, o.y, Math.cos(t * 1.1 + o.ph) * 0.1);
      o.halo.material.opacity = 0.65 + 0.25 * Math.sin(t * 3 + o.ph);
      if (d < 0.55) { o.state = 1; o.t = 0; props.got++; bus.emit('collect', { x: o.x, y: o.y, kind: 'orb', got: props.got, total: props.orbs.length }); }
    }

    // the Ember Seed
    {
      const S = props.seed; const pulse = 0.5 + 0.5 * Math.sin(t * (woken ? 3 : 1.4));
      S.shell.rotation.y += dt * (woken ? 1.6 : 0.25);
      const open = woken ? Math.min(1, wakeT * 3) : 0;
      S.shell.children.forEach((leaf, i) => { leaf.rotation.x = open * 0.9; leaf.rotation.z = open * 0.25 * Math.sin(i); });
      S.coreMat.color.setRGB(lerp(2.6, 6, open) * (0.7 + 0.3 * pulse), lerp(1.1, 3.4, open) * (0.7 + 0.3 * pulse), lerp(0.35, 1.2, open));
      S.halo.scale.setScalar(lerp(3.2, 8, open) * (0.85 + 0.15 * pulse)); S.halo.material.opacity = lerp(0.7, 1, open);
      S.g.position.y = SEED.y + Math.sin(t * 1.2) * 0.08;
      if (!woken && hero && Math.abs(hx - SEED.x) < 1.1 && hy + 0.65 > SEED.y - 1.2 && hy < SEED.y + 0.8) wake();
    }

    // water: ripples while moving in it, fish
    const W = C.water[0];
    const inW = hx > W.x0 && hx < W.x1 && hy < W.y1 + 0.2 && hy + 1.3 > W.y1 - 0.4;
    rippleT -= dt;
    if (inW && rippleT <= 0 && (Math.abs(vx) > 0.5 || Math.abs(vy) > 0.5)) { water.ripple(hx, 0, 0.35 + Math.min(0.6, Math.abs(vx) * 0.06)); rippleT = 0.18; }
    const crossed = (lastHY > W.y1 && hy <= W.y1) || (lastHY < W.y1 && hy >= W.y1);
    if (crossed && hx > W.x0 && hx < W.x1) water.ripple(hx, 0, Math.min(2, 0.6 + Math.abs(vy) * 0.1));
    water.update(dt, hero ? { x: hx, y: hy, inWater: inW || hy < W.y1 } : null);

    // brushing through tall grass
    brushT -= dt;
    if (hero && hero.grounded && Math.abs(vx) > 2.5 && brushT <= 0 && !(hx > 52 && hx < 64) && hy < 4) {
      bus.emit('brush', { x: hx, y: hy, vx }); brushT = 0.28;
    }

    // accent lights: weight anchors by distance to the hero, fill the pool with the strongest
    for (const a of anchors) {
      const d = Math.abs(a.x - hx) + Math.abs(a.y - hy) * 0.5;
      const want = (a.wake ? e : 1) * clamp(1.4 - d / 22, 0, 1);
      a.w += (want - a.w) * Math.min(1, dt * 3);
    }
    const best = anchors.filter((a) => a.w > 0.01).sort((a, b) => b.w - a.w).slice(0, NL);
    for (let i = 0; i < NL; i++) {
      const l = pool[i], a = best[i];
      if (!a) { l.intensity = 0; continue; }
      const flick = 0.85 + 0.15 * Math.sin(t * 2.3 + a.x);
      const boost = a.seed ? lerp(1, 6, e) : 1 + e * 0.5;
      l.position.set(a.x, a.y, a.z); l.color.copy(a.c); l.distance = (a.far ? 16 : 9) * (1 + e * 0.3);
      l.intensity = a.i * a.w * flick * boost * 9;
    }
    lastHX = hx; lastHY = hy;
  }

  // ---------------------------------------------------------------- debug overlay
  if (ctx.params && ctx.params.get && ctx.params.get('debug') === '1') {
    const v = [], col = [];
    const seg = (x0, y0, x1, y1, c) => { v.push(x0, y0, 0.4, x1, y1, 0.4); col.push(...c, ...c); };
    for (const s of C.solids) { const c = [1, 0.3, 0.3]; seg(s.x, s.y, s.x + s.w, s.y, c); seg(s.x + s.w, s.y, s.x + s.w, s.y + s.h, c); seg(s.x + s.w, s.y + s.h, s.x, s.y + s.h, c); seg(s.x, s.y + s.h, s.x, s.y, c); }
    for (const o of C.oneways) seg(o.x, o.y, o.x + o.w, o.y, [0.3, 1, 0.3]);
    for (const s of C.slopes) seg(s.x0, s.y0, s.x1, s.y1, [1, 1, 0.3]);
    for (const b of C.bouncers) seg(b.x, b.y, b.x + b.w, b.y, [1, 0.3, 1]);
    for (const w of C.water) { const c = [0.3, 0.6, 1]; seg(w.x0, w.y1, w.x1, w.y1, c); seg(w.x0, w.y0, w.x1, w.y0, c); }
    seg(SPAWN.x - 0.3, SPAWN.y, SPAWN.x + 0.3, SPAWN.y + 0.6, [1, 1, 1]); seg(SEED.x - 0.4, SEED.y, SEED.x + 0.4, SEED.y, [1, 0.7, 0.2]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, fog: false }));
    lines.renderOrder = 999; scene.add(lines);
  }
  return level;
}
