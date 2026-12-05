// Polish Dec 5: seasonal props scattered around spawn (snowmen, hay bales, umbrellas, sunflowers, blossom saplings)
// ignored the island's own plants, so a meadow sunflower stalk could stand right through a snowman and props sat
// inside bushes / tree trunks. Dress now re-draws a spot that lands on a plant (or on another prop of its kind).
// Counts solid props (shadow-casting dress instances placed by scatterAround) whose footprint overlaps a plant's
// (0.45 x its AO radius) for the live themes. Usage: node tests/dress-clear.mjs [baseUrl]
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TEST_TIMEOUT_MS ?? 400000));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  for (const theme of ['winter', 'autumn', 'summer', 'spring']) {
    const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1, hasTouch: true });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(180000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + `?webgl&q=low&touch=1&theme=${theme}&time=noon&weather=clear&whatsnew=0`);
      await page.waitForFunction(() => window.game?.ready);
      const m = await page.evaluate(() => {
        const g = window.game; const ao = g.flora.aoPoints;
        const M = new g.camera.matrixWorld.constructor(); const P = new g.camera.position.constructor();
        const Q = new g.camera.quaternion.constructor(); const S = new g.camera.position.constructor();
        let props = 0, hits = 0, pairs = 0; const meshes = [];
        for (const o of g.dress.group.children) {
          if (!o.isInstancedMesh || !o.castShadow || o.count < 2) continue;
          const pts = [];
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, M); M.decompose(P, Q, S); if (S.x === 0) continue; props++; pts.push([P.x, P.z, S.x]);
            if (ao.some((a) => Math.hypot(a.x - P.x, a.z - P.z) < a.r * 0.45 + 0.3 * S.x)) hits++;
          }
          for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 0.5) pairs++;
          meshes.push(pts.length);
        }
        return { props, hits, pairs, meshes };
      });
      console.log(theme, JSON.stringify(m));
      ok(`${theme}: props present`, m.props >= 6, String(m.props));
      ok(`${theme}: no prop inside a plant`, m.hits === 0, `${m.hits} of ${m.props}`);
      ok(`${theme}: no stacked props (< 0.5 m apart)`, m.pairs === 0, String(m.pairs));
      ok(`${theme}: no errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } finally { await ctx.close().catch(() => {}); }
  }
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
