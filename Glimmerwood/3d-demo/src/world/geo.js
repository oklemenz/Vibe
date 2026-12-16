// Geometry builders: generalized tubes (trunks, roots, branches, vines), displaced boxes, and the world material.
import * as THREE from 'three';
import { patch, noise2, fbm2, barkTexture } from './util.js';

/**
 * Tube along a curve with a per-point radius function. Adds `color` and `aGlow` (vec2: always, wake-only) attributes.
 * @param {THREE.Curve<THREE.Vector3>} curve
 * @param {{ segs?: number, radial?: number, radius: (t:number, a:number, p:THREE.Vector3) => number,
 *   rz?: number, color?: (t:number, a:number, p:THREE.Vector3, n:THREE.Vector3) => number[], glow?: (t:number, a:number, p:THREE.Vector3, n:THREE.Vector3) => number[],
 *   caps?: boolean, flatten?: (t:number, a:number, p:THREE.Vector3, off:THREE.Vector3) => void }} o
 */
export function makeTube(curve, o) {
  const segs = o.segs || 32, radial = o.radial || 10, rz = o.rz || 1;
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], col = [], glow = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3(), off = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; curve.getPointAt(t, P);
    const nn = frames.normals[i], bb = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      N.copy(nn).multiplyScalar(Math.cos(a)).addScaledVector(bb, Math.sin(a)).normalize();
      const r = o.radius(t, a, P);
      off.copy(N).multiplyScalar(r); off.z *= rz;
      if (o.flatten) o.flatten(t, a, P, off);
      pos.push(P.x + off.x, P.y + off.y, P.z + off.z);
      const c = o.color ? o.color(t, a, P, N) : [0.3, 0.25, 0.2]; col.push(c[0], c[1], c[2]);
      const g = o.glow ? o.glow(t, a, P, N) : [0, 0]; glow.push(g[0], g[1]);
      uv.push(j / radial, t * curve.getLength() / 3);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Merge geometries that share the same attribute set (position, color, aGlow, uv, normal, index). */
export function merge(geos) {
  const names = ['position', 'normal', 'color', 'aGlow', 'uv'];
  const out = {}; for (const n of names) out[n] = [];
  const idx = []; let base = 0;
  for (const g of geos) {
    const cnt = g.attributes.position.count;
    for (const n of names) {
      const a = g.attributes[n];
      const dst = out[n];
      if (a) for (let k = 0; k < a.array.length; k++) dst.push(a.array[k]);
      else for (let k = 0, L = cnt * (n === 'aGlow' || n === 'uv' ? 2 : 3); k < L; k++) dst.push(0);
    }
    if (g.index) for (const i of g.index.array) idx.push(i + base);
    else for (let i = 0; i < cnt; i++) idx.push(i + base);
    base += cnt;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
  m.setAttribute('color', new THREE.Float32BufferAttribute(out.color, 3));
  m.setAttribute('aGlow', new THREE.Float32BufferAttribute(out.aGlow, 2));
  m.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  m.setIndex(idx);
  return m;
}

/** Adds color/aGlow attributes to a plain geometry (constant or per-vertex callback). */
export function paint(g, colorFn, glowFn) {
  const p = g.attributes.position, n = g.attributes.normal; const c = [], gl = [];
  const v = new THREE.Vector3(), nv = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); if (n) nv.fromBufferAttribute(n, i);
    const cc = typeof colorFn === 'function' ? colorFn(v, nv) : colorFn; c.push(cc[0], cc[1], cc[2]);
    const gg = glowFn ? (typeof glowFn === 'function' ? glowFn(v, nv) : glowFn) : [0, 0]; gl.push(gg[0], gg[1]);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(gl, 2));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(p.count * 2).fill(0), 2));
  return g;
}

/** GLSL (fragment, world materials): fade a fragment that sits between the camera and Lumen (dithered, to ~20 %). */
export const GLSL_HERO_FADE = /* glsl */`
float heroOcclude(vec3 wp, float zMin){
  if (wp.z < zMin) return 0.0;
  // project the fragment onto the play plane along the camera ray, compare with Lumen's box centre
  vec3 cp = cameraPosition; float k = cp.z / max(cp.z - wp.z, 1e-3);
  vec2 q = cp.xy + (wp.xy - cp.xy) * k;
  vec2 d = (q - (uHero.xy + vec2(0.0, 0.65))) * vec2(1.0, 0.75);
  return smoothstep(1.6, 0.9, length(d)) * smoothstep(zMin, zMin + 0.4, wp.z);
}
float ditherKeep(float fade){ // fade 0..1 → discard up to 80 % of the fragments in a stable screen pattern
  vec2 p = floor(gl_FragCoord.xy); float b = fract(dot(p, vec2(0.75, 0.5)) + fract(p.y * 0.5) * 0.5 + h21(p) * 0.25);
  return step(fade * 0.8, b);
}`;

/**
 * The world material: vertex colours + procedural detail + two-channel emissive glow (always / wake-only) that the
 * wake wave ramps up. Options: `speckle` = vertical bark-moss (only the lower trunk + lichen streaks on the moonlit
 * side), `depth` = three-value depth ladder (play plane near-black with a cool rim, mid hazed, far lighter/bluer),
 * `heroFade` = z above which the surface dithers out in front of Lumen.
 */
export function worldMaterial(o = {}) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: o.rough ?? 0.88, metalness: 0, side: o.side ?? THREE.FrontSide,
    map: o.bark ? barkTexture(o.bark) : null, transparent: !!o.transparent, alphaTest: o.alphaTest || 0,
  });
  if (mat.map) { mat.map.colorSpace = THREE.NoColorSpace; mat.bumpMap = mat.map; mat.bumpScale = 3; }
  const glowA = (o.glowA || [0.25, 0.95, 0.85]).map((v) => v.toFixed(3)).join(',');
  const glowB = (o.glowB || [1.0, 0.62, 0.32]).map((v) => v.toFixed(3)).join(',');
  const fadeZ = o.heroFade !== undefined ? o.heroFade.toFixed(2) : null;
  patch(mat, {
    key: 'world-' + (o.key || ''),
    vertexHead: 'attribute vec2 aGlow; varying vec2 vGlow;',
    vertex: `vGlow = aGlow;` + (o.vertex || ''),
    fragHead: 'varying vec2 vGlow; uniform vec3 uFogColor; uniform vec3 uMoonDir;' + (fadeZ ? GLSL_HERO_FADE : ''),
    color: (fadeZ ? `if (ditherKeep(heroOcclude(vWorld, ${fadeZ})) < 0.5) discard;
` : '') +
      (o.speckle ? `{ float n = fbm(vWorld.xy*vec2(1.2,6.0)*0.6 + vWorld.z*0.9); diffuseColor.rgb *= 0.78 + 0.4*n;
        diffuseColor.rgb *= mix(0.55, 1.2, smoothstep(-1.0, 26.0, vWorld.y)); }`
        : `{ float n = fbm(vWorld.xy*1.7 + vWorld.z*0.9); diffuseColor.rgb *= 0.72 + 0.55*n; }`) +
      (o.depth ? `
      { float zN = smoothstep(-4.4, -3.0, vWorld.z);                       // play plane (incl. trunks just behind it)
        float zF = 1.0 - smoothstep(-22.0, -11.0, vWorld.z);               // far layers
        vec3 far = uFogColor * vec3(1.1, 1.25, 1.6);
        vec3 a = diffuseColor.rgb;
        a = mix(mix(a * 0.75, uFogColor * 0.5, 0.4), mix(a, far, 0.7), zF); // mid: 40 % fog, dimmer; far: lighter + bluer
        diffuseColor.rgb = mix(a, a * 0.2, zN); }` : ''),
    emissive: `{ float wk = wakeAt(vWorld.x);
      float pulse = 0.82 + 0.18*sin(uTime*1.7 + vWorld.x*0.9 + vWorld.y*0.6);
      ${o.speckle ? `vec3 wN = transformNormalByInverseViewMatrix(normal, viewMatrix);
      float grain = vnoise(vWorld.xy*vec2(1.6, 0.22) + vWorld.z*3.1);                   // vertical grooves
      float moss = smoothstep(0.55, 0.75, vnoise(vWorld.xy*vec2(3.0,1.1) + vWorld.z*2.3)) * smoothstep(5.2, 2.0, vWorld.y);
      float lichen = smoothstep(0.78, 0.9, grain) * smoothstep(0.15, 0.6, dot(wN, normalize(vec3(uMoonDir.x, 0.0, -uMoonDir.z)))) * smoothstep(30., 4., vWorld.y) * 0.45;
      float speck = (moss + lichen) * ${o.speckle.toFixed(2)};` : `float speck = 0.75 + 0.5*smoothstep(0.62, 0.8, vnoise(vWorld.xy*3.1 + vWorld.z*2.0));`}
      vec3 eA = vec3(${glowA}) * vGlow.x * (0.45 + 0.4*wk) * pulse * speck;
      vec3 eB = vec3(${glowB}) * vGlow.y * wk * (0.22 + 0.1*pulse);
      totalEmissiveRadiance += eA + eB;
      ${o.depth ? `{ float zN = smoothstep(-4.4, -3.0, vWorld.z), zF = 1.0 - smoothstep(-22.0, -11.0, vWorld.z);
        float zM = (1.0 - zN) * (1.0 - zF);
        float rimT = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uFogColor * (rimT * 1.25 * zN + 0.05 * zM + 0.32 * zF); }` : ''} }`,
  });
  return mat;
}

/** Box with many segments, displaced by noise along its normals; `inward` faces may only move inward. */
export function rockBox(x0, x1, y0, y1, z0, z1, o = {}) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, Math.ceil((x1 - x0) * 2), Math.ceil((y1 - y0) * 2), Math.ceil((z1 - z0) * 1.5));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.attributes.position; const v = new THREE.Vector3();
  const amp = o.amp ?? 0.6;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm2(v.x * 0.35 + v.z * 0.2, v.y * 0.35 + v.z * 0.13, 4) * amp + noise2(v.x * 1.7, v.y * 1.7) * amp * 0.25;
    const onX0 = Math.abs(v.x - x0) < 1e-4, onX1 = Math.abs(v.x - x1) < 1e-4, onZ1 = Math.abs(v.z - z1) < 1e-4, onZ0 = Math.abs(v.z - z0) < 1e-4;
    if (onX0) v.x -= (o.inX0 ? Math.abs(n) : n);
    if (onX1) v.x += (o.inX1 ? -Math.abs(n) : n);
    if (onZ1) v.z += n * 1.4;
    if (onZ0) v.z -= n;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
