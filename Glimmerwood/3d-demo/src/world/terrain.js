// Play-plane terrain (sculpted ground pieces matching the collision tops exactly), cliffs, the shaft trunks, the
// root arch, canopy branches, fungus shelves, mid-ground giant trees and the Elder Tree. Returns light anchors.
import * as THREE from 'three';
import { GROUND, BLOCKS, ARCH, ONEWAYS } from './layout.js';
import { makeTube, merge, paint, worldMaterial, rockBox } from './geo.js';
import { noise1, noise2, fbm2, rng, smooth, lerp, clamp, U, GLSL_COMMON, glowTexture } from './util.js';

const Z_FRONT = 1.9, LIP = 0.6, Z_BACK = -7.5;

function topAt(pts, x) {
  for (let i = 0; i < pts.length - 1; i++) if (x <= pts[i + 1][0] + 1e-6) {
    const t = (x - pts[i][0]) / (pts[i + 1][0] - pts[i][0] || 1); return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
  }
  return pts[pts.length - 1][1];
}

/** One ground piece as a grid over (x, cross-section). Top rows near the play plane keep y = collision top. */
function groundPiece(piece) {
  const p = piece.pts, xa = p[0][0], xb = p[p.length - 1][0];
  const xs = new Set(); for (let x = xa; x < xb; x += 0.3) xs.add(+x.toFixed(4)); for (const q of p) xs.add(q[0]); xs.add(xb);
  const X = [...xs].sort((a, b) => a - b);
  // cross-section rows: [kind, param]
  const rows = [];
  for (let i = 0; i <= 6; i++) rows.push(['back', i / 6]);
  for (let i = 1; i <= 10; i++) rows.push(['top', i / 10]);
  for (let i = 1; i <= 6; i++) rows.push(['lip', i / 6]);
  for (let i = 1; i <= 16; i++) rows.push(['front', i / 16]);
  const R = rows.length, pos = [], col = [], glow = [], idx = [];
  const vtx = (x, ri) => {
    const [kind, f0] = rows[ri]; let f = f0; const top = topAt(p, x); const depth = top - piece.bottom;
    let y = top, z = 0, mossW = 1, rim = 0, wakeG = 0.12;
    if (kind === 'back') {
      z = lerp(Z_BACK - 0.6, -3.2, f);
      const berm = (0.6 + 0.8 * (fbm2(x * 0.18, 3.1) + 0.5)) * smooth(-3.2, -6.5, z);
      y = top + berm - (f === 0 ? 2.5 : 0) + fbm2(x * 0.7, z * 0.7) * 0.25 * smooth(-3.2, -5, z);
    } else if (kind === 'top') {
      z = lerp(-3.2, Z_FRONT - LIP, f);
      y = top + (z < -1.8 ? smooth(-1.8, -3.2, z) * 0.15 * (fbm2(x * 0.5, z) + 0.5) : 0);
    } else if (kind === 'lip') {
      const a = f * Math.PI / 2;
      y = top - LIP + LIP * Math.cos(a); z = Z_FRONT - LIP + LIP * Math.sin(a);
      mossW = 1 - f * 0.4; rim = Math.pow(Math.sin(a), 3) * 0.35;
      z += noise2(x * 0.8, 7.7) * 0.12 * f;
    } else {
      const dd = LIP + (depth - LIP) * Math.pow(f, 1.25);
      y = top - dd; z = Z_FRONT;
      const bulge = fbm2(x * 0.22, y * 0.28, 4) * 1.1 + noise2(x * 1.4, y * 1.4) * 0.22;
      z += bulge * smooth(0, 0.12, f);
      const below = dd - LIP;
      mossW = clamp(1 - below * 1.1 + (noise2(x * 1.1, 2.3) > 0.2 ? 0.6 - below * 0.8 : 0), 0, 1);
      rim = 0; f = below;
    }
    const nn = fbm2(x * 0.4, y * 0.4 + z * 0.3);
    const moss = [lerp(0.05, 0.11, nn + 0.5), lerp(0.15, 0.26, nn + 0.5), lerp(0.12, 0.15, nn + 0.5)];
    const rock = [0.05 + nn * 0.015, 0.045, 0.06 + nn * 0.015];
    const dark = kind === 'front' ? lerp(0.75, 0.035, smooth(0, 1.5, f)) : kind === 'lip' ? 1.15 : 1;
    const c = [0, 1, 2].map((k) => lerp(rock[k], moss[k], mossW) * dark);
    if (kind === 'back') { c[0] *= 0.7; c[1] *= 0.75; c[2] *= 0.8; }
    if (kind === 'top' || kind === 'back') wakeG = 0.1 + 0.25 * (noise2(x * 0.6, z * 0.6) > 0.3 ? 1 : 0);
    pos.push(x, y, z); col.push(...c); glow.push(rim * 1.5 + (kind === 'front' ? 0.14 * smooth(0.7, 0, f) : 0), wakeG * mossW * (kind === 'lip' ? 0.3 : 1));
  };
  for (const x of X) for (let r = 0; r < R; r++) vtx(x, r);
  for (let i = 0; i < X.length - 1; i++) for (let r = 0; r < R - 1; r++) {
    const a = i * R + r, b = a + R; idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // rounded, rocky end caps: rings that roll the top over the edge and bulge out as a rough wall, then a fan
  const OFF = [0.12, 0.26, 0.34, 0.36], DROP = [0.08, 0.3, 0.75, 1.3];
  for (const [ci, sgn] of [[0, -1], [X.length - 1, 1]]) {
    const top = topAt(p, X[ci]); let prev = ci * R;
    for (let k = 0; k < OFF.length; k++) {
      const start = pos.length / 3;
      for (let r = 0; r < R; r++) {
        const b = (ci * R + r) * 3; const y0 = pos[b + 1], z0 = pos[b + 2];
        const y = Math.min(y0, top - DROP[k]);
        const rough = k >= 2 ? Math.abs(fbm2(y * 0.6 + 3, z0 * 0.6, 3)) * 0.25 : 0;
        pos.push(X[ci] + sgn * (OFF[k] - rough) , y, z0 - (k === OFF.length - 1 ? 0.25 : 0) * Math.sign(z0));
        const c = col.slice(b, b + 3).map((v) => v * (k < 2 ? 1 : 0.55)); col.push(...c);
        glow.push(k < 2 ? glow[(ci * R + r) * 2] : 0, 0);
      }
      for (let r = 0; r < R - 1; r++) {
        const a = prev + r, bb = start + r;
        sgn > 0 ? idx.push(a, a + 1, bb, bb, a + 1, bb + 1) : idx.push(a, bb, a + 1, bb, bb + 1, a + 1);
      }
      prev = start;
    }
    const cIdx = pos.length / 3;
    pos.push(X[ci] + sgn * 0.3, (top + piece.bottom) / 2, -2.5); col.push(0.03, 0.03, 0.04); glow.push(0, 0);
    for (let r = 0; r < R - 1; r++) sgn < 0 ? idx.push(cIdx, prev + r + 1, prev + r) : idx.push(cIdx, prev + r, prev + r + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const BARK = (t, a, P, N) => { const n = noise2(P.x * 0.7 + a * 2, P.y * 0.35); const m = smooth(0.1, 0.7, N.y + noise2(P.x, P.y * 0.5) * 0.4);
  return [lerp(0.11 + n * 0.03, 0.07, m), lerp(0.085 + n * 0.02, 0.2, m), lerp(0.075, 0.13, m)]; };
const BARK_GLOW = (t, a, P, N) => [0.35 + 0.65 * smooth(-0.2, 0.8, N.y), smooth(0.3, 0.9, N.y) * 0.35];

/** Background or mid tree trunk with flared root lobes. */
function trunk(x, z, r0, y0, y1, seed, o = {}) {
  const R = rng(seed); const lean = (R() - 0.5) * 3; const ph = R() * 6;
  const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(x + Math.sin(t * 2.2 + ph) * 0.6 * r0 + lean * t * t, lerp(y0, y1, t), z + Math.cos(t * 1.7 + ph) * 0.4 * r0)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const lobes = o.lobes || 5;
  return makeTube(curve, { segs: o.segs || 40, radial: o.radial || 26, rz: o.rz || 1,
    radius: (t, a) => r0 * (1 - 0.35 * t) * (1 + (o.flare ?? 1.6) * Math.exp(-t * (o.flareK || 14)) * (0.5 + Math.pow(Math.max(0, Math.sin(a * lobes + ph)), 2)))
      * (1 + 0.06 * noise2(a * 3, t * 20) + 0.035 * Math.sin(a * 11 + noise2(a * 2, t * 6) * 3)),
    color: BARK, glow: o.noGlow ? undefined : BARK_GLOW, flatten: o.flatten });
}

/** Bracket fungus shelf (also a oneway platform). top = exact y. */
function fungusShelf(cx, y, w, z, glowK = 1) {
  const r = w / 2;
  const bowl = new THREE.SphereGeometry(r, 22, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  bowl.scale(1, 0.38, 0.72);
  const cap = new THREE.CircleGeometry(r, 22); cap.rotateX(-Math.PI / 2); cap.scale(1, 1, 0.72);
  const g1 = paint(bowl, (v) => { const k = -v.y / (0.38 * r); return [lerp(0.5, 0.08, k), lerp(0.35, 0.18, k), lerp(0.2, 0.24, k)]; },
    (v) => { const k = -v.y / (0.38 * r); return [lerp(1.0, 0.45, k) * glowK, 0.6]; });
  const g2 = paint(cap, (v) => { const d = Math.hypot(v.x / r, v.z / (0.72 * r)); return [lerp(0.2, 0.34, d), lerp(0.13, 0.22, d), lerp(0.1, 0.12, d)]; },
    (v) => { const d = Math.hypot(v.x / r, v.z / (0.72 * r)); return [smooth(0.75, 1, d) * 0.8 * glowK, 0.3]; });
  const m = merge([g1, g2]); m.translate(cx, y, z);
  return m;
}

export function buildTerrain(scene, q) {
  const out = { lights: [], meshes: [], branches: [], swayMats: [] };
  const matGround = worldMaterial({ key: 'ground', side: THREE.DoubleSide, rough: 0.95 });
  const matBark = worldMaterial({ key: 'bark', bark: 'bark', rough: 0.85, speckle: 0.45, depth: true, heroFade: 0.45 });
  const matFungus = worldMaterial({ key: 'fungus', rough: 0.6, glowA: [0.25, 1.0, 0.85], glowB: [1.0, 0.55, 0.9] });
  const add = (g, mat, shadow = true) => { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = shadow; scene.add(m); out.meshes.push(m); return m; };

  // ground
  add(merge(GROUND.map(groundPiece)), matGround, false);
  // hanging roots + moss drips along the ground lips
  {
    const RR = rng(404), geos = [];
    for (const g of GROUND) {
      const p = g.pts, xa = p[0][0], xb = p[p.length - 1][0];
      for (let x = xa + 0.4; x < xb - 0.3; x += 1.2 + RR() * 2.6) {
        const t = topAt(p, x); const L = 0.3 + RR() * RR() * 1.8; const z = Z_FRONT + 0.05 + RR() * 0.25;
        const pts = []; for (let j = 0; j <= 5; j++) { const u = j / 5; pts.push(new THREE.Vector3(x + Math.sin(u * 3 + x) * 0.18 * u, t - 0.35 - L * u, z + Math.sin(u * 2 + x) * 0.15 * u + u * 0.1)); }
        geos.push(makeTube(new THREE.CatmullRomCurve3(pts), { segs: 10, radial: 5, radius: (u) => 0.018 + 0.05 * (1 - u) * (1 - u),
          color: (u) => [lerp(0.07, 0.04, u), lerp(0.16, 0.06, u), lerp(0.11, 0.06, u)], glow: (u) => [u > 0.85 ? 1.3 : 0.05, 0.6] }));
      }
    }
    for (const g of GROUND) {   // long roots embedded across the front faces
      const p = g.pts, xa = p[0][0], xb = p[p.length - 1][0]; if (xb - xa < 4) continue;
      for (let k = 0; k < Math.ceil((xb - xa) / 12); k++) {
        const pts = []; const d0 = 0.9 + RR() * 2.2, ph = RR() * 6;
        const x0 = xa + RR() * (xb - xa) * 0.5, x1 = Math.min(xb, x0 + 6 + RR() * 14);
        for (let x = x0; x <= x1; x += 1) { const t = topAt(p, x); pts.push(new THREE.Vector3(x, t - d0 - Math.sin(x * 0.5 + ph) * 0.45, Z_FRONT + 0.15 + fbm2(x * 0.22, t * 0.28, 4) * 1.1 * 0.9)); }
        if (pts.length < 3) continue;
        geos.push(makeTube(new THREE.CatmullRomCurve3(pts), { segs: pts.length * 4, radial: 7, radius: (u) => (0.12 + 0.1 * Math.sin(u * 9 + ph)) * Math.sin(Math.PI * Math.min(1, u * 1.02)) + 0.02,
          color: BARK, glow: (u, a, P, N) => [smooth(0.5, 1, N.y) * 0.35, 0.5] }));
      }
    }
    add(merge(geos), worldMaterial({ key: 'lipRoots', rough: 0.9 }), false);
  }
  // boulders softening the pool basin and the pit corners
  {
    const geos = [];
    for (const [x, y, z, r, s] of [[52.6, -1.1, 1.7, 0.9, 1], [53.0, -3.4, 1.5, 0.8, 2], [63.4, -1.3, 1.7, 0.95, 3], [62.9, -3.5, 1.4, 0.75, 4], [57.8, -4.1, 1.6, 0.7, 5],
      [30.3, -4.3, 1.5, 1.0, 6], [49.7, -4.4, 1.5, 1.1, 7], [30.5, -1.5, 1.9, 0.7, 8], [49.6, -1.0, 1.9, 0.8, 9], [33, -4.7, 1.8, 0.6, 10], [46.5, -4.8, 1.9, 0.7, 11]]) {
      const g = new THREE.IcosahedronGeometry(r, 3); const pa = g.attributes.position; const v = new THREE.Vector3();
      for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); const k = 1 + fbm2(v.x * 1.6 + s * 7, v.y * 1.6 + v.z, 4) * 0.45; v.multiplyScalar(k); v.y *= 0.8; pa.setXYZ(i, v.x + x, v.y + y, v.z * 0.9 + z); }
      g.computeVertexNormals();
      paint(g, (p, n) => { const m = smooth(0.2, 0.8, n.y); return [lerp(0.05, 0.07, m), lerp(0.05, 0.18, m), lerp(0.065, 0.12, m)]; }, (p, n) => [smooth(0.5, 1, n.y) * 0.25, 0.3]);
      geos.push(g);
    }
    add(merge(geos), matGround);
  }
  // cliffs / walls
  const cl = BLOCKS.find((b) => b.id === 'cliffL'), wr = BLOCKS.find((b) => b.id === 'wallR');
  const rockCol = (v) => { const n = fbm2(v.x * 0.3, v.y * 0.3); const m = smooth(0.4, 0.9, (v.y % 4) / 4 + n) * 0.6; return [lerp(0.07, 0.07, m), lerp(0.065, 0.17, m), lerp(0.09, 0.12, m)]; };
  const rockGlow = (v) => [Math.max(0, noise2(v.x * 0.9, v.y * 0.9)) * 0.25, 0.25];
  const matCliff = worldMaterial({ key: 'cliff', rough: 0.95, depth: true, speckle: 0.3 });
  add(paint(rockBox(cl.x - 4, cl.x + cl.w, -9, cl.y + cl.h, -9, 2.4, { inX1: true, amp: 0.7 }), rockCol, rockGlow), matCliff);
  add(paint(rockBox(wr.x, wr.x + wr.w + 6, -9, wr.y + wr.h, -9, 2.4, { inX0: true, amp: 0.7 }), rockCol, rockGlow), matCliff);

  // shaft trunks: collision boxes rendered as giant mossy trunks (x radius = half width, inward bark only)
  const shaftTrunk = (b, baseBend) => {
    const cx = b.x + b.w / 2, hw = b.w / 2;
    const pts = [];
    if (baseBend) { pts.push(new THREE.Vector3(cx - 1.0, -3, -5.0), new THREE.Vector3(cx - 0.4, 1.2, -3.4), new THREE.Vector3(cx, b.y + 0.3, -0.6)); }
    else pts.push(new THREE.Vector3(cx, b.y - 2, -0.2));
    for (let y = b.y + 1.5; y <= 34; y += 3) pts.push(new THREE.Vector3(cx + (y > b.y + b.h ? noise1(y * 0.2) * 0.5 : 0), y, y > b.y + b.h ? -1.2 : -0.2));
    const curve = new THREE.CatmullRomCurve3(pts);
    return makeTube(curve, { segs: 70, radial: 18, rz: 2.2, radius: (t, a) => hw * (0.96 - 0.06 * Math.abs(noise2(a * 4, t * 30))),
      color: BARK, glow: BARK_GLOW });
  };
  add(shaftTrunk(BLOCKS.find((b) => b.id === 'trunkL'), true), matBark);
  add(shaftTrunk(BLOCKS.find((b) => b.id === 'trunkR'), false), matBark);
  // trunkL stops 2.9 above the floor (Lumen walks under it): buttress roots behind the play plane carry it down to
  // the ground on both sides, so it reads as a root arch rather than a trunk ending in mid-air
  {
    const b = BLOCKS.find((q) => q.id === 'trunkL'), cx = b.x + b.w / 2, gy = 1.5, geos = [];
    for (const [ex, ez, sx, r0] of [[63.9, -0.9, -0.55, 0.42], [64.7, -2.3, -0.3, 0.36], [68.7, -1.3, 0.5, 0.38], [69.8, -2.7, 0.35, 0.3], [66.4, -3.6, 0, 0.45]]) {
      const pts = [new THREE.Vector3(cx + sx * 0.6, b.y + 2.2, -0.8), new THREE.Vector3(cx + sx * 1.4, b.y + 0.2, (ez - 0.8) * 0.5),
        new THREE.Vector3(lerp(cx, ex, 0.75), gy + 0.9, ez * 0.9), new THREE.Vector3(ex, gy - 0.6, ez)];
      geos.push(makeTube(new THREE.CatmullRomCurve3(pts), { segs: 28, radial: 9, radius: (u) => lerp(r0, r0 * 0.35, u) * (0.92 + 0.08 * Math.sin(u * 20 + ex)),
        color: BARK, glow: BARK_GLOW }));
    }
    add(merge(geos), matBark);
  }
  out.lights.push({ x: 70.8, y: 4, z: -1, color: 0x55ffd0, i: 1.0 }, { x: 70.8, y: 14, z: -1, color: 0x7fb0ff, i: 0.9 });

  // the root arch: main root whose top follows the ARCH line, plus braided roots and hanging tendrils
  {
    const r = (x) => 0.45 + 0.4 * smooth(39, 30, x) + 0.35 * smooth(41, 50, x);
    const top = (x) => { for (let i = 0; i < ARCH.length - 1; i++) if (x <= ARCH[i + 1][0]) { const t = (x - ARCH[i][0]) / (ARCH[i + 1][0] - ARCH[i][0]); return lerp(ARCH[i][1], ARCH[i + 1][1], t); } return ARCH[ARCH.length - 1][1]; };
    const pts = [new THREE.Vector3(27.5, 1.2, -0.6)];
    for (let x = 30; x <= 50.01; x += 1) pts.push(new THREE.Vector3(x, top(x) - r(x), 0));
    pts.push(new THREE.Vector3(52.5, 0.4, -0.5));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geos = [makeTube(curve, { segs: 120, radial: 16, rz: 1.6, radius: (t, a, P) => r(P.x) * (1 + 0.05 * noise2(a * 3, P.x)), color: BARK, glow: BARK_GLOW })];
    for (let k = 0; k < 4; k++) {
      const bp = []; const ph = k * 1.7;
      for (let x = 29; x <= 51.01; x += 0.7) { const a = x * 0.55 + ph; const rr = r(x) + 0.12; bp.push(new THREE.Vector3(x, top(x) - r(x) - Math.abs(Math.sin(a)) * rr * 0.9, Math.cos(a) * rr * 1.5)); }
      geos.push(makeTube(new THREE.CatmullRomCurve3(bp), { segs: 140, radial: 6, radius: (t) => 0.13 + 0.08 * Math.sin(t * 17 + k), color: BARK, glow: BARK_GLOW }));
    }
    const R = rng(5);
    for (let i = 0; i < 9; i++) {   // hanging root tendrils
      const x = 32 + R() * 16, y = top(x) - r(x) * 1.6, L = 1.5 + R() * 3.5, z = (R() - 0.5) * 1.6;
      const tp = []; for (let j = 0; j <= 6; j++) tp.push(new THREE.Vector3(x + Math.sin(j * 0.9 + i) * 0.25, y - L * j / 6, z));
      geos.push(makeTube(new THREE.CatmullRomCurve3(tp), { segs: 14, radial: 5, radius: (t) => 0.1 * (1 - t * 0.8), color: BARK, glow: (t) => [t > 0.8 ? 1.2 : 0, 0.4] }));
    }
    const m = add(merge(geos), matBark); m.castShadow = true;
  }

  // canopy giant trunks (in the play zone, behind the plane) + the elder tree
  const midGeos = [];
  for (const [x, z, r0, s] of [[81.6, -2.6, 1.15, 3], [92.5, -3.2, 1.3, 4], [100.5, -2.8, 1.0, 5], [111.0, -3.4, 1.4, 6], [57.5, -6.5, 1.6, 7], [20, -6, 1.7, 8], [7, -5.2, 1.3, 9], [-2, -4, 1.6, 10]]) {
    midGeos.push(trunk(x, z, r0, -1.5, 40, s, { flare: 1.3 }));
    out.lights.push({ x: x + 1.5, y: 3 + (s % 3) * 2.5, z: z + 1.5, color: s % 2 ? 0x46ffd2 : 0x8a7dff, i: 0.8 });
  }
  add(merge(midGeos), matBark);

  // branches (oneways) — separate meshes with a sway shader
  for (const o of ONEWAYS) {
    if (o.kind !== 'branch') continue;
    const r = 0.42, dir = o.dir, x0 = o.x, x1 = o.x + o.w;
    const xt = dir < 0 ? x0 - 1.6 : x1 + 1.6, xTip = dir < 0 ? x1 + 1.3 : x0 - 1.3;
    const xIn = dir < 0 ? x0 : x1, xOut = dir < 0 ? x1 : x0;
    const pts = [new THREE.Vector3(xt, o.y - 1.6, -2.6), new THREE.Vector3(lerp(xt, xIn, 0.6), o.y - r - 0.5, -1.0), new THREE.Vector3(xIn, o.y - r, 0)];
    for (let k = 1; k < 4; k++) pts.push(new THREE.Vector3(lerp(xIn, xOut, k / 4), o.y - r, 0));
    pts.push(new THREE.Vector3(xOut, o.y - r, 0), new THREE.Vector3(xTip, o.y - r + 0.35, 0.2));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = makeTube(curve, { segs: 60, radial: 10, rz: 1.7, radius: (t, a) => r * (1.6 - 0.6 * smooth(0, 0.35, t)) * (t > 0.85 ? lerp(1, 0.25, (t - 0.85) / 0.15) : 1) * (1 + 0.05 * Math.sin(a * 9 + t * 40)), color: (t, a, P, N) => { const m = smooth(0.35, 0.8, N.y); return [lerp(0.09, 0.08, m), lerp(0.07, 0.22, m), lerp(0.06, 0.15, m)]; }, glow: (t, a, P, N) => [smooth(0.6, 0.95, N.y) * 0.55, smooth(0.3, 0.9, N.y) * 0.35] });
    // sway weight: grows away from the trunk (in x)
    const pa = geo.attributes.position, sw = [];
    for (let i = 0; i < pa.count; i++) sw.push(smooth(0, Math.abs(xTip - xt), Math.abs(pa.getX(i) - xt)));
    geo.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
    const mat = worldMaterial({ key: 'branch' + o.x, bark: 'bark', speckle: 0.45, depth: true, heroFade: 0.6, vertex: `
      { float w = aSway; float s = sin(uTime*1.4 + ${(o.x * 0.3).toFixed(2)})*0.05 + sin(uTime*2.7 + ${(o.x).toFixed(2)})*0.02;
        float onIt = step(abs(uHero.x - ${((x0 + x1) / 2).toFixed(2)}), ${(o.w / 2 + 0.3).toFixed(2)}) * step(abs(uHero.y - ${o.y.toFixed(2)}), 0.12);
        transformed.y += (s * (0.6 + uWind) - onIt * 0.06) * w; }` });
    mat.onBeforeCompile = ((orig) => (sh) => { orig(sh); sh.vertexShader = sh.vertexShader.replace('attribute vec2 aGlow;', 'attribute vec2 aGlow; attribute float aSway;'); })(mat.onBeforeCompile);
    add(geo, mat);
    out.branches.push({ o, xt });
  }

  // fungus shelves (oneways) and decorative clusters
  const fg = [];
  for (const o of ONEWAYS) {
    if (o.kind !== 'fungus') continue;
    fg.push(fungusShelf(o.x + o.w / 2, o.y, o.w, -0.2));
    fg.push(fungusShelf(o.x + o.w * 0.25, o.y - 0.55, o.w * 0.55, -0.8, 0.8));
    out.lights.push({ x: o.x + o.w / 2, y: o.y - 0.4, z: 0.6, color: 0x4dffd8, i: 0.7 });
  }
  const R = rng(21);
  for (let i = 0; i < 26; i++) {   // decor shelves on the mid trunks and cliffs
    const spots = [[81.6, -1.4], [92.5, -1.9], [100.5, -1.8], [111, -2.0], [57.5, -4.9], [20, -4.3], [7, -3.9], [-6.5, 0.5], [66.3, 1.6], [75.3, 1.6]];
    const [x, z] = spots[i % spots.length]; const y = 3 + R() * 22, w = 0.6 + R() * 0.9;
    fg.push(fungusShelf(x + (R() - 0.5) * 1.2, y, w, z, 1.2));
  }
  add(merge(fg), matFungus, false);

  // background giant trees (far mid-ground, fogged)
  const bg = [];
  const BR = rng(33);
  for (let x = -20; x < 160; x += 9 + BR() * 8) {
    const z = -12 - BR() * 18; const r0 = 1.6 + BR() * 2.4;
    bg.push(trunk(x, z, r0, -8, 55, Math.floor(BR() * 1000), { segs: 24, radial: 12, flare: 1.8 }));
    if (BR() < 0.5) out.lights.push({ x: x + r0, y: 1 + BR() * 6, z: z + r0 + 0.5, color: BR() < 0.5 ? 0x3fe8c8 : 0xb070ff, i: 1.4, far: true });
  }
  add(merge(bg), matBark, false);

  // lip rocks: break the straight slab edge every 3-5 units
  {
    const RR = rng(909), geos = [];
    for (const gp of GROUND) {
      const p = gp.pts, xa = p[0][0], xb = p[p.length - 1][0];
      for (let x = xa + 1 + RR() * 2; x < xb - 0.8; x += 2.5 + RR() * 4.5) {
        if (x > 52 && x < 64) continue;
        const t = topAt(p, x), r = 0.22 + RR() * RR() * 0.75, s = RR() * 50;
        const g = new THREE.IcosahedronGeometry(r, 2); const pa = g.attributes.position; const v = new THREE.Vector3();
        for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); v.multiplyScalar(1 + fbm2(v.x * 2 + s, v.y * 2 + v.z, 3) * 0.5); v.y *= 0.7; pa.setXYZ(i, v.x * 1.3 + x, v.y + t - LIP * 0.45 - r * 0.55, v.z * 0.8 + Z_FRONT + 0.05); }
        g.computeVertexNormals();
        paint(g, (q, n) => { const m = smooth(0.1, 0.8, n.y); return [lerp(0.03, 0.06, m), lerp(0.03, 0.17, m), lerp(0.04, 0.11, m)]; }, (q, n) => [smooth(0.55, 1, n.y) * 0.4, 0.3]);
        geos.push(g);
      }
    }
    add(merge(geos), matGround, false);
  }

  // the Elder Tree: a silhouette unlike every other trunk — a 2-3x flared, buttressed base whose roots reach the play
  // plane, a glowing hollow at Lumen's height holding the Ember Seed on a pedestal, great arms, and 4 thick vein
  // channels that light up from the roots to the crown over 1.5 s at the bloom (U.uTreeWake = seconds since wake).
  const TX = 129.6, TZ = -5.2, TY0 = 1.6, TY1 = 50, HOLLOW_Y = 4.9;
  {
    const eg = [];
    const tCurve = new THREE.CatmullRomCurve3([0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => new THREE.Vector3(TX + Math.sin(t * 2.4) * 1.2 - t * t * 1.5, lerp(TY0, TY1, t), TZ - t * 2)));
    const lobe = (wa) => { let m = 0; for (const c of [0.25, 2.9, -0.5, -2.6, -1.57]) { const d = Math.atan2(Math.sin(wa - c), Math.cos(wa - c)); m = Math.max(m, Math.exp(-d * d * 9)); } return m; };
    const RADIUS = (t, wa, y) => {
      let r = 3.0 * (1 - 0.5 * t) * (1 + 2.6 * Math.exp(-t * 11) * (0.25 + 1.2 * lobe(wa)));
      r *= 1 + 0.05 * noise2(wa * 3, t * 22) + 0.04 * Math.sin(wa * 13 + noise2(wa * 2, t * 7) * 3);
      // the hollow: carve the front in at seed height
      const df = Math.atan2(Math.sin(wa - Math.PI / 2), Math.cos(wa - Math.PI / 2));
      const hb = Math.exp(-df * df * 5) * Math.exp(-Math.pow((y - HOLLOW_Y) / 1.6, 2));
      r *= 1 - 0.32 * hb;
      // never reach in front of z = -0.9 (Lumen walks there)
      const sn = Math.sin(wa); if (sn > 0.05) r = Math.min(r, (-0.9 - TZ) / sn + 0.6 * (1 - sn));
      return r;
    };
    eg.push(makeTube(tCurve, { segs: 80, radial: 40, radius: () => 1,
      flatten: (t, a, P, off) => { const wa = Math.atan2(off.z, off.x); off.set(Math.cos(wa), off.y * 0.15, Math.sin(wa)).setLength(RADIUS(t, wa, P.y)); },
      color: (t, a, P, N) => { const k = smooth(0, 1, t); return [lerp(0.07, 0.11, k), lerp(0.055, 0.08, k), lerp(0.05, 0.075, k)]; },
      glow: (t, a, P, N) => [0.25 + 0.5 * smooth(0.2, 0.9, N.y), smooth(0.3, 0.9, N.y) * 0.4] }));
    // buttress roots: 4 big ones spread across the plateau, behind the play plane (z <= -0.7)
    const roots = [];
    for (const [ex, ez, wa, r0, lift] of [[118.5, -1.0, 2.75, 1.0, 4.2], [122.8, -0.7, 2.1, 0.8, 3.0], [136.5, -0.8, 0.7, 0.85, 3.4], [139.5, -2.0, 0.2, 0.95, 4.6]]) {
      const sx = TX + Math.cos(wa) * 2.2, sz = TZ + Math.sin(wa) * 2.2;
      const pts = [new THREE.Vector3(sx, 3 + lift + 2, sz), new THREE.Vector3(lerp(sx, ex, 0.35), 3 + lift * 0.75, lerp(sz, ez, 0.45)),
        new THREE.Vector3(lerp(sx, ex, 0.7), 3 + lift * 0.28, lerp(sz, ez, 0.85)), new THREE.Vector3(ex, 2.6, ez)];
      const c = new THREE.CatmullRomCurve3(pts); roots.push(c);
      eg.push(makeTube(c, { segs: 36, radial: 14, rz: 1.25, radius: (u) => lerp(r0 * 1.6, r0 * 0.3, Math.pow(u, 0.8)) * (1 + 0.06 * Math.sin(u * 23 + ex)), color: BARK, glow: BARK_GLOW }));
    }
    // great arms reaching into the crown
    const arms = [];
    for (let k = 0; k < 6; k++) {
      const sd = k % 2 ? 1 : -1; const y0 = 15 + k * 4.2; const pts = [];
      const p0 = tCurve.getPointAt((y0 - TY0) / (TY1 - TY0));
      for (let j = 0; j <= 6; j++) { const t = j / 6; pts.push(new THREE.Vector3(p0.x + sd * t * (8 + k * 1.6), y0 + t * 7 + Math.sin(t * 3) * 1.8, p0.z + t * 1.5 - 0.5)); }
      const c = new THREE.CatmullRomCurve3(pts); arms.push(c);
      eg.push(makeTube(c, { segs: 30, radial: 12, radius: (t) => 1.5 * (1 - t * 0.8), color: BARK, glow: BARK_GLOW }));
    }
    // the hollow's rim (a gnarled lip) and the pedestal knot under the seed
    {
      const pts = []; for (let j = 0; j <= 24; j++) { const a = j / 24 * Math.PI * 2; pts.push(new THREE.Vector3(128.5 + Math.cos(a) * 1.35 * (1 + 0.08 * Math.sin(a * 5)), HOLLOW_Y + 0.2 + Math.sin(a) * 1.75, -1.25 + Math.sin(a * 3) * 0.1)); }
      eg.push(makeTube(new THREE.CatmullRomCurve3(pts, true), { segs: 60, radial: 9, radius: (u) => 0.26 + 0.12 * Math.sin(u * 31), color: BARK, glow: (u) => [0.6, 1] }));
      const ped = [new THREE.Vector3(127.9, 2.7, -0.7), new THREE.Vector3(128.3, 3.4, -0.55), new THREE.Vector3(128.5, 3.85, -0.5)];
      eg.push(makeTube(new THREE.CatmullRomCurve3(ped), { segs: 12, radial: 10, radius: (u) => lerp(0.42, 0.24, u), color: BARK, glow: (u) => [u > 0.8 ? 1.2 : 0.2, 1] }));
      const ped2 = [new THREE.Vector3(129.2, 2.7, -0.8), new THREE.Vector3(128.75, 3.5, -0.6), new THREE.Vector3(128.5, 3.85, -0.5)];
      eg.push(makeTube(new THREE.CatmullRomCurve3(ped2), { segs: 12, radial: 8, radius: (u) => lerp(0.3, 0.18, u), color: BARK, glow: (u) => [u > 0.8 ? 1.2 : 0.2, 1] }));
    }
    const elderMat = worldMaterial({ key: 'elder', bark: 'bark', rough: 0.8, speckle: 0.35, glowB: [1.0, 0.66, 0.3] });
    add(merge(eg), elderMat);

    // the hollow's warm interior: a concave dish facing the camera, glowing from its centre
    {
      const g = new THREE.SphereGeometry(1.3, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2); g.rotateX(-Math.PI / 2); g.scale(1, 1.32, 0.7);
      g.translate(128.5, HOLLOW_Y + 0.2, -1.2);
      const m = new THREE.ShaderMaterial({ uniforms: { ...U }, side: THREE.BackSide, fog: false,
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: GLSL_COMMON + `uniform float uTreeWake; varying vec3 vP;
          void main(){ vec2 d = (vP.xy - vec2(128.5, ${(HOLLOW_Y + 0.2).toFixed(2)})) / vec2(1.3, 1.72); float r = length(d);
            float wk = smoothstep(0.0, 1.2, uTreeWake);
            vec3 c = mix(vec3(0.55, 0.22, 0.06), vec3(0.03, 0.012, 0.01), smoothstep(0.0, 0.95, r));
            c *= 0.9 + 0.1*sin(uTime*1.4) + wk*1.6;
            c += vec3(0.9, 0.45, 0.15) * exp(-r*r*9.) * (0.6 + 1.6*wk);
            gl_FragColor = vec4(c, 1.); }` });
      const mesh = new THREE.Mesh(g, m); scene.add(mesh); out.meshes.push(mesh);
    }

    // vein channels: 4 thick tapered tubes from the root tips up the trunk front into the arms; aGlow.x = path 0..1
    {
      const vg = [];
      const P = new THREE.Vector3();
      const surf = (y, wa, lift = 0.05) => { const t = clamp((y - TY0) / (TY1 - TY0), 0, 1); tCurve.getPointAt(t, P); const r = RADIUS(t, wa, y) + lift; return new THREE.Vector3(P.x + Math.cos(wa) * r, y, P.z + Math.sin(wa) * r); };
      const defs = [[0, 2.35, 0], [1, 1.9, 2], [2, 1.3, 4], [3, 0.85, 1]];
      for (const [ri, wa, ai] of defs) {
        const rc = roots[ri]; const pts = [];
        for (let j = 0; j <= 6; j++) { const u = 1 - j / 6; const q = rc.getPointAt(u); const tan = rc.getTangentAt(u); pts.push(q.add(new THREE.Vector3(0, 0.75 * lerp(0.3, 1.6, 1 - u) * 0.6, 0.25))); }
        for (let y = 9 + ri * 0.8; y <= 14 + ai * 4.2; y += 2.2) pts.push(surf(y, wa + Math.sin(y * 0.35 + ri) * 0.12));
        const ac = arms[ai]; for (let j = 1; j <= 5; j++) { const q = ac.getPointAt(j / 6); q.y += 1.2 * (1 - j / 6) + 0.3; q.z += 0.9; pts.push(q); }
        const c = new THREE.CatmullRomCurve3(pts);
        const len = c.getLength();
        const g = makeTube(c, { segs: Math.ceil(len * 3), radial: 8, radius: (u) => lerp(0.15, 0.035, u) * (1 + 0.3 * Math.sin(u * 40 + ri)),
          color: () => [0.05, 0.025, 0.015], glow: (u) => [u, 0] });
        vg.push(g);
      }
      const vm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
      vm.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aGlow; varying float vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = aGlow.x;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL_COMMON + '\nuniform float uTreeWake; varying float vU;')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            { float front = uTreeWake / 1.5;                       // 0 → 1 along every vein over 1.5 s
              float lit = smoothstep(vU - 0.02, vU + 0.04, front); lit *= step(0.001, uTreeWake);
              float head = exp(-pow((vU - front) * 18.0, 2.0)) * step(front, 1.08) * step(0.001, uTreeWake);
              float flow = 0.75 + 0.25 * sin(vU * 40.0 - uTime * 4.0);
              float dorm = 0.05 + 0.03 * sin(uTime * 1.3 + vU * 9.0);
              totalEmissiveRadiance += vec3(1.0, 0.5, 0.18) * (dorm + lit * 1.5 * flow + head * 5.0); }`);
      };
      vm.customProgramCacheKey = () => 'elder-veins';
      const vmesh = new THREE.Mesh(merge(vg), vm); scene.add(vmesh); out.meshes.push(vmesh);
    }

    // a lighter, warmer haze card behind the crown: separates the tree's silhouette from the canopy behind it
    {
      const m = new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(0.22, 0.17, 0.2), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
      const card = new THREE.Mesh(new THREE.PlaneGeometry(58, 54), m); card.position.set(TX - 1, 24, -16); card.renderOrder = -5; scene.add(card);
      out.haze = card;
    }
    out.lights.push({ x: 128.5, y: 5.2, z: 0.4, color: 0xffb36b, i: 0.7, seed: true }, { x: 128.5, y: 4.9, z: -0.6, color: 0xff9a4a, i: 0.45 });
    out.tree = { x: TX, y: 3, w: 18, h: TY1 - 3 };
  }
  return out;
}
