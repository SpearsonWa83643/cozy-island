// Polish Dec 6: under winter snow the tall meadow / alpine flowers (sunflowers, lupines, foxgloves) kept their full
// summer blooms (bright yellow sunflower heads, purple / pink lupine spikes standing in the snow). Their bloom parts now
// dry to a faded seed-head tan under snow (shared snowK); summer is unchanged. Frames the nearest sunflower and lupine
// to spawn from ~4 m, isolates each plant's pixels (diff with that one instance hidden, inside its projected box) and reports, over its non-green pixels (blooms, not stems / grass), the share in bloom colours (saturated yellow / purple-pink) and the mean
// saturation (HSV S, 0-100) and mean colour. Usage: node tests/winter-blooms.mjs [baseUrl]   (SHOT=prefix)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 420000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const got = {};
try {
  for (const theme of ['winter', 'summer']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&time=noon&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      for (const kind of ['sunflower', 'lupine']) {
        await page.evaluate((kind) => {
          const g = window.game; for (let i = 0; i < 30; i++) g.step(1 / 30);
          const p = g.player.position;
          const s = g.flora.spots.filter((t) => t.name === kind && g.flora.findInstance(kind, t.x, t.z)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
          const top = kind === 'sunflower' ? 1.3 : 0.8;
          const cx = s.x + 3.4, cz = s.z + 2.2, cy = s.h + top + 0.5; // ~4 m: past the near-lens dither
          g.player.teleport(s.x + 7, s.z - 9); // off the camera→plant line (no occlusion dither) for (let i = 0; i < 3; i++) g.step(1 / 60);
          g.rig.locked = true; g.camera.position.set(cx, cy, cz); g.camera.lookAt(s.x, s.h + top * 0.75, s.z);
          for (const f of g.particles.fields) f.mesh.count = 0; if (g.dress.fxMesh) g.dress.fxMesh.visible = false;
          g.camera.updateMatrixWorld(); const V = g.camera.position.clone(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) for (const dy of [0, top + 0.3]) {
            V.set(s.x + dx, s.h + dy, s.z + dz).project(g.camera);
            const px = (V.x + 1) / 2 * innerWidth, py = (1 - V.y) / 2 * innerHeight; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
          window.__bloom = s; window.__box = [x0, y0, x1, y1].map(Math.round);
        }, kind);
        await frames(page, 4);
        const a = (await page.screenshot()).toString('base64');
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${theme}-${kind}.png` });
        await page.evaluate((kind) => { const t = window.__bloom; const hit = window.game.flora.findInstance(kind, t.x, t.z);
          window.__bloomHit = [hit.mesh, hit.index, hit.base.clone()];
          hit.mesh.setMatrixAt(hit.index, hit.base.clone().makeScale(0, 0, 0)); hit.mesh.instanceMatrix.needsUpdate = true; }, kind);
        await frames(page, 4);
        const b = (await page.screenshot()).toString('base64');
        await page.evaluate(() => { const [m, i, base] = window.__bloomHit; m.setMatrixAt(i, base); m.instanceMatrix.needsUpdate = true; window.game.rig.locked = false; });
        const box = await page.evaluate(() => window.__box);
        const m = await page.evaluate(async ([a, b, box]) => {
          const load = async (s) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
          const A = await load(a), B = await load(b); let n = 0, S = 0, r = 0, g = 0, bl = 0, vivid = 0;
          const W = Math.round(A.length / 4 / innerHeight);
          for (let i = 0; i < A.length; i += 4) {
            const px = (i / 4) % W, py = Math.floor(i / 4 / W); if (px < box[0] || px > box[2] || py < box[1] || py > box[3]) continue;
            if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) <= 40) continue;
            if (A[i + 1] > Math.max(A[i], A[i + 2]) + 8) continue; // green stems / swaying grass: not bloom
            const mx = Math.max(A[i], A[i + 1], A[i + 2]), mn = Math.min(A[i], A[i + 1], A[i + 2]); const s = mx ? (mx - mn) / mx : 0;
            n++; S += s; r += A[i]; g += A[i + 1]; bl += A[i + 2];
            // bloom colour: summer sunflower yellow (hue 40-70°) or lupine / foxglove purple-pink (230-340°), saturated
            const R = A[i], G = A[i + 1], Bc = A[i + 2], dd = mx - mn; let hue = 0;
            if (dd > 0) hue = mx === R ? 60 * (((G - Bc) / dd + 6) % 6) : mx === G ? 60 * ((Bc - R) / dd + 2) : 60 * ((R - G) / dd + 4);
            if (s > 0.4 && mx > 90 && ((hue >= 40 && hue <= 70) || (hue >= 230 && hue <= 340))) vivid++;
          }
          return { px: n, sat: n ? +(S / n * 100).toFixed(1) : 0, vivid: n ? +(vivid / n * 100).toFixed(1) : 0, rgb: n ? [r, g, bl].map((v) => Math.round(v / n)) : [] };
        }, [a, b, box]);
        got[`${theme}-${kind}`] = m; console.log(theme, kind, JSON.stringify(m));
      }
      ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
  for (const kind of ['sunflower', 'lupine']) {
    const w = got[`winter-${kind}`], s = got[`summer-${kind}`];
    ok(`${kind}: plant found in both themes (> 200 px)`, w.px > 200 && s.px > 200, `${w.px} / ${s.px}`);
    // before the fix (winter): sunflower 81.7%, lupine 43.8%; after 21.6% / 0% (the sunflower box also holds the yellow
    // seed pickup at its foot and whatever the hidden plant uncovers, so it never reaches 0)
    const max = kind === 'sunflower' ? 40 : 6;
    ok(`${kind}: winter blooms dried (bloom-colour px < ${max}%)`, w.vivid < max, `${w.vivid}% (summer ${s.vivid}%)`);
  }
  ok('summer sunflower still in bloom (> 12% bloom-colour px)', got['summer-sunflower'].vivid > 12, String(got['summer-sunflower'].vivid));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
