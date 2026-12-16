// Glimmerwood 2.5D proof of concept: one demo room, Three.js, no pixel rendering.
// Bundled by build.sh into game.js (classic IIFE script), so index.html runs from file:// like the pixel game.
//
// Architecture (see README.md "Contracts"): every module is a factory taking the shared `ctx`:
//   ctx = { THREE, renderer, scene, camera, bus, quality, time, input, hero, level, fx, audio, ui }
//   level  = createLevel(ctx)   collision + world visuals + interactives   (src/level.js)
//   hero   = createHero(ctx)    controller + character + its light          (src/hero.js)
//   fx     = createFX(ctx)      particles, trails, bursts, ambient life      (src/fx.js)
//   view   = createView(ctx)    camera rig + post-processing                 (src/view.js)
//   audio  = createAudio(ctx)   procedural Web Audio music + sfx             (src/audio.js)
// Simulation runs on a fixed 1/120 s step; rendering once per animation frame with the leftover alpha.
import * as THREE from 'three';
import { createBus } from './bus.js';
import { createInput } from './input.js';
import { createLevel } from './level.js';
import { createHero } from './hero.js';
import { createFX } from './fx.js';
import { createView } from './view.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createAutopilot } from './autopilot.js';

const STEP = 1 / 120;

function start() {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
  const params = new URLSearchParams(location.search);
  const quality = params.get('q') || (matchMedia('(pointer: coarse)').matches ? 'mid' : 'high');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  // render scale: capped (MSAA + half-float + bloom + DoF at full retina res costs ~3× for little visible gain),
  // then adapted at runtime: drops in 0.125 steps while frames run slower than ~55 fps, climbs back with headroom.
  const maxPR = Number(params.get('pr')) || Math.min(devicePixelRatio || 1, quality === 'high' ? 1.5 : quality === 'mid' ? 1.25 : 1);
  let pr = maxPR;
  renderer.setPixelRatio(pr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;          // tone mapping happens in the post chain (view.js)
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 600);
  const bus = createBus();
  const ctx = /** @type {any} */ ({ THREE, renderer, scene, camera, bus, quality, params, time: 0, dt: STEP });
  ctx.input = createInput(canvas);
  ctx.ui = createUI(ctx);
  ctx.audio = createAudio(ctx);
  ctx.level = createLevel(ctx);
  ctx.hero = createHero(ctx);
  ctx.fx = createFX(ctx);
  ctx.view = createView(ctx);
  const pilot = params.get('demo') === '1' ? createAutopilot(ctx) : null;
  if (pilot) ctx.demo = pilot.demo;
  const speed = Math.max(0.1, Math.min(8, Number(params.get('speed')) || 1));   // test fast-forward

  const resize = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    ctx.view.resize(w, h);
  };
  addEventListener('resize', resize); resize();

  let last = performance.now(), acc = 0;
  const adaptive = !params.get('pr');
  let ftSum = 0, ftN = 0, calm = 0;
  const adapt = (ms) => {
    if (!adaptive || ms > 100) return;            // ignore hitches (tab switch, GC)
    ftSum += ms; if (++ftN < 45) return;
    const avg = ftSum / ftN; ftSum = 0; ftN = 0;
    let next = pr;
    if (avg > 18.2) { next = Math.max(0.75, pr - 0.125); calm = 0; }
    else if (avg < 11 && pr < maxPR && ++calm >= 4) { next = Math.min(maxPR, pr + 0.125); calm = 0; }
    if (next !== pr) { pr = next; renderer.setPixelRatio(pr); resize(); }
    ctx.renderScale = pr;
  };
  ctx.renderScale = pr;
  const frame = (now) => {
    adapt(now - last);
    const real = Math.min(0.1, (now - last) / 1000); last = now;
    acc += real * speed * (ctx.timeScale ?? 1);
    while (acc >= STEP) {
      if (pilot) pilot.step(STEP);
      ctx.input.poll();
      ctx.time += STEP;
      ctx.hero.update(STEP);
      ctx.level.update(STEP);
      ctx.fx.update(STEP);
      ctx.input.endStep();
      acc -= STEP;
    }
    ctx.alpha = acc / STEP;
    ctx.view.update(real * speed);
    ctx.ui.update(real * speed);
    ctx.view.render(real * speed);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // debug / test hooks
  /** @type {any} */ (globalThis).POC = ctx;
}

start();
