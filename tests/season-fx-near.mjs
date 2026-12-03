// Polish Dec 3: seasonal drifting fx (winter snowflakes, autumn leaves, spring petals) were 0.35 m flat squares; one
// drifting right past the camera filled a big slice of the iPad screen as a white / orange card. Now each one shrinks
// away inside ~2.5 m of the camera, and snow is a small six-sided flake. The test freezes the fx, parks one 1.1 m in
// front of the lens (lower left of the view) and diffs the screen against the same frame with it parked far away.
// Usage: node tests/season-fx-near.mjs [baseUrl] [--themes=winter,autumn] [--out=prefix]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const themes = (process.argv.find((a) => a.startsWith('--themes=')) ?? '--themes=winter,autumn').slice(9).split(',');
const out = (process.argv.find((a) => a.startsWith('--out=')) ?? '--out=').slice(6);
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  for (const theme of themes) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage(); page.setDefaultTimeout(180000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&whatsnew=0&weather=clear&date=2026-12-03`);
    await page.waitForFunction(() => window.game?.ready);
    const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
    // freeze the fx and park flake 0 (dist = metres in front of the camera, offset to the lower left)
    const park = (dist) => page.evaluate((dist) => {
      const g = window.game, d = g.dress, cam = g.camera; g.timeOfDay && (g.timeOfDay.paused = true);
      for (const f of d.fx) { f.vx = f.vy = f.vz = 0; f.y = g.player.position.y + 400; f.x = g.player.position.x; f.z = g.player.position.z; } // out of view, no respawn
      if (dist === null) return null; // all out of view
      const f = d.fx[0]; const v = cam.position.clone();
      const fwd = cam.getWorldDirection(cam.position.clone()), right = fwd.clone().cross(cam.up).normalize(), up = right.clone().cross(fwd);
      v.addScaledVector(fwd, dist).addScaledVector(right, -0.28 * dist).addScaledVector(up, -0.12 * dist);
      Object.assign(f, { x: v.x, y: v.y, z: v.z, ph: 0.9 });
      const p = v.clone().project(cam);
      return { n: d.fx.length, kind: d.fxKind, sx: Math.round((p.x + 1) / 2 * innerWidth), sy: Math.round((1 - p.y) / 2 * innerHeight) };
    }, dist);
    const scaleOf0 = () => page.evaluate(() => { const m = window.game.dress.fxMesh.instanceMatrix.array; return +Math.hypot(m[0], m[1], m[2]).toFixed(4); });
    const shot = async () => (await page.screenshot()).toString('base64');
    await park(null); await frames(30); const b = await shot(); // reference: every fx out of view (after settling)
    await frames(4); const b2 = await shot(); // same again: wind sway / animation noise floor
    const near = await park(1.1); await frames(4); const sNear = await scaleOf0(); const a = await shot();
    if (out) await page.screenshot({ path: `${out}-${theme}.png` });
    const mid = await park(6); await frames(4); const sMid = await scaleOf0();
    const cmp = (a, b) => page.evaluate(async ([a, b, sx, sy]) => {
      const load = async (s) => { const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height); };
      const A = await load(a), B = await load(b); const W = A.width, H = A.height; let n = 0, tot = 0;
      for (let y = Math.max(0, sy - 220); y < Math.min(H, sy + 220); y++) for (let x = Math.max(0, sx - 220); x < Math.min(W, sx + 220); x++) {
        const i = (y * W + x) * 4; tot++;
        if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 60) n++;
      }
      return { px: n, pct: +((100 * n) / (W * H)).toFixed(2) };
    }, [a, b, near.sx, near.sy]);
    const raw = await cmp(a, b), noise = await cmp(b2, b);
    const diff = { px: raw.px - noise.px, pct: +(raw.pct - noise.pct).toFixed(2), raw: raw.pct, noise: noise.pct };
    console.log(theme, JSON.stringify({ near, scaleNear: sNear, scaleAt6m: sMid, changedPx: diff }));
    ok(`${theme}: fx particles present (kind ${near.kind}, ${near.n})`, near.n > 0);
    ok(`${theme}: a flake 1.1 m from the lens covers <0.5% of the screen (minus noise)`, diff.pct < 0.5, JSON.stringify(diff));
    ok(`${theme}: flakes 6 m away keep full size`, sMid > 0.1, String(sMid));
    ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
