import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { db, save, newId } from './db.js';
import { encrypt, randomToken, sha256, pkceChallenge, hashPassword, verifyPassword, safeEqual } from './crypto.js';
import { PLATFORMS, describe } from './platforms/index.js';
import { publishPost, startScheduler } from './publisher.js';

const PUBLIC = path.join(ROOT, 'public');
const SESSION_DAYS = 30;
const COOKIE = config.secureCookies ? '__Host-ap_sid' : 'ap_sid';

// ---------- small helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const MEDIA_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov' };
const MEDIA_EXT = Object.fromEntries(Object.entries(MEDIA_TYPES).map(([k, v]) => [v, k]));

function securityHeaders(res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
const fail = (res, status, error) => json(res, status, { error });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const b = await readBody(req, 1024 * 1024);
  try { return b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function setSessionCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.secureCookies ? '; Secure' : ''}`);
}

function getSession(req) {
  const sid = cookies(req)[COOKIE];
  if (!sid) return null;
  const s = db.sessions.find((x) => x.hash === sha256(sid));
  if (!s || s.expiresAt < Date.now()) return null;
  const user = db.users.find((u) => u.id === s.userId);
  return user ? { ...s, user } : null;
}

function createSession(res, user) {
  const sid = randomToken();
  db.sessions = db.sessions.filter((s) => s.expiresAt > Date.now());
  db.sessions.push({ hash: sha256(sid), userId: user.id, csrf: randomToken(), expiresAt: Date.now() + SESSION_DAYS * 864e5 });
  save();
  setSessionCookie(res, sid, SESSION_DAYS * 86400);
}

// Login throttling: 10 attempts / 15 min per IP+email.
const attempts = new Map();
function throttled(key) {
  const now = Date.now(), a = attempts.get(key);
  if (!a || a.reset < now) { attempts.set(key, { n: 1, reset: now + 15 * 60e3 }); return false; }
  return ++a.n > 10;
}

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, timezone: u.timezone || null });
const publicAccount = (a) => ({
  id: a.id, platform: a.platform, name: a.name, handle: a.handle, avatar: a.avatar, demo: !!a.demo,
  status: a.status || 'ok', meta: a.meta || {}, connectedAt: a.connectedAt, tokenExpiresAt: a.tokenExpiresAt || null,
});
const publicMedia = (m) => m && ({ id: m.id, url: `/media/${m.file}`, mime: m.mime, width: m.width, height: m.height, duration: m.duration, name: m.name });
const publicPost = (p) => ({ ...p, userId: undefined, media: p.mediaIds.map((id) => publicMedia(db.media.find((m) => m.id === id))).filter(Boolean) });

function sniff(buf) {
  const h = buf.subarray(0, 12).toString('hex');
  if (h.startsWith('ffd8ff')) return 'image/jpeg';
  if (h.startsWith('89504e47')) return 'image/png';
  if (h.startsWith('47494638')) return 'image/gif';
  if (h.startsWith('52494646') && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(4, 8).toString() === 'ftyp') return buf.subarray(8, 10).toString() === 'qt' ? 'video/quicktime' : 'video/mp4';
  return null;
}

// Real platforms can take minutes (video processing), so never block the request.
function publishInBackground(post) {
  post.status = 'publishing';
  publishPost(post).catch((e) => console.error('[publish]', e));
}

// ---------- validation ----------
const FORMATS = ['post', 'story', 'reel'];
function validatePost(body, user) {
  const errors = [];
  const caption = String(body.caption ?? '').slice(0, 70000);
  const format = FORMATS.includes(body.format) ? body.format : 'post';
  const link = body.link ? String(body.link).slice(0, 2000) : '';
  if (link && !/^https?:\/\//i.test(link)) errors.push('Link must start with http:// or https://');
  const mediaIds = Array.isArray(body.mediaIds) ? body.mediaIds.map(String) : [];
  const media = mediaIds.map((id) => db.media.find((m) => m.id === id && m.userId === user.id));
  if (media.some((m) => !m)) errors.push('Unknown media item.');
  const targets = [];
  for (const t of Array.isArray(body.targets) ? body.targets : []) {
    const acc = db.accounts.find((a) => a.id === t.accountId && a.userId === user.id);
    if (!acc) { errors.push('Unknown account.'); continue; }
    const p = PLATFORMS[acc.platform];
    const cap = t.caption != null && t.caption !== '' ? String(t.caption) : null;
    const text = cap ?? caption;
    if (!p.formats.includes(format)) errors.push(`${p.name} does not support ${format}s.`);
    if (format !== 'story' && text.length > p.limits.chars) errors.push(`${p.name}: caption is ${text.length}/${p.limits.chars} characters.`);
    if ((p.limits.requiresMedia || format !== 'post') && !media.length) errors.push(`${p.name} ${format}s need a photo or video.`);
    if (media.length > p.limits.media) errors.push(`${p.name} allows up to ${p.limits.media} media items.`);
    if (p.limits.imagesOnly && media.some((m) => m?.mime.startsWith('video/'))) errors.push(`${p.name} supports images only here.`);
    if (format === 'reel' && !(media.length === 1 && media[0]?.mime.startsWith('video/'))) errors.push('A reel needs exactly one video.');
    if (acc.platform === 'tiktok' && media.some((m) => m?.mime.startsWith('video/')) && media.length > 1) errors.push('TikTok: post one video, or photos only.');
    targets.push({ accountId: acc.id, platform: acc.platform, caption: cap, status: 'pending', attempts: 0 });
  }
  if (!targets.length) errors.push('Choose at least one account.');
  if (!caption.trim() && !media.length) errors.push('Write something or add media.');
  let scheduledAt = null;
  if (body.when !== 'now' && body.status !== 'draft') {
    const d = new Date(body.scheduledAt);
    if (isNaN(d)) errors.push('Pick a valid date and time.');
    else if (d.getTime() < Date.now() - 60e3) errors.push('That time is in the past.');
    else scheduledAt = d.toISOString();
  }
  return { errors: [...new Set(errors)], value: { caption, format, link, mediaIds, targets, scheduledAt } };
}

// ---------- routes ----------
async function handleApi(req, res, url, session) {
  const m = req.method, p = url.pathname;

  if (p === '/api/me' && m === 'GET') {
    if (!session) return json(res, 200, { user: null, signupOpen: config.allowSignup || db.users.length === 0 });
    return json(res, 200, { user: publicUser(session.user), csrf: session.csrf });
  }

  // Login/register have no session yet: require a same-origin fetch.
  if (m !== 'GET') {
    const origin = req.headers.origin;
    if (origin && origin !== config.publicUrl && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return fail(res, 403, 'Cross-origin request blocked.');
    if (req.headers['x-requested-with'] !== 'fetch') return fail(res, 403, 'Missing request header.');
  }

  if (p === '/api/auth/register' && m === 'POST') {
    if (!(config.allowSignup || db.users.length === 0)) return fail(res, 403, 'Sign-ups are closed.');
    const { email, password, name } = await readJson(req);
    const e = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return fail(res, 400, 'Enter a valid email.');
    if (String(password || '').length < 10) return fail(res, 400, 'Password must be at least 10 characters.');
    if (db.users.some((u) => u.email === e)) return fail(res, 409, 'That email already has an account.');
    const user = { id: newId('usr'), email: e, name: String(name || e.split('@')[0]).slice(0, 80), password: hashPassword(String(password)), createdAt: new Date().toISOString() };
    db.users.push(user);
    createSession(res, user);
    return json(res, 201, { user: publicUser(user) });
  }

  if (p === '/api/auth/login' && m === 'POST') {
    const { email, password } = await readJson(req);
    const e = String(email || '').trim().toLowerCase();
    if (throttled(`${req.socket.remoteAddress}|${e}`)) return fail(res, 429, 'Too many attempts. Try again in 15 minutes.');
    const user = db.users.find((u) => u.email === e);
    if (!user || !verifyPassword(String(password || ''), user.password)) return fail(res, 401, 'Email or password is incorrect.');
    createSession(res, user);
    return json(res, 200, { user: publicUser(user) });
  }

  if (!session) return fail(res, 401, 'Please sign in.');
  if (m !== 'GET' && !safeEqual(req.headers['x-csrf-token'] || '', session.csrf)) return fail(res, 403, 'Invalid CSRF token. Reload the page.');
  const user = session.user;

  if (p === '/api/auth/logout' && m === 'POST') {
    db.sessions = db.sessions.filter((s) => s.hash !== session.hash);
    save();
    setSessionCookie(res, '', 0);
    return json(res, 200, { ok: true });
  }

  if (p === '/api/platforms' && m === 'GET') return json(res, 200, { platforms: describe() });

  if (p === '/api/accounts' && m === 'GET') {
    return json(res, 200, { accounts: db.accounts.filter((a) => a.userId === user.id).map(publicAccount) });
  }

  if (p === '/api/accounts/demo' && m === 'POST') {
    const { platform } = await readJson(req);
    if (!PLATFORMS[platform]) return fail(res, 400, 'Unknown platform.');
    const handle = `${user.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'you'}`;
    const acc = {
      id: newId('acc'), userId: user.id, platform, remoteId: `demo-${platform}`, demo: true, status: 'ok',
      name: user.name, handle, avatar: null, connectedAt: new Date().toISOString(),
      meta: platform === 'pinterest' ? { boards: [{ id: 'b1', name: 'Inspiration' }, { id: 'b2', name: 'Products' }], boardId: 'b1' } : platform === 'linkedin' ? { headline: 'Creator · Brand builder' } : {},
      tokens: encrypt({ accessToken: 'demo' }),
    };
    db.accounts = db.accounts.filter((a) => !(a.userId === user.id && a.platform === platform && a.demo));
    db.accounts.push(acc);
    save();
    return json(res, 201, { account: publicAccount(acc) });
  }

  let r;
  if ((r = p.match(/^\/api\/accounts\/([\w-]+)$/))) {
    const acc = db.accounts.find((a) => a.id === r[1] && a.userId === user.id);
    if (!acc) return fail(res, 404, 'Account not found.');
    if (m === 'DELETE') {
      db.accounts = db.accounts.filter((a) => a !== acc);
      save();
      return json(res, 200, { ok: true });
    }
    if (m === 'PATCH') {
      const b = await readJson(req);
      if (b.boardId && acc.meta?.boards?.some((x) => x.id === b.boardId)) acc.meta.boardId = b.boardId;
      save();
      return json(res, 200, { account: publicAccount(acc) });
    }
  }

  if (p === '/api/media' && m === 'POST') {
    const buf = await readBody(req, config.maxUploadBytes);
    const mime = sniff(buf);
    if (!mime) return fail(res, 415, 'Unsupported file. Use JPG, PNG, GIF, WebP, MP4 or MOV.');
    const file = `${randomToken(18)}${MEDIA_TYPES[mime]}`;
    fs.writeFileSync(path.join(config.uploadDir, file), buf, { mode: 0o644 });
    const num = (h) => (Number.isFinite(Number(req.headers[h])) ? Number(req.headers[h]) : null);
    const media = {
      id: newId('med'), userId: user.id, file, mime, size: buf.length,
      name: decodeURIComponent(String(req.headers['x-filename'] || 'upload')).slice(0, 200),
      width: num('x-width'), height: num('x-height'), duration: num('x-duration'), createdAt: new Date().toISOString(),
    };
    db.media.push(media);
    save();
    return json(res, 201, { media: publicMedia(media) });
  }

  if (p === '/api/posts' && m === 'GET') {
    const posts = db.posts.filter((x) => x.userId === user.id).sort((a, b) => (b.scheduledAt || b.createdAt).localeCompare(a.scheduledAt || a.createdAt));
    return json(res, 200, { posts: posts.map(publicPost) });
  }

  if (p === '/api/posts' && m === 'POST') {
    const body = await readJson(req);
    const { errors, value } = validatePost(body, user);
    if (errors.length) return json(res, 400, { error: errors[0], errors });
    const post = {
      id: newId('pst'), userId: user.id, ...value, createdAt: new Date().toISOString(),
      status: body.status === 'draft' ? 'draft' : 'scheduled',
    };
    if (body.when === 'now') post.scheduledAt = new Date().toISOString();
    db.posts.push(post);
    save();
    if (body.when === 'now') publishInBackground(post);
    return json(res, 201, { post: publicPost(post) });
  }

  if ((r = p.match(/^\/api\/posts\/([\w-]+)(\/publish|\/retry)?$/))) {
    const post = db.posts.find((x) => x.id === r[1] && x.userId === user.id);
    if (!post) return fail(res, 404, 'Post not found.');
    const action = r[2];
    if (!action && m === 'DELETE') {
      if (post.status === 'publishing') return fail(res, 409, 'This post is publishing right now.');
      db.posts = db.posts.filter((x) => x !== post);
      save();
      return json(res, 200, { ok: true });
    }
    if (!action && m === 'PUT') {
      if (!['draft', 'scheduled', 'failed'].includes(post.status)) return fail(res, 409, 'Published posts cannot be edited here.');
      const body = await readJson(req);
      const { errors, value } = validatePost(body, user);
      if (errors.length) return json(res, 400, { error: errors[0], errors });
      Object.assign(post, value, { status: body.status === 'draft' ? 'draft' : 'scheduled', updatedAt: new Date().toISOString() });
      if (body.when === 'now') post.scheduledAt = new Date().toISOString();
      save();
      if (body.when === 'now') publishInBackground(post);
      return json(res, 200, { post: publicPost(post) });
    }
    if (m === 'POST' && (action === '/publish' || action === '/retry')) {
      if (post.status === 'publishing') return fail(res, 409, 'Already publishing.');
      for (const t of post.targets) if (t.status !== 'published') Object.assign(t, { status: 'pending', attempts: 0, error: null, nextAttemptAt: null });
      if (action === '/publish') post.scheduledAt = new Date().toISOString();
      publishInBackground(post);
      return json(res, 200, { post: publicPost(post) });
    }
  }

  return fail(res, 404, 'Not found.');
}

// ---------- OAuth ----------
function oauthStart(req, res, url, session, platformId) {
  const p = PLATFORMS[platformId], creds = config.platforms[platformId];
  if (!session) return redirect(res, '/#/login');
  if (!p || !creds) return redirect(res, `/#/accounts?error=${encodeURIComponent(`${p?.name || 'That platform'} is not configured on the server.`)}`);
  const state = randomToken(24), verifier = p.oauth.pkce ? randomToken(48) : null;
  db.oauthStates = db.oauthStates.filter((s) => s.expiresAt > Date.now());
  db.oauthStates.push({ state: sha256(state), userId: session.user.id, platform: platformId, verifier, expiresAt: Date.now() + 10 * 60e3 });
  save();
  const a = new URL(p.oauth.authorizeUrl);
  a.searchParams.set(p.oauth.idParam || 'client_id', creds.clientId);
  a.searchParams.set('redirect_uri', `${config.publicUrl}/oauth/${platformId}/callback`);
  a.searchParams.set('response_type', 'code');
  a.searchParams.set('scope', p.oauth.scopes.join(p.oauth.scopeSep));
  a.searchParams.set('state', state);
  if (verifier) { a.searchParams.set('code_challenge', pkceChallenge(verifier)); a.searchParams.set('code_challenge_method', 'S256'); }
  return redirect(res, a.toString());
}

async function oauthCallback(req, res, url, session, platformId) {
  const back = (msg, ok) => redirect(res, `/#/accounts?${ok ? 'connected' : 'error'}=${encodeURIComponent(msg)}`);
  const p = PLATFORMS[platformId], creds = config.platforms[platformId];
  if (!session) return redirect(res, '/#/login');
  if (url.searchParams.get('error')) return back(url.searchParams.get('error_description') || url.searchParams.get('error'));
  const stateHash = sha256(url.searchParams.get('state') || '');
  const st = db.oauthStates.find((s) => s.state === stateHash);
  db.oauthStates = db.oauthStates.filter((s) => s !== st);
  save();
  if (!p || !creds || !st || st.expiresAt < Date.now() || st.userId !== session.user.id || st.platform !== platformId) return back('Login link expired or invalid. Please try again.');
  try {
    const redirectUri = `${config.publicUrl}/oauth/${platformId}/callback`;
    const tokens = await p.exchange({ code: url.searchParams.get('code'), verifier: st.verifier, redirectUri, creds });
    const found = await p.accounts(tokens, creds);
    for (const f of found) {
      const tk = f.tokens || tokens;
      let acc = db.accounts.find((a) => a.userId === session.user.id && a.platform === platformId && a.remoteId === f.remoteId && !a.demo);
      if (!acc) { acc = { id: newId('acc'), userId: session.user.id, platform: platformId, remoteId: f.remoteId, connectedAt: new Date().toISOString() }; db.accounts.push(acc); }
      Object.assign(acc, { name: f.name, handle: f.handle, avatar: f.avatar || null, meta: { ...(acc.meta || {}), ...(f.meta || {}) }, status: 'ok', tokens: encrypt(tk), tokenExpiresAt: tk.expiresAt || null });
    }
    save();
    return back(`${p.name}: connected ${found.map((f) => f.name).join(', ')}`, true);
  } catch (e) {
    console.error(`[oauth ${platformId}]`, e.message);
    return back(`${p.name} connection failed: ${e.message}`);
  }
}

function redirect(res, to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); }

// ---------- static ----------
function serveFile(res, file, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || MEDIA_EXT[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url, config.publicUrl);
  const p = url.pathname;
  try {
    if (p.startsWith('/api/')) return await handleApi(req, res, url, getSession(req));
    let r;
    if ((r = p.match(/^\/oauth\/([a-z]+)\/(start|callback)$/))) {
      const s = getSession(req);
      return r[2] === 'start' ? oauthStart(req, res, url, s, r[1]) : await oauthCallback(req, res, url, s, r[1]);
    }
    // Media must be publicly fetchable by the platforms; names are 144-bit random.
    if ((r = p.match(/^\/media\/([A-Za-z0-9_-]{24}\.(jpg|png|gif|webp|mp4|mov))$/))) return serveFile(res, path.join(config.uploadDir, r[1]), 'public, max-age=31536000, immutable');
    if (p === '/healthz') return json(res, 200, { ok: true });
    const rel = p === '/' ? 'index.html' : path.normalize(p).replace(/^([/\\])+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) return fail(res, 400, 'Bad path');
    return serveFile(res, file, rel === 'index.html' ? 'no-cache' : 'public, max-age=300');
  } catch (e) {
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Something went wrong.');
    if (!e.status) console.error(e);
  }
});

server.listen(config.port, () => {
  console.log(`Autopost running at ${config.publicUrl} (port ${config.port})`);
  const configured = Object.entries(config.platforms).filter(([, v]) => v).map(([k]) => k);
  console.log(`Live platforms: ${configured.join(', ') || 'none (demo mode for all)'}`);
  startScheduler();
});
