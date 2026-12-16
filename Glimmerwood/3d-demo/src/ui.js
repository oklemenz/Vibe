// @ts-check
// UI: a small, elegant DOM overlay in #ui. Title card, "press any key" prompt, contextual hint line,
// orb counter (top right, pulses on collect) and an fps meter with ?fps=1.
// API: createUI(ctx) → { update(dt), hint(text, secs?), title(main, sub?, secs?, {small?, extra?}), titleOff(), prompt(on), orbs(n, total?) }

const CSS = `
#ui .gw-title{position:absolute;left:0;right:0;top:34%;text-align:center;opacity:0;transition:opacity 1.6s ease, transform 3.6s cubic-bezier(.2,.7,.2,1), filter 1.6s ease;transform:translateY(10px) scale(.985);filter:blur(6px)}
#ui .gw-title h1{white-space:nowrap}
#ui .gw-title.small{top:13%}
#ui .gw-title::before{content:"";position:absolute;left:50%;top:50%;width:min(980px,96vw);height:calc(100% + 120px);transform:translate(-50%,-50%);z-index:-1;pointer-events:none;
 background:radial-gradient(closest-side,rgba(4,10,18,.62),rgba(4,10,18,.34) 55%,rgba(4,10,18,0));filter:blur(8px)}
#ui .gw-title .extra{margin-top:16px;font:500 11px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:.3em;color:rgba(214,238,255,.78);text-shadow:0 0 10px rgba(120,200,255,.45)}
#ui .gw-title .extra:empty{display:none}
#ui .gw-title.small h1{font-size:clamp(24px,4.4vw,58px)}
#ui .gw-title.on{opacity:1;transform:none;filter:none}
#ui .gw-title h1{margin:0;font:300 clamp(34px,7.2vw,96px)/1 "Cormorant Garamond","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.34em;padding-left:.34em;color:#f4fbff;
 text-shadow:0 0 18px rgba(150,220,255,.55),0 0 48px rgba(120,190,255,.35),0 0 110px rgba(255,200,120,.22)}
#ui .gw-title .rule{width:min(320px,44vw);height:1px;margin:18px auto 14px;background:linear-gradient(90deg,transparent,rgba(210,240,255,.75),transparent)}
#ui .gw-title p{margin:0;font:400 clamp(13px,1.5vw,19px)/1.2 "Cormorant Garamond","Iowan Old Style",Georgia,serif;font-style:italic;letter-spacing:.28em;color:#cfe7f5;text-shadow:0 0 12px rgba(140,210,255,.5)}
#ui .gw-prompt{position:absolute;left:0;right:0;bottom:9%;text-align:center;font:500 11px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:.42em;color:rgba(220,240,255,.75);opacity:0;transition:opacity 1.2s ease}
#ui .gw-prompt.off{transition:opacity .25s ease}
#ui .gw-prompt.on{opacity:1;animation:gwBreath 2.8s ease-in-out infinite}
@keyframes gwBreath{0%,100%{opacity:.35}50%{opacity:.85}}
#ui .gw-hint{position:absolute;left:50%;top:7%;transform:translate(-50%,-8px);padding:9px 20px;border-radius:999px;white-space:nowrap;
 font:500 13px/1 ui-sans-serif,system-ui,-apple-system,sans-serif;letter-spacing:.08em;color:#eaf6ff;
 background:linear-gradient(180deg,rgba(14,30,44,.42),rgba(8,18,30,.32));border:1px solid rgba(180,225,255,.16);
 box-shadow:0 0 24px rgba(90,170,255,.12),inset 0 0 12px rgba(160,220,255,.06);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
 opacity:0;transition:opacity .7s ease,transform .7s cubic-bezier(.2,.7,.2,1)}
#ui .gw-hint.on{opacity:1;transform:translate(-50%,0)}
#ui .gw-hint.on.dim{opacity:.15}
#ui .gw-hint.cut{transition:none}
#ui .gw-hint kbd{font:600 11px/1 ui-monospace,monospace;padding:3px 6px;margin:0 2px;border-radius:4px;border:1px solid rgba(200,235,255,.35);background:rgba(255,255,255,.06);color:#fff}
#ui .gw-orbs{position:absolute;top:22px;right:26px;display:flex;align-items:center;gap:10px;opacity:0;transition:opacity 1s ease;
 font:600 16px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:.06em;color:#eaf6ff;text-shadow:0 0 10px rgba(140,210,255,.5)}
#ui .gw-orbs.on{opacity:1}
#ui .gw-orbs .tot{opacity:.5;font-weight:400;font-size:13px}
#ui .gw-orb{width:16px;height:16px;border-radius:50%;position:relative;
 background:radial-gradient(circle at 38% 34%,#fff 0 16%,#bff0ff 30%,#58c8ff 62%,rgba(40,120,255,.0) 72%);
 box-shadow:0 0 10px 2px rgba(110,200,255,.65),0 0 26px 6px rgba(80,160,255,.28)}
#ui .gw-orb::after{content:"";position:absolute;inset:-7px;border-radius:50%;border:1px solid rgba(170,230,255,.5);opacity:0;transform:scale(.6)}
#ui .gw-orbs.pulse .gw-orb{animation:gwPop .55s cubic-bezier(.2,1.6,.4,1)}
#ui .gw-orbs.pulse .gw-orb::after{animation:gwRing .7s ease-out}
#ui .gw-orbs.pulse .n{animation:gwNum .5s ease-out}
@keyframes gwPop{0%{transform:scale(1)}35%{transform:scale(1.7);filter:brightness(1.8)}100%{transform:scale(1)}}
@keyframes gwRing{0%{opacity:.9;transform:scale(.6)}100%{opacity:0;transform:scale(2.4)}}
@keyframes gwNum{0%{color:#fff;text-shadow:0 0 18px #9fe3ff}100%{}}
#ui .gw-fps{position:absolute;left:10px;top:8px;font:11px/1.3 ui-monospace,monospace;color:#9fd;opacity:.8;white-space:pre}
@media (prefers-reduced-motion: reduce){#ui *{animation:none!important;transition-duration:.01s!important}}
`;

// contextual hints by room beat (README): shown once each, faded after a while or when leaving the stretch
const HINTS = [
  { id: 'jump', x0: 1, x1: 18, text: 'Hold <kbd>Z</kbd> to jump higher · again in the air to double jump', secs: 6 },
  { id: 'bounce', x0: 32, x1: 48, text: 'Land on a glowcap to be launched skyward', secs: 5 },
  { id: 'swim', x0: 52, x1: 64, when: (h) => h.inWater, text: 'Jump near the surface to leap out', secs: 4.5 },
  { id: 'wall', x0: 66, x1: 76, text: 'Wall-jump: jump toward the wall', secs: 5.5 },
  { id: 'glide', x0: 78, x1: 116, when: (h) => !h.grounded && h.vy < -1, text: 'Press and hold jump while falling to glide', secs: 4.5 },
  { id: 'dash', x0: 92, x1: 116, text: 'Press <kbd>C</kbd> or <kbd>Shift</kbd> to dash across', secs: 4.5 },
  { id: 'seed', x0: 120, x1: 140, when: (h, lv) => !lv.woken, text: 'Touch the Ember Seed', secs: 5 },
];

/** @param {any} ctx */
export function createUI(ctx) {
  const root = document.getElementById('ui');
  const noop = { update() {}, hint() {}, title() {}, titleOff() {}, prompt() {}, orbs() {} };
  if (!root) return noop;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; root.appendChild(d); return d; };
  const titleEl = el('gw-title', '<h1></h1><div class="rule"></div><p></p><div class="extra"></div>');
  const promptEl = el('gw-prompt', 'PRESS ANY KEY');
  const hintEl = el('gw-hint');
  const orbsEl = el('gw-orbs', '<div class="gw-orb"></div><span class="n">0</span><span class="tot"></span>');
  const nEl = /** @type {HTMLElement} */ (orbsEl.querySelector('.n')), totEl = /** @type {HTMLElement} */ (orbsEl.querySelector('.tot'));
  const fpsEl = ctx.params && ctx.params.get('fps') === '1' ? el('gw-fps') : null;

  let titleT = -1, hintT = 0, hintId = '', awake = !!(ctx.params && (ctx.params.has('nointro') || ctx.params.has('skip')));
  let count = 0, total = 0, pulseT = 0;
  const shown = new Set();
  const fpsBuf = []; let fpsAcc = 0;

  const api = {
    /** @param {string} main @param {string} [sub] @param {number} [secs] seconds on screen @param {{small?: boolean}} [opt] */
    title(main, sub = '', secs = 4, opt = {}) {
      titleEl.classList.toggle('small', !!opt.small);
      /** @type {HTMLElement} */ (titleEl.querySelector('.extra')).textContent = opt.extra || '';
      /** @type {HTMLElement} */ (titleEl.querySelector('h1')).textContent = main;
      /** @type {HTMLElement} */ (titleEl.querySelector('p')).textContent = sub;
      titleEl.classList.add('on'); titleT = secs;
    },
    titleOff() { titleEl.classList.remove('on'); titleT = -1; },
    /** @param {boolean} on */ prompt(on) { promptEl.classList.toggle('on', !!on); promptEl.classList.toggle('off', !on); },
    /** @param {string} text (may hold <kbd>) @param {number} [secs] */
    hint(text, secs = 4.5) {
      if (!text) { hintEl.classList.remove('on'); hintT = 0; return; }
      hintEl.classList.remove('cut');
      hintEl.innerHTML = text; hintEl.classList.add('on'); hintT = secs;
    },
    /** @param {number} n @param {number} [tot] */
    orbs(n, tot) {
      if (tot !== undefined) total = tot;
      if (n > count) { orbsEl.classList.remove('pulse'); void orbsEl.offsetWidth; orbsEl.classList.add('pulse'); pulseT = 0.8; }
      count = n; nEl.textContent = String(n); totEl.textContent = total ? '/ ' + total : '';
    },
    /** @param {number} dt */
    update(dt) {
      if (titleT > 0) { titleT -= dt; if (titleT <= 0) titleEl.classList.remove('on'); }
      if (pulseT > 0) { pulseT -= dt; if (pulseT <= 0) orbsEl.classList.remove('pulse'); }
      const h = ctx.hero, lv = ctx.level || {};
      // the hint sits at the top centre; fade it if the camera ever lets Lumen rise under it
      const hs = ctx.view && ctx.view.heroScreen;
      hintEl.classList.toggle('dim', !!hs && hs.y > 0.62 && Math.abs(hs.x) < 0.5);
      if (!total) {
        const t = lv.orbTotal ?? (Array.isArray(lv.orbs) ? lv.orbs.length : 0);
        if (t) api.orbs(count, t);
      }
      if (awake && h) {
        if (hintT > 0) {
          hintT -= dt;
          const cur = HINTS.find((k) => k.id === hintId);
          if (hintT <= 0 || (cur && (h.x < cur.x0 - 4 || h.x > cur.x1 + 4))) { hintEl.classList.remove('on'); hintT = 0; }
        } else {
          for (const k of HINTS) {
            if (shown.has(k.id) || h.x < k.x0 || h.x > k.x1) continue;
            if (k.when && !k.when(h, lv)) continue;
            shown.add(k.id); hintId = k.id; api.hint(k.text, k.secs); break;
          }
        }
      }
      if (fpsEl) {
        fpsBuf.push(dt); fpsAcc += dt;
        while (fpsBuf.length > 120) fpsAcc -= /** @type {number} */ (fpsBuf.shift());
        const avg = fpsAcc / fpsBuf.length, worst = Math.max(...fpsBuf);
        if ((fpsBuf.length & 7) === 0) fpsEl.textContent = `${(1 / avg).toFixed(0)} fps  ${(avg * 1000).toFixed(1)} ms  max ${(worst * 1000).toFixed(1)}  q=${ctx.quality}`;
      }
    },
  };
  ctx.bus.on('wake', () => { awake = true; const L = ctx.level && ctx.level.orbs; if (L && L.total) api.orbs(L.got || 0, L.total); setTimeout(() => orbsEl.classList.add('on'), 900); });
  if (awake) orbsEl.classList.add('on');
  ctx.bus.on('collect', (p) => { if (!p || !p.kind || p.kind === 'orb') { orbsEl.classList.add('on'); api.orbs(p && p.got !== undefined ? p.got : count + 1, p && p.total); } });
  // the climax: the hint goes at once, the counter steps aside for the wide shot and returns under the title
  ctx.bus.on('bloom', () => {
    hintEl.classList.add('cut'); api.hint(''); shown.add('seed');
    orbsEl.classList.remove('on');
    setTimeout(() => {
      const extra = total ? `${count} of ${total} spirit orbs` : '';
      api.title('THE GROVE WAKES', 'Every root remembers the light', 4.6, { small: true, extra });
    }, 2600);
    setTimeout(() => orbsEl.classList.add('on'), 2600 + 4600 + 800);
  });
  return api;
}
