// Polish (Nov 30): no tree or cactus stands between the player and the starting camera at spawn (iPad viewport).
// Usage: node tests/spawn-view.mjs [baseUrl]   (default http://localhost:4181/cozy-island/ from tests/subpath-server.mjs)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let all = true; const ok = (n, c, x = '') => { all = all && c; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(Number(process.env.TEST_TIMEOUT_MS ?? 400000));
  await page.goto(base + '?webgl&nosw&whatsnew=0&weather=clear');
  await page.waitForFunction(() => window.game?.ready);
  const st = await page.evaluate(async () => {
    const g = window.game; await new Promise((res) => { let k = 0; const f = () => (++k >= 10 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const c = g.camera.position, p = g.player.position;
    const tall = new Set(['oak', 'blossom', 'birch', 'pine', 'snowpine', 'maple', 'palm', 'saguaro', 'deadtree', 'willow']);
    // tall plants whose trunk is within 1.2 m of the ground line from the player to the camera
    const vx = c.x - p.x, vz = c.z - p.z, L = Math.hypot(vx, vz);
    const blocking = g.flora.spots.filter((s) => tall.has(s.name)).filter((s) => {
      const dx = s.x - p.x, dz = s.z - p.z, along = (dx * vx + dz * vz) / L;
      return along > 0 && along < L && Math.abs(dx * vz - dz * vx) / L < 1.2;
    }).map((s) => s.name);
    return { blocking, cleared: g.flora.spawnViewCleared.map((s) => s.name), trees: g.flora.trees.length, yaw: g.rig.yaw };
  });
  ok('no tree or cactus between player and spawn camera', st.blocking.length === 0, JSON.stringify(st.blocking));
  ok('only a few plants cleared, all tall', st.cleared.length > 0 && st.cleared.length <= 3, JSON.stringify(st.cleared));
  ok('rig starts at the yaw Flora cleared for', Math.abs(st.yaw - 0.6) < 1e-6, String(st.yaw));
  console.log('trees with trunks', st.trees);
  await ctx.close();
} finally { await browser.close(); }
console.log(all ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED'); process.exit(all ? 0 : 1);
