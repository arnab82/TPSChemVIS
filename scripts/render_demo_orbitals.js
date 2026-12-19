#!/usr/bin/env node
/*
 * Pre-render PNG pictures of each active orbital for the website demo.
 *
 * Drives a local VibeMol checkout (https://github.com/evangelistalab/vibemol,
 * MIT) through its command registry: load docs/demo/<slug>/Cact.molden, show
 * one orbital at a time, and save view.snapshot as
 * docs/demo/<slug>/orbitals/act_<n>.png (transparent background).
 *
 * Usage (serve a VibeMol checkout first, e.g. python3 -m http.server 8001):
 *   node scripts/render_demo_orbitals.js http://127.0.0.1:8001/ h6 h12 cr2o
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [vibemol, ...slugs] = process.argv.slice(2);
const DEMO = path.join(__dirname, '..', 'docs', 'demo');

(async () => {
  const browser = await chromium.launch();
  for (const slug of slugs) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
    await page.goto(vibemol);
    await page.waitForFunction(() => window.VibeMolCommands, null, { timeout: 60000 });
    const text = fs.readFileSync(path.join(DEMO, slug, 'Cact.molden'), 'utf8');
    const outDir = path.join(DEMO, slug, 'orbitals');
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const n = await page.evaluate(async (t) => {
      const C = window.VibeMolCommands;
      const r = await C.run('files.load', { files: [{ name: 'Cact.molden', text: t }], options: { clearFirst: true } });
      if (!r.ok) throw new Error(JSON.stringify(r));
      const l = await C.run('orbitals.list', {});
      return l.value.orbitals.length;
    }, text);
    for (let i = 1; i <= n; i++) {
      const b64 = await page.evaluate(async (idx) => {
        const C = window.VibeMolCommands;
        window.__showAxes__ = false;   // no axis overlay in the picture
        await C.run('orbitals.show', { indices: [idx], exclusive: true });
        await new Promise((r) => setTimeout(r, 2500));
        const v = await C.run('view.set', { axis: '+x', fit: true, projection: 'perspective' });
        const { position: p, target: t } = v.value;
        const d = Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]);
        // molecular axis (z) horizontal, a little elevation for depth
        const el = 0.35, k = 0.62;   // k < 1 moves the camera in
        await C.run('view.pose', { position: [t[0] - k * d * Math.cos(el), t[1] + k * d * Math.sin(el), t[2]], target: t, up: [0, 1, 0] });
        await new Promise((r) => setTimeout(r, 400));
        const s = await C.run('view.snapshot', { width: 960, height: 540, transparent: true });
        return s.value.dataBase64;
      }, i);
      fs.writeFileSync(path.join(outDir, `act_${i}.png`), Buffer.from(b64, 'base64'));
      process.stdout.write(`\r[render] ${slug} ${i}/${n}`);
    }
    process.stdout.write('\n');
    await page.close();
  }
  await browser.close();
})();
