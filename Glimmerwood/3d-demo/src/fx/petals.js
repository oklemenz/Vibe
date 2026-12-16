// @ts-check
// Petals: tumbling blossoms carried by the gusts (ctx.level.windAt). Most drift through the canopy run,
// a few everywhere. Tumble = in-plane spin plus a flip (the sprite width breathes with cos(flip)).
import { createBatch } from './batch.js';

/**
 * @param {number} count @param {import('three').ShaderMaterial} material
 * @param {ReturnType<typeof import('./world.js').worldInfo>} W @param {() => number} rnd
 */
export function createPetals(count, material, W, rnd) {
  const batch = createBatch(count, material, 21);
  const B = W.bounds;
  const x = new Float32Array(count), y = new Float32Array(count), z = new Float32Array(count);
  const vx = new Float32Array(count), vy = new Float32Array(count);
  const rot = new Float32Array(count), spin = new Float32Array(count), flip = new Float32Array(count), fs = new Float32Array(count);
  const age = new Float32Array(count), life = new Float32Array(count), hue = new Float32Array(count), sz = new Float32Array(count);
  const spawn = (i, initial) => {
    const canopy = rnd() < 0.6;
    const x0 = canopy ? 72 : B.x0, x1 = canopy ? 120 : B.x1;
    x[i] = Math.max(B.x0, Math.min(B.x1, x0 + rnd() * (x1 - x0)));
    const g = W.groundAt(x[i], 0);
    y[i] = initial ? g + 1 + rnd() * 14 : g + 8 + rnd() * 10;
    z[i] = rnd() < 0.7 ? -0.5 - rnd() * 4 : rnd() < 0.5 ? 1 + rnd() * 3 : -6 - rnd() * 10;
    vx[i] = 0.3; vy[i] = -0.3; rot[i] = rnd() * 6.28; spin[i] = (rnd() - 0.5) * 3; flip[i] = rnd() * 6.28; fs[i] = 2 + rnd() * 3;
    age[i] = initial ? rnd() * 10 : 0; life[i] = 10 + rnd() * 12; hue[i] = rnd(); sz[i] = 0.12 + rnd() * 0.08;
  };
  for (let i = 0; i < count; i++) spawn(i, true);
  return {
    batch, count,
    /** @param {number} dt @param {number} t @param {(x:number,y:number,t:number)=>number} wind @param {{x:number,y:number}} hero @param {number} wake */
    update(dt, t, wind, hero, wake) {
      batch.reset();
      for (let i = 0; i < count; i++) {
        age[i] += dt;
        if (age[i] > life[i] || y[i] < B.y0 || x[i] > B.x1 + 2 || x[i] < B.x0 - 2) spawn(i, false);
        const w = wind(x[i], y[i], t);
        const flu = Math.sin(t * fs[i] + flip[i]);
        const tvx = 0.25 + w * 2.2 + flu * 0.25, tvy = -0.38 + Math.abs(w) * 0.25 + Math.cos(t * fs[i] * 0.7 + i) * 0.22;
        const k = Math.min(1, dt * 2.5);
        vx[i] += (tvx - vx[i]) * k; vy[i] += (tvy - vy[i]) * k;
        // Lumen's wake blows petals aside
        const dx = x[i] - hero.x, dy = y[i] - hero.y, d = Math.hypot(dx, dy);
        if (d < 1.5 && Math.abs(z[i]) < 1.5) { vx[i] += dx / (d + 0.1) * 6 * dt; vy[i] += dy / (d + 0.1) * 6 * dt; }
        x[i] += vx[i] * dt; y[i] += vy[i] * dt;
        // resting on the ground: settle, then fade
        const fl = W.floorBelow(x[i], y[i] + 0.1);
        if (Number.isFinite(fl) && y[i] < fl + 0.05 && Math.abs(z[i]) < 3) { y[i] = fl + 0.05; vy[i] = 0; vx[i] *= 0.9; if (life[i] - age[i] > 2.5) age[i] = life[i] - 2.5; }
        rot[i] += (spin[i] + w * 1.5) * dt; flip[i] += dt * fs[i] * (0.6 + Math.abs(w));
        const f = age[i] / life[i];
        const al = Math.min(1, age[i] * 1.2) * Math.min(1, (life[i] - age[i]) / 2) * (z[i] > 1 ? 0.55 : 0.9);
        const h = hue[i], s = sz[i] * (z[i] > 1 ? 1.6 : z[i] < -6 ? 1.8 : 1);
        const r = 1.0, g = 0.5 + 0.25 * h, b = 0.62 - 0.2 * h;
        const lift = 0.85 + wake * 0.5;
        batch.put(x[i], y[i], z[i], r * lift, g * lift, b * lift, al * (1 - f * 0.1), s * (0.25 + 0.75 * Math.abs(Math.cos(flip[i]))), s * 1.35, rot[i], 2,
          0, 0, 0, 0, 0.3, 0);
      }
      batch.commit();
    },
  };
}
