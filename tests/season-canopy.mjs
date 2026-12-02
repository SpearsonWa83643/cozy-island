// Polish Dec 2: the fake foliage translucency (SSS) glow used the raw summer-green vertex colour, so in winter
// (and autumn) canopies facing the sun glowed lime green over the seasonal colour / snow caps.
// Saves the iPad spawn view per theme and measures how vivid-green the canopies (upper part of the view) read.
// Usage: node tests/season-canopy.mjs [baseUrl] [--out=prefix] [--themes=winter,autumn]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const out = (process.argv.find((a) => a.startsWith('--out=')) ?? '--out=screenshots/114-ipad-canopy').slice(6);
const themes = (process.argv.find((a) => a.startsWith('--themes=')) ?? '--themes=winter,autumn').slice(9).split(',');
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 420000);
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
      const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const h = Math.floor(img.height * 0.45), d = x.getImageData(0, 0, Math.floor(img.width * 0.72), h).data; // skip HUD column
      let s = 0, vivid = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const gr = d[i + 1] - Math.max(d[i], d[i + 2]); s += gr; if (gr > 40) vivid++; n++; }
      return { mean: +(s / n).toFixed(2), vividPct: +((100 * vivid) / n).toFixed(2) };
    }, buf.toString('base64'));
    console.log(theme, 'canopy greenness', JSON.stringify(m));
    if (theme === 'winter' || theme === 'autumn') ok(`${theme}: canopies not vivid lime green (<6% of upper-view px)`, m.vividPct < 6, JSON.stringify(m));
    ok(`${theme}: no console errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
