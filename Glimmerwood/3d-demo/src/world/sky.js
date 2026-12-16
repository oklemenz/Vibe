// Sky dome (dusk→night gradient, stars, a huge soft moon) and the far silhouette layers (mountains, forests in mist).
import * as THREE from 'three';
import { U, GLSL_COMMON } from './util.js';

export function buildSky(scene, q) {
  const group = new THREE.Group(); scene.add(group);
  // --- dome: follows the camera x/y each frame (see update), never fogged
  const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...U },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.9999; }`,
    fragmentShader: GLSL_COMMON + `
      uniform vec3 uMoonDir; varying vec3 vDir;
      float star(vec3 d, float scale){ vec3 p = d*scale; vec3 i = floor(p); vec3 f = fract(p)-.5;
        float h = fract(sin(dot(i, vec3(12.9898,78.233,37.719)))*43758.5453);
        float b = step(0.965, h); float r = length(f - (vec3(fract(h*13.),fract(h*71.),fract(h*37.))-.5)*.6);
        float tw = .6+.4*sin(uTime*(1.5+h*4.)+h*40.);
        return b * smoothstep(.09, 0., r) * tw * (h-.965)*28.; }
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 top = vec3(.012,.018,.06), mid = vec3(.05,.07,.19), hor = vec3(.20,.17,.33), glow = vec3(.36,.24,.42);
        vec3 c = mix(hor, mid, smoothstep(-.05,.28,y)); c = mix(c, top, smoothstep(.25,.85,y));
        c += glow * exp(-abs(y+.02)*9.) * .55;
        // wake: dawn warmth creeps into the horizon
        c += vec3(.35,.18,.08) * uWake * exp(-abs(y)*6.) * .6;
        float s = star(d, 160.) + star(d, 290.)*.7; c += vec3(.8,.85,1.) * s * smoothstep(.02,.35,y);
        // milky band
        float bq = dot(d, normalize(vec3(.3,1.,.5)))*3.2; float band = exp(-bq*bq); c += vec3(.10,.10,.2)*band*fbm(d.xy*6.+d.z*3.)*smoothstep(0.,.4,y);
        float m = dot(d, uMoonDir);
        float disk = smoothstep(.9988, .99905, m);
        vec2 mp = (d.xy - uMoonDir.xy)*90.; float crater = fbm(mp*1.3)*.35;
        c = mix(c, vec3(1.,.97,.9)*(1.25-crater), disk);
        c += vec3(.55,.62,.95) * (pow(max(m,0.),900.)*.9 + pow(max(m,0.),60.)*.18 + pow(max(m,0.),8.)*.05);
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false; group.add(dome);

  // --- silhouette layers: big planes whose ridge line and texture come from noise; misted toward the bottom.
  const layers = [
    { z: -150, y0: -30, h: 70, top: 26, amp: 14, freq: 0.012, color: [0.10, 0.11, 0.24], mist: [0.22, 0.20, 0.38], trees: 0, seed: 1.0 },
    { z: -110, y0: -30, h: 60, top: 16, amp: 10, freq: 0.02, color: [0.06, 0.08, 0.18], mist: [0.17, 0.18, 0.33], trees: 0.4, seed: 4.0 },
    { z: -75, y0: -25, h: 52, top: 10, amp: 6, freq: 0.03, color: [0.035, 0.06, 0.13], mist: [0.11, 0.16, 0.27], trees: 1.0, seed: 9.0 },
    { z: -48, y0: -20, h: 48, top: 9, amp: 4, freq: 0.05, color: [0.02, 0.04, 0.085], mist: [0.08, 0.14, 0.22], trees: 1.4, seed: 13.0 },
  ];
  const mats = [];
  for (const L of layers) {
    const w = 900;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { ...U, uCol: { value: new THREE.Vector3(...L.color) }, uMist: { value: new THREE.Vector3(...L.mist) } },
      vertexShader: `varying vec2 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: GLSL_COMMON + `
        uniform vec3 uCol, uMist; varying vec2 vW;
        void main(){
          float x = vW.x;
          float ridge = ${L.top.toFixed(2)} + ${L.amp.toFixed(2)}*(fbm(vec2(x*${L.freq.toFixed(3)}, ${L.seed.toFixed(1)}))*2.-0.6);
          // conifer spikes on the nearer layers
          float tr = ${L.trees.toFixed(2)};
          if (tr > 0.) { float cell = floor(x/1.6); float hh = h21(vec2(cell, ${L.seed.toFixed(1)}));
            float fx = fract(x/1.6)-.5; float th = (1.5+hh*4.5)*tr; ridge += max(0., th*(1.-abs(fx)*2.*(1.4+hh)) ) * step(.25, hh); }
          float a = smoothstep(ridge+.25, ridge-.25, vW.y);
          if (a < .01) discard;
          float depth = clamp((ridge - vW.y)/${(L.h * 0.6).toFixed(1)}, 0., 1.);
          vec3 c = mix(uCol*1.25, uCol, smoothstep(0.,.25,depth));
          float mist = smoothstep(.15, .9, depth) * (.7+.3*fbm(vec2(x*.03 - uTime*.02, vW.y*.08)));
          c = mix(c, uMist, mist*.85);
          c += uMist * .35 * exp(-(ridge - vW.y)*1.5);   // rim light along the ridge (moon)
          c *= 1. + uWake*.35;
          gl_FragColor = vec4(c, a);
        }`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, L.h), mat);
    m.position.set(70, L.y0 + L.h / 2, L.z); m.renderOrder = -9; m.frustumCulled = false;
    group.add(m); mats.push(mat);
  }

  // --- low mist sheets drifting between the layers
  const mistMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { ...U },
    vertexShader: `varying vec2 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_COMMON + `varying vec2 vW; varying vec2 vUv;
      void main(){ float n = fbm(vec2(vW.x*.04 - uTime*.03, vW.y*.12 + uTime*.01));
        float a = smoothstep(0.,.35,vUv.y)*smoothstep(1.,.45,vUv.y)*n*n*.35;
        gl_FragColor = vec4(vec3(.25,.33,.5)*a*(1.+uWake*.6), 1.); }`,
  });
  for (const [z, y] of [[-36, -3], [-62, -6], [-90, -2]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(600, 14), mistMat);
    m.position.set(70, y, z); m.renderOrder = -8; m.frustumCulled = false; group.add(m);
  }
  return {
    group,
    update(camera) { dome.position.copy(camera.position); },
  };
}
