// Flyer wings (polish Nov 29): birds' and butterflies' left + right wings share one instanced mesh (right at 2i,
// left at 2i+1 mirrored by its matrix). Checks the left wing is the exact mirror of the right across the body's
// own centre plane, colours match per pair, counts follow setActive, and saves an iPad close-up of a butterfly.
// Usage: node tests/flyer-wings.mjs [baseUrl]  (default: subpath-server on dist/)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const shot = new URL('../screenshots/111-ipad-butterfly-wings.png', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0;
const ok = (name, c, info = '') => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'} ${name} ${info}`); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(300_000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?webgl&q=high&nonews&nosw&whatsnew=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.game?.ready === true, undefined, { timeout: 300_000 });
  const r = await page.evaluate(async () => {
    const g = window.game, F = g.fauna, T = window.THREE_NS;
    const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
    for (let i = 0; i < 10; i++) await frame();
    const M = F.birds.body.matrix.constructor, V = F.birds.body.position.constructor;
    const res = {};
    for (const [k, fl] of [['birds', F.birds], ['flies', F.flies]]) {
      const mb = new M(), mr = new M(), ml = new M(), inv = new M(), a = new V(), b = new V();
      const pos = fl.wings.geometry.getAttribute('position');
      let maxErr = 0, colOk = true; const ca = fl.body.instanceColor ? null : null;
      const c1 = new (F.birds.body.constructor === undefined ? Object : Object)();
      for (let i = 0; i < fl.active; i++) {
        fl.body.getMatrixAt(i, mb); fl.wings.getMatrixAt(2 * i, mr); fl.wings.getMatrixAt(2 * i + 1, ml); inv.copy(mb).invert();
        for (let v = 0; v < pos.count; v++) {
          // body-local: left vertex == right vertex with x negated (flap mirrored too)
          a.fromBufferAttribute(pos, v).applyMatrix4(mr).applyMatrix4(inv);
          b.fromBufferAttribute(pos, v).applyMatrix4(ml).applyMatrix4(inv);
          maxErr = Math.max(maxErr, Math.abs(a.x + b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
        }
        const x = fl.wings.instanceColor.array;
        for (let j = 0; j < 3; j++) if (x[6 * i + j] !== x[6 * i + 3 + j]) colOk = false;
      }
      res[k] = { active: fl.active, bodyCount: fl.body.count, wingCount: fl.wings.count, maxErr: +maxErr.toExponential(2), colOk, shadow: fl.wings.castShadow === fl.body.castShadow };
    }
    // close-up of the nearest live butterfly
    let best = -1, bd = 1e9; const p = g.player.position;
    for (let i = 0; i < F.flies.active; i++) { const f = F.flyState[i]; const d = Math.hypot(f.x - p.x, f.z - p.z); if (f.y > -10 && d < bd) { bd = d; best = i; } }
    if (best >= 0) {
      // freeze the loop so the butterfly holds still for the shot
      g.renderer.renderer.setAnimationLoop(null); await frame();
      const f = F.flyState[best], bp = new V(); const bm = new M(); F.flies.body.getMatrixAt(best, bm); bp.setFromMatrixPosition(bm);
      g.rig.locked = true; g.camera.position.set(bp.x + 0.3, bp.y + 0.22, bp.z + 0.3); g.camera.lookAt(bp.x, bp.y, bp.z); g.camera.updateMatrixWorld();
      g.renderer.render(g.scene, g.camera); await frame(); g.renderer.render(g.scene, g.camera);
      res.fly = { i: best, d: +bd.toFixed(1) };
    }
    return res;
  });
  console.log(JSON.stringify(r));
  for (const k of ['birds', 'flies']) {
    const s = r[k];
    ok(`${k}: wings mesh holds 2 instances per flyer`, s.wingCount === 2 * s.active && s.bodyCount === s.active, JSON.stringify(s));
    ok(`${k}: left wing mirrors the right across the body`, s.maxErr < 1e-4, `max err ${s.maxErr}`);
    ok(`${k}: both wings share the flyer's colour; shadows as before`, s.colOk && s.shadow);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot }); console.log('saved', shot);
  ok('no page errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); }
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
