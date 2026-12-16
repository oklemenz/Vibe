// @ts-check
// Dash afterimages: frozen, glowing copies of Lumen's body. A ghost is a clone of hero.root (made lazily on the
// first dash) with every material swapped for one additive tint and every light removed; a snapshot copies each
// node's local transform from the live hero, so the ghost holds the pose of that instant.
import * as THREE from 'three';

/** @param {THREE.Scene} scene @param {number} count */
export function createGhosts(scene, count) {
  /** @type {{obj:THREE.Object3D, mat:THREE.MeshBasicMaterial, pairs:[THREE.Object3D, THREE.Object3D][], t:number, life:number}[]} */
  const ghosts = [];
  let failed = false, next = 0;
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  function build(root) {
    for (let k = 0; k < count; k++) {
      const obj = root.clone(true);
      const mat = new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      /** @type {THREE.Object3D[]} */ const drop = [];
      obj.traverse((o) => {
        const any = /** @type {any} */ (o);
        if (any.isLight || any.isCamera || any.isPoints || any.isSprite || any.isLine) drop.push(o);
        else if (any.isMesh) { any.material = mat; any.castShadow = false; any.receiveShadow = false; any.renderOrder = 19; }
      });
      for (const o of drop) { o.visible = false; o.userData.fxDrop = true; }
      /** @type {THREE.Object3D[]} */ const live = [], copy = [];
      root.traverse((o) => live.push(o)); obj.traverse((o) => copy.push(o));
      /** @type {[THREE.Object3D, THREE.Object3D][]} */ const pairs = [];
      for (let i = 1; i < Math.min(live.length, copy.length); i++) pairs.push([live[i], copy[i]]);
      obj.matrixAutoUpdate = false; obj.visible = false;
      scene.add(obj);
      ghosts.push({ obj, mat, pairs, t: 0, life: 0.3 });
    }
  }
  return {
    /** snapshot the hero's pose into the next ghost */
    snap(hero, opacity = 0.45, life = 0.32, color = 0x7fe6ff) {
      if (failed || !count) return false;
      const root = hero && hero.root;
      if (!root || !root.isObject3D) return false;
      try {
        if (!ghosts.length) build(root);
        const g = ghosts[next]; next = (next + 1) % ghosts.length;
        root.updateWorldMatrix(true, true);
        root.matrixWorld.decompose(pos, quat, scl);
        g.obj.matrix.compose(pos, quat, scl); g.obj.matrixWorldNeedsUpdate = true;
        for (const [a, b] of g.pairs) { b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); b.visible = !b.userData.fxDrop && a.visible; }
        g.t = 0; g.life = life; g.mat.color.setHex(color); g.mat.userData.o = opacity; g.mat.opacity = opacity; g.obj.visible = true;
        g.obj.updateMatrixWorld(true);
        return true;
      } catch (e) { failed = true; console.warn('fx: dash ghosts disabled', e); return false; }
    },
    /** @param {number} dt */
    update(dt) {
      for (const g of ghosts) {
        if (!g.obj.visible) continue;
        g.t += dt;
        const f = g.t / g.life;
        if (f >= 1) { g.obj.visible = false; continue; }
        g.mat.opacity = g.mat.userData.o * (1 - f) * (1 - f);
      }
    },
  };
}
