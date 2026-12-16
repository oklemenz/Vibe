// The Moonpool (reflective animated surface with hero ripples, a translucent front body, glowing fish) and the
// waterfall behind the root bridge.
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { U, GLSL_COMMON, GLSL_FOG, rng, smooth } from './util.js';
import { WATER } from './layout.js';

const MAXR = 10;

export function buildWater(scene, q, renderer) {
  const W = WATER[0]; const zb = -7.5, zf = 1.9;
  const ripples = []; for (let i = 0; i < MAXR; i++) ripples.push(new THREE.Vector4(0, 0, -99, 0));   // x, z, t0, strength
  const RU = { uRip: { value: ripples } };
  const surfFrag = GLSL_COMMON + GLSL_FOG + `
    uniform vec4 uRip[${MAXR}]; uniform sampler2D tDiffuse; uniform float uHasRefl; uniform vec3 uMoonDir;
    varying vec4 vUvR; varying vec3 vW;
    vec2 ripN(vec2 p){
      vec2 n = vec2(0.);
      for (int i = 0; i < ${MAXR}; i++) { vec4 r = uRip[i]; float age = uTime - r.z; if (age < 0. || age > 3.) continue;
        vec2 d = p - r.xy; float dist = length(d); float front = age * 2.4;
        float q = (dist - front)*3.2; float k = exp(-q*q) * exp(-age*1.3) * r.w;
        n += normalize(d + 1e-4) * sin((dist - front)*14.) * k; }
      n += vec2(fbm(p*1.3 + uTime*.25) - .5, fbm(p*1.3 - uTime*.21 + 5.) - .5) * .35;
      n += vec2(sin(p.x*3. + uTime*1.7), cos(p.y*4. + uTime*1.3)) * .03;
      return n;
    }
    void main(){
      vec2 p = vW.xz; vec2 n = ripN(p);
      vec3 V = normalize(cameraPosition - vW);
      float fres = pow(1. - max(V.y, 0.), 3.) * .7 + .25;
      vec3 refl;
      if (uHasRefl > .5) { vec4 uv = vUvR; uv.xy += n * .06 * uv.w; refl = texture2DProj(tDiffuse, uv).rgb; }
      else refl = mix(vec3(.05,.07,.18), vec3(.2,.18,.35), smoothstep(.0,.6,1.-V.y));
      float wk = wakeAt(vW.x);
      vec3 deep = mix(vec3(.004,.03,.045), vec3(.02,.08,.09), wk);
      vec3 c = mix(deep, refl * vec3(.85,.95,1.05), fres);
      // moon glint
      vec3 N = normalize(vec3(-n.x*.8, 1., -n.y*.8)); vec3 H = normalize(uMoonDir + V);
      c += vec3(.8,.85,1.) * pow(max(dot(N,H),0.), 220.) * 2.5;
      // ripple crest highlights + luminous edge where water meets the banks
      c += vec3(.3,.9,.85) * smoothstep(.15,.45, length(n)) * .25;
      float edge = smoothstep(1.2, 0., min(vW.x - ${W.x0.toFixed(2)}, ${W.x1.toFixed(2)} - vW.x));
      c += vec3(.2,.8,.75) * edge * (.3 + .6*wk);
      c += heroGlow(vW) * .35;
      c = applyFog(c, length(vW - cameraPosition));
      gl_FragColor = vec4(c, 1.);
    }`;
  const surfVert = `uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vW;
    void main(){ vUvR = textureMatrix * vec4(position, 1.); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const geo = new THREE.PlaneGeometry(W.x1 - W.x0 + 0.6, zf - zb, 1, 1);
  let surf;
  const useRefl = q !== 'low';
  if (useRefl) {
    const res = q === 'high' ? 640 : 384;
    surf = new Reflector(geo, {
      textureWidth: res, textureHeight: Math.round(res * 0.5625), clipBias: 0.003, multisample: 0,
      shader: { name: 'MoonpoolReflector', uniforms: { ...U, ...RU, tDiffuse: { value: null }, textureMatrix: { value: null }, color: { value: new THREE.Color() }, uHasRefl: { value: 1 } }, vertexShader: surfVert, fragmentShader: surfFrag },
    });
    // the clone in Reflector copies uniforms: re-link the shared ones so updates propagate
    Object.assign(surf.material.uniforms, U, RU);
  } else {
    surf = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...U, ...RU, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, uHasRefl: { value: 0 } }, vertexShader: surfVert, fragmentShader: surfFrag }));
  }
  // during the reflection pass, hide what barely shows in a thin mirror strip (saves most of its cost)
  const skip = [];
  if (useRefl) {
    const obr = surf.onBeforeRender.bind(surf);
    surf.onBeforeRender = (...args) => { for (const o of skip) o.visible = false; obr(...args); for (const o of skip) o.visible = true; };
  }
  surf.rotation.x = -Math.PI / 2; surf.position.set((W.x0 + W.x1) / 2, W.y1, (zf + zb) / 2);
  scene.add(surf);

  // translucent front body with caustics
  const body = new THREE.Mesh(new THREE.PlaneGeometry(W.x1 - W.x0 + 0.4, W.y1 - W.y0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U },
    vertexShader: `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_COMMON + `varying vec3 vW; varying vec2 vUv;
      void main(){ float d = clamp(1. - vUv.y, 0., 1.); float wk = wakeAt(vW.x);
        float caus = pow(abs(sin(fbm(vW.xy*1.4 + vec2(uTime*.3, -uTime*.2))*9.)), 10.) * pow(1.-d, 2.) * .22;
        vec3 c = mix(vec3(.01,.07,.085), vec3(.0,.008,.02), pow(d, .6)) + vec3(.3,.9,.8)*caus*(.4+wk);
        c += vec3(.4,1.,.9) * smoothstep(.985, 1., vUv.y) * .35;
        float ends = smoothstep(0., .07, vUv.x) * smoothstep(1., .93, vUv.x);
        gl_FragColor = vec4(c, mix(.55, .95, d) * ends); }`,
  }));
  body.position.set((W.x0 + W.x1) / 2, (W.y0 + W.y1) / 2, zf + 0.02); body.renderOrder = 3; scene.add(body);

  // glowing fish
  const R = rng(55); const fish = [];
  const fishGeo = new THREE.SphereGeometry(0.08, 10, 6); fishGeo.scale(2.4, 0.8, 0.7);
  const tailGeo = new THREE.ConeGeometry(0.07, 0.16, 4); tailGeo.rotateZ(Math.PI / 2); tailGeo.translate(-0.24, 0, 0);
  for (let i = 0; i < 9; i++) {
    const col = new THREE.Color().setHSL(0.45 + R() * 0.15, 0.9, 0.6);
    const mat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3.5), fog: false });
    const g = new THREE.Group(); g.add(new THREE.Mesh(fishGeo, mat)); const tail = new THREE.Mesh(tailGeo, mat); g.add(tail);
    scene.add(g);
    fish.push({ g, tail, ph: R() * 6.28, sp: 0.25 + R() * 0.3, y: W.y0 + 1 + R() * (W.y1 - W.y0 - 1.8), z: -3 + R() * 4, x: W.x0 + 1 + R() * (W.x1 - W.x0 - 2), vx: 0, vy: 0, flee: 0 });
  }

  // waterfall far behind the root bridge
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(6, 46, 1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U },
    vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_COMMON + `varying vec2 vUv; varying vec3 vW;
      void main(){
        float x = vUv.x, y = vUv.y;
        float edge = smoothstep(0., .18, x) * smoothstep(1., .82, x);
        float flow = fbm(vec2(x*14., y*5. + uTime*2.6)) * .7 + fbm(vec2(x*30., y*11. + uTime*4.1)) * .5;
        float streak = smoothstep(.45, .85, flow);
        float wk = wakeAt(vW.x);
        vec3 c = vec3(.35,.6,.85) * (streak*.8 + .12) * edge;
        c += vec3(.6,.9,1.) * smoothstep(.12, 0., y) * edge * .8;          // foam at the base
        c *= .55 + .25*sin(y*3.+uTime) * 0. + .6*wk;
        float fade = smoothstep(1., .85, y) * .9 + .1;
        gl_FragColor = vec4(c * fade, 1.);
      }`,
  }));
  fall.position.set(40, 14, -17); fall.renderOrder = -5; scene.add(fall);
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: GLSL_COMMON + `varying vec2 vUv; void main(){ vec2 p = vUv - .5; float r = length(p*vec2(1.,1.6));
      float n = fbm(vUv*4. + vec2(0., -uTime*.4)); gl_FragColor = vec4(vec3(.3,.5,.7) * smoothstep(.5,.0,r) * n * .9, 1.); }`,
  }));
  mist.position.set(40, -8.5, -16.5); scene.add(mist);

  let head = 0;
  const api = {
    surf, fish, reflectSkip: skip,
    ripple(x, z, s) { ripples[head].set(x, z, U.uTime.value, s); head = (head + 1) % MAXR; },
    update(dt, hero) {
      for (const f of fish) {
        const t = U.uTime.value * f.sp + f.ph;
        let tx = (W.x0 + W.x1) / 2 + Math.sin(t) * (W.x1 - W.x0) * 0.38, ty = f.y + Math.sin(t * 1.7) * 0.4;
        if (hero && hero.inWater !== false) {
          const dx = f.x - hero.x, dy = f.y - hero.y - 0.6; const d2 = dx * dx + dy * dy;
          if (d2 < 6) { tx = f.x + Math.sign(dx || 1) * 3; ty = f.y + Math.sign(dy || 1) * 0.8; }
        }
        ty = Math.min(W.y1 - 0.4, Math.max(W.y0 + 0.4, ty)); tx = Math.min(W.x1 - 0.5, Math.max(W.x0 + 0.5, tx));
        f.vx += (tx - f.x) * dt * 2.2; f.vy += (ty - f.y) * dt * 2.2; f.vx *= 1 - dt * 1.6; f.vy *= 1 - dt * 1.6;
        f.x += f.vx * dt; f.y += f.vy * dt;
        f.g.position.set(f.x, f.y, f.z); f.g.rotation.y = f.vx < 0 ? Math.PI : 0; f.g.rotation.z = Math.atan2(f.vy, Math.abs(f.vx) + 0.2) * 0.6;
        f.tail.rotation.y = Math.sin(U.uTime.value * (8 + Math.abs(f.vx) * 6) + f.ph) * 0.5;
      }
    },
  };
  return api;
}
