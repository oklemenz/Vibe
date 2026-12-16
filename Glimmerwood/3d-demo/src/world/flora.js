// Foliage: luminous grass + flowers (instanced, wind + hero push in the vertex shader), canopy leaf masses,
// hanging glowing vines, foreground fern / root silhouettes.
import * as THREE from 'three';
import { U, GLSL_COMMON, GLSL_FOG, rng, noise2, smooth, lerp } from './util.js';
import { GROUND, WATER, ONEWAYS } from './layout.js';
import { makeTube, merge, worldMaterial, GLSL_HERO_FADE } from './geo.js';

const groundTop = (x) => {
  for (const g of GROUND) { const p = g.pts; if (x < p[0][0] || x > p[p.length - 1][0]) continue;
    for (let i = 0; i < p.length - 1; i++) if (x <= p[i + 1][0]) { const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0] || 1); return p[i][1] + (p[i + 1][1] - p[i][1]) * t; } }
  return null;
};
const inWater = (x) => WATER.some((w) => x > w.x0 - 0.2 && x < w.x1 + 0.2);

// shared vertex code: bend a point at height-fraction h of a stalk rooted at `base` with height H
const BEND = /* glsl */`
vec3 bendStalk(vec3 base, float H, float h, float phase, float stiff){
  float w = windAt(base.x, base.y) * (0.45/stiff);
  float sway = (w + sin(uTime*2.1 + phase)*0.12 + sin(uTime*3.7 + phase*1.7)*0.05) * h*h;
  vec2 d = vec2(base.x - uHero.x, base.y + H*0.5 - (uHero.y + 0.65));
  float zf = exp(-base.z*base.z*0.9);
  float near = exp(-d.x*d.x*1.4) * smoothstep(1.6 + H, 0.0, abs(d.y)) * zf;
  float push = sign(d.x + 0.001) * near * (1.15/stiff) * pow(h, 1.4) + uHeroVel.x * 0.035 * near * h;
  float jig = near * sin(uTime*14. + phase) * length(uHeroVel) * 0.012 * h;
  float bx = clamp(sway + push + jig, -1.3, 1.3);
  return vec3(bx * H * 0.8, -abs(bx) * bx * H * 0.18 * h, 0.0);
}`;

function grass(scene, count, R) {
  const seg = 5, pos = [], idx = [];
  for (let i = 0; i <= seg; i++) { const h = i / seg; const w = (1 - h * 0.92) * 0.5; pos.push(-w, h, 0, w, h, 0); }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const iPos = new Float32Array(count * 3), iPar = new Float32Array(count * 4);
  let n = 0;
  for (let tries = 0; n < count && tries < count * 4; tries++) {
    const x = -6 + R() * 146; if (inWater(x)) continue; const t = groundTop(x); if (t === null) continue;
    if (x > 52 && x < 64) continue;
    const z = lerp(-3.0, 1.55, Math.pow(R(), 0.7));
    const meadow = 0.6 + 0.6 * smooth(-0.3, 0.6, noise2(x * 0.15, 1.3));
    iPos.set([x, t - 0.04, z], n * 3);
    const tall = x < 30 ? 0.95 : x > 114 ? 0.9 : 0.75;
    const hh = R(); iPar.set([(0.2 + hh * hh * 1.0) * meadow * tall * (z < -1.5 ? 1.3 : 1), 0.04 + R() * 0.05, R() * 6.28, R()], n * 4); n++;
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  g.setAttribute('iPar', new THREE.InstancedBufferAttribute(iPar, 4));
  g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U }, side: THREE.DoubleSide,
    vertexShader: GLSL_COMMON + BEND + `
      attribute vec3 iPos; attribute vec4 iPar; varying float vH; varying vec3 vW; varying float vR;
      void main(){
        float H = iPar.x, W = iPar.y, ph = iPar.z; vH = position.y; vR = iPar.w;
        vec3 off = bendStalk(iPos, H, position.y, ph, 1.0);
        float ang = ph; vec3 across = vec3(cos(ang), 0., sin(ang)*0.6);
        vec3 wp = iPos + across * position.x * W + vec3(0., position.y * H, 0.) + off;
        vW = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      }`,
    fragmentShader: GLSL_COMMON + GLSL_FOG + `
      varying float vH; varying vec3 vW; varying float vR;
      ${GLSL_HERO_FADE}
      void main(){
        if (ditherKeep(heroOcclude(vW, 0.6) * smoothstep(0.35, 0.8, vH)) < 0.5) discard;
        float wk = wakeAt(vW.x);
        vec3 base = vec3(.006,.02,.022), tip = mix(vec3(.035,.15,.13), vec3(.07,.2,.1), vR);
        vec3 c = mix(base, tip, smoothstep(0.,1.,vH));
        vec3 glowC = mix(vec3(.25,1.,.8), vec3(.55,1.,.45), vR);
        glowC = mix(glowC, mix(vec3(1.,.75,.35), vec3(.8,.6,1.), vR), wk*.55);
        float tipG = smoothstep(.7, 1., vH) * smoothstep(.55, 1., vR*0.6 + 0.5) * (0.35 + 0.6*wk) * (0.6 + 0.4*sin(uTime*2. + vW.x*1.3));
        c += glowC * tipG + heroGlow(vW) * (.12 + vH*.35);
        c = applyFog(c, length(vW - cameraPosition));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
  return m;
}

function flowers(scene, count, R) {
  // stems use the grass shader path; heads are camera-facing quads with a procedural petal shape that opens on wake
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const iPos = new Float32Array(count * 3), iPar = new Float32Array(count * 4); let n = 0;
  for (let tries = 0; n < count && tries < count * 6; tries++) {
    const x = -4 + R() * 142; if (inWater(x) || (x > 52 && x < 64)) continue; const t = groundTop(x); if (t === null) continue;
    if (noise2(x * 0.22, 9.1) < -0.15 && R() < 0.7) continue;   // clumps
    const z = lerp(-2.6, 1.4, R());
    iPos.set([x, t, z], n * 3); iPar.set([0.5 + R() * 0.9, 0.12 + R() * 0.1, R() * 6.28, R()], n * 4); n++;
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  g.setAttribute('iPar', new THREE.InstancedBufferAttribute(iPar, 4)); g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: GLSL_COMMON + BEND + `
      attribute vec3 iPos; attribute vec4 iPar; varying vec2 vUv; varying vec3 vW; varying float vR; varying float vOpen;
      void main(){
        float H = iPar.x, S = iPar.y; vUv = position.xy; vR = iPar.w;
        vec3 tip = iPos + vec3(0., H, 0.) + bendStalk(iPos, H, 1.0, iPar.z, 1.2);
        float wk = wakeAt(iPos.x); vOpen = wk;
        float sc = S * (0.55 + 0.6*wk);
        vec4 mv = viewMatrix * vec4(tip, 1.); mv.xy += position.xy * sc;
        vW = tip; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: GLSL_COMMON + GLSL_FOG + `
      varying vec2 vUv; varying vec3 vW; varying float vR; varying float vOpen;
      void main(){
        float r = length(vUv), a = atan(vUv.y, vUv.x) + vR*6.;
        float petals = 5.0;
        float open = mix(0.35, 1.0, vOpen);
        float shape = (0.55 + 0.45*cos(a*petals)) * open;
        float inside = smoothstep(shape, shape - 0.12, r);
        float core = smoothstep(.22, .0, r);
        vec3 pc = vR < .33 ? vec3(.35,.9,1.) : vR < .66 ? vec3(1.,.5,.85) : vec3(1.,.8,.35);
        vec3 dorm = vec3(.12,.5,.45);
        vec3 c = mix(dorm, pc, vOpen) * inside * (0.3 + 0.32*vOpen) + vec3(1.,.95,.8) * core * (0.3 + 0.15*vOpen);
        c += pc * smoothstep(1., 0., r) * .12 * (0.3 + vOpen);
        float fogF = 1.0 - exp(-uFogDensity*uFogDensity*dot(vW-cameraPosition,vW-cameraPosition));
        gl_FragColor = vec4(c * (1. - fogF*0.85), 1.);
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  return m;
}

/** Leaf-mass cards (canopy, Elder crown): procedural blobs of leaves, dark with glowing speckle; wake turns them gold. */
function leaves(scene, count, R) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const iPos = new Float32Array(count * 3), iPar = new Float32Array(count * 4); let n = 0;
  const clusters = [];
  for (let x = -8; x < 146; x += 3.5) clusters.push([x, x < 62 ? 17 + noise2(x * 0.1, 1) * 4 : 24 + noise2(x * 0.1, 2) * 3, -4, 6]);
  for (let i = 0; i < 18; i++) clusters.push([118 + R() * 30, 24 + R() * 16, -7 + R() * 3, 7, 1]);   // Elder crown
  for (let i = 0; n < count; i++) {
    const c = clusters[i % clusters.length];
    const x = c[0] + (R() - 0.5) * c[3] * 1.4, y = c[1] + (R() - 0.3) * c[3] * 0.7, z = c[2] + (R() - 0.5) * 7;
    iPos.set([x, y, z], n * 3); iPar.set([1.0 + R() * 1.8, R() * 6.28, R(), c[4] ? 1 : 0], n * 4); n++;
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  g.setAttribute('iPar', new THREE.InstancedBufferAttribute(iPar, 4)); g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U }, transparent: false,
    vertexShader: GLSL_COMMON + `
      attribute vec3 iPos; attribute vec4 iPar; varying vec2 vUv; varying vec3 vW; varying vec4 vP; varying vec2 vQ;
      void main(){
        vUv = position.xy; vP = iPar;
        { float c = cos(iPar.y), s = sin(iPar.y); vQ = mat2(c,-s,s,c) * position.xy; }
        float w = windAt(iPos.x, iPos.y);
        vec3 p = iPos + vec3(sin(uTime*0.9 + iPar.y)*0.12*(1.+w), sin(uTime*1.3 + iPar.y*2.)*0.06, 0.);
        float c = cos(iPar.y), s = sin(iPar.y); vec2 q = mat2(c,-s,s,c) * position.xy * iPar.x;
        vec4 mv = viewMatrix * vec4(p, 1.); mv.xy += q;
        vW = p; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: GLSL_COMMON + GLSL_FOG + `
      varying vec2 vUv; varying vec3 vW; varying vec4 vP; varying vec2 vQ;
      void main(){
        // a cluster of small rotated leaves (cellular), clipped to a ragged round mass
        float r = length(vUv);
        float mass = smoothstep(1.0, 0.7, r + (fbm(vUv*2.5 + vP.y*3.) - .5)*.6);
        vec2 q = vUv * (4.2 * (0.6 + 0.8 * fract(vP.y * 3.7))) + vP.y * 7.;   // leaf scale ±40 % per card
        vec2 cell = floor(q); float leaf = 0.; float shade = 0.;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 c = cell + vec2(float(i), float(j));
          float h = h21(c + vP.y), h2 = h21(c * 1.7 + 3.1);
          vec2 o = c + vec2(h, h2) - q;
          float an = h * 6.28; mat2 R = mat2(cos(an), -sin(an), sin(an), cos(an));
          vec2 l = R * o; l.x *= 1.9;
          float d = length(l) - 0.62;
          if (d < 0. && h2 > shade) { leaf = 1.; shade = h2; }
        }
        if (leaf * mass < .5) discard;
        float wk = wakeAt(vW.x);
        float up = vQ.y;                                                     // world-up inside the card
        vec3 c = mix(vec3(.004,.011,.018), vec3(.018,.05,.05), shade) * (0.7 + 0.6*(1. - r));
        c *= mix(0.35, 1.25, smoothstep(-0.9, 0.7, up));                     // dark undersides
        float speck = smoothstep(.93, .97, h21(cell + 11.3 + vP.y)) * step(.35, shade) * smoothstep(-0.15, -0.6, up);
        vec3 gc = mix(vec3(.25,1.,.8), vec3(1.,.72,.35), clamp(wk*(.4 + vP.w), 0., 1.));
        c += gc * speck * (0.6 + 0.9*wk);
        float edge = (1. - mass) + smoothstep(.6, .95, r) * 0.6;               // translucent edge toward the sky
        c += mix(uFogColor * 1.1 + vec3(.02,.02,.05), vec3(.3,.18,.07), wk) * edge * smoothstep(-0.1, 0.8, up) * (0.5 + 0.5*shade);
        c += vec3(.16,.09,.03) * wk * vP.w * shade;
        c = applyFog(c, length(vW - cameraPosition));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
  return m;
}

/** Hanging glowing vines (tubes with a sway + hero push shader). */
function vines(scene, R) {
  const geos = [];
  const anchors = [];
  for (let i = 0; i < 10; i++) anchors.push([67.4 + R() * 7, 20 + R() * 4, -0.6 + R() * 1.2, 6 + R() * 10]);   // shaft
  for (let i = 0; i < 22; i++) anchors.push([77 + R() * 38, 26 + R() * 3, -3 + R() * 4, 4 + R() * 9]);       // canopy
  for (let i = 0; i < 16; i++) anchors.push([-4 + R() * 66, 19 + R() * 4, -5 + R() * 5, 4 + R() * 9]);       // glade
  for (let i = 0; i < 10; i++) anchors.push([120 + R() * 20, 24 + R() * 6, -5 + R() * 4, 6 + R() * 12]);      // elder
  for (const [x, y, z, L] of anchors) {
    const pts = []; for (let j = 0; j <= 8; j++) pts.push(new THREE.Vector3(x + Math.sin(j * 0.7 + x) * 0.15, y - L * j / 8, z));
    const gap = 0.6 + R() * 0.4, ph = R();                 // a glowing bud every 0.6-1.0 units
    const bud = (t) => { const d = (t * L / gap + ph) % 1; return Math.exp(-Math.pow((d - 0.5) * 9, 2)); };
    const gg = makeTube(new THREE.CatmullRomCurve3(pts), { segs: Math.ceil(L * 10), radial: 6,
      radius: (t) => (0.03 * Math.pow(1 - t, 0.7) + 0.002) * (1 + 1.1 * bud(t) * (t < 0.97 ? 1 : 0)),
      color: () => [0.035, 0.05, 0.035],
      glow: (t) => [bud(t) * 1.8 * (0.5 + t * 0.7), 0.6 * bud(t)] });
    const sw = [], top = [];
    const pa = gg.attributes.position; for (let k = 0; k < pa.count; k++) { sw.push(Math.max(0, (y - pa.getY(k)) / L) * L); top.push(x); }
    gg.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
    geos.push(gg);
  }
  // merge keeping aSway
  const m = merge(geos); const sw = []; for (const gg of geos) sw.push(...gg.attributes.aSway.array);
  m.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  const mat = worldMaterial({ key: 'vines', glowA: [0.35, 1.0, 0.8], glowB: [1.0, 0.7, 0.4], heroFade: 0.7, vertex: `
    { float d = aSway; float w = windAt(transformed.x, transformed.y);
      vec2 hd = vec2(transformed.x - uHero.x, transformed.y - (uHero.y + 0.6));
      float near = exp(-dot(hd, hd)*0.8) * exp(-transformed.z*transformed.z);
      transformed.x += (sin(uTime*0.9 + transformed.x*1.7)*0.06 + w*0.05) * d * d * 0.18 + sign(hd.x) * near * 0.6 * min(d, 1.5);
      transformed.z += cos(uTime*0.7 + transformed.x)*0.03*d; }` });
  mat.onBeforeCompile = ((orig) => (sh) => { orig(sh); sh.vertexShader = sh.vertexShader.replace('attribute vec2 aGlow;', 'attribute vec2 aGlow; attribute float aSway;'); })(mat.onBeforeCompile);
  const mesh = new THREE.Mesh(m, mat); scene.add(mesh);
  return mesh;
}

/** Foreground silhouettes: big fern fronds and dark roots at z +3..+8 framing the shot. */
function foreground(scene, R, count) {
  const g = new THREE.InstancedBufferGeometry();
  const seg = 10, pos = [], idx = [];
  for (let i = 0; i <= seg; i++) { const u = i / seg; pos.push(u, -1, 0, u, 1, 0); }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const iPos = new Float32Array(count * 3), iPar = new Float32Array(count * 4); let n = 0;
  for (let i = 0; n < count; i++) {
    const x = -8 + R() * 154; const t = groundTop(x); const base = t === null ? -3 : Math.min(t, 1.5);
    const z = 3 + R() * 4.5;
    // a fern clump = several fronds from one root
    const k = 3 + Math.floor(R() * 4);
    for (let j = 0; j < k && n < count; j++) {
      iPos.set([x + (R() - 0.5) * 0.6, base - 1.3 - R() * 0.8, z + (R() - 0.5) * 0.6], n * 3);
      iPar.set([2.2 + R() * 2.8, lerp(0.5, 2.6, (j + R() * 0.6) / k) * (R() < 0.5 ? 1 : 1), R() * 6.28, R()], n * 4); n++;
    }
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  g.setAttribute('iPar', new THREE.InstancedBufferAttribute(iPar, 4)); g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U }, side: THREE.DoubleSide,
    vertexShader: GLSL_COMMON + `
      attribute vec3 iPos; attribute vec4 iPar; varying vec2 vUv; varying vec3 vW; varying float vR;
      void main(){
        float L = iPar.x, ang = iPar.y; vUv = vec2(position.x, position.y); vR = iPar.w;
        float u = position.x;
        float w = windAt(iPos.x, iPos.y) * 0.12;
        float a = ang + (sin(uTime*1.1 + iPar.z)*0.05 + w) * u - u*u*0.9*sign(cos(ang)+0.001)*0.35;
        // frond spine: arc from root at angle ang, drooping
        vec2 dir = vec2(cos(ang), sin(ang));
        vec2 spine = dir * u * L + vec2(0., -u*u*L*0.35) + vec2(sin(uTime*1.3+iPar.z)*0.06*u*L, 0.);
        vec2 nrm = vec2(-dir.y, dir.x);
        float width = 0.42 * L * 0.25 * sin(3.14159*min(u*1.1,1.));
        vec3 wp = iPos + vec3(spine + nrm * position.y * width, 0.);
        vW = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      }`,
    fragmentShader: GLSL_COMMON + GLSL_HERO_FADE + `
      varying vec2 vUv; varying vec3 vW; varying float vR;
      void main(){
        if (ditherKeep(heroOcclude(vW, 0.3)) < 0.5) discard;
        float u = vUv.x, v = abs(vUv.y);
        float leaflet = fract(u * 14. - v * 0.9);
        float lobe = 1. - pow(abs(leaflet - .5) * 2., 2.);          // rounded leaflet profile
        float spine = smoothstep(.06, .03, v);
        float inside = step(v, 0.95 * lobe * (1. - u*0.35)) * step(0.06, abs(leaflet-.5)*2. + spine*2.);
        if (inside < .5 && spine < .5) discard;
        float wk = wakeAt(vW.x);
        vec3 c = vec3(.004,.008,.012);
        float rim = smoothstep(.55,.95, v) * (0.08 + 0.35*wk);
        c += mix(vec3(.1,.5,.45), vec3(.7,.45,.2), wk) * rim * 0.6;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m);
  return m;
}

export function buildFlora(scene, q) {
  const R = rng(99);
  const k = q === 'high' ? 1 : q === 'mid' ? 0.5 : 0.25;
  return {
    grass: grass(scene, Math.floor(14000 * k), R),
    flowers: flowers(scene, Math.floor(1400 * k), R),
    leaves: leaves(scene, Math.floor(2600 * Math.max(k, 0.5)), R),
    vines: vines(scene, R),
    fern: foreground(scene, R, Math.floor(260 * Math.max(k, 0.5))),
  };
}
