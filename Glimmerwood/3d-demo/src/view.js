// @ts-check
// VIEW: the camera rig (src/view/rig.js) + the post chain (src/view/post.js).
// API: createView(ctx) → { update(dt), render(dt), resize(w, h), shake(amount), rig, post, skipIntro(), heroScreen }
// Sets ctx.timeScale (hitstop, 0.1..1); main.js scales the sim's real time by it.
import { createRig } from './view/rig.js';
import { createPost } from './view/post.js';

/** @param {any} ctx */
export function createView(ctx) {
  const rig = createRig(ctx);
  const post = createPost(ctx);
  const u = post.uniforms;
  let t = 0, bloomT = -1, flash = 0;
  const introOn = rig.intro.on;
  ctx.bus.on('bloom', () => { bloomT = 0; flash = 0.3; });
  ctx.bus.on('collect', () => { flash = Math.max(flash, 0.04); });

  return {
    rig, post,
    /** @param {number} dt */
    update(dt) {
      t += dt;
      rig.update(dt);
      // intro fade from black
      u.fade.value = introOn ? 1 - Math.min(1, Math.max(0, (rig.intro.t - 0.3) / 1.0)) : Math.max(0, 1 - t / 0.6);
      flash = Math.max(0, flash - dt * 1.1);
      u.flash.value = flash * flash;
      if (bloomT >= 0) {
        bloomT += dt;
        const e = Math.min(1, bloomT / 1.2) * Math.max(0, Math.min(1, (9 - bloomT) / 4));
        u.warm.value = e; u.exposure.value = 1 + 0.06 * e; u.dirt.value = 1 + 0.35 * e;
        if (bloomT > 9) bloomT = -1;
      }
    },
    /** @param {number} dt */
    render(dt) { post.render(dt, rig.out.focus); },
    /** Lumen's projected screen position in NDC (-1..1), updated every frame by the rig */
    get heroScreen() { return { x: rig.out.heroSX, y: rig.out.heroSY }; },
    /** @param {number} w @param {number} h */
    resize(w, h) { post.resize(w, h); },
    /** @param {number} amount 0..1 */
    shake(amount) { rig.shake(amount); },
    skipIntro() { rig.skipIntro(); },
  };
}
