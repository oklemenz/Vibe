// Shared helpers for the world builders: seeded noise, shared shader uniforms, GLSL chunks and a material patcher.
import * as THREE from 'three';

/** Seeded PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash1 = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const hash2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const sm = (t) => t * t * (3 - 2 * t);
/** 1D value noise in [-1,1]. */
export function noise1(x) { const i = Math.floor(x), f = x - i; return (hash1(i) + (hash1(i + 1) - hash1(i)) * sm(f)) * 2 - 1; }
/** 2D value noise in [-1,1]. */
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * 2 - 1;
}
export function fbm2(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * noise2(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Uniforms shared by every custom world shader (one object, so a single update drives them all). */
export const U = {
  uTime: { value: 0 },
  uWind: { value: 0 },                       // global gust strength
  uHero: { value: new THREE.Vector3(0, -99, 0) },
  uHeroVel: { value: new THREE.Vector2() },
  uWake: { value: 0 },                       // 0..1 overall wake
  uWakeX: { value: 999 },                    // wave front x (everything with x > front is awake)
  uMoonDir: { value: new THREE.Vector3(-0.45, 0.55, -0.7).normalize() },
  uFogColor: { value: new THREE.Color(0x1a2440) },
  uFogDensity: { value: 0.012 },
  uTreeWake: { value: 0 },                   // seconds since the Elder Tree woke (veins light root → crown)
};

/** GLSL: noise + wind + wake helpers (needs the U uniforms declared). */
export const GLSL_COMMON = /* glsl */`
uniform float uTime; uniform float uWind; uniform vec3 uHero; uniform vec2 uHeroVel; uniform float uWake; uniform float uWakeX;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
float windAt(float x, float y){ return (sin(x*0.21 - uTime*1.3)*0.5 + sin(x*0.57 + y*0.3 - uTime*2.1)*0.25 + 0.35) * (0.55 + uWind); }
float wakeAt(float x){ return clamp((x - uWakeX) * 0.12 + 0.0, 0.0, 1.0) * step(0.001, uWake) ; }
`;

/**
 * Patch a built-in material: adds the shared uniforms + GLSL helpers, an optional vertex body (runs after
 * `begin_vertex`, may change `transformed`; `vWorld` is available after project) and an emissive addition.
 * @param {THREE.Material} mat
 * @param {{ vertexHead?: string, vertex?: string, fragHead?: string, color?: string, emissive?: string, key?: string }} o
 */
export function patch(mat, o) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_COMMON + '\nvarying vec3 vWorld;\n' + (o.vertexHead || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vertex || ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          #endif
          vWorld = (modelMatrix * wp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_COMMON + '\nvarying vec3 vWorld;\n' + (o.fragHead || ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (o.color || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (o.emissive || ''));
  };
  mat.customProgramCacheKey = () => o.key || String(Math.random());
  return mat;
}

/** A soft radial glow texture (canvas generated) for sprites/halos. */
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Bark / rock detail texture: canvas noise streaks (tileable-ish), used as map + bump. */
const texCache = {};
export function barkTexture(kind = 'bark') {
  if (texCache[kind]) return texCache[kind];
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const img = g.createImageData(S, S); const r = rng(kind === 'bark' ? 7 : 11);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v;
    if (kind === 'bark') {
      const u = x / S * 10, w = y / S * 3;
      v = 0.5 + 0.35 * fbm2(u + fbm2(u * 0.5, w * 2) * 1.5, w * 6, 4) + 0.15 * Math.sin(u * 6.283 + fbm2(u, w * 3) * 4);
    } else {
      v = 0.5 + 0.45 * fbm2(x / S * 8, y / S * 8, 5);
    }
    v = clamp(v + (r() - 0.5) * 0.06, 0, 1) * 255;
    const i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return (texCache[kind] = t);
}

/** GLSL for the custom (non-standard) shaders: exp2 fog + hero glow helper. */
export const GLSL_FOG = /* glsl */`
uniform vec3 uFogColor; uniform float uFogDensity;
vec3 applyFog(vec3 c, float dist){ float f = 1.0 - exp(-uFogDensity*uFogDensity*dist*dist); return mix(c, uFogColor, clamp(f,0.,1.)); }
vec3 heroGlow(vec3 wp){ vec3 d = wp - (uHero + vec3(0.,0.7,0.)); return vec3(1.0,0.86,0.55) * exp(-dot(d,d)*0.18) * 0.9; }
`;
