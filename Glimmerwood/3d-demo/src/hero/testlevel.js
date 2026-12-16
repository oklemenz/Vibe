// @ts-check
// ?herotest=1: a self-contained course that replaces the level's collision (and hides its meshes) so the
// controller can be tested on its own: floor, steps, slopes, a gap, oneways, a bouncer, a pool, a wall-jump shaft.
/** @param {any} ctx */
export function createHeroTestLevel(ctx) {
  const { THREE, scene } = ctx;
  // the real level stays visible; only its collision is replaced
  const solids = [
    { x: -10, y: -2, w: 30, h: 2 },          // floor 0..20
    { x: 6, y: 0, w: 2, h: 0.3 }, { x: 8, y: 0, w: 2, h: 0.6 },  // little steps
    { x: 24, y: -2, w: 10, h: 2 },           // after a 4-wide gap (20..24)
    { x: 40, y: -2, w: 4, h: 2 },            // slope foot plateau
    { x: 48, y: -2, w: 6, h: 4 },            // slope top plateau (y=2)
    { x: 54, y: -2, w: 2, h: 0.5 },          // pool basin floor (54..64 at y -1.5)
    { x: 54, y: -2, w: 12, h: 0.5 },
    { x: 64, y: -2, w: 2, h: 2 },
    { x: 66, y: -2, w: 4, h: 2 },            // shaft floor
    { x: 64.5, y: 2.2, w: 1.5, h: 14 },      // shaft left wall (inner face x=66), walk-in gap below
    { x: 70, y: 0, w: 1.5, h: 13 },          // shaft right wall (inner face x=70)
    { x: 71.5, y: 12, w: 12, h: 1 },         // top ledge right of the shaft
  ];
  const oneways = [{ x: 12, y: 2.2, w: 4 }, { x: 14, y: 4.4, w: 3 }];
  const slopes = [{ x0: 44, y0: 0, x1: 48, y1: 2 }, { x0: 34, y0: 0, x1: 37, y1: 0 }];
  const bouncers = [{ x: 30, y: 0, w: 1.4, power: 22 }];
  const water = [{ x0: 54, x1: 64, y0: -1.5, y1: 0 }];
  // wireframe outlines only (the level's post chain expects its own materials)
  const lm = new THREE.LineBasicMaterial({ color: 0xffd080 }), wm = new THREE.LineBasicMaterial({ color: 0x60b0ff });
  const box = (x, y, w, h, m = lm) => { const b = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, 0.01)), m); b.position.set(x + w / 2, y + h / 2, 0.3); scene.add(b); };
  for (const s of solids) box(s.x, s.y, s.w, s.h);
  for (const o of oneways) box(o.x, o.y - 0.06, o.w, 0.06);
  for (const b of bouncers) box(b.x, b.y, b.w, 0.35);
  for (const w of water) box(w.x0, w.y0, w.x1 - w.x0, w.y1 - w.y0, wm);
  for (const sl of slopes) { const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(sl.x0, sl.y0, 0.3), new THREE.Vector3(sl.x1, sl.y1, 0.3)]); scene.add(new THREE.Line(g, lm)); }
  return { solids, oneways, slopes, bouncers, water, spawn: { x: 2, y: 0 }, bounds: { x0: -10, x1: 90, y0: -12, y1: 40 } };
}
