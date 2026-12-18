const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [f, w, h] of [['hero', 1600, 720], ['how', 1600, 540], ['card', 1600, 560]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: process.argv[2] ? +process.argv[2] : 1 });
    await p.goto('file://' + __dirname + '/' + f + '.html');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(400);
    await p.screenshot({ path: __dirname + '/' + f + '.png' });
  }
  await b.close();
})();
