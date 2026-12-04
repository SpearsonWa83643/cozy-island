// Polish Dec 4: grass blade tips had a small fixed emissive lift (0.07) that does not follow the daylight, so at night
// the meadow's blade tips glowed pale green against the dark ground. The lift now scales with Sky `dayU` like the
// foliage glow. Spring, clear, iPad spawn view: mean brightness of the grassy foreground (HUD-free box) and of its
// brightest 2% (mostly the blue flower heads), at noon and at night. Usage: node tests/grass-night.mjs [baseUrl]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const got = {};
try {
  for (const time of ['noon', 'night']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=spring&time=${time}&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
      await page.evaluate(() => { const g = window.game; for (let i = 0; i < 40; i++) g.step(1 / 30); g.rig.pitch = -0.05; g.rig.distance = 12; for (let i = 0; i < 10; i++) g.step(1 / 30);
        g.dress.petalsHidden = true; for (const f of g.particles.fields) f.mesh.count = 0; });
      await frames(6);
      const buf = await page.screenshot({ clip: { x: 160, y: 440, width: 560, height: 160 } });
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${time}.png` });
      const m = await page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, img.width, img.height).data; const l = [];
        for (let i = 0; i < d.length; i += 4) l.push((d[i] + d[i + 1] + d[i + 2]) / 3);
        l.sort((a, b) => a - b); const mean = l.reduce((s, v) => s + v, 0) / l.length;
        const top = l.slice(Math.floor(l.length * 0.98)); return { mean: +mean.toFixed(1), top2: +(top.reduce((s, v) => s + v, 0) / top.length).toFixed(1) };
      }, buf.toString('base64'));
      got[time] = m; console.log(time, JSON.stringify(m));
      ok(`${time}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  ok('noon: meadow foreground still bright (mean > 90)', got.noon.mean > 90, String(got.noon.mean));
  // deterministic on the box's software GL (noon reads identical across builds); was 32.4 before the fix
  ok(`night: grassy foreground darker (mean < ${process.env.NIGHT_MAX ?? 31.5})`, got.night.mean < Number(process.env.NIGHT_MAX ?? 31.5), String(got.night.mean));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
