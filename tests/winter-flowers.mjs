// Polish Dec 2: in winter the meadow's small flowers turn into snowdrops (frost-white heads, frosty stems, a bit
// lower in the snow) instead of summer blue/purple/pink blooms poking out of the snow. Other seasons unchanged.
// Saves the iPad spawn view per theme and counts vivid blue/purple/pink pixels on the ground (left 72%, rows 25–95%,
// player box excluded). Usage: node tests/winter-flowers.mjs [baseUrl] [--out=prefix] [--themes=winter,summer]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const out = (process.argv.find((a) => a.startsWith('--out=')) ?? '--out=screenshots/115-ipad-flowers').slice(6);
const themes = (process.argv.find((a) => a.startsWith('--themes=')) ?? '--themes=winter,summer').slice(9).split(',');
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 360000);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  for (const theme of themes) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage(); page.setDefaultTimeout(180000);
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GL Driver|GPU stall|swiftshader|Automatic fallback/i.test(m.text()))) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&whatsnew=0&date=2026-12-02`);
    await page.waitForFunction(() => window.game?.ready);
    await page.evaluate(() => { const g = window.game; g.timeOfDay && (g.timeOfDay.paused = true); });
    await page.evaluate(() => new Promise((res) => { let k = 0; const f = () => (++k >= 8 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const buf = await page.screenshot({ path: `${out}-${theme}.png` });
    const m = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const W = img.width, H = img.height; const c = new OffscreenCanvas(W, H); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const x1 = Math.floor(W * 0.72), y0 = Math.floor(H * 0.25), y1 = Math.floor(H * 0.95), d = x.getImageData(0, y0, x1, y1 - y0).data;
      let vivid = 0, n = 0;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        const px = p % x1, py = y0 + Math.floor(p / x1);
        if (px > W * 0.42 && px < W * 0.58 && py > H * 0.38 && py < H * 0.66) continue; // player
        n++; const r = d[i], g = d[i + 1], b = d[i + 2];
        if (b - g > 45 && b > 110 || (r > 180 && b > 120 && g < r - 60)) vivid++; // blue / purple / pink blooms
      }
      return { vividPx: vivid, pct: +((100 * vivid) / n).toFixed(3) };
    }, buf.toString('base64'));
    console.log(theme, 'flower colour', JSON.stringify(m));
    if (theme === 'winter') ok('winter: no summer blooms on the snow (<0.15% vivid blue/purple/pink px)', m.pct < 0.15, JSON.stringify(m));
    else ok(`${theme}: blooms still show (>0.15%)`, m.pct > 0.15, JSON.stringify(m));
    ok(`${theme}: no console errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
