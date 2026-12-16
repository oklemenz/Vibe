// @ts-check
// The pooled CPU particle system for bursts, trails and the bloom seeds. Structure-of-arrays, swap-remove,
// no allocation after creation. Spawn by filling the shared template `S` (see reset()) and calling spawn().
import { createBatch } from './batch.js';

export const F_ATTRACT = 1, F_EASE = 2, F_TWINKLE = 4, F_SWAY = 8, F_SLOWIN = 16, F_FLOOR = 32;

const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'asp', 'r', 'g', 'b', 'a', 'drag', 'grav',
  'sprite', 'stretch', 'add', 'mode', 'rot', 'spin', 'wind', 'flags', 'seed', 'floor'];

/** @param {number} cap @param {import('three').ShaderMaterial} material @param {number} order */
export function createSparks(cap, material, order) {
  const batch = createBatch(cap, material, order);
  /** @type {Record<string, Float32Array>} */ const A = {};
  for (const f of FIELDS) A[f] = new Float32Array(cap);
  const cols = FIELDS.map((f) => A[f]);
  const { x, y, z, vx, vy, vz, age, life, s0, s1, asp, r, g, b, a, drag, grav, sprite, stretch, add, mode, rot, spin, wind, flags, seed, floor } = A;
  /** the spawn template */
  const S = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0.1, s1: 0.1, asp: 1, r: 1, g: 1, b: 1, a: 1, drag: 0, grav: 0,
    sprite: 0, stretch: 0, add: 1, mode: 0, rot: 0, spin: 0, wind: 0, flags: 0, seed: 0, floor: -1e9 };
  let n = 0, seedCounter = 0;
  const api = {
    batch, S,
    get count() { return n; }, cap,
    /** reset the template to defaults at a position; returns it */
    at(px, py, pz = 0) {
      S.x = px; S.y = py; S.z = pz; S.vx = S.vy = S.vz = 0; S.age = 0; S.life = 1; S.s0 = S.s1 = 0.1; S.asp = 1;
      S.r = S.g = S.b = 1; S.a = 1; S.drag = 0; S.grav = 0; S.sprite = 0; S.stretch = 0; S.add = 1; S.mode = 0;
      S.rot = 0; S.spin = 0; S.wind = 0; S.flags = 0; S.floor = -1e9;
      return S;
    },
    /** spawn one particle from the template (dropped when the pool is full) */
    spawn() {
      if (n >= cap) return false;
      const i = n++;
      x[i] = S.x; y[i] = S.y; z[i] = S.z; vx[i] = S.vx; vy[i] = S.vy; vz[i] = S.vz; age[i] = S.age; life[i] = S.life;
      s0[i] = S.s0; s1[i] = S.s1; asp[i] = S.asp; r[i] = S.r; g[i] = S.g; b[i] = S.b; a[i] = S.a; drag[i] = S.drag; grav[i] = S.grav;
      sprite[i] = S.sprite; stretch[i] = S.stretch; add[i] = S.add; mode[i] = S.mode; rot[i] = S.rot; spin[i] = S.spin;
      wind[i] = S.wind; flags[i] = S.flags; seed[i] = (seedCounter = (seedCounter + 0.618034) % 1); floor[i] = S.floor;
      return true;
    },
    clear() { n = 0; },
    /**
     * @param {number} dt
     * @param {{hx:number, hy:number, windX:(x:number,y:number)=>number}} env
     */
    update(dt, env) {
      batch.reset();
      let i = 0;
      while (i < n) {
        const ag = (age[i] += dt);
        if (ag >= life[i]) { // swap-remove
          const j = --n;
          if (i !== j) for (let k = 0; k < cols.length; k++) cols[k][i] = cols[k][j];
          continue;
        }
        if (ag < 0) { i++; continue; }                     // delayed spawn
        const fl = flags[i], f = ag / life[i];
        if (fl & F_ATTRACT) {
          const dx = env.hx - x[i], dy = env.hy - y[i], d = Math.hypot(dx, dy) + 1e-4;
          if (d < 0.2 && ag > 0.12) { age[i] = life[i]; i++; continue; }
          const sp = 2 + 16 * f * f, tg = 5 * (1 - f);
          const tx = dx / d * sp - dy / d * tg, ty = dy / d * sp + dx / d * tg;
          const k = Math.min(1, dt * 7);
          vx[i] += (tx - vx[i]) * k; vy[i] += (ty - vy[i]) * k; vz[i] *= 1 - k;
        } else {
          const dr = drag[i] ? Math.exp(-drag[i] * dt) : 1;
          vx[i] *= dr; vy[i] *= dr; vz[i] *= dr;
          vy[i] -= grav[i] * dt;
          if (wind[i]) vx[i] += env.windX(x[i], y[i]) * wind[i] * dt;
        }
        let px = x[i] + vx[i] * dt, py = y[i] + vy[i] * dt;
        if (fl & F_SWAY) px += Math.sin(ag * 1.9 + seed[i] * 40) * 0.35 * dt;
        if ((fl & F_FLOOR) && py < floor[i]) { py = floor[i]; vy[i] = Math.abs(vy[i]) * 0.25; vx[i] *= 0.6; }
        x[i] = px; y[i] = py; z[i] += vz[i] * dt;
        rot[i] += spin[i] * dt;
        // curves
        const fin = (fl & F_SLOWIN) ? Math.min(1, f * 6) : Math.min(1, ag * 30);
        const fout = (fl & F_EASE) ? (1 - f) * (1 - f) : Math.pow(1 - f, 1.4);
        let al = a[i] * fin * fout;
        if (fl & F_TWINKLE) al *= 0.5 + 0.5 * Math.sin(seed[i] * 70 + ag * 17);
        const sz = s0[i] + (s1[i] - s0[i]) * ((fl & F_EASE) ? 1 - (1 - f) * (1 - f) * (1 - f) : f);
        batch.put(px, py, z[i], r[i], g[i], b[i], al, sz, sz * asp[i], rot[i], sprite[i], vx[i], vy[i], vz[i], stretch[i], add[i], mode[i]);
        i++;
      }
      batch.commit();
    },
  };
  return api;
}
