// @ts-check
// Lumen's body: the procedural character (head, eyes, antenna-ears, ribbon tail, moth wings, feet, inner light)
// and all of its animation. step() runs on the fixed step (pose springs + verlet); frame() runs once per render
// frame and only applies the interpolation offset, so motion is smooth at any refresh rate.
import { spiritMaterial, ribbonMaterial, wingMaterial, haloTexture } from './materials.js';
import { Chain, TubeSkin, RibbonSkin } from './chain.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bump = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return Math.sin(t * Math.PI); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
/** damped spring, returns nothing; s = { x, v } */
function spring(s, target, k, zeta, dt) {
  const c = 2 * Math.sqrt(k) * zeta;
  s.v += ((target - s.x) * k - s.v * c) * dt;
  s.x += s.v * dt;
}

const EAR_N = 7, EAR_SEG = 0.15, TAIL_N = 13, TAIL_SEG = 0.105;
const YAW = 0.86;                                   // facing yaw (rad): 3/4 view so the face reads to the camera

/** @param {any} ctx @param {any} h the hero (read-only here) */
export function createLumenBody(ctx, h) {
  const { THREE, scene } = ctx;
  let seed = 0x51f15e;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  // ---------------------------------------------------------------- materials
  const skin = spiritMaterial(THREE, { base: [0.78, 0.66, 0.5], core: [0.95, 0.8, 0.55], rim: [1.0, 0.7, 0.36], rimAmt: 1.15 });
  const bodySkin = spiritMaterial(THREE, { base: [0.98, 0.55, 0.22], core: [1.0, 0.8, 0.5], rim: [1.0, 0.62, 0.28], rimAmt: 1.35 });
  const earSkin = spiritMaterial(THREE, { base: [0.9, 0.82, 0.7], core: [1, 0.9, 0.7], rim: [1.0, 0.7, 0.4], rimAmt: 0.8 });
  const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.7, 0.75), toneMapped: false, fog: false });
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.016, 0.04), fog: true });
  const shineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.7), toneMapped: false });
  const ribbon = ribbonMaterial(THREE);
  const wings = wingMaterial(THREE);
  const haloTex = haloTexture(THREE);
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: new THREE.Color(1, 0.85, 0.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.12, fog: false });
  const haloWideMat = haloMat.clone(); haloWideMat.opacity = 0.04;
  // inverted-hull outline: a dark edge so Lumen's silhouette separates from bright foliage and bloom
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x0a1820, side: THREE.BackSide, fog: true });
  const outline = (m, k = 1.05) => { const o = new THREE.Mesh(m.geometry, outlineMat); o.scale.setScalar(k); o.renderOrder = -1; m.add(o); return o; };

  // ---------------------------------------------------------------- rig
  const root = new THREE.Group(); root.name = 'Lumen';
  const lean = new THREE.Group(); root.add(lean);
  const squash = new THREE.Group(); lean.add(squash);
  const spinP = new THREE.Group(); spinP.position.y = 0.62; squash.add(spinP);
  const inner = new THREE.Group(); inner.position.y = -0.62; spinP.add(inner);
  const yaw = new THREE.Group(); inner.add(yaw);

  const sph = (r, ws = 28, hs = 20) => new THREE.SphereGeometry(r, ws, hs);
  const bodyM = new THREE.Mesh(sph(0.2), bodySkin); bodyM.position.y = 0.4; bodyM.scale.set(1, 1.22, 0.95); yaw.add(bodyM); outline(bodyM, 1.06);
  const headG = new THREE.Group(); headG.position.y = 0.86; yaw.add(headG);
  const headM = new THREE.Mesh(sph(0.36, 40, 28), skin); headM.scale.set(1.04, 0.95, 1); headG.add(headM); outline(headM);
  // a little tuft on the forehead
  const tuft = new THREE.Mesh(sph(0.11, 16, 12), skin); tuft.position.set(0.0, 0.31, 0.12); tuft.scale.set(1.3, 0.55, 1); headG.add(tuft);

  // eyes: big, dark, glossy; two highlights each
  const eyes = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const dir = new THREE.Vector3(s * 0.4, -0.02, 0.92).normalize();
    g.position.copy(dir.clone().multiplyScalar(0.335));
    g.lookAt(g.position.clone().multiplyScalar(2));
    const e = new THREE.Mesh(sph(1, 20, 14), eyeMat); e.scale.set(0.088, 0.118, 0.045); g.add(e);
    const s1 = new THREE.Mesh(sph(1, 10, 8), shineMat); s1.scale.setScalar(0.03); s1.position.set(-0.028, 0.045, 0.04); g.add(s1);
    const s2 = new THREE.Mesh(sph(1, 8, 6), shineMat); s2.scale.setScalar(0.014); s2.position.set(0.03, -0.04, 0.04); g.add(s2);
    headG.add(g); eyes.push(g);
  }
  // soft blush under the eyes (subtle warmth)
  const blushMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.45, 0.35), transparent: true, opacity: 0.35, depthWrite: false });
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(sph(1, 12, 8), blushMat);
    const dir = new THREE.Vector3(s * 0.62, -0.32, 0.72).normalize();
    b.position.copy(dir.multiplyScalar(0.345)); b.lookAt(b.position.clone().multiplyScalar(2)); b.scale.set(0.06, 0.035, 0.01);
    headG.add(b);
  }
  const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(1.7); headG.add(halo);
  const haloWide = new THREE.Sprite(haloWideMat); haloWide.scale.setScalar(5.5); haloWide.position.y = -0.3; headG.add(haloWide);

  // feet + arm nubs
  const feet = [-1, 1].map((s) => { const m = new THREE.Mesh(sph(0.075, 14, 10), bodySkin); m.scale.set(1, 0.8, 1.3); m.userData.s = s; yaw.add(m); return m; });
  const arms = [-1, 1].map((s) => { const m = new THREE.Mesh(sph(0.06, 12, 8), bodySkin); m.scale.set(0.9, 1.25, 0.9); m.userData.s = s; yaw.add(m); return m; });

  // moth wings on the back
  const wingGeo = new THREE.PlaneGeometry(0.62, 0.5); wingGeo.translate(0.31, 0, 0);
  const wingRig = [-1, 1].map((s) => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.06, 0.55, -0.15); pivot.scale.x = s;
    const flap = new THREE.Group(); pivot.add(flap);
    const m = new THREE.Mesh(wingGeo, wings); m.renderOrder = 2; flap.add(m);
    yaw.add(pivot); return { pivot, flap };
  });

  const neck = new THREE.Object3D(); neck.position.set(0, 0.6, -0.2); yaw.add(neck);
  const light = new THREE.PointLight(0xffc98a, 7, 8.5, 2);
  light.position.set(0, 0.8, 0.35); light.castShadow = false; light.name = 'LumenLight';
  yaw.add(light);
  scene.add(root);

  // ears + tail (world space)
  const ears = [-1, 1].map((s) => {
    const c = new Chain(EAR_N, EAR_SEG);
    for (let i = 0; i < EAR_N; i++) c.k[i] = 0.07 + 0.32 * Math.pow(1 - i / EAR_N, 1.4);
    const tube = new TubeSkin(THREE, c, 0.036, 0.013, earSkin, 7, 3);
    const tip = new THREE.Mesh(sph(0.052, 14, 10), tipMat); tip.frustumCulled = false;
    const tipHalo = new THREE.Sprite(haloMat.clone()); tipHalo.material.color.setRGB(1, 0.8, 0.45); tipHalo.material.opacity = 0.5; tipHalo.scale.setScalar(0.55);
    scene.add(tube.mesh); scene.add(tip); scene.add(tipHalo);
    return { s, c, tube, tip, tipHalo, k0: Float32Array.from(c.k) };
  });
  const tail = new Chain(TAIL_N, TAIL_SEG);
  for (let i = 0; i < TAIL_N; i++) tail.k[i] = 0.012 + 0.03 * (1 - i / TAIL_N);
  const tailSkin = new RibbonSkin(THREE, tail, ribbon, 0.2, 0.035);
  tailSkin.mesh.renderOrder = 3; scene.add(tailSkin.mesh);

  // dash afterimages: silhouette ghosts of head, body and wings (tinted, faint, below the bloom threshold)
  const ghostSrc = [headM, bodyM, ...wingRig.map((w) => w.flap.children[0])];
  // the wing planes need the wing shape as an alpha mask (the wing shader's two lobes)
  const wingMask = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g2 = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g2.fillStyle = '#fff';
    g2.beginPath(); g2.ellipse(32, 64 * 0.37, 32 * 0.9, 64 * 0.34 * 0.9, 0, 0, Math.PI * 2); g2.fill();
    g2.beginPath(); g2.ellipse(64 * 0.33, 64 * 0.7, 64 * 0.34 * 0.9, 64 * 0.27 * 0.9, 0, 0, Math.PI * 2); g2.fill();
    return new THREE.CanvasTexture(c);
  })();
  const ghosts = [];
  for (let i = 0; i < 4; i++) {
    const opt = { color: new THREE.Color(0.14, 0.36, 0.42), transparent: true, opacity: 0, depthWrite: false, side: THREE.FrontSide, fog: true };
    const mat = new THREE.MeshBasicMaterial(opt);
    const wmat = new THREE.MeshBasicMaterial(Object.assign({}, opt, { color: new THREE.Color(0.62, 0.5, 0.26), alphaMap: wingMask, side: THREE.DoubleSide }));
    const g = new THREE.Group(); g.visible = false; scene.add(g);
    const parts = ghostSrc.map((src, j) => { const m = new THREE.Mesh(src.geometry, j < 2 ? mat : wmat); m.matrixAutoUpdate = false; m.frustumCulled = false; g.add(m); return m; });
    ghosts.push({ g, mat, wmat, parts, mats: parts.map(() => new THREE.Matrix4()), cx: 0, cy: 0, life: 0 });
  }
  let ghostI = 0, ghostT = 0;
  const gM = new THREE.Matrix4(), gS = new THREE.Matrix4(), gT = new THREE.Matrix4(), noSpin = new THREE.Matrix4(), tmp3 = new THREE.Vector3();

  // ---------------------------------------------------------------- pose state
  const S = {
    sy: { x: 1, v: 0 }, yaw: { x: YAW * h.facing, v: 0 }, lean: { x: 0, v: 0 }, pitch: { x: 0, v: 0 },
    headY: { x: 0, v: 0 }, bob: 0, spin: 0, spinT: 1, spinDir: 1,
    earLift: 0.4, earSpread: 0.35, earCurl: 0.16, wingOpen: 0, flap: 0, flapAmp: 0, flapRate: 10,
    glow: 0.3, dashKick: 0, eye: 0, blinkT: 2, blink: 0, twitchT: 2.5, time: 0, landT: 0, wallPose: 0, swimPh: 0, glide: 0, dash: 0,
  };
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const restEar = (s, i) => {
    let x = s * 0.15, y = 0.29, z = -0.05;
    for (let k = 0; k < i; k++) {
      const th = S.earLift + S.earCurl * k;
      const dx = s * S.earSpread * (1 - 0.06 * k), dy = Math.cos(th), dz = -Math.sin(th);
      const l = Math.hypot(dx, dy, dz);
      x += (dx / l) * EAR_SEG; y += (dy / l) * EAR_SEG; z += (dz / l) * EAR_SEG;
    }
    return tmp.set(x, y, z);
  };

  // ---------------------------------------------------------------- events from the controller
  const api = {
    root, light,
    /** @param {string} kind @param {number} [amt] */
    impulse(kind, amt = 0) {
      if (kind === 'jump') { S.sy.x = 0.78; S.sy.v = 9; for (const e of ears) e.c.kick(2, 0, -3, 0, 1 / 120); }
      else if (kind === 'airjump') { S.sy.x = 0.85; S.sy.v = 7; S.spinT = 0; S.spinDir = -h.facing; S.flapAmp = 1.2; S.flapRate = 26; }
      else if (kind === 'walljump') { S.sy.x = 0.82; S.sy.v = 8; S.flapAmp = 0.8; S.flapRate = 22; }
      else if (kind === 'land') { const k = clamp(amt / 22, 0.12, 1); S.sy.v -= 5 + 14 * k; S.landT = 0.16 * k + 0.05; for (const e of ears) e.c.kick(2, 0, -amt * 0.5, 0, 1 / 120); }
      else if (kind === 'bounce') { S.sy.x = 0.7; S.sy.v = 14; S.flapAmp = 1.3; S.flapRate = 24; }
      else if (kind === 'dash') { ghostT = 0; S.dashKick = 1 / 60; }
      else if (kind === 'splash') { S.sy.v -= 6; }
      else if (kind === 'stroke') { S.sy.v += 5; S.flapAmp = 0.6; }
    },
    /** fixed step: pose + verlet */
    step(dt) {
      S.time += dt; const t = S.time;
      const st = h.state, fac = h.facing, sp = Math.abs(h.vx);
      const runN = clamp(sp / 7.2, 0, 1.4);
      const asleep = st === 'sleep' ? 1 : st === 'wake' ? 1 - smooth(0.05, 0.5, h.wakeP) : 0;
      const wakeStretch = st === 'wake' ? bump(0.22, 0.68, h.wakeP) : 0;
      const air = !h.grounded && !h.inWater && st !== 'sleep' && st !== 'wake';

      // --- squash & stretch
      let syT = 1 + Math.sin(t * (asleep > 0.5 ? 1.6 : 2.4)) * (asleep > 0.5 ? 0.035 : 0.014);
      if (air) syT += h.vy > 0 ? clamp(h.vy * 0.013, 0, 0.2) : clamp(-h.vy * 0.005, 0, 0.1);
      if (st === 'dash') syT = 0.86;
      if (st === 'glide') syT = 0.94;
      if (st === 'wall') syT = 1.06;
      syT = syT * (1 - asleep * 0.24) + wakeStretch * 0.28;
      S.landT -= dt; if (S.landT > 0) syT -= 0.18;
      spring(S.sy, syT, 360, 0.32, dt);
      const sy = clamp(S.sy.x, 0.55, 1.5), sxz = 1 / Math.sqrt(sy);
      S.dashKick -= dt;
      if (S.dashKick > 0) squash.scale.set(1.25, 0.85, 1);   // a one-frame squash-stretch: the dash reads through shape
      else squash.scale.set(sxz * (st === 'dash' ? 1.12 : 1), sy, sxz);

      // --- lean into speed
      let leanT = -h.vx * (h.grounded ? 0.026 : 0.018);
      if (st === 'dash') leanT = -fac * 0.38;
      if (st === 'wall') leanT = h.wall * 0.12;
      if (st === 'glide') leanT = -fac * 0.22;
      if (st === 'swim') leanT = -h.vx * 0.05;
      spring(S.lean, clamp(leanT, -0.45, 0.45), 180, 0.6, dt);
      lean.rotation.z = S.lean.x;

      // --- double-jump spin (a front flip)
      // a quick tuck: 0.8 of a turn in the first 60 %, then an eased settle through the last 0.2
      if (S.spinT < 1) {
        S.spinT = Math.min(1, S.spinT + dt / 0.34); const u = S.spinT;
        const e = u < 0.6 ? 0.8 * (1 - Math.pow(1 - u / 0.6, 2.2)) : 0.8 + 0.2 * smooth(0.6, 1, u);
        S.spin = e * Math.PI * 2 * S.spinDir;
      }
      else S.spin = 0;
      spinP.rotation.z = S.spin;

      // --- turn (through the front, so the face sweeps past the camera)
      let yawT = fac * YAW;
      if (asleep > 0) yawT = fac * (YAW + 0.5 * asleep);
      if (st === 'wall') yawT = fac * 0.55;
      if (st === 'idle') yawT = fac * (YAW - 0.18 + Math.sin(t * 0.35) * 0.08);
      spring(S.yaw, yawT, 260, 0.85, dt);
      yaw.rotation.y = S.yaw.x;

      // --- body bob & run cycle
      const ph = h.runPhase;
      let bobT = 0;
      if (st === 'run') bobT = Math.abs(Math.sin(ph)) * 0.07 * clamp(runN, 0.3, 1);
      if (st === 'swim') { S.swimPh += dt * (3 + sp * 1.6); bobT = Math.sin(t * 2.6) * 0.05; }
      S.bob = damp(S.bob, bobT, 30, dt);
      inner.position.y = -0.62 + S.bob - asleep * 0.06;

      // forward pitch (local x): runs lean forward, glide dives, sleep curls
      let pitchT = (st === 'run' ? 0.14 * runN : 0) + (st === 'glide' ? 0.35 : 0) + (st === 'dash' ? 0.25 : 0) + asleep * 0.35 - wakeStretch * 0.25;
      if (air && st !== 'glide' && st !== 'dash') pitchT += clamp(-h.vy * 0.012, -0.2, 0.15);
      spring(S.pitch, pitchT, 160, 0.7, dt);
      yaw.rotation.x = S.pitch.x;

      // head: nod, look up at the apex, sleep droop
      const apex = air && Math.abs(h.vy) < 3 ? 1 - Math.abs(h.vy) / 3 : 0;
      headG.rotation.x = asleep * 0.6 - apex * 0.18 - wakeStretch * 0.35 + (st === 'run' ? Math.sin(ph * 2) * 0.04 : 0);
      headG.rotation.z = (st === 'idle' ? Math.sin(t * 0.7) * 0.05 : 0) + asleep * 0.18;
      spring(S.headY, asleep * -0.12 + (st === 'run' ? Math.sin(ph * 2 + 0.6) * 0.02 : 0), 200, 0.6, dt);
      headG.position.y = 0.86 + S.headY.x;

      // feet + arms
      for (const f of feet) {
        const s = f.userData.s; let fx = s * 0.09, fy = 0.065, fz = 0.02;
        if (st === 'run') { const a = ph + (s > 0 ? 0 : Math.PI); fz = Math.sin(a) * 0.15 * clamp(runN, 0.4, 1); fy = 0.06 + Math.max(0, Math.cos(a)) * 0.1; }
        else if (st === 'swim') { const a = S.swimPh + (s > 0 ? 0 : Math.PI); fz = Math.sin(a) * 0.12 - 0.05; fy = 0.12 + Math.cos(a) * 0.06; }
        else if (st === 'wall') { fz = -0.12; fy = 0.12 + (s > 0 ? 0.08 : 0); }
        else if (air) { const tuck = h.vy > 0 ? 1 : 0; fy = 0.1 + tuck * 0.08; fz = h.vy > 0 ? 0.06 : -0.04 + Math.sin(t * 9 + s) * 0.03; }
        if (asleep > 0) { fy = fy * (1 - asleep) + 0.14 * asleep; fz = fz * (1 - asleep) + 0.12 * asleep; fx *= 1 + asleep * 0.4; }
        f.position.set(fx, fy, fz);
      }
      for (const a of arms) {
        const s = a.userData.s; let ax = s * 0.19, ay = 0.46, az = 0.03;
        if (st === 'run') az = -Math.sin(ph + (s > 0 ? 0 : Math.PI)) * 0.08;
        if (air && h.vy > 0) { ay = 0.56; ax = s * 0.21; }
        if (st === 'glide') { ax = s * 0.25; ay = 0.5; az = -0.04; }
        if (st === 'wall') { ay = 0.62; az = -0.1; }
        if (st === 'swim') { const k = S.swimPh * 1.0 + (s > 0 ? 0 : Math.PI); az = Math.sin(k) * 0.1; ay = 0.44 + Math.cos(k) * 0.05; }
        ay = ay * (1 - asleep) + 0.36 * asleep; az = az * (1 - asleep) + 0.15 * asleep; ax *= 1 - asleep * 0.25;
        a.position.set(ax, ay, az);
      }

      // eyes: blink, sleep
      S.blinkT -= dt;
      if (S.blinkT <= 0) { S.blink = 0.14; S.blinkT = 2.2 + rnd() * 3.2; if (rnd() < 0.2) S.blinkT = 0.28; }
      S.blink = Math.max(0, S.blink - dt);
      let eyeOpen = 1 - bump(0, 0.14, 0.14 - S.blink) * (S.blink > 0 ? 1 : 0);
      if (st === 'wake') eyeOpen *= smooth(0.42, 0.56, h.wakeP) * (1 - bump(0.66, 0.76, h.wakeP));
      if (st === 'sleep') eyeOpen = 0;
      if (st === 'dash') eyeOpen *= 0.55;
      S.eye = damp(S.eye, eyeOpen, 40, dt);
      for (const e of eyes) e.scale.set(1, 0.08 + 0.92 * S.eye, 1);

      // ears: pose targets, twitch
      let lift = 0.42, spread = 0.36, curl = 0.17;
      if (st === 'run') { lift = 0.75 + runN * 0.45; curl = 0.12; }
      if (air) { lift = h.vy > 0 ? 0.55 : 0.3; curl = h.vy > 0 ? 0.2 : 0.08; spread = 0.45; }
      if (st === 'glide') { lift = 1.6; spread = 1.2; curl = 0.04; }
      if (st === 'dash') { lift = 1.5; spread = 0.25; curl = 0.02; }
      if (st === 'wall') { lift = 0.25; spread = 0.55; curl = 0.2; }
      if (st === 'swim') { lift = 1.2; spread = 0.7; curl = -0.05; }
      lift = lift * (1 - asleep) + 2.15 * asleep - wakeStretch * 0.5;
      spread = spread * (1 - asleep) + 1.25 * asleep;
      curl = curl * (1 - asleep) + 0.28 * asleep;
      S.earLift = damp(S.earLift, lift, 9, dt); S.earSpread = damp(S.earSpread, spread, 9, dt); S.earCurl = damp(S.earCurl, curl, 9, dt);
      S.twitchT -= dt;
      if (S.twitchT <= 0) {
        S.twitchT = 1.8 + rnd() * 3.5;
        if (st === 'idle' || st === 'sleep') { const e = ears[rnd() < 0.5 ? 0 : 1]; e.c.kick(3, (rnd() - 0.5) * 2.2, 2.6, (rnd() - 0.5) * 1.5, 1 / 30); }
      }

      // wings: folded, flutter on air jumps, spread wide in a glide
      let open = 0;
      if (st === 'glide') open = 1; else if (air) open = 0.25; if (st === 'wake') open = Math.max(open, wakeStretch);
      S.wingOpen = damp(S.wingOpen, open, 8, dt);
      S.flapAmp = damp(S.flapAmp, st === 'glide' ? 0.35 : 0, 4, dt);
      S.flapRate = damp(S.flapRate, st === 'glide' ? 6 : 12, 3, dt);
      S.flap += dt * S.flapRate;
      for (const w of wingRig) {
        w.pivot.rotation.set(0.25 - S.wingOpen * 0.25, -1.75 + S.wingOpen * 1.45, 0.6 - S.wingOpen * 0.35);
        w.flap.rotation.x = Math.sin(S.flap) * S.flapAmp;
        const wk = 1 + 0.7 * S.wingOpen; w.pivot.scale.set(w.pivot.position.x > 0 ? wk : -wk, wk, wk);
      }
      wings.uniforms.uOpen.value = S.wingOpen; wings.uniforms.uTime.value = t;

      // glow + light
      const glowT = st === 'sleep' ? 0.28 : st === 'wake' ? 0.28 + 0.72 * smooth(0.1, 0.75, h.wakeP) : 1;
      S.glow = damp(S.glow, glowT + (st === 'dash' ? 0.08 : 0), 6, dt);
      const fl = 1 + Math.sin(t * 7.3) * 0.025 + Math.sin(t * 13.1) * 0.015;
      const g = S.glow * fl;
      for (const m of [skin, bodySkin, earSkin]) m.uniforms.uGlow.value = 0.25 + 0.5 * g;
      light.intensity = 7.5 * g * g;
      haloMat.opacity = 0.12 * g; haloWideMat.opacity = 0.04 * g;
      ribbon.uniforms.uGlow.value = 0.25 + 0.75 * g; ribbon.uniforms.uTime.value = t;
      tipMat.color.setRGB(2.6 * (0.3 + 0.7 * g) + Math.sin(t * 3) * 0.2, 1.7 * (0.3 + 0.7 * g), 0.75 * (0.3 + 0.7 * g));

      // --- place the rig at the simulated position, then the chains
      root.position.set(h.x, h.y, 0);
      root.updateMatrixWorld(true);
      const wind = ctx.level && typeof ctx.level.windAt === 'function' ? (ctx.level.windAt(h.x, h.y + 1, t) || 0) : Math.sin(t * 0.7) * 0.4;
      // during the flip the ear targets come (mostly) from the unspun head, and the chains go soft so they trail
      const spinning = S.spinT < 1;
      if (spinning) {
        spinP.rotation.z = 0; root.updateMatrixWorld(true); noSpin.copy(headM.matrixWorld);
        spinP.rotation.z = S.spin; root.updateMatrixWorld(true);
      }
      for (const e of ears) {
        for (let i = 0; i < EAR_N; i++) {
          if (spinning) {
            tmp3.copy(restEar(e.s, i)).applyMatrix4(headM.matrixWorld);
            restEar(e.s, i).applyMatrix4(noSpin).lerp(tmp3, 0.2);
          } else restEar(e.s, i).applyMatrix4(headM.matrixWorld);
          e.c.t[i * 3] = tmp.x; e.c.t[i * 3 + 1] = tmp.y; e.c.t[i * 3 + 2] = tmp.z;
        }
        if (spinning) for (let i = 0; i < EAR_N; i++) e.c.k[i] = e.k0[i] * 0.25;
        e.c.step(dt, { gy: -2, drag: spinning ? 0.12 : 0.05, wind: wind * 1.5, iters: 2 });
        if (spinning) e.c.k.set(e.k0);
      }
      neck.getWorldPosition(tmp2);
      const flow = st === 'swim' ? 0.2 : 0.35;
      for (let i = 0; i < TAIL_N; i++) {
        const sw = Math.sin(t * 1.7 - i * 0.5) * 0.25 * (i / TAIL_N);
        tail.t[i * 3] = tmp2.x - fac * TAIL_SEG * i * 0.95;
        tail.t[i * 3 + 1] = tmp2.y + TAIL_SEG * i * (flow + sw) - (asleep * 0.06 * i);
        tail.t[i * 3 + 2] = tmp2.z - 0.04 * i;
      }
      tail.step(dt, { gy: st === 'swim' ? 1.5 : -3.2, drag: st === 'swim' ? 0.09 : 0.035, wind: wind * 5 + Math.sin(t * 2.3) * 1.2, iters: 3 });

      // dash ghosts
      if (st === 'dash') {
        ghostT -= dt;
        if (ghostT <= 0) {
          ghostT = 1 / 30;
          const gh = ghosts[ghostI++ % ghosts.length];
          gh.life = 1; gh.g.visible = true; gh.cx = h.x; gh.cy = h.y + 0.6;
          ghostSrc.forEach((src, j) => gh.mats[j].copy(src.matrixWorld));
        }
      }
      for (const gh of ghosts) {
        if (gh.life <= 0) continue;
        gh.life -= dt / 0.18;
        const L = Math.max(0, gh.life);
        gh.mat.opacity = L * 0.24; gh.wmat.opacity = L * 0.24;
        // x-scale 1 -> 0.7 about the ghost's centre
        gT.makeTranslation(gh.cx, gh.cy, 0); gS.makeScale(0.7 + 0.3 * L, 1, 1); gM.multiplyMatrices(gT, gS);
        gT.makeTranslation(-gh.cx, -gh.cy, -0.06); gM.multiply(gT);
        gh.parts.forEach((m, j) => m.matrix.multiplyMatrices(gM, gh.mats[j]));
        if (gh.life <= 0) gh.g.visible = false;
      }
    },
    /** render frame: interpolation offset only */
    frame(ix, iy) {
      root.position.set(ix, iy, 0);
      const ox = ix - h.x, oy = iy - h.y;
      for (const e of ears) {
        e.tube.update(ox, oy);
        const p = e.c.p, L = (EAR_N - 1) * 3;
        e.tip.position.set(p[L] + ox, p[L + 1] + oy, p[L + 2]);
        e.tipHalo.position.copy(e.tip.position);
        e.tipHalo.material.opacity = 0.5 * S.glow;
      }
      tailSkin.update(ox, oy, S.time, st2w(h.state));
      root.updateMatrixWorld(true);
    },
    /** teleport: drop the chain history */
    reset() { for (const e of ears) e.c.ok = false; tail.ok = false; },
    /** shift chains with a platform */
    carry(dx, dy) { for (const e of ears) e.c.shift(dx, dy); tail.shift(dx, dy); },
    pose: S,
    parts: { ears: ears.map((e) => [e.tube.mesh, e.tip, e.tipHalo]), tail: tailSkin.mesh, ghosts: ghosts.map((g) => g.g) },
  };
  const st2w = (st) => (st === 'dash' ? 1.35 : st === 'sleep' ? 0.7 : 1);
  return api;
}
