// Interactive props and accents: bounce-cap mushrooms, spirit orbs, the dormant Ember Seed, Lumen's sleeping bloom,
// glowing mushroom clusters and light shafts.
import * as THREE from 'three';
import { U, GLSL_COMMON, rng, glowTexture, noise2, lerp, smooth } from './util.js';
import { BOUNCERS, SEED, SPAWN, GROUND, WATER } from './layout.js';
import { merge, paint, worldMaterial, makeTube } from './geo.js';

const groundTop = (x) => {
  for (const g of GROUND) { const p = g.pts; if (x < p[0][0] || x > p[p.length - 1][0]) continue;
    for (let i = 0; i < p.length - 1; i++) if (x <= p[i + 1][0]) { const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0] || 1); return p[i][1] + (p[i + 1][1] - p[i][1]) * t; } }
  return null;
};

/** Mushroom geometry: stem + domed cap whose top is at local y = 0 (so the group's y = cap top). */
function mushroomGeo(r, stemH, hue) {
  const cap = new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, 0.55, 1); cap.translate(0, -r * 0.55, 0);
  const under = new THREE.CircleGeometry(r * 0.98, 28); under.rotateX(Math.PI / 2); under.translate(0, -r * 0.55, 0);
  const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -r * 0.5, 0), new THREE.Vector3(r * 0.08, -r * 0.55 - stemH * 0.5, 0.05), new THREE.Vector3(-r * 0.05, -r * 0.55 - stemH - 0.3, 0)]);
  const stem = makeTube(stemCurve, { segs: 10, radial: 12, radius: (t) => r * (0.22 + 0.12 * t * t),
    color: () => [0.55, 0.5, 0.45], glow: (t) => [0.15 * (1 - t), 0.2] });
  const capCol = new THREE.Color().setHSL(hue, 0.55, 0.32);
  const g1 = paint(cap, (v) => { const k = 1 - Math.min(1, (v.y + r * 0.55) / (r * 0.55)); return [capCol.r * (1 - 0.4 * k), capCol.g * (1 - 0.4 * k), capCol.b]; },
    (v) => { const spot = noise2(v.x * 3.3 / r, v.z * 3.3 / r) > 0.35 ? 1.4 : 0; const rim = smooth(-r * 0.4, -r * 0.55, v.y) * 0.9; return [spot + rim, 0.8]; });
  const g2 = paint(under, [0.2, 0.3, 0.3], (v) => { const d = Math.hypot(v.x, v.z) / r; return [Math.pow(Math.abs(Math.sin(Math.atan2(v.z, v.x) * 18)), 6) * 1.2 * (1 - d) + 0.4, 0.5]; });
  return merge([g1, g2, stem]);
}

export function buildProps(scene, q, ctx) {
  const R = rng(321);
  const out = { lights: [], bouncers: [], orbs: [], got: 0 };
  const shroomMat = worldMaterial({ key: 'shroom', rough: 0.45, glowA: [0.3, 1.0, 0.9], glowB: [1.0, 0.6, 1.0] });
  const shroomMatB = worldMaterial({ key: 'shroomB', rough: 0.45, glowA: [0.75, 0.45, 1.0], glowB: [1.0, 0.75, 0.4] });

  // bounce caps
  for (const b of BOUNCERS) {
    const r = b.w / 2; const gt = groundTop(b.x) ?? (b.y - 1.5);
    const stemH = Math.max(0.2, b.y - r * 0.55 - 0.3 - gt + 0.15);
    const g = new THREE.Group(); const m = new THREE.Mesh(mushroomGeo(r, stemH, b.small ? 0.5 : 0.78), b.small ? shroomMat : shroomMatB);
    m.castShadow = true; m.receiveShadow = true; g.add(m); g.position.set(b.x, b.y, -0.15); scene.add(g);
    out.bouncers.push({ b, g, m, s: 0, v: 0, cd: 0 });
    out.lights.push({ x: b.x, y: b.y - r * 0.6, z: 0.8, color: b.small ? 0x55ffe0 : 0xb47cff, i: 1.2 });
  }

  // decorative glowing mushroom clusters on the ground
  const geos = [], geosB = [];
  for (let i = 0; i < 70; i++) {
    const x = -4 + R() * 144; if (WATER.some((w) => x > w.x0 - 0.5 && x < w.x1 + 0.5)) continue; const t = groundTop(x); if (t === null) continue;
    const z = lerp(-3.2, 1.1, R()); const n = 1 + Math.floor(R() * 4);
    for (let k = 0; k < n; k++) {
      const r = 0.08 + R() * 0.22, sh = 0.1 + R() * 0.45; const gg = mushroomGeo(r, sh, R());
      const xx = x + (R() - 0.5) * 0.8; gg.translate(xx, (groundTop(xx) ?? t) + r * 0.55 + sh + 0.22, z + (R() - 0.5) * 0.6);
      (R() < 0.6 ? geos : geosB).push(gg);
    }
    if (i % 4 === 0) out.lights.push({ x, y: t + 0.5, z: z + 0.4, color: 0x4dfff0, i: 0.5 });
  }
  if (geos.length) scene.add(new THREE.Mesh(merge(geos), shroomMat));
  if (geosB.length) scene.add(new THREE.Mesh(merge(geosB), shroomMatB));

  // Lumen's sleeping bloom: big luminous petals around the spawn
  {
    const petals = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2; const L = 1.1 + (i % 2) * 0.35;
      const p = new THREE.PlaneGeometry(0.75, L, 4, 8); const pa = p.attributes.position;
      for (let k = 0; k < pa.count; k++) { const u = (pa.getY(k) / L) + 0.5; const w = pa.getX(k); pa.setXYZ(k, w * Math.sin(Math.PI * Math.min(1, u * 1.05)) * 1.2, u * L, -Math.pow(u, 2) * 0.45 * L - Math.abs(w) * 0.3); }
      p.rotateX(-1.05); p.rotateY(a); p.translate(SPAWN.x, 0.02, 0.1);
      paint(p, (v) => [0.5, 0.35, 0.55], (v) => [0.55 + smooth(0, 1.2, Math.hypot(v.x - SPAWN.x, v.z - 0.1)) * 1.2, 0.8]);
      p.computeVertexNormals(); petals.push(p);
    }
    const bm = worldMaterial({ key: 'bloom', side: THREE.DoubleSide, rough: 0.5, glowA: [1.0, 0.55, 0.85], glowB: [1.0, 0.85, 0.5] });
    const bloom = new THREE.Mesh(merge(petals), bm); scene.add(bloom); out.bloom = bloom;
    out.lights.push({ x: SPAWN.x, y: 0.6, z: 0.6, color: 0xff8fd0, i: 2.2 });
  }

  // the dormant Ember Seed
  {
    const g = new THREE.Group(); g.position.set(SEED.x, SEED.y, 0);
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.45, 0.2) });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 3), coreMat); g.add(core);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x2a1e18, roughness: 0.35, emissive: new THREE.Color(0.9, 0.38, 0.1), emissiveIntensity: 0.35, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    const shell = new THREE.Group(); g.add(shell);
    for (let i = 0; i < 6; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8, 0, 0.62, 0.25, 2.5), shellMat);
      leaf.rotation.y = i * Math.PI / 3; shell.add(leaf);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffa050, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 }));
    halo.scale.setScalar(3); g.add(halo);
    scene.add(g); out.seed = { g, core, coreMat, shell, halo };
  }

  // spirit orbs along the route
  {
    const spots = [];
    const arc = (x0, y0, x1, y1, n, lift) => { for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; spots.push([lerp(x0, x1, t), lerp(y0, y1, t) + Math.sin(t * Math.PI) * lift]); } };
    arc(7, 1.3, 15, 2.2, 4, 0.6); arc(20, 2.6, 29, 3.8, 4, 0.8);
    arc(32, 5.5, 48, 5.5, 6, 1.4);                 // over the root arch
    arc(36, -1.5, 44, -1.0, 3, 2.2);               // above the caps, in the chasm
    arc(53.5, 2.4, 62.5, 2.4, 4, 1.6);             // over the pool
    arc(55, -2.5, 61, -2.5, 3, 0);                 // under water
    arc(70.8, 4, 70.8, 16, 5, 0);                  // shaft
    arc(77, 18.6, 97, 19.6, 6, 1.5);               // canopy
    arc(99.5, 19.6, 105, 19.6, 3, 0.8);            // the dash gap
    arc(107, 19.6, 120, 12, 3, 0.5);
    arc(121, 4.2, 126, 4.4, 2, 0.3);
    const coreGeo = new THREE.IcosahedronGeometry(0.13, 2);
    const tex = glowTexture();
    for (const [x, y] of spots) {
      const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.2, 2.4) }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x7fe8ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
      halo.scale.setScalar(1.3);
      const g = new THREE.Group(); g.add(core, halo); g.position.set(x, y, 0); scene.add(g);
      out.orbs.push({ x, y, hx: x, hy: y, vx: 0, vy: 0, ph: R() * 6.28, g, halo, state: 0, t: 0 });
    }
  }

  // light shafts: additive tilted planes with drifting noise
  {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...U },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: GLSL_COMMON + `varying vec2 vUv; varying vec3 vW;
        void main(){
          float edge = smoothstep(0., .35, vUv.x) * smoothstep(1., .65, vUv.x);
          float fall = smoothstep(0., .5, vUv.y) * smoothstep(1., .75, vUv.y);
          float n = fbm(vec2(vUv.x*5. + vW.x*.1, vUv.y*1.2 - uTime*.05)) ;
          float streak = .55 + .45*sin(vUv.x*23. + n*4.);
          float wk = wakeAt(vW.x);
          vec3 c = mix(vec3(.25,.38,.62), vec3(.9,.68,.38), wk*.7) * edge * fall * n * streak * (.22 + .25*wk);
          float camD = length(cameraPosition - vW); c *= smoothstep(3., 9., camD);
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    const tilt = 0.32, sx = Math.sin(tilt), cy = Math.cos(tilt);
    out.shafts = [];   // for fx motes: {x, y (top), len, slant (dx per unit down), w (half width), z}
    for (const [x, y, w, h, z] of [[8, 8, 5, 22, -2.5], [16, 9, 3, 22, -4], [57, 9, 6, 24, -2], [62, 10, 3.5, 22, -4.5], [88, 14, 4, 26, -3], [104, 14, 5, 26, -1.5], [128, 14, 9, 30, -3]]) {
      out.shafts.push({ x: x + sx * h * 0.5, y: y + cy * h * 0.5, len: h * cy, slant: -sx / cy, w: w * 0.32, z });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z); m.rotation.z = -0.32; m.rotation.y = 0.15; m.renderOrder = 5; scene.add(m);
    }
  }
  return out;
}
