// @ts-check
// Fireflies: clustered swarms that wander on an analytic curl-noise field around their homes, drift toward Lumen
// when he is near (orbiting, never touching), scatter on a dash, and slowly come back. Pulsing, not blinking.
import { createBatch } from './batch.js';

/**
 * @param {number} count @param {import('three').ShaderMaterial} material
 * @param {ReturnType<typeof import('./world.js').worldInfo>} W @param {() => number} rnd
 */
export function createFireflies(count, material, W, rnd) {
  const batch = createBatch(count, material, 22);
  const B = W.bounds;
  const px = new Float32Array(count), py = new Float32Array(count), pz = new Float32Array(count);
  const vx = new Float32Array(count), vy = new Float32Array(count), vz = new Float32Array(count);
  const hx = new Float32Array(count), hy = new Float32Array(count), hz = new Float32Array(count);
  const ph = new Float32Array(count), fq = new Float32Array(count), sc = new Float32Array(count), hue = new Float32Array(count);
  const calm = new Float32Array(count);                    // scatter timer
  // clusters along the room, each at a surface, at a depth layer
  const nClusters = Math.max(4, Math.round((B.x1 - B.x0) / 7));
  const clusters = [];
  for (let c = 0; c < nClusters; c++) {
    const x = B.x0 + 4 + (c + 0.3 + rnd() * 0.4) * (B.x1 - B.x0 - 8) / nClusters;
    const lay = rnd();
    const z = lay < 0.6 ? -0.4 - rnd() * 3.5 : lay < 0.85 ? -6 - rnd() * 10 : -18 - rnd() * 14;
    clusters.push({ x, y: W.anyTop(x, rnd, 0) + 1 + rnd() * 2.5, z, r: 1.8 + rnd() * 2.4 });
  }
  for (let i = 0; i < count; i++) {
    const c = clusters[Math.floor(rnd() * clusters.length)];
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * c.r;
    hx[i] = c.x + Math.cos(a) * rr; hy[i] = c.y + Math.sin(a) * rr * 0.6; hz[i] = c.z + (rnd() - 0.5) * 2;
    px[i] = hx[i]; py[i] = hy[i]; pz[i] = hz[i];
    ph[i] = rnd() * 100; fq[i] = 0.6 + rnd() * 1.4; sc[i] = 0.75 + rnd() * 0.5; hue[i] = rnd();
  }
  return {
    batch, count,
    /** push every firefly near (x,y) away */
    scatter(x, y, strength = 1) {
      for (let i = 0; i < count; i++) {
        const dx = px[i] - x, dy = py[i] - y, d = Math.hypot(dx, dy) + 0.1;
        if (d > 8 || Math.abs(pz[i]) > 4) continue;
        const k = strength * (1 - d / 8) * 9;
        vx[i] += dx / d * k; vy[i] += dy / d * k + 1; vz[i] += (pz[i] < 0 ? -1 : 1) * k * 0.3;
        calm[i] = 1.6;
      }
    },
    /**
     * @param {number} dt @param {number} t
     * @param {{x:number, y:number, z:number}} hero  (hero centre)
     * @param {number} wake 0..1
     */
    update(dt, t, hero, wake) {
      batch.reset();
      const k = Math.min(1, dt * 1.6);
      for (let i = 0; i < count; i++) {
        let x = px[i], y = py[i];
        // curl of psi = sin(.37x + .21t)cos(.43y) + .6 sin(.81y - .3x + .17t) + .3 cos(1.3x + .9y - .4t)
        const a1 = 0.37 * x + 0.21 * t + ph[i] * 0.01, a2 = 0.81 * y - 0.3 * x + 0.17 * t, a3 = 1.3 * x + 0.9 * y - 0.4 * t + ph[i];
        const dpx = 0.37 * Math.cos(a1) * Math.cos(0.43 * y) - 0.18 * Math.cos(a2) - 0.39 * Math.sin(a3);
        const dpy = -0.43 * Math.sin(a1) * Math.sin(0.43 * y) + 0.486 * Math.cos(a2) - 0.27 * Math.sin(a3);
        let tx = dpy * 1.5, ty = -dpx * 1.5, tz = Math.sin(t * 0.3 + ph[i]) * 0.25;
        // spring home (soft, only outside a loose radius)
        const ex = hx[i] - x, ey = hy[i] - y, ed = Math.hypot(ex, ey);
        if (ed > 1.2) { const s = (ed - 1.2) * 0.35; tx += ex / ed * s; ty += ey / ed * s; }
        tz += (hz[i] - pz[i]) * 0.3;
        // Lumen: drift in, orbit at ~1.3
        const dx = hero.x - x, dy = hero.y - y, d = Math.hypot(dx, dy) + 1e-3;
        if (calm[i] <= 0 && d < 7 && Math.abs(pz[i] - hero.z) < 4) {
          const pull = (1 - d / 7) * 2.2, ring = d < 1.4 ? -(1.4 - d) * 3 : pull;
          const dir = (i & 1) ? 1 : -1;
          tx += dx / d * ring - dy / d * pull * 0.7 * dir; ty += dy / d * ring + dx / d * pull * 0.7 * dir;
          tz += (hero.z + (i % 3 - 1) * 0.6 - pz[i]) * pull * 0.3;
        }
        if (calm[i] > 0) calm[i] -= dt;
        const kk = calm[i] > 1.2 ? k * 0.15 : k;
        vx[i] += (tx - vx[i]) * kk; vy[i] += (ty - vy[i]) * kk; vz[i] += (tz - vz[i]) * kk;
        x += vx[i] * dt; y += vy[i] * dt; pz[i] += vz[i] * dt;
        px[i] = x; py[i] = y;
        // look: slow pulse, a brighter flash now and then; far ones are big soft bokeh
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * fq[i] + ph[i]), 3);
        const flash = Math.pow(Math.max(0, Math.sin(t * 0.23 * fq[i] + ph[i] * 3)), 40);
        const z = pz[i], far = z < -6 ? Math.min(1, (-6 - z) / 22) : 0, near = d < 5 ? (1 - d / 5) : 0;
        const al = (0.22 + 0.6 * pulse + 0.8 * flash + near * 0.35) * (1 - far * 0.55) * (1 + wake * 0.4);
        const s = (0.13 + 0.07 * pulse + flash * 0.08) * sc[i] * (1 + far * 3.5);
        const hh = hue[i];
        const r = 0.75 + 0.25 * hh + wake * 0.2, g = 1.0 - 0.15 * hh, b = 0.35 + 0.25 * (1 - hh) + wake * 0.1;
        batch.put(x, y, z, r, g, b, al, s, s, 0, 0, 0, 0, 0, 0, 1, 0);
      }
      batch.commit();
    },
  };
}
