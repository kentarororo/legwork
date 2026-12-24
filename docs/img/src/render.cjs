// Renders the README pictures: node render.cjs 2  (2 = retina scale)
const { chromium } = require('playwright');
const SHOTS = [['hero', 1600, 680], ['how', 1600, 640], ['window', 1600, 640], ['install', 1600, 520], ['home', 1600, 900], ['choose', 1600, 1000]];
(async () => {
  const b = await chromium.launch();
  for (const [f, w, h] of SHOTS) {
    if (process.argv[3] && process.argv[3] !== f) continue;
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: process.argv[2] ? +process.argv[2] : 1 });
    await p.goto('file://' + __dirname + '/' + f + '.html');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(400);
    await p.screenshot({ path: __dirname + '/../' + f + '.png' });
  }
  await b.close();
})();
