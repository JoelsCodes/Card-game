#!/usr/bin/env node
/**
 * Headless end-to-end check on the web build (phone viewport 390x800), local store mode.
 *   npx expo export -p web && NODE_PATH=$(npm root -g) node --import tsx tests/e2e/web.js [outDir]
 * Walks onboarding, checks the tree, opens a branch, adds entries until a branch bears figs,
 * then loads a large sample tree. Saves screenshots to outDir (default: tests/e2e/shots).
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { makeDb } = require('./fixture.ts');

const DIST = path.join(__dirname, '..', '..', 'dist');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'shots'));
fs.mkdirSync(OUT, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(DIST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(DIST, 'index.html');
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, () => resolve(srv));
  });
}

let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures++;
}

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const tid = (id) => page.getByTestId(id);

  await page.goto(base);
  await tid('name-input').waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);
  await shot('1-name');
  check(await page.getByText("What's your name?").isVisible(), 'step 1 asks for the name');
  await tid('name-input').fill('Esther');
  await tid('name-next').click();

  await page.waitForTimeout(1600);
  await shot('2a-seed-falling');
  await tid('plant-next').waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  await shot('2b-sprouted');
  check(await page.getByText('Hello, Esther.').isVisible(), 'seed screen greets by name');
  await tid('plant-next').click();

  await tid('choice-input').waitFor();
  for (const c of ['Poet', 'Editor in New York', 'Professor']) {
    await tid('choice-input').fill(c);
    await tid('choice-add').click();
  }
  await tid('choice-input').fill('Traveling to Europe'); // left in the box: still counts
  await shot('3-choices');
  await tid('choices-next').click();

  await tid('trying-input').waitFor();
  await tid('trying-input').fill('Learning shorthand');
  await shot('4-trying');
  await tid('trying-finish').click();

  await tid('add-button').waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await shot('5-tree-new');
  check(await page.getByText("Esther's tree").isVisible(), 'lands on the tree');
  check(await page.getByText('5 branches · 5 entries').isVisible(), '4 choices + 1 trying = 5 branches, one entry each');

  // Add to an existing path 5 times so it bears a fig, then a new path.
  for (let i = 1; i <= 5; i++) {
    await tid('add-button').click();
    await tid('entry-name').waitFor();
    await page.getByRole('radio', { name: 'Learning shorthand' }).first().click();
    if (i === 3) await tid('kind-journal').click();
    await tid('entry-name').fill(`Lesson ${i}`);
    if (i === 3) await tid('entry-body').fill('Gregg outlines are starting to make sense.');
    if (i === 1) await shot('6-add-entry');
    await tid('entry-save').click();
    await tid('add-button').waitFor();
  }
  await tid('add-button').click();
  await tid('entry-name').waitFor();
  await tid('path-title').fill('Beekeeping');
  await tid('entry-name').fill('First hive inspection');
  await tid('entry-save').click();
  await tid('add-button').waitFor();
  await page.waitForTimeout(1200);
  await shot('7-tree-grown');
  check(await page.getByText('6 branches · 11 entries').isVisible(), 'new path adds a branch; adding to a path lengthens it');

  // Drag left/right to follow a branch.
  await page.mouse.move(200, 400);
  await page.mouse.down();
  await page.mouse.move(380, 420, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  await shot('8-dragged');

  // Open the shorthand branch page directly (tapping is checked on the big tree below).
  const db = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  const shorthand = db.branches.find((b) => b.title === 'Learning shorthand');
  await page.goto(`${base}/branch/${shorthand.id}`);
  await page.getByText('Lesson 5').waitFor({ timeout: 15000 });
  await shot('9-branch');
  check(await page.getByText('6 entries · bearing 1 fig').isVisible(), 'branch with 6 entries bears a fig');
  check(await page.getByText('Gregg outlines are starting to make sense.').isVisible(), 'journal text shows on the branch');

  // A sub-path (Court reporting under Learning shorthand), forking off at "Lesson 2".
  const lesson2 = db.entries.find((e) => e.name === 'Lesson 2');
  await tid(`branch-off-${lesson2.id}`).click();
  await tid('path-title').waitFor();
  check(await page.getByText('A sub-path: it forks off that path where you chose.').isVisible(), 'add screen knows where the sub-path forks');
  await tid('path-title').fill('Court reporting');
  await tid('entry-name').fill('Watched a deposition');
  await shot('9b-fork');
  await tid('entry-save').click();
  await page.getByText(/· 1 sub-path/).waitFor({ timeout: 15000 });
  const forked = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  const court = forked.branches.find((b) => b.title === 'Court reporting');
  check(
    forked.branches.every((b) => (b.side === 1 || b.side === -1) && typeof b.angle === 'number') &&
      forked.branches.filter((b) => !b.parentBranchId).every((b) => typeof b.attachT === 'number'),
    'every path stores its side, angle and attach point when created',
  );
  check(court && court.parentBranchId === shorthand.id && court.forkEntryId === lesson2.id, 'the sub-path forks off shorthand at Lesson 2');
  await page.goto(`${base}/branch/${court.id}`);
  check(await page.getByText("A sub-path of “Learning shorthand”").waitFor({ timeout: 15000 }).then(() => true, () => false), "a sub-path shows its parent");
  await page.goto(base);
  await tid('add-button').waitFor({ timeout: 20000 });
  check(await page.getByText('7 branches · 12 entries').isVisible(), 'the sub-path is a branch too');

  // ---- Sharing: posts are a branch or the whole tree, names only, one photo from that branch ----
  // Give shorthand two photo entries (the newer one should be the default) and put two other people's posts on the device.
  const paint = (hue) =>
    page.evaluate((hue) => {
      const c = document.createElement('canvas');
      c.width = 240;
      c.height = 160;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 240, 160);
      grad.addColorStop(0, `hsl(${hue},45%,78%)`);
      grad.addColorStop(1, `hsl(${hue + 40},40%,55%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.beginPath();
      g.arc(170, 50, 26, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL('image/jpeg', 0.8);
    }, hue);
  const withPhotos = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  const sh = withPhotos.entries.find((e) => e.branchId === shorthand.id);
  const photoEntry = (name, at, uri) => ({ ...sh, id: `photo-${name}`, kind: 'photo', name, body: 'Private caption text', photoPath: uri, photoUrl: uri, createdAt: at });
  withPhotos.entries.push(photoEntry('Practice notebook', '2026-12-01T10:00:00.000Z', await paint(30)));
  withPhotos.entries.push(photoEntry('First full page', '2026-12-05T10:00:00.000Z', await paint(190)));
  const theo = makeDb(14, { seed: 3, name: 'Theo', userId: 'theo' });
  withPhotos.others = [
    {
      id: 'other-branch',
      kind: 'branch',
      ownerId: 'marisol',
      approvedAt: '2026-12-07T09:00:00.000Z',
      mine: false,
      photoUrl: await paint(100),
      content: {
        kind: 'branch',
        ownerName: 'Marisol',
        title: 'Learning the cello',
        entryCount: 4,
        entries: ['First lesson', 'Bought rosin', 'Open strings', 'Played a scale'].map((name, i) => ({ name, createdAt: `2026-11-0${i + 1}T09:00:00.000Z` })),
        photoPath: 'marisol/cello.jpg',
      },
    },
    {
      id: 'other-tree',
      kind: 'tree',
      ownerId: 'theo',
      approvedAt: '2026-12-06T09:00:00.000Z',
      mine: false,
      photoUrl: null,
      content: {
        kind: 'tree',
        ownerName: 'Theo',
        branchCount: theo.branches.length,
        entryCount: theo.entries.length,
        photoPath: null,
        tree: { limbs: theo.limbs, branches: theo.branches, segments: theo.entries },
      },
    },
  ];
  await page.evaluate((db) => localStorage.setItem('everyfig:local:v1', JSON.stringify(db)), withPhotos);

  await page.goto(`${base}/branch/${shorthand.id}`);
  await tid('share-branch').waitFor({ timeout: 15000 });
  await tid('share-branch').click();
  await tid('share-preview').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  check(await page.getByText('From “First full page”').isVisible(), 'the newest photo on the branch is the default');
  check(await tid('photo-1').isVisible() && !(await tid('photo-2').isVisible().catch(() => false)), 'only photos already on that branch can be picked');
  const previewText = await tid('share-preview').textContent();
  check(previewText.includes('Lesson 5') && previewText.includes('Learning shorthand'), 'the post shows the branch name and entry titles');
  check(!previewText.includes('Gregg') && !previewText.includes('Private caption'), 'journal text and notes are never in the post');
  await shot('12-share-branch');
  check(await tid('share-submit').isDisabled(), 'sharing waits until the terms are accepted');
  await tid('agree-terms').click();
  await tid('share-submit').click();
  await tid('share-status').getByText('Shared', { exact: true }).waitFor({ timeout: 10000 });
  const afterShare = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  check(afterShare.posts.length === 1 && afterShare.posts[0].photoEntryId === 'photo-First full page', 'sharing saves one branch post with its photo');
  // Switch to "No photo" and update.
  await tid('photo-none').click();
  await tid('share-submit').click();
  await page.waitForTimeout(600);
  const noPhoto = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  check(noPhoto.posts[0].photoEntryId === null, 'a post can go without a photo');
  await tid('photo-1').click();
  await tid('share-submit').click();
  await page.waitForTimeout(600);

  // Share the whole tree.
  await page.goto(base);
  await tid('share-tree').waitFor({ timeout: 20000 });
  check((await tid('share-tree').textContent()) === 'Private', 'the tree starts private');
  await tid('share-tree').click();
  await tid('share-preview').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await shot('13-share-tree');
  await tid('share-submit').click();
  await tid('share-status').getByText('Shared', { exact: true }).waitFor({ timeout: 10000 });
  await page.goto(base);
  await tid('share-tree').waitFor({ timeout: 20000 });
  check((await tid('share-tree').textContent()) === 'Shared', 'the tree button shows it is shared');

  // The feed: my posts and other people's, each of theirs with report and block.
  await tid('open-feed').click();
  await tid('post-other-branch').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await shot('14-feed');
  check(await tid('post-other-tree').isVisible() && (await page.getByText('Learning the cello').isVisible()), "other people's branch and tree posts show");
  const menus = await page.getByTestId('post-menu').count();
  check(menus === 2, `report/block on every post from someone else (${menus})`);
  await tid('post-other-branch').getByTestId('post-menu').click();
  await tid('report-post').click();
  await page.waitForTimeout(500);
  await shot('15-report');
  await tid('reason-spam').click();
  await tid('sheet-message').waitFor();
  await tid('sheet-ok').click();
  await page.waitForTimeout(400);
  check(!(await page.getByText('Learning the cello').isVisible().catch(() => false)), 'a reported post is hidden');
  await tid('post-other-tree').getByTestId('post-menu').click();
  await tid('block-user').click();
  await tid('sheet-ok').click();
  await page.waitForTimeout(400);
  check(!(await tid('post-other-tree').isVisible().catch(() => false)), "blocking hides that person's posts");
  await tid('blocked-toggle').click();
  check(await page.getByText('Theo').isVisible(), 'blocked people are listed');
  await tid('unblock-theo').click();
  await page.waitForTimeout(300);
  await tid('blocked-toggle').click();
  await tid('post-other-tree').waitFor({ timeout: 5000 });
  check(true, 'unblocking brings their posts back');

  // Stop sharing the tree.
  await page.goto(`${base}/share?kind=tree`);
  await tid('share-stop').click();
  await tid('share-status').getByText('Private', { exact: true }).waitFor({ timeout: 10000 });
  const stopped = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  check(stopped.posts.length === 1 && stopped.posts[0].kind === 'branch', 'stop sharing removes the post');

  // ---- Editing: rename, edit, delete entries and paths ----
  await page.goto(`${base}/branch/${shorthand.id}`);
  await page.getByText('Lesson 5').waitFor({ timeout: 15000 });
  const edDb = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  const byName = (n) => edDb.entries.find((e) => e.name === n);
  await tid(`edit-${byName('Lesson 5').id}`).click();
  await tid('edit-name').waitFor();
  await tid('edit-name').fill('Lesson five');
  await tid('edit-body').fill('Finally fast enough for lectures.');
  await shot('16-edit-entry');
  await tid('edit-save').click();
  await page.getByText('Lesson five').waitFor({ timeout: 10000 });
  check(await page.getByText('Finally fast enough for lectures.').isVisible(), 'an entry can be renamed and its text edited');
  // Delete the entry the Court reporting sub-path forks from: the sub-path moves to the entry before it.
  await tid(`edit-${lesson2.id}`).click();
  await tid('delete-entry').click();
  check(await page.getByText(/sub-path that grows from it will grow from the entry before it/).isVisible(), 'deleting a fork point warns about the sub-path');
  await tid('delete-entry-confirm').click();
  await page.getByText('Lesson five').waitFor({ timeout: 10000 });
  const afterDel = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  const courtNow = afterDel.branches.find((b) => b.title === 'Court reporting');
  const lesson1 = afterDel.entries.find((e) => e.name === 'Lesson 1');
  check(!afterDel.entries.some((e) => e.id === lesson2.id), 'an entry can be deleted');
  check(courtNow.forkEntryId === lesson1.id, 'its sub-path now grows from the entry before it');
  // Rename the path.
  await tid('edit-branch').click();
  await tid('edit-name').fill('Shorthand');
  await tid('edit-save').click();
  await page.getByText('Shorthand', { exact: true }).waitFor({ timeout: 10000 });
  check(true, 'a path can be renamed');
  // The sub-path has one entry: it can't lose it; the path itself can be deleted.
  await page.goto(`${base}/branch/${courtNow.id}`);
  await page.getByText('Watched a deposition').waitFor({ timeout: 15000 });
  const courtEntry = afterDel.entries.find((e) => e.branchId === courtNow.id);
  await tid(`edit-${courtEntry.id}`).click();
  check(
    await page.getByText('This is the only entry on this path. To remove it, delete the path.').waitFor({ timeout: 10000 }).then(() => true, () => false),
    'a path keeps at least one entry',
  );
  await page.goto(`${base}/edit?branch=${courtNow.id}`);
  await tid('delete-branch').waitFor({ timeout: 15000 });
  await tid('delete-branch').click();
  await shot('17-delete-path');
  await tid('delete-branch-confirm').click();
  await tid('add-button').waitFor({ timeout: 15000 });
  const afterPath = await page.evaluate(() => JSON.parse(localStorage.getItem('everyfig:local:v1')));
  check(!afterPath.branches.some((b) => b.id === courtNow.id) && !afterPath.entries.some((e) => e.branchId === courtNow.id), 'a path can be deleted, with its entries');

  // ---- Account, terms and privacy ----
  await tid('open-account').click();
  await tid('account-status').waitFor({ timeout: 10000 });
  check(/Local mode/.test(await tid('account-status').textContent()), 'the account screen says where the tree is kept');
  await shot('18-account');
  await tid('open-terms').click();
  await page.getByText('Community rules', { exact: true }).waitFor({ timeout: 10000 });
  check(await page.getByText(/We review reports within 24 hours/).isVisible(), 'the terms set out the community rules');
  await shot('19-terms');
  await page.goto(`${base}/legal/privacy`);
  await page.getByText('Services that handle it for us').waitFor({ timeout: 15000 });
  check(await page.getByText(/OpenAI checks what you share/).isVisible(), 'the privacy policy names the moderation service');

  // A big, long-lived tree grown through the real placement planner: 33 paths, ~260 entries, to check the mature trunk and panning.
  const words = ['Cooking', 'Running', 'Spanish', 'Choir', 'Night school', 'Gardening', 'Baking bread', 'Chess', 'Sailing', 'Watercolor', 'Volunteering', 'Climbing', 'Poetry readings', 'Cello', 'Sourdough', 'Birdwatching', 'Woodwork', 'Novel draft', 'Photography', 'Swimming', 'Calligraphy', 'Dance', 'Astronomy', 'Hiking', 'Knitting', 'Podcasting', 'Pottery', 'Spin class', 'Jazz', 'Tango', 'Origami', 'Glassblowing', 'Fencing'];
  const big = makeDb(33, { titles: words, seed: 7, name: 'Esther' });
  await page.evaluate((db) => localStorage.setItem('everyfig:local:v1', JSON.stringify(db)), big);
  await page.goto(base);
  await tid('add-button').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await shot('10-mature-tree');
  const meta = await page.getByText(/33 branches/).textContent();
  check(!!meta, `mature tree loads (${meta})`);

  // The view pans up, down, left and right (even though the whole tree fits).
  const moved = [];
  for (const [dx, dy] of [[90, 0], [-180, 0], [90, 120], [0, -240]]) {
    const before = await page.screenshot();
    await page.mouse.move(195, 420);
    await page.mouse.down();
    await page.mouse.move(195 + dx, 420 + dy, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    moved.push(!before.equals(await page.screenshot()));
  }
  check(moved.every(Boolean), 'the view pans left, right, up and down');
  await page.goto(base);
  await tid('add-button').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);

  // The view opens at the fixed scale, ground above the buttons; "Whole tree" fits it all, and
  // tapping again goes back.
  const closeUp = await page.screenshot();
  await tid('whole-tree').click();
  await page.waitForTimeout(1000);
  const wholeShot = await page.screenshot();
  await shot('10b-whole-tree');
  const wholeLabel = await tid('whole-tree').textContent();
  await tid('whole-tree').click();
  await page.waitForTimeout(1000);
  const backLabel = await tid('whole-tree').textContent();
  check(!closeUp.equals(wholeShot) && /close/i.test(wholeLabel) && /whole/i.test(backLabel), '"Whole tree" zooms out to fit, and back');
  await tid('whole-tree').click();
  await page.waitForTimeout(1000);

  // Tap on a branch opens it: find a point on screen that hits a branch by sampling.
  let opened = false;
  const grid = [];
  for (let y = 180; y <= 560; y += 40) for (let x = 60; x <= 330; x += 30) grid.push([x, y]);
  for (const [x, y] of grid) {
    // The first tap on a branch whose name is hidden shows the name; the next tap opens it.
    await page.mouse.click(x, y);
    await page.waitForTimeout(500);
    if (!(await page.getByTestId('add-to-branch').isVisible().catch(() => false))) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(500);
    }
    if (await page.getByTestId('add-to-branch').isVisible().catch(() => false)) {
      opened = true;
      await shot('11-tapped-branch');
      break;
    }
  }
  check(opened, 'tapping a branch opens its entries');

  // ---- Delete the account: everything goes, and the app starts over ----
  await page.goto(`${base}/account`);
  await tid('delete-account').waitFor({ timeout: 15000 });
  await tid('delete-account').click();
  check(await tid('delete-account-confirm').isDisabled(), 'deleting needs DELETE typed first');
  await tid('delete-type').fill('delete');
  await shot('20-delete-account');
  await tid('delete-account-confirm').click();
  await tid('name-input').waitFor({ timeout: 15000 });
  const wiped = await page.evaluate(() => localStorage.getItem('everyfig:local:v1'));
  check(!wiped, 'deleting the account removes the tree from the device and starts over');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  srv.close();
  console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
