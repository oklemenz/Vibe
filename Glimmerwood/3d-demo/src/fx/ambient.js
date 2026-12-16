// @ts-check
// GPU-only ambient life: spores/pollen through every depth layer, motes inside the light shafts, mist wisps.
// Positions are a pure function of (seed, time, integrated wind) in the vertex shader: zero CPU per frame.
// The bloom wave (uWaveC, uWaveR) relights everything it has passed; uWake 0..1 is the woken grove.
import * as THREE from 'three';
import { createBatchMaterial, quadGeometry, FOG_VIS, addDepthTwin } from './batch.js';

const VERT = /* glsl */`
attribute vec4 aSeed; attribute vec4 aBase; attribute vec4 aExt;
uniform float uTime, uWindOff, uWake, uWaveR, uFront, uGain;
uniform vec4 uBounds; uniform vec2 uWaveC; uniform vec3 uHero;
#ifdef USE_FOG
uniform float fogNear; uniform float fogFar; uniform float fogDensity;
#endif
varying vec2 vUv; varying vec4 vCol; varying float vSprite; varying float vAdd; varying float vParam;
${FOG_VIS}
void main() {
  float kind = aBase.w, t = uTime;
  vec3 p; vec2 sz; vec3 col; float alpha; float sprite = 0.0; float add = 1.0; float rot = 0.0;
  vec3 wakeCol = mix(vec3(1.0, 0.74, 0.36), vec3(1.0, 0.52, 0.78), step(0.6, aSeed.w));
  if (kind < 0.5) {                                        // spores / pollen
    float W = uBounds.y - uBounds.x, H = uBounds.w - uBounds.z;
    float far = smoothstep(-5.0, -38.0, aBase.z), nearF = smoothstep(2.5, 7.0, aBase.z);
    float xr = mod(aBase.x - uBounds.x + t * (0.06 + aSeed.x * 0.22) + uWindOff * (0.45 + aSeed.y * 0.7) * (1.0 - 0.6 * far), W);
    float yr = mod(aBase.y - uBounds.z + t * (0.04 + aSeed.z * 0.1), H);
    p = vec3(uBounds.x + xr, uBounds.z + yr, aBase.z);
    p.x += sin(t * (0.3 + aSeed.w * 0.4) + aSeed.x * 30.0) * 0.6;
    p.y += sin(t * (0.5 + aSeed.y * 0.5) + aSeed.z * 30.0) * 0.35;
    p.z += sin(t * 0.2 + aSeed.w * 20.0) * 0.4;
    alpha = smoothstep(0.0, 4.0, xr) * smoothstep(0.0, 4.0, W - xr) * smoothstep(0.0, 3.0, yr) * smoothstep(0.0, 3.0, H - yr);
    vec2 dh = p.xy - uHero.xy; float dl = length(dh);
    if (abs(p.z - uHero.z) < 2.0 && dl < 1.8) p.xy += dh / max(dl, 0.01) * (1.8 - dl) * 0.55;
    float s = mix(0.045, 0.09, aSeed.y) * (1.0 + far * 7.0 + nearF * 9.0);
    sz = vec2(s);
    float tw = 0.55 + 0.45 * sin(t * (0.8 + aSeed.z * 2.0) + aSeed.w * 40.0);
    alpha *= tw * mix(1.0, 0.22, far) * mix(1.0, 0.1, nearF) * aExt.x;
    col = aSeed.x > 0.78 ? vec3(1.0, 0.82, 0.5) : mix(vec3(0.42, 0.95, 0.82), vec3(0.55, 0.8, 1.0), aSeed.z);
  } else if (kind < 1.5) {                                 // motes in a light shaft
    float u = fract(aSeed.x + t * (0.004 + aSeed.y * 0.007));
    float y = aExt.y - u * aBase.y;
    float off = (aSeed.z * 2.0 - 1.0) * aExt.w;
    p = vec3(aExt.x + aExt.z * (aExt.y - y) + off + sin(t * 0.37 + aSeed.w * 20.0) * 0.3,
             y + sin(t * 0.6 + aSeed.x * 17.0) * 0.25, aBase.z + (aSeed.w - 0.5) * 2.0);
    float prof = 1.0 - abs(off) / aExt.w;
    alpha = prof * prof * smoothstep(0.0, 0.15, u) * (1.0 - smoothstep(0.7, 1.0, u));
    alpha *= 0.3 + 0.7 * pow(max(0.0, 0.5 + 0.5 * sin(t * (1.2 + aSeed.y * 2.6) + aSeed.z * 50.0)), 3.0);
    sz = vec2(0.035 + aSeed.y * 0.05);
    sprite = aSeed.x > 0.86 ? 1.0 : 0.0;
    if (sprite > 0.5) sz *= 2.6;
    col = vec3(1.0, 0.93, 0.74) * 1.4;
  } else {                                                 // mist wisp
    float span = aExt.x;
    float xr = mod(aSeed.x * span + t * (0.1 + aSeed.y * 0.14) + uWindOff * 0.3, span);
    p = vec3(aBase.x - span * 0.5 + xr, aBase.y + sin(t * 0.15 + aSeed.z * 9.0) * 0.25, aBase.z);
    alpha = sin(3.14159 * xr / span) * aExt.w * (0.7 + 0.3 * sin(t * 0.21 + aSeed.w * 9.0));
    alpha *= mix(0.4, 1.0, smoothstep(0.6, 4.0, length(p.xy - uHero.xy)));
    sz = vec2(aExt.y, aExt.z);
    sprite = 3.0; add = 0.5;
    rot = (aSeed.w - 0.5) * 0.25;
    col = mix(vec3(0.42, 0.62, 0.8), vec3(0.6, 0.75, 0.9), aSeed.z);
  }
  // the bloom: everything behind the wave front relights, the front itself flares
  float dw = length(p.xy - uWaveC);
  float inside = (1.0 - smoothstep(uWaveR - 8.0, uWaveR, dw)) * step(0.01, uWaveR);
  float fe = (dw - uWaveR) / 3.0;
  float front = exp(-fe * fe) * uFront;
  float k = kind < 1.5 ? 1.0 : 0.45;
  col = mix(col, wakeCol, inside * uWake * 0.55 * k);
  alpha *= 1.0 + inside * uWake * 0.9 * k + front * 1.3 * k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float c = cos(rot), s2 = sin(rot);
  vec2 r = position.xy * sz;
  mv.xy += vec2(r.x * c - r.y * s2, r.x * s2 + r.y * c);
  gl_Position = projectionMatrix * mv;
  float depth = -mv.z;
  vUv = uv; vSprite = sprite; vAdd = add; vParam = 0.0;
  vCol = vec4(col * uGain, clamp(alpha, 0.0, 1.5) * smoothstep(0.6, 3.0, depth) * fogVis(depth));
}`;

/**
 * @param {any} ctx @param {THREE.Texture} atlas @param {ReturnType<typeof import('./world.js').worldInfo>} W
 * @param {{spores:number, motes:number, mist:number}} budget @param {() => number} rnd
 */
export function createAmbient(ctx, atlas, W, budget, rnd) {
  const B = W.bounds;
  const shafts = W.shafts();
  const mist = W.mist(rnd, budget.mist);
  const n = budget.spores + (shafts.length ? budget.motes : 0) + mist.length;
  const seedA = new Float32Array(n * 4), base = new Float32Array(n * 4), ext = new Float32Array(n * 4);
  let i = 0;
  const put = (s, bx, by, bz, kind, e0, e1, e2, e3) => {
    seedA.set(s, i * 4); base[i * 4] = bx; base[i * 4 + 1] = by; base[i * 4 + 2] = bz; base[i * 4 + 3] = kind;
    ext[i * 4] = e0; ext[i * 4 + 1] = e1; ext[i * 4 + 2] = e2; ext[i * 4 + 3] = e3; i++;
  };
  // spores: clustered — denser low and near the play plane, sparse bokeh far back and in front
  for (let k = 0; k < budget.spores; k++) {
    const layer = rnd();
    const z = layer < 0.55 ? -0.5 - rnd() * 6 : layer < 0.85 ? -8 - rnd() * 30 : 2.5 + rnd() * 4.5;
    const yb = B.y0 + Math.pow(rnd(), 1.6) * (B.y1 - B.y0);
    put([rnd(), rnd(), rnd(), rnd()], B.x0 + rnd() * (B.x1 - B.x0), yb, z, 0, 0.55 + rnd() * 0.45, 0, 0, 0);
  }
  if (shafts.length) for (let k = 0; k < budget.motes; k++) {
    const s = shafts[k % shafts.length];
    put([rnd(), rnd(), rnd(), rnd()], 0, s.len, s.z, 1, s.x, s.y, s.slant, s.w);
  }
  for (const m of mist) put([rnd(), rnd(), rnd(), rnd()], m.x, m.y, m.z, 2, m.span, m.w, m.h, m.a);

  const g = quadGeometry();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedA, 4));
  g.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 4));
  g.setAttribute('aExt', new THREE.InstancedBufferAttribute(ext, 4));
  g.instanceCount = i;
  const U = {
    uTime: { value: 0 }, uWindOff: { value: 0 }, uWake: { value: 0 }, uWaveR: { value: 0 }, uFront: { value: 0 },
    uBounds: { value: new THREE.Vector4(B.x0, B.x1, B.y0, B.y1) }, uWaveC: { value: new THREE.Vector2() }, uHero: { value: new THREE.Vector3() },
  };
  const mat = createBatchMaterial(atlas, VERT, U);
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.matrixAutoUpdate = false;
  addDepthTwin(mesh);
  return { mesh, uniforms: mat.uniforms, count: i, shafts };
}
