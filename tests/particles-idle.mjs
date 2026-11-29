// Idle particle fields (polish Nov 29): a biome particle field with every particle at ~zero scale (snow, leaves,
// mist, fireflies away from their biome) is hidden and skips its instance upload, but it is compiled by the
// load-time warm-up (armed only after first play) and shows the same step its biome comes into range.
// iPad viewport, q=low. Usage: node tests/particles-idle.mjs [baseUrl]  (default: subpath-server on dist/)
import { chromium, devices } from 'playwright';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0;
const ok = (name, c, info = '') => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'} ${name} ${info}`); };
try {
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(300_000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?webgl&q=low&nonews&nosw&whatsnew=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.game?.ready === true, undefined, { timeout: 300_000 });
  // straight after reveal, before the background hidden-object warm-up (1.5 s) can help
  const r = await page.evaluate(async () => {
    const g = window.game, R = g.renderer.renderer, P = g.particles;
    const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
    await frame(); await frame();
    const vis = () => Object.fromEntries(P.fields.map((f) => [f.cfg.name, f.mesh.visible]));
    const atSpawn = vis(), armed = P.fields.every((f) => f.idleHide);
    const pipes0 = R._pipelines.caches.size;
    g.player.teleport(-6, -22, 3.3); g.step(1 / 60); // alpine: snow in range
    const sameStep = P.fields.find((f) => f.cfg.name === 'snow').mesh.visible;
    await frame(); await frame(); await frame();
    const atAlpine = vis(), pipes1 = R._pipelines.caches.size;
    return { atSpawn, armed, sameStep, atAlpine, newPipes: pipes1 - pipes0, warmed: g.hiddenWarmed };
  });
  console.log(JSON.stringify(r));
  ok('idle hiding armed after first play', r.armed);
  ok('some empty field is hidden at the meadow spawn', Object.entries(r.atSpawn).some(([k, v]) => !v && k !== 'rain' && k !== 'snowfall'), JSON.stringify(r.atSpawn));
  ok('alpine snow shows the same step the player arrives', r.sameStep && r.atAlpine.snow);
  ok('no new pipelines when the hidden field appears (warm-up compiled it)', r.newPipes === 0, `new ${r.newPipes}, hiddenWarmed ${r.warmed}`);
  ok('no page errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); }
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
