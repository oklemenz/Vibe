// @ts-check
// The FX sprite atlas, generated once into a DataTexture (no image files, no canvas needed):
// 4 cells of 128 px side by side: 0 glow (hot core + soft halo), 1 sparkle (4-point star), 2 petal, 3 mist puff.
// rgb = shading, a = mask. Cell 4 (ring) is analytic in the fragment shader.
import * as THREE from 'three';

const C = 128;
const sq = (/** @type {number} */ v) => v * v;

/** tiny seeded value noise for the mist cell */
function noise2(seed) {
  const N = 32, g = new Float32Array(N * N);
  let s = seed >>> 0;
  for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = s / 4294967296; }
  const at = (x, y) => g[((y % N + N) % N) * N + ((x % N + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

export function makeAtlas() {
  const w = C * 4, h = C, data = new Uint8Array(w * h * 4);
  const n = noise2(0x5eed);
  const fbm = (x, y) => n(x, y) * 0.5 + n(x * 2.1, y * 2.1) * 0.27 + n(x * 4.3, y * 4.3) * 0.15 + n(x * 8.7, y * 8.7) * 0.08;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let cell = 0; cell < 4; cell++) {
    for (let py = 0; py < C; py++) for (let px = 0; px < C; px++) {
      const u = (px + 0.5) / C * 2 - 1, v = (py + 0.5) / C * 2 - 1, r = Math.hypot(u, v);
      let lum = 1, a = 0;
      if (cell === 0) {
        a = 0.55 * Math.exp(-sq(r / 0.2)) + 0.45 * Math.exp(-sq(r / 0.5));
        a *= 1 - sm(0.8, 1.0, r);
      } else if (cell === 1) {
        const ray = (p, q) => Math.exp(-Math.abs(p) * 3.2) * Math.exp(-Math.abs(q) * 46);
        const d1 = (u + v) * 0.7071, d2 = (u - v) * 0.7071;
        a = 0.55 * Math.exp(-sq(r / 0.11)) + 0.2 * Math.exp(-sq(r / 0.35))
          + 0.55 * (ray(u, v) + ray(v, u)) + 0.18 * (ray(d1, d2) + ray(d2, d1));
        a = Math.min(1, a) * (1 - sm(0.85, 1.0, r));
      } else if (cell === 2) {
        // petal: long axis = v; slightly heart-shaped tip, narrow base
        const t = (v + 1) / 2;                                    // 0 base .. 1 tip
        const half = 0.62 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (1 - 0.18 * sm(0.85, 1, t) * (1 - Math.abs(u) * 3));
        const edge = half - Math.abs(u);
        a = sm(0, 0.06, edge) * sm(0.0, 0.08, t) * sm(1.0, 0.94, t);
        const vein = Math.exp(-sq(u / 0.035)) * sm(0.1, 0.7, t);
        lum = 0.62 + 0.38 * sm(0.05, 0.9, t) + 0.12 * (1 - Math.abs(u) / Math.max(half, 0.01)) - 0.18 * vein;
      } else {
        // mist puff: soft fbm blob, the bottom fades early so it never cuts hard against the ground
        const base = Math.exp(-((u / 0.78) ** 2 + (v > 0 ? (v / 0.72) ** 2 : (v / 0.5) ** 2)));
        const f = fbm(u * 2.2 + 7, v * 2.2 + 3);
        a = Math.max(0, base * (0.35 + 1.1 * f) - 0.18) * (1 - sm(0.82, 1.0, Math.max(Math.abs(u), Math.abs(v))));
        a = Math.min(1, a * 1.25);
        lum = 0.8 + 0.2 * f;
      }
      // texture y=0 is the bottom row when flipY is false: v = -1 is the bottom of the sprite
      const o = (py * w + cell * C + px) * 4, L = Math.round(Math.min(1, lum) * 255);
      data[o] = L; data[o + 1] = L; data[o + 2] = L; data[o + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
