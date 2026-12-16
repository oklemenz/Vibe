// Playwright check: ?debug=1 collision overlay at each beat (hero placed), to compare collision and meshes.
async (page) => {
  const ctx = await page.context().browser().newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/D045365/Documents/private/Vibe/Glimmerwood/poc3d/index.html?nointro&awake=1&mute=1&debug=1');
  await p.waitForTimeout(1500);
  for (const [x, y] of [[20, 1.95], [40, 4.95], [58, 0.9], [71, 9.6], [80, 17], [90, 18.2], [102, 18], [118, 10.2]]) {
    await p.evaluate(([x, y]) => POC.hero.place(x, y), [x, y]); await p.waitForTimeout(1800);
    await p.screenshot({ path: `/tmp/poc-int-dbg-${x}.png` });
  }
  await ctx.close(); return JSON.stringify(errs);
}
