// Polish Dec 7: in winter the green canopies frost to silver-sage (Dec 2), but the non-green ones (Meadow blossom pink,
// Autumn Woods maple orange / red / gold) only took 45% frost and stood out as saturated mauve / ochre blobs among the
// frosted oaks. Non-green canopy parts now take a heavier frost under snow (keeping a hint of their hue); summer is
// unchanged. Frames the nearest blossom and maple to spawn from ~7 m, isolates the tree's pixels (diff with that one
// instance hidden, inside its projected box) and reports mean HSV saturation and the share of saturated warm/pink px.
// Usage: node tests/winter-canopy.mjs [baseUrl]   (SHOT=prefix saves the framed views)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const KINDS = ['blossom', 'maple'];
const got = {};
try {
  for (const theme of ['winter', 'summer']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&time=noon&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      for (const kind of KINDS) {
        await page.evaluate((kind) => {
          const g = window.game; for (let i = 0; i < 30; i++) g.step(1 / 30);
          const p = g.player.position;
          const s = g.flora.spots.filter((t) => t.name === kind && g.flora.findInstance(kind, t.x, t.z)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
          g.player.teleport(s.x + 9, s.z - 9); for (let i = 0; i < 3; i++) g.step(1 / 60);
          const cx = s.x + 5.6, cz = s.z + 3.6, cy = s.h + 3.2; // ~6.7 m: past the near-lens dither, off the player line
          g.rig.locked = true; g.camera.position.set(cx, cy, cz); g.camera.lookAt(s.x, s.h + 2.6, s.z);
          for (const f of g.particles.fields) f.mesh.count = 0; if (g.dress.fxMesh) g.dress.fxMesh.visible = false;
          g.camera.updateMatrixWorld(); const V = g.camera.position.clone(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (const dx of [-2.2, 2.2]) for (const dz of [-2.2, 2.2]) for (const dy of [1.2, 5.6]) {
            V.set(s.x + dx, s.h + dy, s.z + dz).project(g.camera);
            const px = (V.x + 1) / 2 * innerWidth, py = (1 - V.y) / 2 * innerHeight; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
          window.__tree = s; window.__box = [Math.max(0, x0), Math.max(0, y0), Math.min(innerWidth, x1), Math.min(innerHeight, y1)].map(Math.round);
        }, kind);
        await frames(page, 4);
        const a = (await page.screenshot()).toString('base64');
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}-${kind}.png` });
        await page.evaluate((kind) => { const t = window.__tree; const hit = window.game.flora.findInstance(kind, t.x, t.z);
          window.__treeHit = [hit.mesh, hit.index, hit.base.clone()];
          hit.mesh.setMatrixAt(hit.index, hit.base.clone().makeScale(0, 0, 0)); hit.mesh.instanceMatrix.needsUpdate = true; }, kind);
        await frames(page, 4);
        const b = (await page.screenshot()).toString('base64');
        await page.evaluate(() => { const [m, i, base] = window.__treeHit; m.setMatrixAt(i, base); m.instanceMatrix.needsUpdate = true; window.game.rig.locked = false; });
        const box = await page.evaluate(() => window.__box);
        const m = await page.evaluate(async ([a, b, box]) => {
          const load = async (s) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
          const A = await load(a), B = await load(b); let n = 0, S = 0, warm = 0;
          const W = Math.round(A.length / 4 / innerHeight);
          for (let i = 0; i < A.length; i += 4) {
            const px = (i / 4) % W, py = Math.floor(i / 4 / W); if (px < box[0] || px > box[2] || py < box[1] || py > box[3]) continue;
            if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) <= 40) continue;
            const R = A[i], G = A[i + 1], Bc = A[i + 2];
            const mx = Math.max(R, G, Bc), mn = Math.min(R, G, Bc), dd = mx - mn; const s = mx ? dd / mx : 0;
            if (mx < 110) continue; // shaded trunk / underside: not the lit canopy
            let hue = 0; if (dd > 0) hue = mx === R ? 60 * (((G - Bc) / dd + 6) % 6) : mx === G ? 60 * ((Bc - R) / dd + 2) : 60 * ((R - G) / dd + 4);
            n++; S += s;
            if (s > 0.28 && (hue <= 55 || hue >= 290)) warm++;
          }
          return { px: n, sat: n ? +(S / n * 100).toFixed(1) : 0, warm: n ? +(warm / n * 100).toFixed(1) : 0 };
        }, [a, b, box]);
        got[`${theme}-${kind}`] = m; console.log(theme, kind, JSON.stringify(m));
      }
      ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  for (const kind of KINDS) {
    const w = got[`winter-${kind}`], s = got[`summer-${kind}`];
    ok(`${kind}: tree found in both themes (> 400 px)`, w.px > 400 && s.px > 400, `${w.px} / ${s.px}`);
    const max = Number(process.env.WARM_MAX ?? 25);
    ok(`${kind}: winter canopy frosted (saturated warm/pink px < ${max}%)`, w.warm < max, `${w.warm}% sat ${w.sat} (summer ${s.warm}% sat ${s.sat})`);
    ok(`${kind}: summer canopy keeps its colour (> 30% warm/pink px)`, s.warm > 30, String(s.warm));
  }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
