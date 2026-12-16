// @ts-check
// What the FX layer needs to know about the room, read defensively from ctx.level (any field may be missing):
// bounds, walkable surface tops per x, water, wind, light shafts and mist anchors. Plus a seeded rng.

/** @param {number} seed */
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** @param {any} ctx */
export function worldInfo(ctx) {
  const L = ctx.level || {};
  const b = L.bounds || { x0: -20, x1: 140, y0: -10, y1: 40 };
  const bounds = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 };
  const RES = 0.5, x0 = bounds.x0, cols = Math.max(1, Math.ceil((bounds.x1 - bounds.x0) / RES) + 1);
  /** @type {number[][]} */ const tops = Array.from({ length: cols }, () => []);
  const addTop = (xa, xb, y) => {
    for (let i = Math.max(0, Math.floor((xa - x0) / RES)); i <= Math.min(cols - 1, Math.ceil((xb - x0) / RES)); i++) {
      const cx = x0 + i * RES; if (cx < xa || cx > xb) continue;
      const t = tops[i]; if (t.length < 6 && !t.some((v) => Math.abs(v - y) < 0.3)) t.push(y);
    }
  };
  for (const s of L.solids || []) if (s.w > 0.4) addTop(s.x, s.x + s.w, s.y + s.h);
  for (const o of L.oneways || []) addTop(o.x, o.x + o.w, o.y);
  for (const sl of L.slopes || []) {
    const xa = Math.min(sl.x0, sl.x1), xb = Math.max(sl.x0, sl.x1);
    for (let x = xa; x <= xb; x += RES) addTop(x - RES * 0.5, x + RES * 0.5, sl.y0 + (sl.y1 - sl.y0) * ((x - sl.x0) / ((sl.x1 - sl.x0) || 1)));
  }
  for (const t of tops) t.sort((p, q) => p - q);
  const water = (L.water || []).map((w) => ({ x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 }));
  const col = (x) => tops[Math.max(0, Math.min(cols - 1, Math.round((x - x0) / RES)))];
  return {
    bounds, water,
    /** every surface top at x (ascending) */
    topsAt: col,
    /** lowest surface (the ground) at x, else fallback */
    groundAt(x, fallback = 0) { const t = col(x); return t.length ? t[0] : fallback; },
    /** the highest surface top at or below y, else -Infinity */
    floorBelow(x, y) { const t = col(x); let r = -Infinity; for (const v of t) if (v <= y + 0.05 && v > r) r = v; return r; },
    /** a random surface top at x (biased toward the ground) */
    anyTop(x, rnd, fallback = 0) { const t = col(x); if (!t.length) return fallback; return t[rnd() < 0.55 ? 0 : Math.floor(rnd() * t.length)]; },
    wind(x, y, t) { try { return typeof L.windAt === 'function' ? (+L.windAt(x, y, t) || 0) : 0.35 + 0.5 * Math.max(0, Math.sin(t * 0.37) * Math.sin(t * 0.11 + 1)); } catch (e) { return 0; } },
    /** light shafts {x (top), y (top), len, slant (dx per unit down), w (half width), z} */
    shafts() {
      if (Array.isArray(L.shafts) && L.shafts.length) return L.shafts.map((s) => ({ x: s.x, y: s.y, len: s.len || s.h || 18, slant: s.slant ?? 0.3, w: s.w || 1.5, z: s.z ?? -1 }));
      // the level's light-shaft planes (world/props.js: centre x,y, width, height, z; all tilted by rot.z = -0.32)
      const tilt = 0.32, sx = Math.sin(tilt), cy = Math.cos(tilt);
      return [[8, 8, 5, 22, -2.5], [16, 9, 3, 22, -4], [57, 9, 6, 24, -2], [62, 10, 3.5, 22, -4.5], [88, 14, 4, 26, -3], [104, 14, 5, 26, -1.5], [128, 14, 9, 30, -3]]
        .map(([x, y, w, h, z]) => ({ x: x + sx * h * 0.5, y: y + cy * h * 0.5, len: h * cy, slant: -sx / cy, w: w * 0.32, z }))
        .filter((s) => s.x > bounds.x0 - 5 && s.x < bounds.x1 + 5);
    },
    /** mist anchors {x, y, z, span, w, h, a} */
    mist(rnd, n) {
      /** @type {{x:number,y:number,z:number,span:number,w:number,h:number,a:number}[]} */ const out = [];
      for (const w of water) {
        const k = Math.max(2, Math.round((w.x1 - w.x0) / 3));
        for (let i = 0; i < k && out.length < n; i++) out.push({ x: w.x0 + (i + 0.5) * (w.x1 - w.x0) / k, y: w.y1 + 0.7 + rnd() * 0.6, z: -1.5 - rnd() * 5, span: 7, w: 5 + rnd() * 4, h: 2 + rnd() * 1.4, a: 0.12 + rnd() * 0.07 });
      }
      let guard = 0;
      while (out.length < n && guard++ < n * 20) {
        const x = bounds.x0 + 4 + rnd() * (bounds.x1 - bounds.x0 - 8), y = this.groundAt(x, 0);
        out.push({ x, y: y + 0.8 + rnd() * 0.8, z: -2 - rnd() * 10, span: 9, w: 6 + rnd() * 5, h: 2.2 + rnd() * 1.6, a: 0.05 + rnd() * 0.06 });
      }
      return out;
    },
  };
}
