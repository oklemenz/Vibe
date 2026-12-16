// The room's collision layout (the single source of truth; the meshes are built to match the top surfaces exactly).
// Units: world units, y up, Lumen is 1.3 tall. See README "The room".

/** Ground pieces: a top polyline + a bottom y. Flat segments become solids, inclined ones slopes over a solid. */
export const GROUND = [
  { id: 'slope', bottom: -9, pts: [[-6, 0], [12, 0], [17, 1.2], [21, 1.2], [26, 2.4], [30, 2.4]] },
  { id: 'pit', bottom: -9, pts: [[30, -5], [50, -5]] },
  { id: 'bankL', bottom: -9, pts: [[50, 2.0], [52.5, 2.0]] },
  { id: 'poolbed', bottom: -9, pts: [[52.5, -4], [63.5, -4]] },
  { id: 'floor', bottom: -9, pts: [[63.5, 1.5], [113, 1.5], [118, 3], [146, 3]] },
];
/** Extra solid blocks: the left cliff, the two shaft trunks, the right wall. Visuals are built per id. */
export const BLOCKS = [
  { id: 'cliffL', x: -12, y: 0, w: 6, h: 30 },
  { id: 'trunkL', x: 65.6, y: 4.4, w: 1.5, h: 15.6 },
  { id: 'trunkR', x: 74.6, y: 1.5, w: 1.5, h: 15.5 },
  { id: 'wallR', x: 140, y: 3, w: 6, h: 30 },
];
/** The root arch over the chasm: walkable lines (slopes). */
export const ARCH = [[30, 2.4], [33.5, 3.9], [37, 4.7], [40, 4.95], [43, 4.7], [46.5, 3.8], [50, 2.0]];
/** One-way platforms (top surfaces): shaft ledges + canopy branches. `sway`: visual sway amplitude. */
export const ONEWAYS = [
  { x: 67.1, y: 6.2, w: 2.2, kind: 'fungus' },
  { x: 72.3, y: 9.6, w: 2.3, kind: 'fungus' },
  { x: 67.1, y: 13.0, w: 2.2, kind: 'fungus' },
  { x: 79.0, y: 5.4, w: 2.4, kind: 'fungus' },          // recovery shelves up to the canopy
  { x: 82.6, y: 8.9, w: 2.4, kind: 'fungus' },
  { x: 79.0, y: 12.4, w: 2.4, kind: 'fungus' },
  { x: 76.1, y: 17.0, w: 8.4, kind: 'branch', dir: -1 },
  { x: 86.2, y: 18.2, w: 6.0, kind: 'branch', dir: 1 },
  { x: 93.6, y: 17.4, w: 5.2, kind: 'branch', dir: -1 },
  { x: 106.0, y: 18.0, w: 5.6, kind: 'branch', dir: 1 },   // after the dash gap (98.8 → 106)
  { x: 112.8, y: 14.6, w: 4.4, kind: 'branch', dir: -1 },
  { x: 117.6, y: 10.2, w: 4.0, kind: 'fungus' },
];
/** Mushroom bounce caps: {x (centre), y (cap top), w, power = launch velocity (units/s) for hero.bounce}. */
export const BOUNCERS = [
  { x: 36.0, y: -3.9, w: 2.4, power: 23.5 },
  { x: 44.2, y: -3.7, w: 2.6, power: 24 },
  { x: 19.0, y: 1.95, w: 1.7, power: 17, small: true },
  { x: 90.0, y: 2.6, w: 2.6, power: 22 },
  { x: 102.5, y: 2.6, w: 2.6, power: 22 },
];
export const WATER = [{ x0: 52.5, x1: 63.5, y0: -4, y1: 0.9 }];
export const SPAWN = { x: 3.2, y: 0 };
export const SEED = { x: 128.5, y: 4.6 };
export const BOUNDS = { x0: -6, x1: 140, y0: -9, y1: 34 };
export const CAMERA_ZONES = [
  { x0: -6, x1: 14, dist: 15, offY: 1.4, fov: 30, lookAhead: 1.5 },
  { x0: 14, x1: 30, dist: 18, offY: 1.8, lookAhead: 2.5 },
  { x0: 30, x1: 50, dist: 23, offY: 0.6, fov: 34, lookAhead: 3 },
  { x0: 50, x1: 65, dist: 19, offY: 1.6, lookAhead: 2 },
  { x0: 65, x1: 77, dist: 21, offY: 3.2, lookAhead: 0.5 },
  { x0: 77, x1: 116, dist: 22, offY: 0.8, lookAhead: 3.5 },
  { x0: 116, x1: 140, dist: 26, offY: 3.5, fov: 36, lookAhead: 1 },
];

/** Top-surface height of the ground at x (null outside any piece) — used to place foliage. */
export function groundTop(x) {
  for (const g of GROUND) {
    const p = g.pts; if (x < p[0][0] || x > p[p.length - 1][0]) continue;
    for (let i = 0; i < p.length - 1; i++) if (x >= p[i][0] && x <= p[i + 1][0]) {
      const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0] || 1); return p[i][1] + (p[i + 1][1] - p[i][1]) * t;
    }
  }
  return null;
}

/** Builds the contract arrays from the layout. */
export function collision() {
  const solids = [], slopes = [];
  for (const g of GROUND) {
    const p = g.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[i + 1];
      if (y0 === y1) solids.push({ x: x0, y: g.bottom, w: x1 - x0, h: y0 - g.bottom });
      else {
        slopes.push({ x0, y0, x1, y1 });
        const lo = Math.min(y0, y1); solids.push({ x: x0, y: g.bottom, w: x1 - x0, h: lo - g.bottom });
      }
    }
  }
  for (const b of BLOCKS) solids.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  for (let i = 0; i < ARCH.length - 1; i++) slopes.push({ x0: ARCH[i][0], y0: ARCH[i][1], x1: ARCH[i + 1][0], y1: ARCH[i + 1][1] });
  const oneways = ONEWAYS.map((o) => ({ x: o.x, y: o.y, w: o.w }));
  const bouncers = BOUNCERS.map((b) => ({ x: b.x - b.w / 2, y: b.y, w: b.w, power: b.power }));
  return { solids, slopes, oneways, bouncers, water: WATER.map((w) => ({ ...w })) };
}
