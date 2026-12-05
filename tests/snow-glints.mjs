// Polish Dec 5: the terrain's snow / sand glints hashed their 3D cell as hash(cell.xz + cell.y), so on a slope every
// cell along x + y = const / z + y = const shared one value and the glints lined up into dotted white diagonal streaks
// down Alpine Peak (looked like rain or scratches on the snow). Now a sin-free 3D hash, so glints scatter.
// Alpine slope (summer theme so no seasonal fx, noon, clear, iPad, ambient particles off): glint pixels (near-white
// on the slope) and their "streakiness" = the strongest autocorrelation of the glint mask at 8-20 px offsets (past one glint fleck), as a
// multiple of the glint density (1 = random scatter). Usage: node tests/snow-glints.mjs [baseUrl]   (SHOT=prefix)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 300000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
  try {
    const page = await ctx.newPage(); page.setDefaultTimeout(180000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '?webgl&q=low&touch=1&theme=summer&time=noon&weather=clear&whatsnew=0');
    await page.waitForFunction(() => window.game?.ready);
    await page.evaluate(() => {
      const g = window.game; g.player.teleport(-6, -22, 3.3); for (let i = 0; i < 60; i++) g.step(1 / 60);
      g.rig.yaw = -0.2; g.rig.pitch = 0.3; g.rig.distance = 10;
      g.rig.target.copy(g.player.position).setY(g.player.position.y + 1.1); g.rig.apply();
      for (let i = 0; i < 3; i++) g.step(1 / 60);
      for (const f of g.particles.fields) f.mesh.count = 0; g.player.mesh && (g.player.mesh.visible = false);
    });
    await page.evaluate(() => new Promise((r) => { let k = 0; const f = () => (++k >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const clip = { x: 40, y: 120, width: 700, height: 440 };
    const buf = await page.screenshot({ clip });
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}.png` });
    const m = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const w = img.width, h = img.height; const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, w, h).data; const M = new Uint8Array(w * h); let n = 0;
      // a glint: a near-white pixel clearly brighter than the snow 4 px to each side (sunlit snow itself is < ~205)
      const mn = (i) => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      for (let y = 0; y < h; y++) for (let xx = 4; xx < w - 4; xx++) {
        const i = y * w + xx, v = mn(i);
        if (v >= 215 && v - (mn(i - 4) + mn(i + 4)) / 2 > 22) { M[i] = 1; n++; }
      }
      const p = n / (w * h); let best = 0, at = '';
      for (let dy = -20; dy <= 20; dy++) for (let dx = 0; dx <= 20; dx++) {
        const cheb = Math.max(Math.abs(dx), Math.abs(dy)); if (cheb < 8 || (dx === 0 && dy < 0)) continue;
        let hit = 0;
        for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let xx = 0; xx < w - dx; xx++) if (M[y * w + xx] && M[(y + dy) * w + xx + dx]) hit++;
        const cc = n ? hit / n : 0; if (cc > best) { best = cc; at = `${dx},${dy}`; }
      }
      return { glintPx: n, density: +p.toFixed(4), peak: +best.toFixed(3), at, streak: p ? +(best / p).toFixed(1) : 0 };
    }, buf.toString('base64'));
    console.log(JSON.stringify(m));
    ok('glints still present on the snow (> 150 px)', m.glintPx > 150, String(m.glintPx));
    ok(`glints scattered, not streaked (streakiness < ${process.env.STREAK_MAX ?? 6})`, m.streak < Number(process.env.STREAK_MAX ?? 6), `${m.streak}x at ${m.at}`);
    ok('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally { await ctx.close().catch(() => {}); }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
