// Playwright check: runs ?demo=1 in real time, screenshots each beat, samples frame time and mean brightness.
async (page) => {
  const ctx = await page.context().browser().newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push('PE ' + e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 200)); });
  await p.goto('file:///Users/D045365/Documents/private/Vibe/Glimmerwood/poc3d/index.html?demo=1&q=high');
  await p.evaluate(() => { const f = (globalThis.__ft = []); let l = performance.now(); const r = (n) => { f.push(n - l); l = n; requestAnimationFrame(r); }; requestAnimationFrame(r); });
  const shots = [], marks = [3, 9, 16, 24, 36, 44, 52, 58, 62, 68, 72, 80, 90, 99, 104, 112, 120, 127];
  let k = 0, d, bloomShots = 0;
  for (let i = 0; i < 400; i++) {
    await p.waitForTimeout(250);
    d = await p.evaluate(() => ({ phase: POC.demo.phase, done: POC.demo.done, failed: POC.demo.failed, x: POC.hero.x, y: POC.hero.y, st: POC.hero.state, woken: POC.level.woken }));
    if (i === 8) { await p.screenshot({ path: '/tmp/poc-int-b0-intro.png' }); shots.push('b0-intro'); }
    if (d.phase !== 'wake' && k < marks.length && d.x >= marks[k]) { const n = `x${marks[k]}`; await p.screenshot({ path: `/tmp/poc-int-${n}.png` }); shots.push(n + ' ' + d.st + ' y' + d.y.toFixed(1)); k++; }
    if (d.woken && bloomShots < 4 && (i % 6 === 0)) { const n = 'bloom' + bloomShots++; await p.screenshot({ path: `/tmp/poc-int-${n}.png` }); shots.push(n); }
    if (d.done || d.failed) break;
  }
  const ft = await p.evaluate(() => { const a = globalThis.__ft.slice(30).sort((x, y) => x - y); const q = (v) => a[Math.floor(a.length * v)]; return { n: a.length, med: q(0.5), p95: q(0.95), p99: q(0.99), max: a[a.length - 1] }; });
  const log = await p.evaluate(() => POC.demo.log.filter(s => !s.includes('start')));
  await ctx.close(); return JSON.stringify({ d, ft, log, shots, errs: errs.slice(0, 10) }, null, 1);
}
