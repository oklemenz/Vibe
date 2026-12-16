// @ts-check
// Post chain: RenderPass (HDR, half float, MSAA at q=high, with a depth texture)
// → UnrealBloomPass (only emissive / light-hot pixels pass the threshold)
// → GRADE: bokeh-lite depth of field, chromatic aberration, lens dirt fed by the softest bloom mip,
//   exposure, ACES filmic, split-tone grade (teal shadows / warm highlights), vignette, grain, fades.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, tSoft: { value: null }, tDirt: { value: null },
    res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 },
    near: { value: 0.1 }, far: { value: 600 }, focus: { value: 24 },
    dof: { value: 1 }, ca: { value: 1 }, grain: { value: 1 }, dirt: { value: 1 },
    exposure: { value: 1 }, vignette: { value: 1 }, sat: { value: 1.08 },
    fade: { value: 0 }, flash: { value: 0 }, warm: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth, tSoft, tDirt;
    uniform vec2 res; uniform float time, near, far, focus, dof, ca, grain, dirt, exposure, vignette, sat, fade, flash, warm;
    varying vec2 vUv;

    float viewDist(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(d, near, far);
    }
    // circle of confusion 0..1: foreground (z > ~3 toward the camera) blurs strongly, far layers gently
    float coc(float z) {
      float fore = smoothstep(2.5, 7.0, focus - z);
      float back = smoothstep(7.0, 60.0, z - focus) * 0.75;
      return max(fore, back);
    }
    vec3 aces(vec3 x) {   // ACES fitted (Hill / three.js), input in linear HDR
      const mat3 m1 = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 m2 = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      x = m1 * x;
      vec3 a = x * (x + 0.0245786) - 0.000090537;
      vec3 b = x * (0.983729 * x + 0.4329510) + 0.238081;
      return clamp(m2 * (a / b), 0.0, 1.0);
    }
    vec3 toSRGB(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

    void main() {
      vec2 uv = vUv;
      vec2 cc = uv - 0.5;
      float aspect = res.x / res.y;
      float r2 = dot(cc * vec2(aspect, 1.0), cc * vec2(aspect, 1.0));

      vec3 col;
      #ifdef USE_DOF
        float zc = viewDist(uv);
        float c0 = coc(zc) * dof;
        if (c0 > 0.02) {
          // bokeh-lite: 16 golden-angle taps, sharp samples in front of a blurred one do not bleed back
          float rad = c0 * res.y * 0.0062;
          vec3 acc = vec3(0.0); float wsum = 0.0;
          for (int i = 0; i < 16; i++) {
            float fi = float(i) + 0.5;
            float rr = sqrt(fi / 16.0) * rad;
            float a = fi * 2.39996;
            vec2 o = vec2(cos(a), sin(a)) * rr / res;
            vec3 s = texture2D(tDiffuse, uv + o).rgb;
            float cs = coc(viewDist(uv + o));
            float w = mix(0.25, 1.0, cs) + 0.001;
            acc += s * w; wsum += w;
          }
          col = acc / wsum;
        } else {
          col = texture2D(tDiffuse, uv).rgb;
        }
      #else
        col = texture2D(tDiffuse, uv).rgb;
      #endif

      #ifdef USE_CA
        // lens CA only toward the edges, softer during the bloom, and clamped by luminance so small
        // bright sources (flowers, orbs) do not split into rainbow fringes
        float caK = ca * mix(1.0, 0.4, clamp(warm, 0.0, 1.0));
        vec2 off = cc * r2 * 0.0035 * caK;
        float rC = texture2D(tDiffuse, uv + off).r;
        float bC = texture2D(tDiffuse, uv - off).b;
        float k = smoothstep(0.25, 0.7, r2);
        float lim = 0.06;
        col.r += clamp((rC - col.r) * k, -lim, lim);
        col.b += clamp((bC - col.b) * k, -lim, lim);
      #endif

      // lens dirt: the softest bloom mip lights a procedural smudge texture, plus a faint radial halo
      vec3 soft = texture2D(tSoft, uv).rgb;
      vec3 dirtT = texture2D(tDirt, uv).rgb;
      col += soft * (dirtT * 1.6 + 0.12 * smoothstep(0.0, 0.6, r2)) * dirt;

      col *= exposure;
      // warm pre-tonemap lift for the bloom moment
      col *= mix(vec3(1.0), vec3(1.08, 1.0, 0.9), warm);
      col = aces(col);

      // split tone in display-referred space: teal into the shadows, warm into the highlights
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(-0.004, 0.022, 0.032);
      vec3 hiTint = vec3(1.04, 1.0, 0.93);
      // lift peaks in the low shadows, true black stays (nearly) black
      col += shadowTint * (smoothstep(0.0, 0.06, l) * (1.0 - smoothstep(0.06, 0.45, l)) + 0.12);
      col = mix(col, col * hiTint, smoothstep(0.45, 1.0, l));
      col = mix(vec3(l), col, sat);

      // vignette (oval, soft)
      float v = smoothstep(0.95, 0.18, r2 * 1.15);
      col *= mix(1.0, v, 0.55 * vignette);

      col = toSRGB(clamp(col, 0.0, 1.0));

      #ifdef USE_GRAIN
        float g = hash(uv * res + fract(time * 7.13) * 91.7) - 0.5;
        col += g * 0.045 * grain * (1.0 - abs(l - 0.45) * 1.2);
      #endif

      col = mix(col, vec3(1.0, 0.97, 0.9), flash);
      col *= 1.0 - fade;
      // dither against banding in the dark gradients
      col += (hash(uv * res + 17.0) - 0.5) / 255.0;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** a seeded procedural lens-dirt texture (soft smudges, a few hair streaks) */
function makeDirt() {
  const W = 512, H = 288;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  let s = 0x51ed; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = rnd() * H, r = 6 + rnd() * rnd() * 60, a = 0.03 + rnd() * 0.12;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const t = rnd();
    gr.addColorStop(0, `rgba(${200 + t * 55 | 0},${210 + t * 30 | 0},${255 - t * 60 | 0},${a})`);
    gr.addColorStop(0.6, `rgba(160,180,220,${a * 0.5})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = `rgba(220,230,255,${0.04 + rnd() * 0.05})`; g.lineWidth = 0.6 + rnd();
    const x = rnd() * W, y = rnd() * H, a = rnd() * 6.28, l = 10 + rnd() * 40;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.4, x + Math.cos(a + 0.6) * l * 1.5, y + Math.sin(a + 0.6) * l);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/**
 * @param {any} ctx
 */
export function createPost(ctx) {
  const { renderer, scene, camera, quality } = ctx;
  const hi = quality === 'high', lo = quality === 'low';
  const rt = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    samples: hi ? 4 : 0,
    depthTexture: new THREE.DepthTexture(2, 2, THREE.UnsignedIntType),
  });
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.6, 0.92);
  const bloomScale = hi ? 1 : 0.5;
  const bloomSet = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomSet(Math.max(2, Math.round(w * bloomScale)), Math.max(2, Math.round(h * bloomScale)));
  // a faintly warm/cool tint ladder across the mips: tight glow neutral, wide glow cooler
  bloom.bloomTintColors[3].set(0.92, 0.98, 1.08);
  bloom.bloomTintColors[4].set(0.85, 0.95, 1.15);
  composer.addPass(bloom);

  const grade = new ShaderPass(GRADE);
  grade.material.defines = lo ? {} : { USE_DOF: '', USE_CA: '', USE_GRAIN: '' };
  if (quality === 'mid') grade.material.defines = { USE_CA: '', USE_GRAIN: '' };
  grade.material.needsUpdate = true;
  const u = grade.uniforms;
  u.tDirt.value = makeDirt();
  u.tSoft.value = bloom.renderTargetsVertical[3].texture;
  composer.addPass(grade);

  const api = {
    composer, bloom, grade, uniforms: u,
    /** @param {number} w @param {number} h */
    resize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      const pr = renderer.getPixelRatio();
      u.res.value.set(Math.round(w * pr), Math.round(h * pr));
    },
    /** @param {number} dt @param {number} focus */
    render(dt, focus) {
      u.time.value += dt;
      u.near.value = camera.near; u.far.value = camera.far; u.focus.value = focus;
      u.tDepth.value = composer.readBuffer.depthTexture;
      composer.render(dt);
    },
  };
  return api;
}
