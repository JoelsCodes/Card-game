import { db, save } from './db.js';
import { config } from './config.js';
import { encrypt, decrypt } from './crypto.js';
import { PLATFORMS, demoPublish } from './platforms/index.js';

const MAX_ATTEMPTS = 4;
const backoff = (n) => Math.min(60, 2 ** n) * 60e3; // 2, 4, 8 ... minutes

export async function freshTokens(account) {
  const p = PLATFORMS[account.platform];
  let t = decrypt(account.tokens);
  const creds = config.platforms[account.platform];
  if (p.needsRefresh?.(t) && creds && (t.refreshToken || account.platform === 'instagram' || account.platform === 'threads')) {
    t = { ...t, ...(await p.refresh(t, creds)) };
    account.tokens = encrypt(t);
    account.tokenExpiresAt = t.expiresAt;
    save();
  }
  return t;
}

async function publishTarget(post, target) {
  const account = db.accounts.find((a) => a.id === target.accountId && a.userId === post.userId);
  if (!account) throw Object.assign(new Error('Account was disconnected.'), { permanent: true });
  const media = post.mediaIds.map((id) => db.media.find((m) => m.id === id)).filter(Boolean);
  const caption = (target.caption ?? post.caption ?? '').trim();
  const ctx = { account, post, caption, media, link: post.link || '' };
  if (account.demo) return demoPublish(ctx);
  if (!config.platforms[account.platform]) throw Object.assign(new Error(`${PLATFORMS[account.platform].name} API keys are not configured on the server.`), { permanent: true });
  try {
    const tokens = await freshTokens(account);
    return await PLATFORMS[account.platform].publish({ ...ctx, tokens });
  } catch (e) {
    if (e.reauth) { account.status = 'reauth'; save(); }
    throw e;
  }
}

const running = new Set();

/** Publish every pending target of a post. Safe to call repeatedly. */
export async function publishPost(post) {
  if (running.has(post.id)) return;
  running.add(post.id);
  post.status = 'publishing';
  save();
  try {
    for (const t of post.targets) {
      if (t.status === 'published' || t.status === 'failed') continue;
      if (t.nextAttemptAt && t.nextAttemptAt > Date.now()) continue;
      t.attempts = (t.attempts || 0) + 1;
      try {
        const r = await publishTarget(post, t);
        Object.assign(t, { status: 'published', remoteId: r.remoteId, url: r.url || null, demo: !!r.demo, publishedAt: new Date().toISOString(), error: null, nextAttemptAt: null });
      } catch (e) {
        const retry = !!e.transient && !e.reauth && t.attempts < MAX_ATTEMPTS;
        t.error = e.message;
        t.status = retry ? 'retrying' : 'failed';
        t.nextAttemptAt = retry ? Date.now() + backoff(t.attempts) : null;
        console.warn(`[publish] ${post.id} -> ${t.platform}: ${e.message}${retry ? ' (will retry)' : ''}`);
      }
      save();
    }
    const s = post.targets.map((t) => t.status);
    post.status = s.every((x) => x === 'published') ? 'published'
      : s.some((x) => x === 'retrying') ? 'retrying'
      : s.some((x) => x === 'published') ? 'partial' : 'failed';
    if (post.status === 'published' || post.status === 'partial') post.publishedAt = new Date().toISOString();
  } finally {
    running.delete(post.id);
    save();
  }
}

function due() {
  const now = Date.now();
  return db.posts.filter((p) =>
    (p.status === 'scheduled' && Date.parse(p.scheduledAt) <= now) ||
    (p.status === 'retrying' && p.targets.some((t) => t.status === 'retrying' && t.nextAttemptAt <= now)));
}

export function startScheduler() {
  // Posts interrupted by a restart go back to the queue.
  for (const p of db.posts) if (p.status === 'publishing') p.status = 'scheduled';
  save();
  const tick = async () => {
    for (const p of due()) await publishPost(p).catch((e) => console.error('[scheduler]', e));
  };
  setInterval(tick, config.schedulerIntervalMs).unref();
  setTimeout(tick, 1000).unref();
}
