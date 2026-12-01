// Polish Dec 1: winter/christmas bare-grass patches under the patchy snow are frosted (muted), not vivid green blobs.
// Saves the iPad spawn view in winter and measures how green the ground's bare patches read.
// Usage: node tests/winter-ground.mjs [baseUrl] [--out=name]   (default http://localhost:4181/cozy-island/)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const out = (process.argv.find((a) => a.startsWith('--out=')) ?? '--out=113-ipad-winter-ground').slice(6);
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 300000);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(180000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GL Driver|GPU stall|swiftshader|Automatic fallback/i.test(m.text()))) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?webgl&q=low&touch=1&theme=winter&whatsnew=0&date=2026-12-01');
  await page.waitForFunction(() => window.game?.ready);
  await page.evaluate(() => { const g = window.game; g.timeOfDay && (g.timeOfDay.paused = true); });
  await page.evaluate(() => new Promise((res) => { let k = 0; const f = () => (++k >= 8 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  const buf = await page.screenshot({ path: `screenshots/${out}.png` });
  // greenness of the lower third (ground in front of the player): mean of (g - max(r, b)) over pixels
  const green = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const y0 = Math.floor(img.height * 0.7), d = x.getImageData(0, y0, Math.floor(img.width * 0.7), img.height - y0).data;
    let s = 0, vivid = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const gr = d[i + 1] - Math.max(d[i], d[i + 2]); s += gr; if (gr > 40) vivid++; n++; }
    return { mean: +(s / n).toFixed(2), vividPct: +((100 * vivid) / n).toFixed(2) };
  }, buf.toString('base64'));
  console.log('ground greenness', JSON.stringify(green));
  ok('no vivid green blobs on the winter ground in front of the player (<3% of pixels)', green.vividPct < 3, JSON.stringify(green));
  ok('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
