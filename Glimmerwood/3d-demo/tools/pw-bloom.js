// Playwright check: the Elder Tree before / during / after the bloom (hero placed next to the seed).
async (page) => {
  const ctx = await page.context().browser().newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push('PE ' + e.message));
  await p.goto('file:///Users/D045365/Documents/private/Vibe/Glimmerwood/poc3d/index.html?nointro&awake=1&mute=1');
  await p.waitForTimeout(800);
  await p.evaluate(() => POC.hero.place(124, 3)); await p.waitForTimeout(2500);
  await p.screenshot({ path: '/tmp/poc-int-tree-pre.png' });
  await p.evaluate(() => POC.hero.place(128.3, 3));
  for (const t of [1500, 2500, 3000]) { await p.waitForTimeout(t); await p.screenshot({ path: `/tmp/poc-int-tree-${t}.png` }); }
  await p.waitForTimeout(4000); await p.screenshot({ path: '/tmp/poc-int-tree-after.png' });
  await ctx.close(); return JSON.stringify(errs);
}
