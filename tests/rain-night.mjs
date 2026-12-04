// Polish Dec 4: the remaining unlit weather / ambient fx (rain streaks, marsh mist, dust motes) glowed at night the way
// snow did before Dec 3. They now take the Sky `nightTint` too (rain keeps its runtime theme tint via materialColor).
// Spring rain, iPad viewport: parks a swatch drawn with the real rain material (a scaled-up streak, 0.5 opacity) 3 m in
// front of the lens and reads its mean brightness at noon and at night, plus the mean brightness rain streaks add
// across the upper view (screenshot with rain vs with the rain field emptied). Usage: node tests/rain-night.mjs [baseUrl]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const got = {};
const lumOf = (page, buf) => page.evaluate(async (b64) => {
  const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
  const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, img.width, img.height).data; const out = new Array(d.length / 4);
  for (let i = 0; i < d.length; i += 4) out[i / 4] = (d[i] + d[i + 1] + d[i + 2]) / 3;
  return out;
}, buf.toString('base64'));
const mean = (v) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
try {
  for (const time of ['noon', 'night']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=spring&time=${time}&weather=rain&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
      await page.evaluate(() => { const g = window.game; for (let i = 0; i < 40; i++) g.step(1 / 30); g.rig.pitch = -0.05; g.rig.distance = 12; for (let i = 0; i < 10; i++) g.step(1 / 30);
        // only the rain moves between the streak shots: park the theme petals and the other particle fields
        g.dress.petalsHidden = true; for (const f of g.particles.fields) if (f.cfg.name !== 'rain') f.mesh.count = 0; });
      await frames(6);
      // 1) streaks across the upper view
      const clip = { x: 0, y: 0, width: 1194, height: 420 };
      const a = await lumOf(page, await page.screenshot({ clip }));
      const n0 = await page.evaluate(() => { const f = window.game.particles.fields.find((f) => f.cfg.name === 'rain'); const n = f.mesh.count; f.mesh.count = 0; return n; });
      await frames(3);
      const b = await lumOf(page, await page.screenshot({ clip }));
      const add = []; for (let i = 0; i < a.length; i++) if (a[i] - b[i] > 10) add.push(a[i] - b[i]);
      // 2) swatch with the real rain material, parked in front of the lens (rain field still empty)
      const pt = await page.evaluate(() => {
        const g = window.game, f = g.particles.fields.find((f) => f.cfg.name === 'rain'), cam = g.camera;
        const sw = new f.mesh.constructor(f.mesh.geometry, f.mesh.material, 1); sw.frustumCulled = false; sw.name = 'test-rain-swatch';
        const fwd = cam.getWorldDirection(cam.position.clone()); const v = cam.position.clone().addScaledVector(fwd, 3);
        sw.position.copy(v); sw.quaternion.copy(cam.quaternion); sw.scale.set(60, 1.2, 1); g.scene.add(sw); window.__sw = sw;
        const p = v.clone().project(cam); return { sx: Math.round((p.x + 1) / 2 * innerWidth), sy: Math.round((1 - p.y) / 2 * innerHeight) };
      });
      await frames(4);
      const sc = { x: pt.sx - 8, y: pt.sy - 8, width: 16, height: 16 };
      const s1 = mean(await lumOf(page, await page.screenshot({ clip: sc })));
      await page.evaluate(() => { window.__sw.visible = false; });
      await frames(3);
      const s0 = mean(await lumOf(page, await page.screenshot({ clip: sc })));
      got[time] = { swatch: Math.round(s1), behind: Math.round(s0), add: Math.round(mean(add)), px: add.length, bg: Math.round(mean(b)) };
      console.log(time, JSON.stringify(got[time]), '(swatch = rain material over the scene; add = mean lum a streak adds)');
      ok(`${time}: rain streaks drawn (${add.length} px)`, add.length > 200);
      ok(`${time}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await page.evaluate((n) => { window.game.particles.fields.find((f) => f.cfg.name === 'rain').mesh.count = n; }, n0);
    } finally { await ctx.close().catch(() => {}); }
  }
  const lift = (t) => got[t].swatch - got[t].behind;
  ok('noon: rain swatch still a light grey-blue (>150)', got.noon.swatch > 150, String(got.noon.swatch));
  ok(`night: rain lifts the dark scene by <${process.env.NIGHT_MAX ?? 100} (moonlit, not glowing)`, lift('night') < Number(process.env.NIGHT_MAX ?? 100), String(lift('night')));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
