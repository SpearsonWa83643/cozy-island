// Polish Dec 5: the winter snow drifts near spawn were one flattened sphere placed level on sloped ground, so on a
// slope one side floated above the snow-dusted grass and showed a hard polygon rim (read as paper discs / stepping
// stones). They now tilt to the ground's slope, sink their rim slightly and are a lumpy cluster of 3-4 mounds.
// Measures, per drift, how far its lower rim floats above the terrain (max over rim vertices), winter, iPad view.
// Usage: node tests/snow-drifts.mjs [baseUrl]   (SHOT=/path/prefix saves a spawn screenshot)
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
    await page.goto(base + '?webgl&q=low&touch=1&theme=winter&time=noon&weather=clear&whatsnew=0');
    await page.waitForFunction(() => window.game?.ready);
    const m = await page.evaluate(() => {
      const g = window.game; for (let i = 0; i < 40; i++) g.step(1 / 30);
      const kids = g.dress.group.children.filter((o) => o.isInstancedMesh);
      const mesh = kids.find((o) => o.name === 'snowDrifts') ?? kids.find((o) => !o.castShadow && o.count === 14);
      if (!mesh) return null;
      // the drift's outline: vertices on the outer ring (>= 85% of the furthest horizontal reach)
      const pos = mesh.geometry.attributes.position; let maxR = 0;
      const rr = (i) => Math.hypot(pos.getX(i), pos.getZ(i));
      for (let i = 0; i < pos.count; i++) maxR = Math.max(maxR, rr(i));
      const M = new mesh.matrixWorld.constructor(), v = new mesh.position.constructor();
      const gaps = [];
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, M); M.premultiply(mesh.matrixWorld); let worst = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          if (rr(i) < maxR * 0.85) continue;
          v.fromBufferAttribute(pos, i).applyMatrix4(M); worst = Math.max(worst, v.y - g.heightAt(v.x, v.z));
        }
        gaps.push(worst);
      }
      gaps.sort((a, b) => a - b);
      return { n: mesh.count, verts: pos.count, maxGap: +gaps[gaps.length - 1].toFixed(3), medGap: +gaps[gaps.length >> 1].toFixed(3), floating: gaps.filter((x) => x > 0.04).length };
    });
    console.log(JSON.stringify(m));
    if (process.env.SHOT) {
      await page.evaluate(() => { const g = window.game; g.rig.pitch = -0.15; g.rig.distance = 12; for (let i = 0; i < 20; i++) g.step(1 / 30); });
      await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.SHOT}.png` });
    }
    ok('drift mesh found (14 drifts)', m?.n === 14, String(m?.n));
    ok('no drift rim floats above the ground (max gap < 0.04 m)', m && m.maxGap < 0.04, String(m?.maxGap));
    ok('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally { await ctx.close().catch(() => {}); }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
