// Playwright perf check: median / p95 frame time at fixed spots, q=high, DPR 1 and 2.
async (page) => {
  const out = {};
  for (const dpr of [1, 2]) {
    const ctx = await page.context().browser().newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: dpr });
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('file:///Users/D045365/Documents/private/Vibe/Glimmerwood/poc3d/index.html?nointro&awake=1&mute=1&q=high');
    await p.waitForTimeout(1500);
    for (const x of [6, 40, 58, 70, 95, 128]) {
      const r = await p.evaluate(async (x) => {
        const y = POC.level.groundAt(x) ?? 0; POC.hero.place(x, x === 70 ? 1.5 : x === 95 ? 18 : y);
        await new Promise((res) => setTimeout(res, 1200));
        const f = []; let l = performance.now();
        await new Promise((res) => { const r = (n) => { f.push(n - l); l = n; if (f.length < 180) requestAnimationFrame(r); else res(); }; requestAnimationFrame(r); });
        f.sort((a, b) => a - b); return [f[90].toFixed(1), f[171].toFixed(1), POC.renderScale];
      }, x);
      out[`dpr${dpr} x${x}`] = r.join('/');
    }
    if (errs.length) out['err' + dpr] = errs;
    await ctx.close();
  }
  return JSON.stringify(out);
}
