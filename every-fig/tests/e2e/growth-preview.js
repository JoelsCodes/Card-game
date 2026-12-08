#!/usr/bin/env node
/**
 * Screenshots the tree's first view at several sizes (local store, web build, 390x800).
 *   npx expo export -p web && NODE_PATH=$(npm root -g) node tests/e2e/growth-preview.js [outDir] [5,15,30,60,120]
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

/** A believable tree: older branches tend to be longer. Deterministic. */
function makeDb(n) {
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const db = { userId: 'u', profile: { id: 'u', displayName: 'Esther', treeVisibility: 'private', onboardedAt: '2026-01-01T00:00:00.000Z' }, branches: [], entries: [] };
  let t = Date.parse('2026-01-01T00:00:00Z');
  for (let i = 0; i < n; i++) {
    const id = `b${i}`;
    // About one path in three grew out of an earlier path (a fork).
    const parent = i >= 3 && r() < 0.33 ? db.branches[Math.floor(r() * i)].id : null;
    db.branches.push({ id, userId: 'u', title: `Path ${i + 1}`, origin: 'path', parentBranchId: parent, forkEntryId: null, layoutSeed: Math.floor(r() * 1e9), visibility: 'private', entryCount: 0, lastGrownAt: new Date(t).toISOString(), createdAt: new Date((t += 3600e3)).toISOString() });
    const age = 1 - i / n;
    const count = 1 + Math.floor(r() * (3 + age * 9));
    for (let k = 0; k < count; k++) {
      db.entries.push({ id: `${id}-${k}`, branchId: id, kind: 'note', name: `Entry ${k + 1}`, body: null, photoPath: null, createdAt: new Date((t += 60e3)).toISOString(), segmentVariant: 1 + Math.floor(r() * 6), segmentScale: 0.85 + r() * 0.3, segmentAngle: r() * 8 - 4 });
    }
  }
  return db;
}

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
    console.log(`${n} branches: ${meta}${errors.length ? ' ERRORS: ' + errors.join(' | ') : ''}`);
    await page.close();
  }
  await browser.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
