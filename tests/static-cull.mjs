// Static-sphere culling (polish Nov 29): the cave-mouth bats and the Blossom Isle hot-spring steam get one fixed
// bounding sphere each and are frustum-culled after the first frames. Checks culling is on, and that over many
// seconds every instance (with its size) stays inside its sphere, so nothing can pop out while on screen.
// Winter theme (tallest steam), iPad viewport. Usage: node tests/static-cull.mjs [baseUrl]  (default: subpath-server on dist/)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0;
const ok = (name, c, info = '') => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'} ${name} ${info}`); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(300_000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?webgl&q=low&nonews&nosw&whatsnew=0&theme=winter`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.game?.ready === true, undefined, { timeout: 300_000 });
  // inside-sphere check for an instanced mesh: worst (distance + extent) - radius over all instances
  const probe = (args) => page.evaluate(([path, ext, steps]) => {
    const g = window.game; const im = path.split('.').reduce((o, k) => o[k], g);
    const M = g.scene.matrixWorld.constructor, m = new M(), V = g.player.position.constructor, p = new V(), s = new V(), q = new (g.camera.quaternion.constructor)();
    let worst = -1e9;
    for (let k = 0; k < steps; k++) {
      g.step(1 / 60);
      if (!im.visible || !im.boundingSphere) continue;
      const S = im.boundingSphere.clone().applyMatrix4(im.matrixWorld);
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); m.premultiply(im.matrixWorld); m.decompose(p, q, s); worst = Math.max(worst, p.distanceTo(S.center) + ext * Math.max(s.x, s.y, s.z) - S.radius); }
    }
    return { culled: im.frustumCulled, visible: im.visible, worst: +worst.toFixed(2), r: im.boundingSphere?.radius };
  }, args);
  // bats: walk near the cave mouth
  await page.evaluate(() => { const g = window.game, M = g.cave.mouth, D = g.cave.dir; g.player.teleport(M.x + D.x * 12, M.z + D.z * 12, 0); for (let i = 0; i < 10; i++) g.step(1 / 60); });
  const bats = await probe(['cave.outBats', 0.6, 600]);
  ok('cave bats: culled with a static sphere', bats.culled && bats.visible, JSON.stringify(bats));
  ok('cave bats: stay inside their sphere (10 s)', bats.worst < 0, JSON.stringify(bats));
  // steam: Blossom Isle hot spring
  const fs = () => page.evaluate(() => window.game.islets.floraStats[0]);
  const s0 = (await fs()).spring;
  await page.evaluate(([x, z]) => window.game.player.teleport(x + 6, z + 6, 0), [s0.x, s0.z]);
  for (let i = 0; i < 80 && (await page.evaluate(() => window.game.islets.stats[0].state)) !== 'ready'; i++) { await page.waitForTimeout(250); await page.evaluate(() => { for (let k = 0; k < 4; k++) window.game.step(1 / 60); }); }
  for (let i = 0; i < 60 && !(await fs()).built; i++) await page.evaluate(() => { for (let k = 0; k < 2; k++) window.game.step(1 / 60); });
  const steam = await probe(['islets.list.0.flora.spring.steam', 0.42 * 1.3, 900]);
  ok('hot-spring steam: culled with a static sphere', steam.culled && steam.visible, JSON.stringify(steam));
  ok('hot-spring steam: puffs stay inside the sphere (15 s, winter)', steam.worst < 0, JSON.stringify(steam));
  ok('no page errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); }
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
