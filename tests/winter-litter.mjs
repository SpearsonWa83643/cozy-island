// Polish Dec 7: under winter snow the Autumn Woods floor stayed carpeted in bright orange / red fallen leaves, and
// orange leaves kept falling from the (now frosted) maples. Under snow ~80% of the litter is buried and only a few late
// leaves fall; autumn is unchanged. Looks down at the Autumn Woods floor near a maple (falling-leaf particles hidden for
// the floor shot) and reports the share of saturated orange / red / gold px in the ground view, plus the live falling-leaf count.
// Usage: node tests/winter-litter.mjs [baseUrl]   (SHOT=prefix saves the views)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const got = {};
try {
  for (const theme of ['winter', 'autumn']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&time=noon&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      // walk into the Autumn Woods (the maple deepest in the biome) and let the leaf field settle
      await page.evaluate(() => {
        const g = window.game; for (let i = 0; i < 30; i++) g.step(1 / 30);
        const ms = g.flora.spots.filter((t) => t.name === 'maple');
        const cx = ms.reduce((a, t) => a + t.x, 0) / ms.length, cz = ms.reduce((a, t) => a + t.z, 0) / ms.length;
        const s = ms.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
        window.__m = s; g.player.teleport(s.x + 2.5, s.z + 2.5); for (let i = 0; i < 240; i++) g.step(1 / 30);
      });
      await frames(page, 30);
      const falling = await page.evaluate(() => { // falling leaves actually drawn (non-zero scale) around the player
        const f = window.game.particles.fields.find((f) => f.cfg.name === 'leaves'); if (!f || !f.mesh.visible) return 0;
        const m = new f.mesh.instanceMatrix.array.constructor(16); let n = 0;
        for (let i = 0; i < f.mesh.count; i++) { const a = f.mesh.instanceMatrix.array; const sx = Math.hypot(a[i * 16], a[i * 16 + 1], a[i * 16 + 2]); if (sx > 0.01) n++; }
        return n; });
      await page.evaluate(() => {
        const g = window.game, s = window.__m;
        for (const f of g.particles.fields) f.mesh.count = 0; if (g.dress.fxMesh) g.dress.fxMesh.visible = false;
        g.rig.locked = true; g.camera.position.set(s.x + 3, s.h + 3.2, s.z + 3); g.camera.lookAt(s.x - 1.5, s.h, s.z - 1.5);
      });
      await frames(page, 6);
      const buf = await page.screenshot();
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}.png` });
      await page.evaluate(() => { window.game.rig.locked = false; });
      const m = await page.evaluate(async (b64) => {
        const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0);
        const y0 = Math.floor(im.height * 0.45), d = x.getImageData(0, y0, Math.floor(im.width * 0.7), im.height - y0).data; // skip HUD column
        let n = 0, warm = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2]; const mx = Math.max(R, G, B), mn = Math.min(R, G, B), dd = mx - mn; n++;
          if (!dd || mx < 90 || dd / mx < 0.45) continue;
          const hue = mx === R ? 60 * (((G - B) / dd + 6) % 6) : mx === G ? 60 * ((B - R) / dd + 2) : 60 * ((R - G) / dd + 4);
          if (hue <= 55 || hue >= 345) warm++;
        }
        return +(100 * warm / n).toFixed(2);
      }, buf.toString('base64'));
      got[theme] = { warmPct: m, falling }; console.log(theme, JSON.stringify(got[theme]));
      ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  const w = got.winter, a = got.autumn;
  ok('autumn floor still leafy (> 1.5% warm px)', a.warmPct > 1.5, String(a.warmPct));
  // before the fix (winter): 2.28% warm px (red / orange leaves dotted over the snowy floor), 67 falling leaves; after 0.70% / 19
  // (the autumn theme's whole ground is orange, so autumn reads ~91% and only proves the litter / ground are untouched)
  ok('winter floor mostly buried (warm px < 1.4%)', w.warmPct < 1.4, `${w.warmPct}% (autumn ${a.warmPct}%)`);
  ok('winter: fewer falling leaves than autumn (< 40%)', w.falling >= 0 && w.falling < a.falling * 0.4, `${w.falling} vs ${a.falling}`);
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
