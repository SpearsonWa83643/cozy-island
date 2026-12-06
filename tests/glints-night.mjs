// Polish Dec 6: the terrain's snow / sand glints were a flat emissive (0.8 on snow) that ignored the time of day, so
// at dusk and at night Alpine Peak was covered in pure-white square specks against the dark snow (each glint was a
// whole 7.7 cm grid cell, so up close they read as white confetti squares). Glints now follow daylight (Sky `glintU`: ~0.1 at golden hour,
// a faint moonlit 5% at night) and are round sparkles inside their cell (1.5x as many cells, same density). Winter, Alpine Peak, iPad landscape:
// counts glint pixels (much brighter than their 3 px ring) and their mean excess, at noon, dusk and night; theme fx,
// weather and particles hidden. Usage: node tests/glints-night.mjs [baseUrl]   (SHOT=prefix saves views)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const got = {};
try {
  for (const time of ['noon', 'dusk', 'night']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=winter&time=${time}&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
      await page.evaluate(() => {
        const g = window.game; g.player.teleport(-6, -22, 3.3);
        for (let i = 0; i < 90; i++) g.step(1 / 60);
        g.rig.yaw = -0.2; g.rig.pitch = 0.3; g.rig.distance = 10;
        g.rig.target.copy(g.player.position).setY(g.player.position.y + 1.1); g.rig.apply();
        for (let i = 0; i < 3; i++) g.step(1 / 60);
        if (g.dress.fxMesh) g.dress.fxMesh.visible = false; for (const f of g.particles.fields) f.mesh.count = 0;
        if (g.weather?.group) g.weather.group.visible = false;
      });
      await frames(6);
      // snow slope left of the player, clear of HUD buttons and the near rocks / pine
      const buf = await page.screenshot({ clip: { x: 80, y: 150, width: 480, height: 300 } });
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${time}.png` });
      const m = await page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const W = img.width, H = img.height, c = new OffscreenCanvas(W, H), x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, W, H).data; const L = (i, j) => { const k = (j * W + i) * 4; return (d[k] + d[k + 1] + d[k + 2]) / 3; };
        let n = 0, ex = 0, base = 0;
        for (let j = 3; j < H - 3; j++) for (let i = 3; i < W - 3; i++) {
          const ring = (L(i - 3, j) + L(i + 3, j) + L(i, j - 3) + L(i, j + 3)) / 4; base += ring;
          const e = L(i, j) - ring; if (e > 25) { n++; ex += e; }
        }
        const px = (W - 6) * (H - 6);
        return { glintPx: n, permille: +(n / px * 1000).toFixed(2), meanExcess: n ? +(ex / n).toFixed(1) : 0, energy: +(ex / px * 1000).toFixed(0), snowMean: +(base / px).toFixed(1) };
      }, buf.toString('base64'));
      got[time] = m; console.log(time, JSON.stringify(m));
      ok(`${time}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  ok('noon: snow still sparkles (glint px > 1‰)', got.noon.permille > 1, String(got.noon.permille));
  // glint energy = summed brightness excess of glint pixels per 1000 px. Before the fix: noon 290, dusk 460, night 593
  ok('night: glints faint (energy < 35% of noon)', got.night.energy < got.noon.energy * 0.35, `${got.night.energy} vs noon ${got.noon.energy}`);
  ok('night: each speck dimmer than a noon glint', got.night.meanExcess < got.noon.meanExcess, `${got.night.meanExcess} vs noon ${got.noon.meanExcess}`);
  ok('dusk: golden-hour glints softer than noon', got.dusk.energy < got.noon.energy, `${got.dusk.energy} vs noon ${got.noon.energy}`);
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
