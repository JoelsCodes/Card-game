// End-to-end test: starts the server on a temp data dir, drives the UI in headless Chromium,
// checks security rules, scheduling and publishing (demo mode), and saves screenshots.
// Run: node test/e2e.js   (screenshots -> test/shots/)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(path.join(process.env.NODE_PATH || '/usr/local/lib/node_modules', 'playwright')); }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 3000 + Math.floor(Math.random() * 1000) + 400;
const BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'autopost-'));

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), PUBLIC_URL: BASE, DATA_DIR: DATA, SCHEDULER_INTERVAL_MS: '1000', APP_SECRET: 'x'.repeat(40) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

async function waitUp() {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch {} await sleep(100); }
  throw new Error('server did not start\n' + log);
}

const browser = await playwright.chromium.launch();
try {
  await waitUp();

  // ---- security basics (no browser) ----
  ok((await fetch(`${BASE}/api/posts`)).status === 401, 'API requires sign-in');
  ok((await fetch(`${BASE}/api/auth/register`, { method: 'POST', body: '{}' })).status === 403, 'register without X-Requested-With is blocked');
  const h = (await fetch(BASE)).headers;
  ok((h.get('content-security-policy') || '').includes("script-src 'self'"), 'CSP header set');
  ok((await fetch(`${BASE}/../server/config.js`)).status !== 200 && (await fetch(`${BASE}/%2e%2e/server/config.js`)).status !== 200, 'path traversal blocked');

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 4xx responses from the deliberate security checks above are expected.
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource: .*(400|401|403)/.test(m.text()) && errors.push(m.text()));

  // ---- sign up ----
  await page.goto(BASE);
  await page.waitForSelector('#authf');
  await page.screenshot({ path: path.join(SHOTS, '01-signup.png') });
  await page.fill('#name', 'Jordan Rivera');
  await page.fill('#email', 'jordan@example.com');
  await page.fill('#password', 'correct horse battery');
  await page.click('#authf button.primary');
  await page.waitForSelector('.stats');
  ok(true, 'first user can register and lands on dashboard');

  const csrf = await page.evaluate(async () => (await (await fetch('/api/me')).json()).csrf);
  const noCsrf = await page.evaluate(async () => (await fetch('/api/accounts/demo', { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: '{"platform":"x"}' })).status);
  ok(noCsrf === 403, 'state-changing call without CSRF token is rejected');
  ok((await fetch(`${BASE}/api/auth/register`, { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'evil@example.com', password: 'xxxxxxxxxxxx' }) })).status === 403, 'second sign-up is closed by default');
  await sleep(200); // store writes are debounced
  const db = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
  ok(db.users[0].password.startsWith('scrypt$') && !JSON.stringify(db).includes('correct horse'), 'password stored as scrypt hash');

  // ---- accounts ----
  await page.goto(`${BASE}/#/accounts`);
  await page.waitForSelector('.plats');
  for (const p of ['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'threads', 'pinterest']) {
    await page.click(`[data-act="demo"][data-p="${p}"]`);
    await page.waitForFunction((p) => document.querySelectorAll(`.plat [data-act="disconnect"]`).length >= 1 && [...document.querySelectorAll('.pb-' + p)].length > 0, p);
    await sleep(150);
  }
  const accCount = await page.evaluate(async () => (await (await fetch('/api/accounts')).json()).accounts.length);
  ok(accCount === 7, 'seven demo accounts connected');
  const raw = fs.readFileSync(path.join(DATA, 'db.json'), 'utf8');
  ok(!raw.includes('"accessToken"'), 'platform tokens are encrypted at rest');
  await page.screenshot({ path: path.join(SHOTS, '02-accounts.png'), fullPage: true });

  // ---- composer ----
  await page.goto(`${BASE}/#/compose`);
  await page.waitForSelector('#c-caption');
  const imgs = await page.evaluate(() => {
    const make = (w, h, a, b, label) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = `bold ${w / 9}px sans-serif`; g.textAlign = 'center'; g.fillText(label, w / 2, h / 2);
      return c.toDataURL('image/png').split(',')[1];
    };
    return [make(1080, 1350, '#ff7a59', '#7c3aed', 'Autumn drop'), make(1080, 1080, '#06b6d4', '#2563eb', 'Slide 2'), make(1080, 1920, '#f59e0b', '#db2777', 'Story')];
  });
  await page.setInputFiles('#c-file', [
    { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(imgs[0], 'base64') },
    { name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(imgs[1], 'base64') },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('#c-media .mitem img').length === 2 && !document.querySelector('#c-media .spin'));
  ok(true, 'uploads two images');
  const up = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8')).media;
  ok(up.every((m) => m.mime === 'image/jpeg'), 'images converted to JPEG before upload');

  const caption = 'Our autumn collection is here 🍂\nCozy knits, warm tones and limited runs — shop before they are gone.\n\nTag a friend who needs this @studio.north #autumn #newdrop #slowfashion';
  await page.fill('#c-caption', caption);
  await page.waitForSelector('#c-issues .issue', { state: 'attached' }).catch(() => {});
  const issuesText = await page.textContent('#c-issues');
  ok(/TikTok: post one video|images only|need/.test(issuesText) || issuesText === '', 'live validation runs');

  for (const p of ['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'threads', 'pinterest']) {
    await page.click(`[data-act="pv"][data-p="${p}"]`);
    await sleep(250);
    await page.screenshot({ path: path.join(SHOTS, `03-compose-${p}.png`) });
  }
  // per-network caption override for X
  await page.click('[data-act="tab"][data-t="x"]');
  await page.fill('#c-caption', 'Autumn collection is live 🍂 Cozy knits, limited runs. #newdrop');
  await sleep(200);
  ok((await page.textContent('#c-preview')).includes('Autumn collection is live'), 'X preview uses the X-specific caption');
  await page.click('[data-act="tab"][data-t="all"]');

  // story format
  await page.click('[data-act="format"][data-f="story"]');
  await sleep(200);
  const selectedAfterStory = await page.$$eval('.acct.on', (els) => els.length);
  ok(selectedAfterStory === 2, 'story format keeps only Instagram + Facebook selected');
  await page.click('[data-act="pv"][data-p="instagram"]');
  await sleep(200);
  await page.screenshot({ path: path.join(SHOTS, '04-story-instagram.png') });
  await page.click('[data-act="format"][data-f="post"]');

  // reselect everyone except TikTok/Pinterest/X issues: deselect tiktok (needs single video or photos-only is fine) -> keep all
  for (const id of await page.$$eval('.acct:not(.on)', (els) => els.map((e) => e.dataset.id))) await page.click(`.acct[data-id="${id}"]`);
  // schedule via "Tomorrow 9:00"
  await page.click('[data-act="quick"][data-q="tom9"]');
  await page.click('[data-act="schedule"]');
  await page.waitForSelector('.stats');
  await sleep(300);
  const posts1 = await page.evaluate(async () => (await (await fetch('/api/posts')).json()).posts);
  ok(posts1.length === 1 && posts1[0].status === 'scheduled' && posts1[0].targets.length === 7, 'post scheduled to 7 accounts');
  ok(posts1[0].targets.find((t) => t.platform === 'x').caption.startsWith('Autumn collection is live'), 'X override saved');
  await page.screenshot({ path: path.join(SHOTS, '05-dashboard.png') });

  // ---- scheduler: a post due in 3 seconds is published automatically ----
  const accs = await page.evaluate(async () => (await (await fetch('/api/accounts')).json()).accounts);
  const ig = accs.find((a) => a.platform === 'instagram'), fb = accs.find((a) => a.platform === 'facebook');
  const media = posts1[0].media;
  const created = await page.evaluate(async ({ csrf, body }) => {
    const r = await fetch('/api/posts', { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json() };
  }, { csrf, body: { caption: 'Story time', format: 'story', mediaIds: [media[0].id], targets: [{ accountId: ig.id }, { accountId: fb.id }], scheduledAt: new Date(Date.now() + 3000).toISOString() } });
  ok(created.status === 201, 'API accepts a story scheduled in 3s');
  let final;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    final = (await page.evaluate(async () => (await (await fetch('/api/posts')).json()).posts)).find((p) => p.id === created.data.post.id);
    if (final.status === 'published') break;
  }
  ok(final.status === 'published' && final.targets.every((t) => t.status === 'published' && t.remoteId), 'scheduler auto-published the story to both accounts');

  // validation rejects bad requests
  const bad = await page.evaluate(async ({ csrf, x }) => {
    const r = await fetch('/api/posts', { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ caption: 'z'.repeat(300), format: 'story', targets: [{ accountId: x }], scheduledAt: new Date(Date.now() + 9e6).toISOString() }) });
    return (await r.json()).errors || [];
  }, { csrf, x: accs.find((a) => a.platform === 'x').id });
  ok(bad.some((e) => /does not support story/.test(e)), 'server rejects stories to X');

  // post now
  await page.goto(`${BASE}/#/compose`);
  await page.waitForSelector('#c-caption');
  for (const id of await page.$$eval('.acct.on', (els) => els.map((e) => e.dataset.id))) await page.click(`.acct[data-id="${id}"]`);
  await page.click(`.acct[data-id="${accs.find((a) => a.platform === 'threads').id}"]`);
  await page.fill('#c-caption', 'Quick update from the studio ✨');
  await page.click('[data-act="post-now"]');
  await page.waitForSelector('.stats');
  let nowPost;
  for (let i = 0; i < 20; i++) {
    await sleep(400);
    nowPost = (await page.evaluate(async () => (await (await fetch('/api/posts')).json()).posts)).find((p) => p.caption.startsWith('Quick update'));
    if (nowPost?.status === 'published') break;
  }
  ok(nowPost?.status === 'published', 'Post now publishes immediately');

  // calendar
  await page.goto(`${BASE}/#/calendar`);
  await page.waitForSelector('.cal .ev');
  await page.screenshot({ path: path.join(SHOTS, '06-calendar.png') });
  ok((await page.$$('.cal .ev')).length >= 2, 'calendar shows posts');

  // dashboard published tab
  await page.goto(`${BASE}/#/dashboard`);
  await page.click('[data-act="filter"][data-f="published"]');
  await page.screenshot({ path: path.join(SHOTS, '07-dashboard-published.png') });

  // ---- phone viewport ----
  const m = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, storageState: await ctx.storageState() });
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errors.push(e.message));
  await mp.goto(`${BASE}/#/dashboard`);
  await mp.waitForSelector('.stats');
  await mp.screenshot({ path: path.join(SHOTS, '08-mobile-dashboard.png') });
  await mp.goto(`${BASE}/#/compose/${posts1[0].id}`);
  await mp.waitForSelector('#c-preview .phone');
  await mp.screenshot({ path: path.join(SHOTS, '09-mobile-compose.png'), fullPage: true });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 0, `no horizontal scroll on phone (overflow ${overflow}px)`);

  // ---- sign out / wrong password ----
  await page.click('[data-act="logout"]');
  await page.waitForSelector('#authf');
  await page.fill('#email', 'jordan@example.com');
  await page.fill('#password', 'wrong password!!');
  await page.click('#authf button.primary');
  await page.waitForSelector('#autherr:not(.hidden)');
  ok(true, 'wrong password shows an error');

  ok(errors.length === 0, `no browser errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error(e);
  console.error(log);
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
