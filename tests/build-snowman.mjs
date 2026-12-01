// Polish Dec 1: the buildable winter snowman uses the same daylight self-lit snow material as the
// winter dress snowmen, so a placed one is as white as theirs (it used to read blue-grey).
// Usage: node tests/build-snowman.mjs [baseUrl]   (default http://localhost:4181/cozy-island/)
import { chromium } from 'playwright';
import fs from 'node:fs';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4181/cozy-island/';
const src = fs.readFileSync(new URL('../src/build/BuildMode.ts', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('export const BUILDABLES'), src.indexOf('];', src.indexOf('export const BUILDABLES')));
const ids = [...block.matchAll(/\{ id: '(\w+)'/g)].map((m) => m[1]);
const SNOW = ids.indexOf('snowman');
const kill = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 300000);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = []; const ok = (n, c, x = '') => { results.push(c); console.log(c ? 'PASS' : 'FAIL', n, x); };
try {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 700 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(180000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GL Driver|GPU stall|swiftshader|Automatic fallback/i.test(m.text()))) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?webgl&q=high&theme=winter&whatsnew=0');
  await page.waitForFunction(() => window.game?.ready);
  const frames = (n) => page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  ok('snowman is a buildable', SNOW >= 0, String(SNOW));
  const placed = await page.evaluate(async (SNOW) => {
    const g = window.game; const b = await g.ensureBuild();
    const p = g.dress.patch; const tries = [[1.6, 1.2], [-1.6, 1.2], [1.6, -1.2], [2.5, 0], [-2.5, 0], [0, 2.5]];
    for (const [dx, dz] of tries) if (b.placeAt(p.x + dx, p.z + dz, SNOW)) { const o = b.placed[b.placed.length - 1].obj; return { x: o.position.x, y: o.position.y, z: o.position.z, id: b.placed[b.placed.length - 1].def.id }; }
    return null;
  }, SNOW);
  ok('placed a snowman by the winter patch', !!placed && placed.id === 'snowman', JSON.stringify(placed));
  const mats = await page.evaluate(() => {
    const g = window.game; const pm = g.build.placed[g.build.placed.length - 1].obj.children[0].material;
    let dm = null; g.dress.group.traverse((o) => { if (!dm && o.isInstancedMesh && o.count > 0 && o.material?.emissiveNode) dm = o.material; });
    return { placed: !!pm.emissiveNode, dress: !!dm, same: !!dm && pm.emissiveNode?.constructor === dm.emissiveNode?.constructor };
  });
  ok('placed snowman has the daylight snow self-light (same as dress snowmen)', mats.placed && mats.dress && mats.same, JSON.stringify(mats));
  // A/B brightness of the placed snowman's body with and without the self-light
  await page.evaluate((s) => { const g = window.game; g.rig.locked = true; g.camera.position.set(s.x + 2.6, s.y + 1.4, s.z + 2.6); g.camera.lookAt(s.x, s.y + 0.6, s.z); }, placed);
  await frames(6);
  const lum = async () => {
    const pt = await page.evaluate((s) => { const g = window.game; const v = g.camera.position.clone().set(s.x, s.y + 0.45, s.z).project(g.camera); return { x: Math.round((v.x * 0.5 + 0.5) * innerWidth), y: Math.round((-v.y * 0.5 + 0.5) * innerHeight) }; }, placed);
    const buf = await page.screenshot({ clip: { x: pt.x - 6, y: pt.y - 6, width: 12, height: 12 } });
    return page.evaluate(async (b64) => { const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()); const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, img.width, img.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; return s / (d.length / 4); }, buf.toString('base64'));
  };
  const lit = await lum();
  await page.screenshot({ path: 'screenshots/112-winter-built-snowman.png' });
  await page.evaluate(() => { const g = window.game; const m = g.build.placed[g.build.placed.length - 1].obj.children[0].material; m._keep = m.emissiveNode; m.emissiveNode = null; m.needsUpdate = true; });
  await frames(6);
  const plain = await lum();
  await page.evaluate(() => { const g = window.game; const m = g.build.placed[g.build.placed.length - 1].obj.children[0].material; m.emissiveNode = m._keep; m.needsUpdate = true; });
  ok('self-light makes the placed snowman brighter (daytime)', lit > plain + 8, `lum ${plain.toFixed(1)} -> ${lit.toFixed(1)}`);
  ok('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (e) { console.error(e); results.push(false); }
finally { clearTimeout(kill); await browser.close().catch(() => {}); }
const pass = results.filter(Boolean).length;
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
