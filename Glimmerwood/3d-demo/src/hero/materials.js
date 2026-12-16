// @ts-check
// Lumen's materials: a self-lit "spirit" surface (warm core, fresnel rim, fog aware), the glowing ribbon,
// the moth wings and a soft halo texture. Outputs linear HDR-ish colour (> 1 at the rim and tips) for the bloom.

/** @param {any} THREE @param {{ base:number[], core:number[], rim:number[], rimAmt?:number }} o */
export function spiritMaterial(THREE, o) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uBase: { value: new THREE.Vector3(...o.base) },
      uCore: { value: new THREE.Vector3(...o.core) },
      uRim: { value: new THREE.Vector3(...o.rim) },
      uRimAmt: { value: o.rimAmt ?? 1 },
      uGlow: { value: 1 },
    }]),
    fog: true,
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV; varying float vUp;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = -mvPosition.xyz;
        vUp = normalize(mat3(modelMatrix) * normal).y;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uBase; uniform vec3 uCore; uniform vec3 uRim; uniform float uRimAmt; uniform float uGlow;
      varying vec3 vN; varying vec3 vV; varying float vUp;
      #include <fog_pars_fragment>
      void main() {
        vec3 n = normalize(vN); vec3 v = normalize(vV);
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(max(1.0 - ndv, 0.0), 2.4);
        float top = vUp * 0.5 + 0.5;
        vec3 col = uBase * (0.32 + 0.68 * top);
        col += uCore * pow(ndv, 2.5) * 0.45;
        col *= uGlow;
        // the rim carries the light: brightest at the edges, a darker value core inside
        col += uRim * fres * uRimAmt * 2.2 * (0.55 + 0.6 * uGlow);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** The ribbon tail: additive, fades along its length, soft edges, a travelling shimmer. @param {any} THREE */
export function ribbonMaterial(THREE) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uGlow: { value: 1 },
      uA: { value: new THREE.Vector3(1.0, 0.72, 0.38) }, uB: { value: new THREE.Vector3(0.22, 0.85, 1.0) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uGlow; uniform vec3 uA; uniform vec3 uB; varying vec2 vUv;
      void main() {
        float s = clamp(vUv.x, 0.0, 1.0);                                  // 0 at the neck, 1 at the tip
        float edge = 1.0 - pow(clamp(abs(vUv.y * 2.0 - 1.0), 0.0, 1.0), 2.0);
        float fade = pow(max(1.0 - s, 0.0), 1.3) * smoothstep(0.0, 0.06, s);
        float shimmer = 0.75 + 0.25 * sin(s * 22.0 - uTime * 7.0);
        vec3 col = mix(uA, uB, smoothstep(0.0, 0.7, s)) * (0.9 + 1.4 * pow(max(edge, 0.0), 6.0)) * shimmer;
        float a = edge * fade * uGlow;
        gl_FragColor = vec4(col * a * 2.2, a);
      }`,
  });
}

/** Moth wings: two lobes with veins, glowing edges and an eye spot; additive. @param {any} THREE */
export function wingMaterial(THREE) {
  return new THREE.ShaderMaterial({
    uniforms: { uOpen: { value: 0.3 }, uGlow: { value: 1 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uOpen; uniform float uGlow; uniform float uTime; varying vec2 vUv;
      void main() {
        vec2 p = vec2(vUv.x, vUv.y - 0.5);
        float d1 = length((p - vec2(0.5, 0.13)) / vec2(0.5, 0.34));
        float d2 = length((p - vec2(0.33, -0.2)) / vec2(0.34, 0.27));
        float d = min(d1, d2);
        float body = 1.0 - smoothstep(0.86, 1.0, d);
        if (body <= 0.001) discard;
        float edge = smoothstep(0.62, 0.97, d) * body;
        float ang = atan(p.y, p.x + 0.02);
        float veins = pow(clamp(abs(sin(ang * 7.0)), 0.0, 1.0), 24.0) * body * smoothstep(0.05, 0.4, length(p));
        float spot = 1.0 - smoothstep(0.03, 0.1, length(p - vec2(0.6, 0.16)));
        vec3 warm = vec3(1.0, 0.78, 0.45); vec3 cool = vec3(0.45, 0.9, 1.0);
        vec3 col = mix(warm, cool, smoothstep(0.2, 0.9, d)) * (0.18 + edge * 1.5 + veins * 0.7) + vec3(1.0, 0.9, 0.7) * spot * 1.4;
        col += cool * edge * uOpen * 1.1;                    // edge glow rises as the wings spread
        float a = body * (0.35 + 0.65 * uOpen) * uGlow;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
}

/** Soft radial glow texture (canvas), for the halo and dash ghosts. @param {any} THREE */
export function haloTexture(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,240,210,1)');
  grd.addColorStop(0.18, 'rgba(255,214,150,0.55)');
  grd.addColorStop(0.45, 'rgba(255,180,110,0.16)');
  grd.addColorStop(1, 'rgba(255,160,90,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
