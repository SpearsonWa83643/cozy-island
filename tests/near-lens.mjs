// Polish Dec 5: a tree trunk / palm / bush right beside the camera (not on the camera→player line, which already
// dithered) filled a big slice of the iPad view, e.g. the palm trunk across the bottom of the Tropical Beach view.
// Flora now also dithers out within ~1.8 m of the lens. Camera placed 1.6 m from the nearest meadow oak's trunk,
// the oak ~35° off-axis; measures the share of the frame that oak covers (pixel diff with that one instance hidden).
// Usage: node tests/near-lens.mjs [baseUrl]   (SHOT=prefix saves the view)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 300000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
  try {
    const page = await ctx.newPage(); page.setDefaultTimeout(180000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '?webgl&q=low&touch=1&theme=summer&time=noon&weather=clear&whatsnew=0');
    await page.waitForFunction(() => window.game?.ready);
    const setup = await page.evaluate(() => {
      const g = window.game; for (let i = 0; i < 30; i++) g.step(1 / 30);
      const p = g.player.position;
      const oaks = g.flora.spots.filter((s) => s.name === 'oak').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const t = oaks[0];
      // look along +dir from a point 1.3 m behind and 0.9 m to the side of the trunk; the player stands far behind us
      const dx = t.x - p.x, dz = t.z - p.z, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
      const cx = t.x - fx * 1.3 + fz * 0.9, cz = t.z - fz * 1.3 - fx * 0.9, cy = t.h + 1.6;
      g.rig.locked = true; g.camera.position.set(cx, cy, cz); g.camera.lookAt(cx + fx * 10, cy - 0.6, cz + fz * 10);
      g.player.teleport(cx - fx * 12, cz - fz * 12);
      for (let i = 0; i < 3; i++) g.step(1 / 60);
      g.camera.position.set(cx, cy, cz); g.camera.lookAt(cx + fx * 10, cy - 0.6, cz + fz * 10);
      for (const f of g.particles.fields) f.mesh.count = 0;
      window.__nearOak = t;
      return { tree: [t.x.toFixed(1), t.z.toFixed(1)], dist: Math.hypot(cx - t.x, cy - (t.h + 1.6), cz - t.z).toFixed(2) };
    });
    console.log(JSON.stringify(setup));
    const shot = async () => { await frames(page, 4); return (await page.screenshot()).toString('base64'); };
    const a = await shot();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}.png` });
    await page.evaluate(() => { const t = window.__nearOak; const hit = window.game.flora.findInstance('oak', t.x, t.z);
      hit.mesh.setMatrixAt(hit.index, hit.base.clone().makeScale(0, 0, 0)); hit.mesh.instanceMatrix.needsUpdate = true; });
    const b = await shot();
    const cover = await page.evaluate(async ([a, b]) => {
      const load = async (s) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
      const A = await load(a), B = await load(b); let n = 0;
      for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 30) n++;
      return +(n / (A.length / 4) * 100).toFixed(1);
    }, [a, b]);
    console.log('oak cover %', cover);
    ok(`near oak covers little of the frame (< ${process.env.COVER_MAX ?? 14}%)`, cover < Number(process.env.COVER_MAX ?? 14), `${cover}%`);
    ok('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally { await ctx.close().catch(() => {}); }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
