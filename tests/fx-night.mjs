// Polish Dec 3: unlit drifting snow (theme snowflakes, weather snowfall, alpine snow) glowed pure white at night
// against the dark ground. They now take a moonlit blue-grey tint at night (Sky `nightTint`, 1 by day).
// Winter theme, iPad viewport: parks one theme snowflake 4 m in front of the camera and reads its brightest pixel
// at noon and at night. Usage: node tests/fx-night.mjs [baseUrl]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const got = {};
try {
  for (const time of ['noon', 'night']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage(); page.setDefaultTimeout(180000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + `?webgl&q=low&touch=1&theme=winter&time=${time}&weather=clear&whatsnew=0&date=2026-12-03`);
    await page.waitForFunction(() => window.game?.ready);
    const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
    const pt = await page.evaluate(() => {
      const g = window.game, d = g.dress, cam = g.camera;
      for (const f of d.fx) { f.vx = f.vy = f.vz = 0; f.y = g.player.position.y + 400; f.x = g.player.position.x; f.z = g.player.position.z; }
      const fwd = cam.getWorldDirection(cam.position.clone()), right = fwd.clone().cross(cam.up).normalize(), up = right.clone().cross(fwd);
      const v = cam.position.clone().addScaledVector(fwd, 4).addScaledVector(right, -1.2).addScaledVector(up, 0.4);
      Object.assign(d.fx[0], { x: v.x, y: v.y, z: v.z, ph: 0 });
      const p = v.clone().project(cam);
      return { sx: Math.round((p.x + 1) / 2 * innerWidth), sy: Math.round((1 - p.y) / 2 * innerHeight) };
    });
    await frames(6);
    const buf = await page.screenshot({ clip: { x: pt.sx - 6, y: pt.sy - 6, width: 12, height: 12 } });
    const m = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, img.width, img.height).data; let best = 0;
      for (let i = 0; i < d.length; i += 4) best = Math.max(best, (d[i] + d[i + 1] + d[i + 2]) / 3);
      return Math.round(best);
    }, buf.toString('base64'));
    got[time] = m; console.log(time, 'flake brightest px', m, JSON.stringify(pt));
    ok(`${time}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  ok('noon: snowflake still bright white (>195)', got.noon > 195, String(got.noon));
  ok('night: snowflake dimmed to a moonlit grey (<170)', got.night < 170, String(got.night));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
