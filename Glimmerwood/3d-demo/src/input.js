// Input: keyboard, gamepad and touch merged into one action state.
// Actions: left right up down jump dash attack. Per fixed step: held(a), pressed(a) (since the last step), axisX().
// Touch: left third = move (drag), right side: tap = jump (hold = higher), swipe/second finger = dash.
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: ['up', 'jump'], KeyW: ['up', 'jump'], ArrowDown: 'down', KeyS: 'down',
  KeyZ: 'jump', Space: 'jump', KeyK: 'jump', KeyC: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', KeyL: 'dash', KeyX: 'attack', KeyJ: 'attack',
};
const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'dash', 'attack'];
/** the actions of a key (a key may carry several: Up / W are up AND jump, like in the pixel game) @param {string} code @returns {string[]} */
const actsOf = (code) => { const a = KEYS[code]; return !a ? [] : Array.isArray(a) ? a : [a]; };

/** @param {HTMLCanvasElement} canvas */
export function createInput(canvas) {
  /** @type {Record<string, boolean>} */ const key = {};
  /** @type {Record<string, boolean>} */ const held = {};
  /** @type {Record<string, number>} */ const edge = {};      // presses not yet consumed by a step
  /** @type {Record<string, boolean>} */ const pressedNow = {};
  let padX = 0, touchX = 0;
  /** @type {Record<string, boolean>} */ const touchHold = {};
  addEventListener('keydown', (e) => { const as = actsOf(e.code); if (!as.length) return; e.preventDefault(); if (!key[e.code]) for (const a of as) edge[a] = (edge[a] || 0) + 1; key[e.code] = true; });
  addEventListener('keyup', (e) => { if (KEYS[e.code]) key[e.code] = false; });
  addEventListener('blur', () => { for (const k in key) key[k] = false; });

  // touch: a finger starting in the left 40 % steers (its x offset from where it started); elsewhere: jump (hold),
  // a quick horizontal swipe there = dash
  /** @type {Map<number, {x0:number, y0:number, side:'move'|'act', t0:number, dashed:boolean}>} */
  const fingers = new Map();
  const touchStart = (/** @type {TouchEvent} */ e) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const side = t.clientX < innerWidth * 0.4 ? 'move' : 'act';
      fingers.set(t.identifier, { x0: t.clientX, y0: t.clientY, side, t0: performance.now(), dashed: false });
      if (side === 'act') edge.jump = (edge.jump || 0) + 1;
    }
  };
  const touchMove = (/** @type {TouchEvent} */ e) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const f = fingers.get(t.identifier); if (!f) continue;
      if (f.side === 'move') touchX = Math.max(-1, Math.min(1, (t.clientX - f.x0) / 40));
      else if (!f.dashed && Math.abs(t.clientX - f.x0) > 50 && performance.now() - f.t0 < 300) { f.dashed = true; edge.dash = (edge.dash || 0) + 1; }
    }
  };
  const touchEnd = (/** @type {TouchEvent} */ e) => {
    for (const t of Array.from(e.changedTouches)) { const f = fingers.get(t.identifier); if (f && f.side === 'move') touchX = 0; fingers.delete(t.identifier); }
  };
  canvas.addEventListener('touchstart', touchStart, { passive: false });
  canvas.addEventListener('touchmove', touchMove, { passive: false });
  canvas.addEventListener('touchend', touchEnd, { passive: false });
  canvas.addEventListener('touchcancel', touchEnd, { passive: false });

  let padPrev = /** @type {Record<string, boolean>} */ ({});
  const api = {
    /** once per fixed step, before the simulation */
    poll() {
      for (const a of ACTIONS) held[a] = false;
      for (const k in key) if (key[k]) for (const a of actsOf(k)) held[a] = true;
      padX = 0;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) {
        if (!p) continue;
        const ax = p.axes[0] || 0; if (Math.abs(ax) > 0.25) padX = ax;
        const b = (/** @type {number} */ i) => !!(p.buttons[i] && p.buttons[i].pressed);
        const st = { jump: b(0), dash: b(1) || b(5) || b(7), attack: b(2), left: b(14), right: b(15), up: b(12), down: b(13) };
        for (const a in st) { if (st[a]) { held[a] = true; if (!padPrev[a]) edge[a] = (edge[a] || 0) + 1; } }
        padPrev = st;
        if (Math.abs(p.axes[1] || 0) > 0.6) held[(p.axes[1] > 0) ? 'down' : 'up'] = true;
      }
      for (const f of fingers.values()) if (f.side === 'act') held.jump = true;
      if (touchX < -0.25) held.left = true; else if (touchX > 0.25) held.right = true;
      for (const a of ACTIONS) { pressedNow[a] = (edge[a] || 0) > 0; if (edge[a]) edge[a]--; }
    },
    endStep() {},
    /** @param {string} a */ held: (a) => !!held[a],
    /** @param {string} a */ pressed: (a) => !!pressedNow[a],
    axisX() { if (Math.abs(padX) > 0.25) return padX; if (Math.abs(touchX) > 0.25) return touchX; return (held.right ? 1 : 0) - (held.left ? 1 : 0); },
    /** scripted input for tests: hold(a) / release(a) / tap(a) */
    script: {
      /** @param {string} a */ hold(a) { key['__' + a] = true; KEYS['__' + a] = a; edge[a] = (edge[a] || 0) + 1; },
      /** @param {string} a */ release(a) { key['__' + a] = false; },
      /** @param {string} a */ tap(a) { edge[a] = (edge[a] || 0) + 1; },
    },
  };
  return api;
}
