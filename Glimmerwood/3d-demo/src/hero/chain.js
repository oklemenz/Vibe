// @ts-check
// Verlet chains for Lumen's antenna-ears and ribbon tail, and the dynamic geometry that skins them.
// The chains simulate in world space on the fixed step; render() shifts them by the frame's interpolation offset.

export class Chain {
  /** @param {number} n points @param {number} seg segment length */
  constructor(n, seg) {
    this.n = n; this.seg = seg;
    this.p = new Float32Array(n * 3); this.pp = new Float32Array(n * 3);
    this.t = new Float32Array(n * 3);    // shape targets (world)
    this.k = new Float32Array(n);        // shape stiffness per point
    this.ok = false;
  }
  /** jump every point onto its target (first frame, teleports) */
  snap() { this.p.set(this.t); this.pp.set(this.t); this.ok = true; }
  /**
   * @param {number} dt @param {{ gx?:number, gy?:number, drag?:number, wind?:number, iters?:number }} o
   */
  step(dt, o) {
    if (!this.ok) this.snap();
    const { p, pp, t, k, n } = this;
    const drag = o.drag ?? 0.03, gx = (o.gx || 0) * dt * dt, gy = (o.gy || 0) * dt * dt, w = (o.wind || 0) * dt * dt;
    // the root follows its target exactly
    for (let a = 0; a < 3; a++) { pp[a] = p[a]; p[a] = t[a]; }
    for (let i = 1; i < n; i++) {
      const j = i * 3;
      for (let a = 0; a < 3; a++) {
        const v = (p[j + a] - pp[j + a]) * (1 - drag);
        pp[j + a] = p[j + a];
        p[j + a] += v + (a === 0 ? gx + w * (i / n) : a === 1 ? gy : 0);
        p[j + a] += (t[j + a] - p[j + a]) * k[i];
      }
    }
    const seg = this.seg;
    for (let it = 0; it < (o.iters || 2); it++) {
      for (let i = 1; i < n; i++) {
        const a = (i - 1) * 3, b = i * 3;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-6, f = (d - seg) / d;
        if (i === 1) { p[b] -= dx * f; p[b + 1] -= dy * f; p[b + 2] -= dz * f; }
        else {
          p[a] += dx * f * 0.5; p[a + 1] += dy * f * 0.5; p[a + 2] += dz * f * 0.5;
          p[b] -= dx * f * 0.5; p[b + 1] -= dy * f * 0.5; p[b + 2] -= dz * f * 0.5;
        }
      }
    }
  }
  /** add a velocity kick to points from index i0 on (scaled toward the tip) */
  kick(i0, vx, vy, vz, dt) {
    for (let i = i0; i < this.n; i++) {
      const f = (i - i0 + 1) / (this.n - i0), j = i * 3;
      this.pp[j] -= vx * f * dt; this.pp[j + 1] -= vy * f * dt; this.pp[j + 2] -= vz * f * dt;
    }
  }
  /** shift every point (teleport / platform carry) */
  shift(dx, dy) { for (let i = 0; i < this.n; i++) { this.p[i * 3] += dx; this.pp[i * 3] += dx; this.p[i * 3 + 1] += dy; this.pp[i * 3 + 1] += dy; } }
}

/** A tapered tube skinned along a chain (Catmull-Rom smoothed, `sub` rings per segment). */
export class TubeSkin {
  /** @param {any} THREE @param {Chain} chain @param {number} r0 @param {number} r1 @param {any} material */
  constructor(THREE, chain, r0, r1, material, sides = 7, sub = 2) {
    this.chain = chain; this.r0 = r0; this.r1 = r1; this.sides = sides; this.sub = sub;
    this.rings = (chain.n - 1) * sub + 1;
    const nv = this.rings * sides;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let r = 0; r < this.rings - 1; r++) for (let s = 0; s < sides; s++) {
      const a = r * sides + s, b = r * sides + (s + 1) % sides, c = a + sides, d = b + sides;
      idx.push(a, c, b, b, c, d);
    }
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.pts = new Float32Array(this.rings * 3);
  }
  /** @param {number} ox @param {number} oy frame offset */
  update(ox, oy) {
    const { chain, pts, sub, rings, sides, pos, nor } = this, p = chain.p, n = chain.n;
    for (let i = 0; i < n - 1; i++) {
      const i0 = Math.max(0, i - 1) * 3, i1 = i * 3, i2 = (i + 1) * 3, i3 = Math.min(n - 1, i + 2) * 3;
      for (let s = 0; s < sub; s++) {
        const t = s / sub, t2 = t * t, t3 = t2 * t, o = (i * sub + s) * 3;
        for (let a = 0; a < 3; a++) {
          const P0 = p[i0 + a], P1 = p[i1 + a], P2 = p[i2 + a], P3 = p[i3 + a];
          pts[o + a] = 0.5 * (2 * P1 + (-P0 + P2) * t + (2 * P0 - 5 * P1 + 4 * P2 - P3) * t2 + (-P0 + 3 * P1 - 3 * P2 + P3) * t3);
        }
      }
    }
    const L = (n - 1) * 3, o = (rings - 1) * 3; pts[o] = p[L]; pts[o + 1] = p[L + 1]; pts[o + 2] = p[L + 2];
    for (let r = 0; r < rings; r++) {
      const a = Math.max(0, r - 1) * 3, b = Math.min(rings - 1, r + 1) * 3;
      let tx = pts[b] - pts[a], ty = pts[b + 1] - pts[a + 1], tz = pts[b + 2] - pts[a + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // n1 = t x Z (in the screen plane), n2 = t x n1
      let ax = ty, ay = -tx, az = 0; let al = Math.hypot(ax, ay) || 1;
      if (al < 0.2) { ax = 0; ay = tz; az = -ty; al = Math.hypot(ay, az) || 1; }
      ax /= al; ay /= al; az /= al;
      const bx = ty * az - tz * ay, by = tz * ax - tx * az, bz = tx * ay - ty * ax;
      const u = r / (rings - 1), rad = this.r0 + (this.r1 - this.r0) * u;
      for (let s = 0; s < sides; s++) {
        const th = (s / sides) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const nx = ax * c + bx * sn, ny = ay * c + by * sn, nz = az * c + bz * sn, v = (r * sides + s) * 3;
        nor[v] = nx; nor[v + 1] = ny; nor[v + 2] = nz;
        pos[v] = pts[r * 3] + nx * rad + ox; pos[v + 1] = pts[r * 3 + 1] + ny * rad + oy; pos[v + 2] = pts[r * 3 + 2] + nz * rad;
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true;
  }
}

/** A camera-facing ribbon strip along a chain, with a slow twist. */
export class RibbonSkin {
  /** @param {any} THREE @param {Chain} chain @param {any} material */
  constructor(THREE, chain, material, w0 = 0.15, w1 = 0.03) {
    this.chain = chain; this.w0 = w0; this.w1 = w1;
    const n = chain.n, g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2), idx = [];
    for (let i = 0; i < n; i++) { uv[i * 4] = i / (n - 1); uv[i * 4 + 1] = 0; uv[i * 4 + 2] = i / (n - 1); uv[i * 4 + 3] = 1; }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }
  /** @param {number} ox @param {number} oy @param {number} time @param {number} widthMul */
  update(ox, oy, time, widthMul = 1) {
    const p = this.chain.p, n = this.chain.n, pos = this.pos;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
      let tx = p[b] - p[a], ty = p[b + 1] - p[a + 1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const tw = Math.sin(time * 2.1 - i * 0.45) * 0.85;          // twist: show the edge now and then
      const c = Math.cos(tw), s = Math.sin(tw);
      const u = i / (n - 1), w = (this.w0 + (this.w1 - this.w0) * u) * widthMul * (0.35 + 0.65 * Math.abs(c));
      const sx = -ty * c * w, sy = tx * c * w, sz = s * w;
      const j = i * 3;
      pos[i * 6] = p[j] + sx + ox; pos[i * 6 + 1] = p[j + 1] + sy + oy; pos[i * 6 + 2] = p[j + 2] + sz;
      pos[i * 6 + 3] = p[j] - sx + ox; pos[i * 6 + 4] = p[j + 1] - sy + oy; pos[i * 6 + 5] = p[j + 2] - sz;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
