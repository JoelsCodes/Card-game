#!/usr/bin/env node
/**
 * Paints the tree art with the OpenAI image API (gpt-image-1) and saves it to assets/tree/raw/,
 * ready for scripts/process-tree-art.js.
 *
 *   node scripts/generate-tree-art.js                 (from every-fig/) make every missing piece
 *   node scripts/generate-tree-art.js leaf-2 fig-4    make only these (replacing them if present)
 *   node scripts/generate-tree-art.js --force         make every piece again
 *
 * The key is read from OPENAI_API_KEY in the environment, or else from every-fig/.env
 * (a line OPENAI_API_KEY=...). It is only ever sent to api.openai.com: never printed or saved.
 * .env is git-ignored. Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1 (Node's fetch
 * ignores HTTPS_PROXY otherwise). Each image costs money (about $0.17–0.25 at quality "high"), so existing
 * files are skipped unless named or --force is given.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'assets', 'tree', 'raw');
const API = 'https://api.openai.com/v1/images/generations';
const MODEL = 'gpt-image-1';
const PARALLEL = 4;

const STYLE =
  'Storybook illustration, loose black ink outline, visible brush strokes, soft watercolor wash that ' +
  'bleeds slightly past the lines, hand-painted, not photographic. No text, no lettering, no signature, no shadow.';
const ISOLATED = 'A single isolated element, centered, on pure white, with generous empty space around it.';
const TEXTURE = 'A full, seamless, edge-to-edge texture that tiles without visible seams; no single object, no border, no vignette.';

const LEAF =
  'A single fig leaf (Ficus carica), seen flat from above and lying level: the short stem at the left edge, ' +
  'the leaf tip pointing to the right. Rounded lobes, ink veins fanning out from the stem.';
const LEAF_VERSIONS = [
  'Five deep lobes, rich sap green.',
  'Three broad lobes, fresh yellow-green.',
  'Five lobes, blue-green with a darker centre.',
  'Three lobes, slightly curled edge, olive green.',
  'Five shallow lobes, young bright green with a touch of yellow at the edges.',
];
const FIG =
  'A single ripe fig fruit hanging straight down from its short stem: the stem at the top centre, ' +
  'the round teardrop body below it, widest at the bottom. No leaves, no branch.';
const FIG_VERSIONS = [
  'Deep purple skin with a dusty bloom.',
  'Green skin with a soft rose blush.',
  'Brown-violet skin, plump and heavy.',
  'Plum-red skin fading to green near the stem.',
  'Pale yellow-green skin, slightly smaller and rounder.',
];

/** name → { prompt, size, background } */
const JOBS = {};
LEAF_VERSIONS.forEach((v, i) => (JOBS[`leaf-${i + 1}`] = { prompt: `${LEAF} ${v} ${ISOLATED} ${STYLE}`, size: '1024x1024', background: 'transparent' }));
FIG_VERSIONS.forEach((v, i) => (JOBS[`fig-${i + 1}`] = { prompt: `${FIG} ${v} ${ISOLATED} ${STYLE}`, size: '1024x1024', background: 'transparent' }));
JOBS['grass-1'] = {
  prompt: `A single small tuft of grass blades growing upright from a narrow base at the bottom, a few blades leaning gently. Soft greens. ${ISOLATED} ${STYLE}`,
  size: '1024x1024',
  background: 'transparent',
};
JOBS['bark'] = {
  prompt: `A single piece of smooth grey fig-tree bark, a short upright length of trunk with a few soft knots and fine ink lines. Warm greys and browns. ${ISOLATED} ${STYLE}`,
  size: '1024x1024',
  background: 'transparent',
};
JOBS['ground'] = {
  prompt: `A wide strip of soft earth and low meadow ground, warm ochre and muted green washes. ${TEXTURE} ${STYLE}`,
  size: '1536x1024',
  background: 'opaque',
};
JOBS['paper'] = {
  prompt: `Plain cold-press watercolor paper, warm off-white, subtle fibrous grain and faint uneven tone, nothing painted on it. ${TEXTURE} No ink lines.`,
  size: '1024x1024',
  background: 'opaque',
};

function apiKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const env = path.join(ROOT, '.env');
  if (fs.existsSync(env)) {
    for (const line of fs.readFileSync(env, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?OPENAI_API_KEY\s*=\s*(.*)\s*$/);
      if (m) return m[1].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return null;
}

async function generate(name, job, key) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, prompt: job.prompt, size: job.size, background: job.background, quality: 'high', output_format: 'png', n: 1 }),
    });
    if (res.ok) {
      const body = await res.json();
      fs.writeFileSync(path.join(RAW, `${name}.png`), Buffer.from(body.data[0].b64_json, 'base64'));
      return;
    }
    // Only the API's own error message is shown: never the request (it carries the key).
    const err = await res.json().catch(() => ({}));
    const msg = `${res.status} ${err.error?.message ?? res.statusText}`;
    // 429 is also how the API says the account is out of credits: that is not worth retrying.
    const final = err.error?.code === 'insufficient_quota' || /no credits/i.test(msg);
    if (final) throw Object.assign(new Error(msg), { stopAll: true });
    if (attempt >= 3 || (res.status < 500 && res.status !== 429)) throw new Error(msg);
    console.warn(`  ${name}: ${msg}, retrying`);
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const named = args.filter((a) => !a.startsWith('--'));
  for (const n of named) if (!JOBS[n]) throw new Error(`unknown piece "${n}"; known: ${Object.keys(JOBS).join(', ')}`);
  const key = apiKey();
  if (!key) throw new Error('set OPENAI_API_KEY, or put OPENAI_API_KEY=... in every-fig/.env');
  fs.mkdirSync(RAW, { recursive: true });

  const todo = (named.length ? named : Object.keys(JOBS)).filter(
    (n) => named.length || force || !fs.existsSync(path.join(RAW, `${n}.png`)),
  );
  if (!todo.length) return console.log('Nothing to make: every piece is in raw/ (name pieces or pass --force to redo them).');
  console.log(`Making ${todo.length}: ${todo.join(', ')}`);
  const failed = [];
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let n; (n = queue.shift()); ) {
        try {
          await generate(n, JOBS[n], key);
          console.log(`  ${n}.png`);
        } catch (e) {
          failed.push(n);
          console.error(`  ${n}: ${e.message}`);
          if (e.stopAll) failed.push(...queue.splice(0)); // out of credits: don't try the rest
        }
      }
    }),
  );
  if (failed.length) {
    console.error(`Failed: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
  console.log('Next: node scripts/process-tree-art.js');
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { JOBS };
