// Films demo.html into ../demo.webp: node film.cjs   (needs ffmpeg with libwebp)
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const FPS = 12;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-'));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 640 } });
  await p.goto('file://' + __dirname + '/demo.html');
  await p.evaluate(() => document.fonts.ready);
  const n = Math.round(await p.evaluate(() => LENGTH) * FPS);
  for (let i = 0; i < n; i++) {
    await p.evaluate(t => seek(t), i / FPS);
    await p.screenshot({ path: path.join(dir, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 95 });
  }
  await b.close();
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, '%04d.jpg'), '-c:v', 'libwebp_anim', '-quality', '58', '-compression_level', '4', '-loop', '0', path.join(__dirname, '..', 'demo.webp')], { stdio: 'inherit' });
  if (process.env.KEEP) console.log(dir); else fs.rmSync(dir, { recursive: true });
  process.exit(r.status);
})();
