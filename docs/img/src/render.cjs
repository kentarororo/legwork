// Renders the README pictures: node render.cjs [name]   (all of them without a name)
const { chromium } = require('playwright');
const SHOTS = { banner: 438, social: 640, ingame: 720, choose: 760, chat: 620, home: 596, install: 380, how: 372 };
(async () => {
  const b = await chromium.launch();
  for (const [f, h] of Object.entries(SHOTS)) {
    if (process.argv[2] && process.argv[2] !== f) continue;
    const p = await b.newPage({ viewport: { width: f === 'social' ? 1280 : 1200, height: h }, deviceScaleFactor: f === 'social' ? 1 : 2 });
    await p.goto('file://' + __dirname + '/' + f + '.html');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(400);
    await p.screenshot({ path: __dirname + '/../' + f + '.jpg', type: 'jpeg', quality: 86 });
  }
  await b.close();
})();
