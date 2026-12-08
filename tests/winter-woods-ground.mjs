// Polish Dec 8: in winter the Autumn Woods floor (gold / rust vertex colour, low blue) stayed olive-yellow next to the
// white meadow, because seasonGround's recoloured multiplier was clamped to 8x and couldn't lift the blue channel to the
// snow target. Warm (red > green) ground under snow now uses the same target with a wider clamp. Looks down at the
// Autumn Woods floor near the central maple with everything but the terrain hidden (no trees / litter / grass), and at
// the meadow spawn (terrain only) to prove the green meadow ground is unchanged. Reports ground yellowness
// = mean((R + G) / 2 - B) of the lower-left ground area (HUD column excluded).
// Usage: node tests/winter-woods-ground.mjs [baseUrl]   (SHOT=prefix saves the views)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 600000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const got = {};
try {
  for (const theme of ['winter', 'autumn', 'summer']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&time=noon&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      // meadow spawn view, terrain only
      await page.evaluate(() => { const g = window.game; for (let i = 0; i < 60; i++) g.step(1 / 30); });
      await frames(page, 6);
      const hideRest = () => { const g = window.game; window.__hid = [];
        for (const c of g.scene.children) if (c.visible && c !== g.terrain.mesh && c !== g.sky && !c.isLight) { c.visible = false; window.__hid.push(c); } };
      await page.evaluate(hideRest); await frames(page, 4);
      const meadow = (await page.screenshot()).toString('base64');
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}-meadow.png` });
      // Autumn Woods: walk to the maple deepest in the biome and look down at the floor, terrain only
      await page.evaluate(() => {
        const g = window.game;
        for (const c of window.__hid ?? []) c.visible = true;
        const ms = g.flora.spots.filter((t) => t.name === 'maple');
        const cx = ms.reduce((a, t) => a + t.x, 0) / ms.length, cz = ms.reduce((a, t) => a + t.z, 0) / ms.length;
        const s = ms.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
        g.player.teleport(s.x + 2.5, s.z + 2.5); for (let i = 0; i < 240; i++) g.step(1 / 30);
        g.rig.locked = true; g.camera.position.set(s.x + 3, s.h + 3.2, s.z + 3); g.camera.lookAt(s.x - 1.5, s.h, s.z - 1.5);
      });
      await frames(page, 6);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}-woods-full.png` });
      await page.evaluate(hideRest); await frames(page, 4);
      const woods = (await page.screenshot()).toString('base64');
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}-woods-terrain.png` });
      const measure = (b64) => page.evaluate(async (b64) => {
        const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0);
        const d = x.getImageData(0, Math.floor(im.height * 0.45), Math.floor(im.width * 0.7), Math.floor(im.height * 0.53)).data;
        let y = 0, n = 0; const rgb = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) { y += (d[i] + d[i + 1]) / 2 - d[i + 2]; rgb[0] += d[i]; rgb[1] += d[i + 1]; rgb[2] += d[i + 2]; n++; }
        return { yellow: +(y / n).toFixed(1), rgb: rgb.map((v) => Math.round(v / n)) };
      }, b64);
      got[theme] = { woods: await measure(woods), meadow: await measure(meadow) };
      console.log(theme, JSON.stringify(got[theme]));
      ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  const w = got.winter, a = got.autumn, s = got.summer;
  // before the fix (terrain only, iPad): winter woods floor yellowness 40.1 (olive-yellow), after 0.3 (snow-white);
  // autumn 114.3, summer 102.6 unchanged; winter meadow 23.5 unchanged
  ok('winter Autumn Woods floor is snow-white (yellowness < 8)', w.woods.yellow < 8, String(w.woods.yellow));
  ok('autumn Autumn Woods floor keeps its gold (yellowness > 90)', a.woods.yellow > 90, String(a.woods.yellow));
  ok('summer Autumn Woods floor keeps its colour (yellowness > 80)', s.woods.yellow > 80, String(s.woods.yellow));
  ok('winter meadow ground still reads as frosted grass, not recoloured (yellowness 15..32)', w.meadow.yellow > 15 && w.meadow.yellow < 32, String(w.meadow.yellow));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
