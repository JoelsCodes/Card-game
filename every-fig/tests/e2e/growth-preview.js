#!/usr/bin/env node
/**
 * Screenshots the tree's first view at several sizes (local store, web build, 390x800).
 * With WHOLE=1, also after tapping "Whole tree" (whole-NNN.png).
 *   npx expo export -p web && NODE_PATH=$(npm root -g) node --import tsx tests/e2e/growth-preview.js [outDir] [5,15,30,60,120]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const DIST = path.join(__dirname, '..', '..', 'dist');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'shots'));
const SIZES = (process.argv[3] || '5,15,30,60,120').split(',').map(Number);
fs.mkdirSync(OUT, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const serve = () =>
  new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(DIST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(DIST, 'index.html');
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, () => resolve(srv));
  });

const { makeDb } = require('./fixture.ts');

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  for (const n of SIZES) {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.evaluate((db) => localStorage.setItem('everyfig:local:v1', JSON.stringify(db)), makeDb(n));
    await page.goto(base);
    await page.getByTestId('add-button').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    const meta = await page.getByText(/branches ·/).textContent();
    await page.screenshot({ path: path.join(OUT, `grow-${String(n).padStart(3, '0')}.png`) });
    if (process.env.WHOLE) {
      await page.getByTestId('whole-tree').click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(OUT, `whole-${String(n).padStart(3, '0')}.png`) });
    }
    console.log(`${n} branches: ${meta}${errors.length ? ' ERRORS: ' + errors.join(' | ') : ''}`);
    await page.close();
  }
  await browser.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
