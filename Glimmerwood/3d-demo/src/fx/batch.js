// @ts-check
// Instanced camera-facing quads for every FX layer: one draw call per layer, no per-frame allocation.
// Per instance: iPos xyz · iCol rgb+alpha · iSize (w, h, rot, sprite) · iVel (world velocity xyz, stretch | ring width)
// · iMisc (additive 0..1, mode: 0 billboard / 1 flat on the ground plane xz).
// Blending is premultiplied: rgb*a with dst*(1 - a*(1-add)), so one material does both glow (add=1) and soft alpha.
import * as THREE from 'three';

export const FRAG = /* glsl */`
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec4 vCol; varying float vSprite; varying float vAdd; varying float vParam;
void main() {
  vec4 t;
  if (vSprite < 3.5) {
    t = texture2D(uAtlas, vec2((clamp(vUv.x, 0.004, 0.996) + floor(vSprite + 0.5)) * 0.25, vUv.y));
  } else {
    float d = length(vUv * 2.0 - 1.0);
    float wd = vParam > 0.0 ? vParam : 0.07;
    float e1 = (d - (0.96 - wd * 1.6)) / wd, e2 = (d - 0.55) / 0.3;
    float k = exp(-e1 * e1) + 0.22 * exp(-e2 * e2);
    t = vec4(1.0, 1.0, 1.0, k * (1.0 - smoothstep(0.93, 1.0, d)));
  }
  float a = t.a * vCol.a;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vCol.rgb * t.rgb * a, a * (1.0 - vAdd));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** depth twin: writes the depth of each sprite's solid core, so the post chain's depth of field sees the particle
 * where it really is (otherwise a spark in front of the far sky is blurred as if it were the sky) */
export const DEPTH_FRAG = /* glsl */`
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec4 vCol; varying float vSprite; varying float vAdd; varying float vParam;
void main() {
  if (vSprite > 2.5) discard;                    // mist and rings never occlude
  float a = texture2D(uAtlas, vec2((clamp(vUv.x, 0.004, 0.996) + floor(vSprite + 0.5)) * 0.25, vUv.y)).a * vCol.a;
  if (a < 0.3) discard;
  gl_FragColor = vec4(0.0);
}`;

/**
 * Give a particle mesh its depth twin (a child sharing the geometry; drawn in the opaque pass, depth only).
 * @param {THREE.Mesh} mesh
 */
export function addDepthTwin(mesh) {
  const src = /** @type {THREE.ShaderMaterial} */ (mesh.material);
  const m = new THREE.ShaderMaterial({
    uniforms: src.uniforms, vertexShader: src.vertexShader, fragmentShader: DEPTH_FRAG,
    transparent: false, depthWrite: true, depthTest: true, colorWrite: false, fog: true, side: THREE.DoubleSide,
  });
  const twin = new THREE.Mesh(mesh.geometry, m);
  twin.frustumCulled = false; twin.matrixAutoUpdate = false; twin.castShadow = false; twin.receiveShadow = false;
  mesh.add(twin);
  return twin;
}

/** fog → a visibility factor (glow is veiled by fog, not tinted) */
export const FOG_VIS = /* glsl */`
float fogVis(float depth) {
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      return mix(1.0, exp(-fogDensity * fogDensity * depth * depth), 0.8);
    #else
      return mix(1.0, 1.0 - smoothstep(fogNear, fogFar, depth), 0.8);
    #endif
  #else
    return 1.0;
  #endif
}`;

const VERT = /* glsl */`
attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iSize; attribute vec4 iVel; attribute vec2 iMisc;
uniform float uGain;
#ifdef USE_FOG
uniform float fogNear; uniform float fogFar; uniform float fogDensity;
#endif
varying vec2 vUv; varying vec4 vCol; varying float vSprite; varying float vAdd; varying float vParam;
${FOG_VIS}
void main() {
  vec2 q = position.xy;
  vec4 mv;
  float c = cos(iSize.z), s = sin(iSize.z);
  vec2 r = vec2(q.x * iSize.x, q.y * iSize.y);
  r = vec2(r.x * c - r.y * s, r.x * s + r.y * c);
  if (iMisc.y > 0.5) {
    mv = modelViewMatrix * vec4(iPos + vec3(r.x, 0.0, r.y), 1.0);
  } else {
    mv = modelViewMatrix * vec4(iPos, 1.0);
    vec3 vv = (modelViewMatrix * vec4(iVel.xyz, 0.0)).xyz;
    float L = length(vv.xy);
    if (iSize.w < 3.5 && iVel.w > 0.0 && L > 1e-3) {
      vec2 d = vv.xy / L;
      float extra = L * iVel.w, len = iSize.y + extra;
      r = d * (q.y * len - extra * 0.5) + vec2(d.y, -d.x) * (q.x * iSize.x);   // keeps the winding
    }
    mv.xy += r;
  }
  gl_Position = projectionMatrix * mv;
  float depth = -mv.z;
  vUv = uv; vSprite = iSize.w; vAdd = iMisc.x; vParam = iVel.w;
  vCol = vec4(iCol.rgb * uGain, iCol.a * smoothstep(0.6, 3.0, depth) * fogVis(depth));
}`;

/** @param {THREE.Texture} atlas */
export function createBatchMaterial(atlas, vertexShader = VERT, extraUniforms = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uAtlas: { value: atlas }, uGain: { value: 1 }, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...extraUniforms },
    vertexShader, fragmentShader: FRAG,
    transparent: true, depthWrite: false, depthTest: true, fog: true, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

export function quadGeometry() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * A dynamic batch: write instances with put() each frame from 0, then commit().
 * @param {number} cap @param {THREE.ShaderMaterial} material @param {number} renderOrder
 */
export function createBatch(cap, material, renderOrder) {
  const g = quadGeometry();
  const mk = (name, size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size);
    a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a;
  };
  const P = mk('iPos', 3), Cc = mk('iCol', 4), S = mk('iSize', 4), V = mk('iVel', 4), M = mk('iMisc', 2);
  const p = /** @type {Float32Array} */ (P.array), c = /** @type {Float32Array} */ (Cc.array), s = /** @type {Float32Array} */ (S.array),
    v = /** @type {Float32Array} */ (V.array), m = /** @type {Float32Array} */ (M.array);
  const ATTRS = /** @type {[THREE.InstancedBufferAttribute, number][]} */ ([[P, 3], [Cc, 4], [S, 4], [V, 4], [M, 2]]);
  g.instanceCount = 0;
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false; mesh.renderOrder = renderOrder; mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  addDepthTwin(mesh);
  const b = {
    mesh, cap, n: 0,
    /** begin a frame */
    reset() { b.n = 0; },
    /** append one instance; returns false when full */
    put(x, y, z, r, gg, bb, a, w, h, rot, sprite, vx, vy, vz, stretch, add, mode) {
      if (b.n >= cap) return false;
      const i = b.n++;
      let o = i * 3; p[o] = x; p[o + 1] = y; p[o + 2] = z;
      o = i * 4; c[o] = r; c[o + 1] = gg; c[o + 2] = bb; c[o + 3] = a;
      s[o] = w; s[o + 1] = h; s[o + 2] = rot; s[o + 3] = sprite;
      v[o] = vx; v[o + 1] = vy; v[o + 2] = vz; v[o + 3] = stretch;
      o = i * 2; m[o] = add; m[o + 1] = mode;
      return true;
    },
    commit() {
      const n = b.n;
      g.instanceCount = n; mesh.visible = n > 0;
      if (!n) return;
      for (let k = 0; k < ATTRS.length; k++) {
        const at = ATTRS[k][0];
        at.clearUpdateRanges(); at.addUpdateRange(0, n * ATTRS[k][1]); at.needsUpdate = true;
      }
    },
  };
  return b;
}
