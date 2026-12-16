// @ts-check
// ?demo=1 autopilot: plays the whole room through real input (input.script), so it doubles as an end-to-end check
// of collision, controller and level. Reactive phases (no recorded timeline): each reads the hero's state and
// presses keys like a player would. Result: POC.demo = { phase, log[], done, failed, t }.
// Route: wake → slope (bounce on the small cap) → root arch → swim the Moonpool, leap out → wall-jump up the vine
// shaft over its fungus ledges → canopy branches (jumps, the dash gap) → down the fungus shelf → the Ember Seed.

/** @param {any} ctx */
export function createAutopilot(ctx) {
  const { input } = ctx;
  const S = input.script;
  /** @type {Record<string, boolean>} */ const on = {};
  let jumpSteps = 0, t = 0, phaseT = 0, idx = 0, dir = 1, mem = /** @type {any} */ ({});
  const demo = { phase: '', log: /** @type {string[]} */ ([]), trace: /** @type {number[][]} */ ([]), done: false, failed: false, t: 0 };
  const from = ctx.params && ctx.params.get('from');

  const set = (a, v) => { if (!!on[a] === v) return; on[a] = v; if (v) S.hold(a); else S.release(a); };
  const move = (d) => { set('right', d > 0); set('left', d < 0); };
  /** press jump and hold it for `secs` (variable jump height) */
  let lastJ = -1;
  const jump = (secs = 0.3) => { if (t - lastJ < 0.1) return; lastJ = t; if (on.jump) set('jump', false); jumpSteps = Math.round(secs * 120); mem.pressJ = true; };
  const dash = () => S.tap('dash');
  const H = () => ctx.hero;
  const log = (s) => { const h = H(); demo.log.push(`${t.toFixed(2)}s ${s} @(${h.x.toFixed(1)},${h.y.toFixed(1)})`); };

  /** @type {{name:string, timeout:number, at?:{x:number,y:number}, run:(h:any)=>void, done:(h:any)=>boolean}[]} */
  const PH = [
    { name: 'wake', timeout: 30, run() { move(0); }, done: (h) => !h.locked && h.state !== 'sleep' && h.state !== 'wake' },
    { name: 'slope→cap', timeout: 8, run(h) {
        move(1);
        if (!mem.j && h.grounded && h.x > 16.9) { mem.j = 1; jump(0.12); }
      }, done: (h) => mem.bounced },
    { name: 'arch', timeout: 12, run(h) { move(1); if (h.grounded && h.x > 21 && h.x < 23 && !mem.j2) { mem.j2 = 1; } }, done: (h) => h.x > 50.3 && h.grounded },
    { name: 'moonpool', timeout: 12, at: { x: 50.5, y: 2 }, run(h) {
        move(1);
        if (h.inWater && h.x > 62.4 && !mem.leap) { mem.leap = 1; jump(0.3); }
        if (mem.leap && !h.inWater && !h.grounded && h.vy < 0 && h.x < 63.6 && !mem.dj) { mem.dj = 1; jump(0.2); }
        if (h.inWater && mem.leap && h.vy <= 0 && mem.leapAt && t - mem.leapAt > 0.6) { mem.leap = 0; }
        if (mem.leap === 1 && !mem.leapAt) mem.leapAt = t;
      }, done: (h) => h.x > 64 && h.grounded && !h.inWater },
    // shaft: ledge 1 (left, y 6.2) → ledge 2 (right, 9.6) → ledge 3 (left, 13) → wall-jump chain over trunkR (17)
    { name: 'shaft-ledge1', timeout: 8, run(h) {
        if (h.grounded && h.y < 2) { if (h.x < 68.0) move(1); else if (h.x > 68.6) move(-1); else { move(0); if (Math.abs(h.vx) < 1) jump(0.4); } }
        else if (!h.grounded) { move(h.x < 68.2 ? 1 : h.x > 68.4 ? -1 : 0); if (h.vy < 0.5 && !mem.l1dj) { mem.l1dj = 1; jump(0.3); } }
      }, done: (h) => h.grounded && Math.abs(h.y - 6.2) < 0.05 },
    { name: 'shaft-ledge2', timeout: 8, run(h) {
        if (h.grounded) { mem.l2dj = 0; if (h.x > 68.9) move(-1); else { move(0); jump(0.4); } }
        else { move(h.x < 73.4 ? 1 : 0); if (h.vy < 1 && !mem.l2dj) { mem.l2dj = 1; jump(0.3); } }
      }, done: (h) => h.grounded && Math.abs(h.y - 9.6) < 0.05 },
    { name: 'shaft-ledge3', timeout: 8, run(h) {
        if (h.grounded) { mem.l3dj = 0; if (h.x < 72.7) move(1); else { move(0); jump(0.4); } }
        else { move(h.x > 68.2 ? -1 : 0); if (h.vy < 1 && !mem.l3dj) { mem.l3dj = 1; jump(0.3); } }
      }, done: (h) => h.grounded && Math.abs(h.y - 13) < 0.05 },
    { name: 'shaft-walljumps', timeout: 12, at: { x: 68.2, y: 13 }, run(h) {
        // from ledge 3's right edge jump at trunkR; on its face: wall jump, double jump at the apex, back over its top
        if (h.y > 17.2) { move(1); return; }
        if (h.grounded) {
          mem.dj = 0;
          if (h.y < 12.9) { mem.lost = 1; return; }
          if (h.x < 68.85) move(1); else { move(1); jump(0.45); }
          return;
        }
        if (h.wall === 1 && h.vy < 1.5 && t - (mem.wjAt || 0) > 0.2) { jump(0.4); mem.wjAt = t; mem.dj = 0; log('walljump'); }
        if (mem.wjAt && t - mem.wjAt > 0.3 && h.vy < 2 && !mem.dj) { mem.dj = 1; jump(0.3); }
        move(1);
      }, done: (h) => h.grounded && h.y > 16.9 && h.x > 74.5 },
    { name: 'canopy', timeout: 14, at: { x: 78, y: 17 }, run(h) {
        move(1);
        const edge = (x0, x1) => h.grounded && h.x > x0 && h.x < x1;
        if (edge(83.6, 84.5)) jump(0.25);
        else if (edge(91.5, 92.2)) jump(0.15);
        else if (edge(98.1, 98.8)) { jump(0.45); mem.gap = 1; mem.gapT = t; }
        if (mem.gap && !h.grounded && t - mem.gapT > 0.2 && !mem.dashed) { mem.dashed = 1; dash(); }
        if (mem.gap && mem.dashed && !h.grounded && h.vy < -1 && h.x < 106.2 && !mem.gdj && t - mem.gapT > 0.45) { mem.gdj = 1; jump(0.3); }
      }, done: (h) => h.grounded && h.x > 106.3 && Math.abs(h.y - 18) < 0.05 },
    { name: 'descent', timeout: 10, at: { x: 107, y: 18 }, run() { move(1); }, done: (h) => h.grounded && h.x > 122 && h.y < 3.2 },
    { name: 'elder-tree', timeout: 8, run(h) { move(h.x < 128.3 ? 1 : 0); }, done: () => ctx.level.woken },
    { name: 'bloom', timeout: 12, run() { move(0); }, done: () => ctx.level.wakeT >= 1 && phaseT > 7 },
  ];

  ctx.bus.on('bounce', () => { mem.bounced = true; });
  const pending = [];
  return {
    demo,
    /** call once per fixed step, before input.poll() */
    step(dt) {
      t += dt; phaseT += dt; demo.t = t;
      if (demo.done || demo.failed) { move(0); set('jump', false); return; }
      const h = H(), P = PH[idx];
      if (!demo.phase) { demo.phase = P.name; log('start ' + P.name); }
      if (jumpSteps > 0) { if (mem.pressJ) { mem.pressJ = false; set('jump', true); } else if (--jumpSteps <= 0) set('jump', false); }
      if (Math.round(t * 120) % 6 === 0) demo.trace.push([+t.toFixed(2), +h.x.toFixed(2), +h.y.toFixed(2), +h.vy.toFixed(1), h.wall, h.grounded ? 1 : 0, idx]);
      if (from && idx === 1) {   // ?from=<phase>: after waking, jump straight to that phase's start
        const k = PH.findIndex((q) => q.name === from);
        if (k > 1 && PH[k].at) { idx = k; h.place(PH[k].at.x, PH[k].at.y); demo.phase = PH[k].name; log('jump to ' + from); return; }
      }
      if (P.done(h)) {
        log('done ' + P.name); idx++; phaseT = 0;
        const keep = { bounced: mem.bounced }; mem = keep;
        if (idx >= PH.length) { demo.done = true; demo.phase = 'complete'; log('AUTOPILOT OK'); console.info('[demo] ' + demo.log.join(' | ')); return; }
        demo.phase = PH[idx].name; log('start ' + demo.phase);
        return;
      }
      if (phaseT > P.timeout) { demo.failed = true; log('FAILED in ' + P.name); console.warn('[demo] ' + demo.log.join(' | ')); return; }
      P.run(h);
    },
  };
}
