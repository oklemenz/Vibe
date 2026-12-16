// @ts-check
// Soft volumetric shaft cards under the canopy gaps the level leaves unlit (the slope and the canopy run).
// Additive tilted planes, very low alpha (0.06-0.1), tinted with the zone's sky colour, breathing ±20 % over 6 s,
// warming and brightening only with the bloom (uWake). One draw call (merged geometry), no per-frame CPU work
// beyond two uniforms. The same shafts feed the ambient motes (see fx.js), so each card carries drifting dust.
import * as THREE from 'three';

const TILT = 0.32;
/** [x (centre), y (centre), width, height, z, alpha, sky rgb] */
const CARDS = [
  // glowmoss slope: two gaps over the steps
  [21.5, 12, 3.4, 24, -2.2, 0.1, [0.5, 0.85, 1.15]],
  [27.5, 13, 2.4, 24, -4.2, 0.075, [0.5, 0.85, 1.15]],
  // canopy run: gaps between the high branches, reaching the floor far below
  [81, 17, 3.6, 34, -2.6, 0.1, [0.7, 0.85, 1.25]],
  [97, 17, 2.8, 34, -4.5, 0.08, [0.7, 0.85, 1.25]],
  [111, 16, 3.2, 30, -2.0, 0.09, [0.7, 0.85, 1.25]],
];

/** shafts in the format the ambient motes read: {x (top), y (top), len, slant, w (half width), z} */
export function extraShafts() {
  const sx = Math.sin(TILT), cy = Math.cos(TILT);
  return CARDS.map(([x, y, w, h, z]) => ({ x: /** @type {number} */ (x) + sx * /** @type {number} */ (h) * 0.5, y: /** @type {number} */ (y) + cy * /** @type {number} */ (h) * 0.5,
    len: /** @type {number} */ (h) * cy, slant: -sx / cy, w: /** @type {number} */ (w) * 0.32, z: /** @type {number} */ (z) }));
}

export function createShafts() {
  const geos = [];
  for (let i = 0; i < CARDS.length; i++) {
    const [x, y, w, h, z, a, c] = /** @type {[number, number, number, number, number, number, number[]]} */ (CARDS[i]);
    const g = new THREE.PlaneGeometry(w, h, 1, 8);
    g.rotateY(0.15); g.rotateZ(-TILT); g.translate(x, y, z);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { col[k * 4] = c[0]; col[k * 4 + 1] = c[1]; col[k * 4 + 2] = c[2]; col[k * 4 + 3] = a; }
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
    const ph = new Float32Array(n).fill(i * 1.7);
    g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    geos.push(g);
  }
  // merge by hand (no BufferGeometryUtils dependency needed)
  const merged = new THREE.BufferGeometry();
  const cat = (name, size) => {
    let len = 0; for (const g of geos) len += g.attributes[name].count * size;
    const out = new Float32Array(len); let o = 0;
    for (const g of geos) { out.set(/** @type {Float32Array} */ (g.attributes[name].array), o); o += g.attributes[name].count * size; }
    merged.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  cat('position', 3); cat('uv', 2); cat('aCol', 4); cat('aPh', 1);
  const idx = []; let base = 0;
  for (const g of geos) { const ia = /** @type {any} */ (g.index).array; for (let k = 0; k < ia.length; k++) idx.push(ia[k] + base); base += g.attributes.position.count; }
  merged.setIndex(idx);

  const U = { uTime: { value: 0 }, uWake: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 aCol; attribute float aPh;
      uniform float uTime, uWake;
      varying vec2 vUv; varying vec4 vCol; varying float vPh; varying float vCam; varying float vX;
      void main() {
        vUv = uv; vCol = aCol; vPh = aPh;
        vec4 w = modelMatrix * vec4(position, 1.0); vX = w.x;
        vCam = length(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uWake;
      varying vec2 vUv; varying vec4 vCol; varying float vPh; varying float vCam; varying float vX;
      void main() {
        float u = vUv.x * 2.0 - 1.0;
        float prof = exp(-u * u * 3.2) * (1.0 - smoothstep(0.75, 1.0, abs(u)));
        float fall = smoothstep(0.0, 0.45, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float streak = 0.72 + 0.28 * sin(vUv.x * 19.0 + vPh * 3.0 + sin(uTime * 0.21 + vPh) * 1.5);
        float breathe = 1.0 + 0.2 * sin(uTime * 1.0472 + vPh);            // ±20 % over 6 s
        vec3 c = mix(vCol.rgb, vec3(1.0, 0.76, 0.42), uWake * 0.6);
        float a = vCol.a * prof * fall * streak * breathe * (1.0 + uWake * 0.9);
        a *= smoothstep(3.0, 10.0, vCam);                                 // never a slab across the lens
        gl_FragColor = vec4(c * a, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'fx-shafts'; mesh.renderOrder = 6; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  return { mesh, uniforms: U };
}
