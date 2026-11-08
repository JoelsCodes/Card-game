import { I, badge } from './icons.js';
import { renderPreview, esc, avatar } from './previews.js';

const app = document.getElementById('app');
const st = { user: null, csrf: null, signupOpen: false, platforms: [], accounts: [], posts: [], route: '', c: null, cal: null, filter: 'upcoming' };
const P = (id) => st.platforms.find((p) => p.id === id) || { id, name: id, formats: ['post'], limits: { chars: 9999, media: 10 } };
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

// ---------------- api / toast ----------------
async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = { 'X-Requested-With': 'fetch' };
  if (st.csrf) headers['X-CSRF-Token'] = st.csrf;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth/login') { st.user = null; go('#/login'); }
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data });
  return data;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${kind === 'bad' ? I.alert : kind === 'ok' ? I.ok : I.sparkle}<span>${esc(msg)}</span>`;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3500);
}

const go = (h) => { if (location.hash === h) route(); else location.hash = h; };

// ---------------- formatting ----------------
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeKey = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function fmtWhen(iso) {
  if (!iso) return 'No date';
  const d = new Date(iso), now = new Date();
  const day = dateKey(d) === dateKey(now) ? 'Today' : dateKey(d) === dateKey(new Date(now.getTime() + 864e5)) ? 'Tomorrow'
    : dateKey(d) === dateKey(new Date(now.getTime() - 864e5)) ? 'Yesterday'
    : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}
function relTime(iso) {
  const s = (Date.parse(iso) - Date.now()) / 1000, a = Math.abs(s);
  const r = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (a < 60) return r.format(Math.round(s), 'second');
  if (a < 3600) return r.format(Math.round(s / 60), 'minute');
  if (a < 86400) return r.format(Math.round(s / 3600), 'hour');
  return r.format(Math.round(s / 86400), 'day');
}
const STATUS = {
  draft: ['Draft', ''], scheduled: ['Scheduled', 'acc'], publishing: ['Publishing', 'warn'], retrying: ['Retrying', 'warn'],
  published: ['Published', 'ok'], partial: ['Partly published', 'bad'], failed: ['Failed', 'bad'],
};
const statusPill = (s) => `<span class="pill ${STATUS[s]?.[1] || ''}"><span class="dot"></span>${STATUS[s]?.[0] || esc(s)}</span>`;
const accAv = (a, pbcls = 'xs') => `<span class="acc-av">${avatar(a)}${badge(a.platform, pbcls)}</span>`;

// ---------------- data ----------------
async function loadAll() {
  const [p, a, posts] = await Promise.all([api('/api/platforms'), api('/api/accounts'), api('/api/posts')]);
  st.platforms = p.platforms; st.accounts = a.accounts; st.posts = posts.posts;
}
async function refreshPosts() { st.posts = (await api('/api/posts')).posts; }

// ---------------- shell ----------------
const NAV = [['#/dashboard', 'Dashboard', 'home'], ['#/compose', 'Create', 'pen'], ['#/calendar', 'Calendar', 'cal'], ['#/accounts', 'Accounts', 'users']];
function shell(inner) {
  const cur = '#/' + st.route.split('/')[1];
  const links = NAV.map(([h, l, i]) => `<a href="${h}" class="${cur === h ? 'on' : ''}">${I[i]}<span>${l}</span></a>`).join('');
  return `<div class="shell">
    <aside class="side">
      <div class="brand"><span class="logo">${I.bolt}</span>Autopost</div>
      <nav class="nav">${links}</nav>
      <div class="me">${avatar(st.user)}<div class="grow"><div style="font-weight:600;overflow:hidden;text-overflow:ellipsis">${esc(st.user.name)}</div><div class="small muted" style="overflow:hidden;text-overflow:ellipsis">${esc(st.user.email)}</div></div>
        <button class="btn ghost icon" data-act="logout" title="Sign out">${I.logout}</button></div>
    </aside>
    <main class="main">${inner}</main>
    <nav class="mnav">${links}</nav>
  </div>`;
}

// ---------------- router ----------------
async function route() {
  const h = location.hash || '#/dashboard';
  const [path, qs] = h.slice(1).split('?');
  st.route = path;
  const q = new URLSearchParams(qs || '');
  if (!st.user) return renderAuth();
  const seg = path.split('/');
  if (seg[1] === 'login') return go('#/dashboard');
  if (seg[1] === 'compose') return renderCompose(seg[2], q);
  if (seg[1] === 'calendar') return renderCalendar();
  if (seg[1] === 'accounts') {
    if (q.get('connected')) { toast(q.get('connected'), 'ok'); await loadAll(); }
    if (q.get('error')) toast(q.get('error'), 'bad');
    if (qs) history.replaceState(null, '', '#/accounts');
    return renderAccounts();
  }
  return renderDashboard();
}

// ---------------- auth ----------------
function renderAuth(mode) {
  const reg = mode ? mode === 'register' : st.signupOpen;
  app.innerHTML = `<div class="auth">
    <section class="auth-hero">
      <div class="brand" style="padding:0;color:#fff"><span class="logo" style="background:rgba(255,255,255,.18)">${I.bolt}</span>Autopost</div>
      <div><h2>Plan once. Post everywhere, right on time.</h2>
        <p>See exactly how each post and story will look, then schedule it for Instagram, Facebook, X, LinkedIn, TikTok, Threads and Pinterest.</p></div>
      <div class="floaters">${['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'threads', 'pinterest'].map((p) => badge(p)).join('')}</div>
    </section>
    <section class="auth-form">
      <form id="authf" autocomplete="on">
        <div><h1>${reg ? 'Create your account' : 'Welcome back'}</h1><p class="muted" style="margin:4px 0 0">${reg ? 'Your workspace stays private to you.' : 'Sign in to manage your posts.'}</p></div>
        <div id="autherr" class="err hidden"></div>
        ${reg ? '<div><label class="lbl" for="name">Name</label><input class="input" id="name" name="name" autocomplete="name" required></div>' : ''}
        <div><label class="lbl" for="email">Email</label><input class="input" id="email" name="email" type="email" autocomplete="email" required></div>
        <div><label class="lbl" for="password">Password</label><input class="input" id="password" name="password" type="password" minlength="${reg ? 10 : 1}" autocomplete="${reg ? 'new-password' : 'current-password'}" required>
          ${reg ? '<div class="small muted" style="margin-top:4px">At least 10 characters.</div>' : ''}</div>
        <button class="btn primary" style="height:44px">${reg ? 'Create account' : 'Sign in'}</button>
        ${st.signupOpen ? `<div class="small muted" style="text-align:center">${reg ? 'Already have an account?' : 'New here?'} <a href="#" data-auth="${reg ? 'login' : 'register'}">${reg ? 'Sign in' : 'Create an account'}</a></div>` : ''}
      </form>
    </section>
  </div>`;
  app.querySelector('[data-auth]')?.addEventListener('click', (e) => { e.preventDefault(); renderAuth(e.target.dataset.auth); });
  app.querySelector('#authf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button.primary');
    btn.disabled = true;
    try {
      await api(reg ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: f });
      await boot();
    } catch (err) {
      const box = app.querySelector('#autherr');
      box.textContent = err.message; box.classList.remove('hidden');
      btn.disabled = false;
    }
  });
}

// ---------------- dashboard ----------------
function postRow(p) {
  const m = p.media[0];
  const thumb = m ? (m.mime.startsWith('video/') ? `<video src="${esc(m.url)}" muted></video>` : `<img src="${esc(m.url)}" alt="">`) : I.pen;
  const tg = p.targets.map((t) => {
    const a = st.accounts.find((x) => x.id === t.accountId);
    const title = `${P(t.platform).name}${a ? ' · ' + a.name : ''}: ${t.status}${t.error ? ' – ' + t.error : ''}`;
    const inner = `${badge(t.platform, 'xs')}<span class="st ${t.status}"></span>`;
    return t.url ? `<a class="tgt" href="${esc(t.url)}" target="_blank" rel="noopener" title="${esc(title)}">${inner}</a>` : `<span class="tgt" title="${esc(title)}">${inner}</span>`;
  }).join('');
  const errs = p.targets.filter((t) => t.error && t.status !== 'published').map((t) => `<div class="small" style="color:var(--bad);margin-top:4px">${badge(t.platform, 'xs')} ${esc(t.error)}</div>`).join('');
  const editable = ['draft', 'scheduled', 'failed'].includes(p.status);
  const when = p.status === 'published' || p.status === 'partial' ? p.publishedAt || p.scheduledAt : p.scheduledAt;
  return `<div class="prow">
    <div class="thumb">${thumb}${p.media.length > 1 ? `<span class="n">+${p.media.length - 1}</span>` : ''}</div>
    <div class="grow">
      <p class="cap">${p.caption ? esc(p.caption) : `<span class="faint">No caption</span>`}</p>
      <div class="row wrap" style="gap:10px">${statusPill(p.status)}<span class="pill">${esc(p.format)}</span>
        <span class="small muted row" style="gap:4px">${I.clock.replace('class="ico"', 'class="ico" style="width:14px;height:14px"')}${fmtWhen(when)}${p.status === 'scheduled' && when ? ` · ${relTime(when)}` : ''}</span></div>
      <div style="margin-top:8px">${tg}</div>${errs}
    </div>
    <div class="row" style="gap:2px">
      ${editable ? `<a class="btn ghost sm icon" href="#/compose/${p.id}" title="Edit">${I.edit}</a>` : ''}
      ${p.status === 'scheduled' || p.status === 'draft' ? `<button class="btn ghost sm icon" data-act="publish" data-id="${p.id}" title="Publish now">${I.send}</button>` : ''}
      ${p.status === 'failed' || p.status === 'partial' ? `<button class="btn ghost sm icon" data-act="retry" data-id="${p.id}" title="Retry">${I.refresh}</button>` : ''}
      <button class="btn ghost sm icon" data-act="dup" data-id="${p.id}" title="Duplicate">${I.plus}</button>
      ${p.status !== 'publishing' ? `<button class="btn ghost sm icon danger" data-act="del" data-id="${p.id}" title="Delete">${I.trash}</button>` : ''}
    </div>
  </div>`;
}

function renderDashboard() {
  const now = Date.now();
  const sched = st.posts.filter((p) => p.status === 'scheduled');
  const pub7 = st.posts.filter((p) => (p.status === 'published' || p.status === 'partial') && now - Date.parse(p.publishedAt || p.scheduledAt) < 7 * 864e5);
  const bad = st.posts.filter((p) => ['failed', 'partial'].includes(p.status) || p.targets.some((t) => t.status === 'retrying'));
  const F = {
    upcoming: [...st.posts.filter((p) => ['scheduled', 'publishing', 'retrying'].includes(p.status))].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    published: st.posts.filter((p) => p.status === 'published' || p.status === 'partial'),
    attention: bad,
    drafts: st.posts.filter((p) => p.status === 'draft'),
  };
  const list = F[st.filter] || F.upcoming;
  const reauth = st.accounts.filter((a) => a.status === 'reauth');
  const stat = (n, l, i, color) => `<div class="card stat"><div class="l">${I[i].replace('class="ico"', `class="ico" style="color:${color}"`)}${l}</div><div class="n">${n}</div></div>`;
  const emptyMsg = { upcoming: 'Nothing scheduled yet.', published: 'Nothing published yet.', attention: 'All good — no failed posts.', drafts: 'No drafts.' }[st.filter];
  app.innerHTML = shell(`
    <div class="head"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${esc(st.user.name.split(' ')[0])}</h1><p>Here's what's going out across your channels.</p></div>
      <span class="spacer"></span><a class="btn primary" href="#/compose">${I.plus} Create post</a></div>
    ${reauth.length ? `<div class="issue" style="margin-bottom:16px;background:var(--bad-soft);color:var(--bad)">${I.alert}<span>${reauth.map((a) => esc(`${P(a.platform).name} (${a.name})`)).join(', ')} needs to be reconnected. <a href="#/accounts">Fix now</a></span></div>` : ''}
    <div class="stats">
      ${stat(sched.length, 'Scheduled', 'clock', 'var(--accent)')}
      ${stat(pub7.length, 'Published · 7 days', 'ok', 'var(--ok)')}
      ${stat(bad.length, 'Needs attention', 'alert', bad.length ? 'var(--bad)' : 'var(--faint)')}
      ${stat(st.accounts.length, 'Connected accounts', 'users', 'var(--accent-2)')}
    </div>
    <div class="cols">
      <div class="card">
        <div class="filters row wrap"><div class="seg">${[['upcoming', 'Upcoming'], ['published', 'Published'], ['attention', 'Needs attention'], ['drafts', 'Drafts']].map(([k, l]) =>
          `<button data-act="filter" data-f="${k}" class="${st.filter === k ? 'on' : ''}">${l}${k === 'attention' && bad.length ? ` <span class="pill bad" style="padding:0 6px">${bad.length}</span>` : ''}</button>`).join('')}</div></div>
        <div class="plist">${list.length ? list.map(postRow).join('') : `<div class="empty">${I.cal}<div>${emptyMsg}</div>${st.filter === 'upcoming' ? '<a class="btn sm" style="margin-top:10px" href="#/compose">Schedule your first post</a>' : ''}</div>`}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:18px">
        <div class="card pad"><div class="row" style="margin-bottom:12px"><h3 class="section-title" style="margin:0">Your channels</h3><span class="spacer"></span><a class="small" href="#/accounts">Manage</a></div>
          ${st.accounts.length ? `<div class="alist">${st.accounts.map((a) => `<div class="arow">${accAv(a)}<div class="grow"><div style="font-weight:600;font-size:13px">${esc(a.name)}</div><div class="small muted">${esc(P(a.platform).name)}${a.handle && a.handle !== a.name ? ' · @' + esc(a.handle) : ''}</div></div>${a.demo ? '<span class="pill">Demo</span>' : a.status === 'reauth' ? '<span class="pill bad">Reconnect</span>' : '<span class="pill ok">Live</span>'}</div>`).join('')}</div>`
            : `<div class="empty" style="padding:20px">${I.users}<div>No channels yet.</div><a class="btn sm primary" style="margin-top:10px" href="#/accounts">Connect an account</a></div>`}
        </div>
        <div class="card pad"><h3 class="section-title">Next 7 days</h3>${week()}</div>
      </div>
    </div>`);
}

function week() {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const k = dateKey(d);
    const n = st.posts.filter((p) => p.scheduledAt && dateKey(new Date(p.scheduledAt)) === k && p.status !== 'draft').length;
    days.push(`<div style="text-align:center;flex:1"><div class="small muted">${d.toLocaleDateString(undefined, { weekday: 'short' })}</div>
      <div style="height:60px;display:flex;align-items:flex-end;justify-content:center;margin:6px 0"><div style="width:60%;border-radius:6px;background:${n ? 'linear-gradient(var(--accent-2),var(--accent))' : 'var(--surface-2)'};height:${n ? Math.min(100, 20 + n * 20) : 8}%"></div></div>
      <div style="font-weight:600">${n}</div></div>`);
  }
  return `<div class="row" style="align-items:stretch;gap:4px">${days.join('')}</div>`;
}

// ---------------- composer ----------------
function defaultWhen() {
  const d = new Date(Date.now() + 60 * 60e3); d.setMinutes(0, 0, 0);
  return d;
}
function newCompose(q) {
  let when = defaultWhen();
  if (q?.get('date')) {
    const [y, m, dd] = q.get('date').split('-').map(Number);
    const d = new Date(y, m - 1, dd, 9, 0);
    when = d.getTime() > Date.now() ? d : when;
  }
  return { id: null, caption: '', overrides: {}, tab: 'all', format: 'post', media: [], uploading: [], selected: st.accounts.filter((a) => a.status !== 'reauth').map((a) => a.id), link: '', date: dateKey(when), time: timeKey(when), pv: null, idx: 0, busy: false };
}
function composeFromPost(p, copy) {
  const when = p.scheduledAt && Date.parse(p.scheduledAt) > Date.now() ? new Date(p.scheduledAt) : defaultWhen();
  const overrides = {};
  for (const t of p.targets) if (t.caption != null) overrides[t.platform] = t.caption;
  return { id: copy ? null : p.id, caption: p.caption, overrides, tab: 'all', format: p.format, media: [...p.media], uploading: [], selected: p.targets.map((t) => t.accountId).filter((id) => st.accounts.some((a) => a.id === id)), link: p.link || '', date: dateKey(when), time: timeKey(when), pv: null, idx: 0, busy: false };
}

const selAccounts = () => st.c.selected.map((id) => st.accounts.find((a) => a.id === id)).filter(Boolean);
const selPlatforms = () => [...new Set(selAccounts().map((a) => a.platform))];
const captionFor = (pl) => st.c.overrides[pl] ?? st.c.caption;

function issues() {
  const c = st.c, out = [];
  const plats = selPlatforms();
  if (!st.accounts.length) return [{ msg: 'Connect at least one account to publish.', link: '#/accounts' }];
  if (!plats.length) out.push({ msg: 'Choose at least one account.' });
  const hasVid = c.media.some((m) => m.mime.startsWith('video/'));
  for (const pl of plats) {
    const p = P(pl), text = captionFor(pl);
    if (c.format !== 'story' && text.length > p.limits.chars) out.push({ pl, msg: `${p.name}: ${text.length - p.limits.chars} characters over the ${p.limits.chars} limit.` });
    if ((p.limits.requiresMedia || c.format !== 'post') && !c.media.length) out.push({ pl, msg: `${p.name} ${c.format === 'post' ? 'posts' : c.format + 's'} need a photo or video.` });
    if (c.media.length > p.limits.media) out.push({ pl, msg: `${p.name} allows up to ${p.limits.media} media items.` });
    if (p.limits.imagesOnly && hasVid) out.push({ pl, msg: `${p.name}: images only.` });
    if (pl === 'tiktok' && hasVid && c.media.length > 1) out.push({ pl, msg: 'TikTok: post one video, or photos only.' });
    if (pl === 'x' && hasVid && c.media.length > 1) out.push({ pl, msg: 'X: one video per post (or up to 4 images).' });
  }
  if (c.format === 'reel' && !(c.media.length === 1 && hasVid)) out.push({ msg: 'A reel needs exactly one video.' });
  if (c.format === 'story' && c.media.length > 1) out.push({ msg: `Each photo/video becomes its own story frame; only the first is published per scheduled story.`, soft: true });
  if (!c.caption.trim() && !Object.values(c.overrides).some((v) => v.trim()) && !c.media.length) out.push({ msg: 'Write something or add media.' });
  if (c.uploading.length) out.push({ msg: 'Waiting for uploads to finish…', soft: true });
  return out;
}

async function renderCompose(id, q) {
  if (!st.c || st.c._key !== st.route) {
    if (id) {
      const p = st.posts.find((x) => x.id === id);
      if (!p) { toast('Post not found', 'bad'); return go('#/dashboard'); }
      st.c = composeFromPost(p);
    } else if (q?.get('dup')) {
      const p = st.posts.find((x) => x.id === q.get('dup'));
      st.c = p ? composeFromPost(p, true) : newCompose(q);
    } else st.c = newCompose(q);
    st.c._key = st.route;
  }
  const c = st.c;
  const editing = !!c.id;
  app.innerHTML = shell(`
    <div class="head"><div><h1>${editing ? 'Edit post' : 'Create post'}</h1><p>Write once, tailor per network, and preview exactly how it lands.</p></div></div>
    <div class="composer">
      <div class="editor">
        <div class="card pad"><div class="row" style="margin-bottom:12px"><label class="lbl" style="margin:0">Publish to</label><span class="spacer"></span><a class="small" href="#/accounts">+ Connect</a></div><div class="accts" id="c-accts"></div></div>
        <div class="card pad">
          <div class="row wrap" style="margin-bottom:14px"><label class="lbl" style="margin:0">Format</label><span class="spacer"></span>
            <div class="seg" id="c-format">${[['post', 'Post', 'square'], ['story', 'Story', 'clock'], ['reel', 'Reel / Video', 'reel']].map(([k, l, i]) =>
              `<button data-act="format" data-f="${k}" class="${c.format === k ? 'on' : ''}">${I[i].replace('class="ico"', 'class="ico" style="width:15px;height:15px"')}${l}</button>`).join('')}</div></div>
          <div class="tabs" id="c-tabs"></div>
          <div class="capwrap"><textarea class="input" id="c-caption" placeholder="What do you want to share? Use #hashtags and @mentions…" rows="7"></textarea>
            <div class="capbar" id="c-counts"></div></div>
          <div style="margin-top:14px"><label class="lbl" for="c-link">Link <span class="muted" style="font-weight:400">(optional — Facebook, Threads, Pinterest)</span></label>
            <input class="input" id="c-link" type="url" placeholder="https://" value="${esc(c.link)}"></div>
        </div>
        <div class="card pad"><label class="lbl">Media</label><div id="c-media"></div>
          <input type="file" id="c-file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime" multiple class="hidden"></div>
        <div class="card pad">
          <div class="row" style="margin-bottom:10px"><label class="lbl" style="margin:0">When</label><span class="spacer"></span><span class="small muted">${esc(tz)}</span></div>
          <div class="sched"><input class="input" type="date" id="c-date" value="${c.date}" min="${dateKey(new Date())}"><input class="input" type="time" id="c-time" value="${c.time}"></div>
          <div class="row wrap" style="margin-top:10px;gap:6px">
            <button class="chip" data-act="quick" data-q="1h">In 1 hour</button><button class="chip" data-act="quick" data-q="tom9">Tomorrow 9:00</button>
            <button class="chip" data-act="quick" data-q="tom18">Tomorrow 18:00</button><button class="chip" data-act="quick" data-q="mon9">Next Monday 9:00</button></div>
          <div class="small muted" id="c-whenlbl" style="margin-top:10px"></div>
        </div>
        <div class="issues" id="c-issues"></div>
        <div class="actions">
          ${editing ? '<a class="btn ghost" href="#/dashboard">Cancel</a>' : ''}
          <button class="btn" data-act="save-draft">Save draft</button>
          <button class="btn" data-act="post-now">${I.send} Post now</button>
          <button class="btn primary" data-act="schedule">${I.clock} ${editing ? 'Update schedule' : 'Schedule'}</button>
        </div>
      </div>
      <aside class="pv"><div class="pv-tabs" id="c-pvtabs"></div><div id="c-preview"></div><div class="pv-note" id="c-pvnote"></div></aside>
    </div>`);
  const ta = app.querySelector('#c-caption');
  ta.value = c.tab === 'all' ? c.caption : captionFor(c.tab);
  ta.addEventListener('input', () => {
    if (c.tab === 'all') c.caption = ta.value; else c.overrides[c.tab] = ta.value;
    updCaption(); updPreview(); updIssues();
  });
  app.querySelector('#c-link').addEventListener('input', (e) => { c.link = e.target.value.trim(); updPreview(); });
  for (const k of ['date', 'time']) app.querySelector(`#c-${k}`).addEventListener('input', (e) => { c[k] = e.target.value; updWhen(); });
  const file = app.querySelector('#c-file');
  file.addEventListener('change', () => { addFiles([...file.files]); file.value = ''; });
  updAccts(); updTabs(); updCaption(); updMedia(); updPreview(); updIssues(); updWhen();
}

function updAccts() {
  const c = st.c, box = app.querySelector('#c-accts');
  if (!box) return;
  if (!st.accounts.length) { box.innerHTML = `<div class="muted small">No accounts yet. <a href="#/accounts">Connect Instagram, Facebook, X and more →</a></div>`; return; }
  box.innerHTML = st.accounts.map((a) => {
    const ok = P(a.platform).formats.includes(c.format) && a.status !== 'reauth';
    const on = c.selected.includes(a.id);
    return `<div class="acct ${on ? 'on' : ''} ${ok ? '' : 'off'}" data-act="toggle-acct" data-id="${a.id}" title="${ok ? '' : esc(a.status === 'reauth' ? 'Reconnect this account first' : `${P(a.platform).name} doesn't support ${c.format}s`)}">
      ${accAv(a)}<span style="font-weight:600;font-size:13px">${esc(a.handle && a.platform !== 'facebook' && a.platform !== 'linkedin' ? '@' + a.handle : a.name)}</span>${a.demo ? '<span class="pill" style="font-size:10px">demo</span>' : ''}
      <span class="chk">${on ? I.check : ''}</span></div>`;
  }).join('');
}

function updTabs() {
  const c = st.c, box = app.querySelector('#c-tabs');
  const plats = selPlatforms();
  if (c.tab !== 'all' && !plats.includes(c.tab)) c.tab = 'all';
  box.innerHTML = `<button class="${c.tab === 'all' ? 'on' : ''}" data-act="tab" data-t="all">All networks</button>` + (plats.length > 1 || Object.keys(c.overrides).length ? plats.map((pl) =>
    `<button class="${c.tab === pl ? 'on' : ''}" data-act="tab" data-t="${pl}" title="Customize for ${P(pl).name}">${badge(pl, 'xs')}${P(pl).name}${c.overrides[pl] != null ? '<span class="mod"></span>' : ''}</button>`).join('') : '');
}

function updCaption() {
  const c = st.c, box = app.querySelector('#c-counts');
  const plats = c.tab === 'all' ? selPlatforms() : [c.tab];
  box.innerHTML = plats.map((pl) => {
    const n = captionFor(pl).length, lim = P(pl).limits.chars;
    return lim < 10000 ? `<span class="cnt ${n > lim ? 'over' : ''}" title="${P(pl).name}">${badge(pl, 'xs')}${lim - n}</span>` : '';
  }).join('') + (c.tab !== 'all' ? `<span class="spacer"></span><button class="btn sm ghost" data-act="reset-ovr" style="height:24px">Use main caption</button>` : '');
}

function updMedia() {
  const c = st.c, box = app.querySelector('#c-media');
  if (!box) return;
  const items = c.media.map((m, i) => `<div class="mitem">${m.mime.startsWith('video/') ? `<video src="${esc(m.url)}" muted></video><span class="badge">VIDEO</span>` : `<img src="${esc(m.url)}" alt="">`}
    <button class="x" data-act="rm-media" data-i="${i}" title="Remove">${I.x}</button>
    ${c.media.length > 1 ? `<div class="mv">${i > 0 ? `<button data-act="mv-media" data-i="${i}" data-d="-1">${I.left}</button>` : ''}${i < c.media.length - 1 ? `<button data-act="mv-media" data-i="${i}" data-d="1">${I.right}</button>` : ''}</div>` : ''}</div>`).join('')
    + c.uploading.map((u) => `<div class="mitem">${u.preview ? `<img src="${u.preview}" alt="" style="opacity:.5">` : ''}<div style="position:absolute;inset:0;display:grid;place-items:center"><span class="spin" style="color:var(--accent)"></span></div><div class="prog"><i style="width:${u.pct}%"></i></div></div>`).join('');
  box.innerHTML = `${items ? `<div class="mgrid">${items}</div>` : ''}
    <div class="drop" id="c-drop" data-act="pick">${I.upload}<div style="font-weight:600;margin-top:4px">Drop photos or videos, or click to browse</div><div class="small">JPG, PNG, WebP, GIF, MP4, MOV. Photos are converted to high-quality JPEG and stripped of location data.</div></div>`;
  const drop = box.querySelector('#c-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('drag'); addFiles([...e.dataTransfer.files]); });
}

function previewAccount(pl) {
  const a = selAccounts().find((x) => x.platform === pl) || st.accounts.find((x) => x.platform === pl);
  return a || { name: st.user.name, handle: st.user.name.toLowerCase().replace(/[^a-z0-9]/g, ''), platform: pl, meta: {} };
}

function updPreview() {
  const c = st.c;
  let plats = selPlatforms();
  if (!plats.length) plats = [...new Set(st.accounts.map((a) => a.platform))];
  if (!plats.length) plats = st.platforms.filter((p) => p.formats.includes(c.format)).map((p) => p.id);
  if (!plats.includes(c.pv)) c.pv = plats[0];
  app.querySelector('#c-pvtabs').innerHTML = plats.map((pl) => `<button class="${pl === c.pv ? 'on' : ''}" data-act="pv" data-p="${pl}" title="${P(pl).name}">${badge(pl)}</button>`).join('');
  const p = P(c.pv);
  const fmt = p.formats.includes(c.format) ? c.format : 'post';
  c.idx = Math.min(c.idx, Math.max(0, c.media.length - 1));
  app.querySelector('#c-preview').innerHTML = `<div class="phone">${renderPreview({ platform: c.pv, format: fmt, account: previewAccount(c.pv), caption: captionFor(c.pv), media: c.media, link: c.link, idx: c.idx, limits: p.limits })}</div>`;
  app.querySelector('#c-pvnote').textContent = `${p.name} ${fmt} preview${p.note ? ' · ' + p.note : ''}`;
}

function updIssues() {
  const list = issues();
  app.querySelector('#c-issues').innerHTML = list.map((x) => `<div class="issue" style="${x.soft ? 'background:var(--surface-2);color:var(--muted)' : ''}">${x.pl ? badge(x.pl, 'xs') : I.alert}<span>${esc(x.msg)}${x.link ? ` <a href="${x.link}">Go</a>` : ''}</span></div>`).join('');
}

function whenDate() { const [h, m] = (st.c.time || '09:00').split(':').map(Number); const [y, mo, d] = (st.c.date || '').split('-').map(Number); return new Date(y, mo - 1, d, h, m); }
function updWhen() {
  const d = whenDate(), el = app.querySelector('#c-whenlbl');
  if (!el) return;
  el.innerHTML = isNaN(d) ? 'Pick a date and time.' : d.getTime() < Date.now() ? `<span style="color:var(--bad)">That time has passed. Pick a future time or use Post now.</span>` : `Goes out ${esc(fmtWhen(d.toISOString()))} (${esc(relTime(d.toISOString()))}).`;
}

// ----- media upload -----
async function prepImage(file) {
  if (file.type === 'image/gif') {
    const img = await createImageBitmap(file);
    return { blob: file, w: img.width, h: img.height, name: file.name };
  }
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const max = 3000, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
  return { blob, w: cv.width, h: cv.height, name: file.name.replace(/\.\w+$/, '') + '.jpg' };
}
function videoMeta(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => { resolve({ w: v.videoWidth, h: v.videoHeight, dur: v.duration }); URL.revokeObjectURL(url); };
    v.onerror = () => { resolve({}); URL.revokeObjectURL(url); };
    v.src = url;
  });
}
function upload(blob, meta, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/media');
    x.setRequestHeader('X-Requested-With', 'fetch');
    x.setRequestHeader('X-CSRF-Token', st.csrf);
    x.setRequestHeader('X-Filename', encodeURIComponent(meta.name || 'upload'));
    if (meta.w) { x.setRequestHeader('X-Width', meta.w); x.setRequestHeader('X-Height', meta.h); }
    if (meta.dur) x.setRequestHeader('X-Duration', meta.dur);
    x.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(d.media) : reject(new Error(d.error || 'Upload failed')); };
    x.onerror = () => reject(new Error('Upload failed — check your connection.'));
    x.send(blob);
  });
}
async function addFiles(files) {
  const c = st.c;
  for (const file of files) {
    if (!/^(image|video)\//.test(file.type)) { toast(`${file.name}: unsupported file type`, 'bad'); continue; }
    const u = { pct: 0, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null };
    c.uploading.push(u); updMedia(); updIssues();
    try {
      let blob = file, meta = { name: file.name };
      if (file.type.startsWith('image/')) { const r = await prepImage(file); blob = r.blob; meta = { name: r.name, w: r.w, h: r.h }; }
      else { const v = await videoMeta(file); meta = { name: file.name, w: v.w, h: v.h, dur: v.dur }; }
      const m = await upload(blob, meta, (p) => { u.pct = p; const bar = app.querySelectorAll('.mitem .prog i'); bar.forEach((b) => (b.style.width = p + '%')); });
      if (st.c === c) c.media.push(m);
    } catch (e) { toast(e.message, 'bad'); }
    finally {
      c.uploading = c.uploading.filter((x) => x !== u);
      if (u.preview) URL.revokeObjectURL(u.preview);
      if (st.c === c && app.querySelector('#c-media')) { updMedia(); updPreview(); updIssues(); }
    }
  }
}

async function submitPost(mode) {
  const c = st.c;
  const hard = issues().filter((x) => !x.soft);
  if (hard.length && mode !== 'draft') { toast(hard[0].msg, 'bad'); return; }
  if (c.uploading.length) { toast('Wait for uploads to finish.', 'bad'); return; }
  const when = whenDate();
  if (mode === 'schedule' && (isNaN(when) || when.getTime() < Date.now())) { toast('Pick a time in the future, or use Post now.', 'bad'); return; }
  if (mode === 'draft' && !c.selected.length) { toast('Choose at least one account.', 'bad'); return; }
  const plats = new Set(selPlatforms());
  const body = {
    caption: c.caption, format: c.format, link: c.link, mediaIds: c.media.map((m) => m.id),
    targets: selAccounts().map((a) => ({ accountId: a.id, caption: plats.has(a.platform) && c.overrides[a.platform] != null ? c.overrides[a.platform] : null })),
    scheduledAt: isNaN(when) ? null : when.toISOString(),
    status: mode === 'draft' ? 'draft' : 'scheduled',
    when: mode === 'now' ? 'now' : undefined,
  };
  if (mode === 'draft' && isNaN(when)) body.scheduledAt = null;
  const btns = app.querySelectorAll('.actions .btn');
  btns.forEach((b) => (b.disabled = true));
  try {
    await api(c.id ? `/api/posts/${c.id}` : '/api/posts', { method: c.id ? 'PUT' : 'POST', body });
    toast(mode === 'now' ? 'Publishing now…' : mode === 'draft' ? 'Draft saved' : `Scheduled for ${fmtWhen(when.toISOString())}`, 'ok');
    st.c = null;
    await refreshPosts();
    st.filter = mode === 'draft' ? 'drafts' : 'upcoming';
    go('#/dashboard');
  } catch (e) {
    toast(e.message, 'bad');
    btns.forEach((b) => (b.disabled = false));
  }
}

// ---------------- calendar ----------------
function renderCalendar() {
  if (!st.cal) { const d = new Date(); st.cal = new Date(d.getFullYear(), d.getMonth(), 1); }
  const m = st.cal, first = new Date(m.getFullYear(), m.getMonth(), 1 - m.getDay());
  const today = dateKey(new Date());
  const byDay = {};
  for (const p of st.posts) {
    const iso = p.status === 'published' || p.status === 'partial' ? p.publishedAt || p.scheduledAt : p.scheduledAt;
    if (!iso) continue;
    (byDay[dateKey(new Date(iso))] ||= []).push({ p, t: new Date(iso) });
  }
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i), k = dateKey(d);
    const evs = (byDay[k] || []).sort((a, b) => a.t - b.t);
    const past = k < today;
    cells += `<div class="day ${d.getMonth() !== m.getMonth() ? 'out' : ''} ${k === today ? 'today' : ''} ${past ? 'past' : ''}" ${past ? '' : `data-act="cal-day" data-d="${k}"`}>
      <span class="d">${d.getDate()}</span>${past ? '' : `<span class="add">${I.plus}</span>`}
      ${evs.slice(0, 4).map(({ p, t }) => `<div class="ev ${p.status}" data-act="cal-ev" data-id="${p.id}" title="${esc(p.caption.slice(0, 120))}"><span class="pbs">${[...new Set(p.targets.map((x) => x.platform))].map((pl) => badge(pl, 'xs')).join('')}</span><span class="t">${t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span><span class="c">${esc(p.caption || p.format)}</span></div>`).join('')}
      ${evs.length > 4 ? `<div class="small muted" style="padding:2px 6px">+${evs.length - 4} more</div>` : ''}
    </div>`;
  }
  app.innerHTML = shell(`
    <div class="head"><div><h1>Calendar</h1><p>Click any day to schedule a post for it.</p></div><span class="spacer"></span><a class="btn primary" href="#/compose">${I.plus} Create post</a></div>
    <div class="card" style="overflow:hidden">
      <div class="cal-head"><h2>${m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <button class="btn sm icon" data-act="cal-nav" data-d="-1">${I.left}</button><button class="btn sm icon" data-act="cal-nav" data-d="1">${I.right}</button>
        <button class="btn sm" data-act="cal-nav" data-d="0">Today</button><span class="spacer"></span>
        <span class="row small muted" style="gap:12px"><span class="row" style="gap:4px"><span class="tgt"><span class="st" style="background:var(--accent)"></span></span>Scheduled</span><span class="row" style="gap:4px"><span class="tgt"><span class="st published"></span></span>Published</span><span class="row" style="gap:4px"><span class="tgt"><span class="st failed"></span></span>Failed</span></span></div>
      <div class="cal">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells}</div>
    </div>`);
}

function showPostModal(p) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal card"><div class="row pad" style="border-bottom:1px solid var(--border)"><b>Post details</b><span class="spacer"></span><button class="btn ghost icon sm" data-close>${I.x}</button></div><div class="plist">${postRow(p)}</div>
    <div class="pad" style="border-top:1px solid var(--border)">${p.targets.map((t) => { const a = st.accounts.find((x) => x.id === t.accountId); return `<div class="row" style="padding:6px 0">${badge(t.platform, 'xs')}<span class="grow">${esc(a ? a.name : P(t.platform).name)}</span>${statusPill(t.status === 'pending' ? 'scheduled' : t.status)}${t.url ? `<a class="btn ghost sm" href="${esc(t.url)}" target="_blank" rel="noopener">${I.ext} View</a>` : t.demo ? '<span class="small muted">demo</span>' : ''}</div>`; }).join('')}</div></div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]') || e.target.closest('[data-act]')) setTimeout(() => bg.remove(), 0); });
  app.append(bg);
}

// ---------------- accounts ----------------
function renderAccounts() {
  const cards = st.platforms.map((p) => {
    const accs = st.accounts.filter((a) => a.platform === p.id);
    return `<div class="card pad plat">
      <div class="plat-h">${badge(p.id, 'lg')}<div class="grow"><h3>${esc(p.name)}</h3><div class="small muted">${p.configured ? '<span class="pill ok"><span class="dot"></span>Live API</span>' : '<span class="pill"><span class="dot"></span>Demo mode</span>'}</div></div>
        ${p.configured ? `<a class="btn sm primary" href="/oauth/${p.id}/start">${I.link} Connect</a>` : `<button class="btn sm" data-act="demo" data-p="${p.id}">${I.plus} Demo account</button>`}</div>
      <div class="fmts">${p.formats.map((f) => `<span class="pill acc">${f === 'post' ? 'Posts' : f === 'story' ? 'Stories' : 'Reels / video'}</span>`).join('')}<span class="pill">${p.limits.chars.toLocaleString()} chars</span><span class="pill">${p.limits.media} media max</span></div>
      ${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ''}
      ${accs.length ? `<div class="alist">${accs.map((a) => `<div class="arow">${avatar(a)}<div class="grow"><div style="font-weight:600;font-size:13px">${esc(a.name)}</div><div class="small muted">${a.handle && a.handle !== a.name ? '@' + esc(a.handle) + ' · ' : ''}${a.demo ? 'Demo — nothing is really posted' : a.status === 'reauth' ? '<span style="color:var(--bad)">Login expired — reconnect</span>' : a.tokenExpiresAt ? 'Token renews ' + esc(relTime(new Date(a.tokenExpiresAt).toISOString())) : 'Connected'}</div></div>
        ${a.meta?.boards?.length ? `<select class="input" data-act="board" data-id="${a.id}">${a.meta.boards.map((b) => `<option value="${esc(b.id)}" ${b.id === a.meta.boardId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : ''}
        ${a.status === 'reauth' && p.configured ? `<a class="btn sm" href="/oauth/${p.id}/start">Reconnect</a>` : ''}
        <button class="btn ghost sm icon danger" data-act="disconnect" data-id="${a.id}" title="Disconnect">${I.trash}</button></div>`).join('')}</div>` : ''}
      ${p.configured ? '' : `<div class="setup">To connect a real account, add <code>${p.id.toUpperCase()}_CLIENT_ID</code> and <code>${p.id.toUpperCase()}_CLIENT_SECRET</code> to the server's <code>.env</code>, and register this redirect URL in the ${esc(p.name)} developer console:<br><code>${esc(p.redirectUri)}</code></div>`}
    </div>`;
  }).join('');
  app.innerHTML = shell(`
    <div class="head"><div><h1>Accounts</h1><p>Sign in with each network to let Autopost publish for you. We never see your passwords — access uses each platform's official OAuth login, and tokens are encrypted at rest.</p></div></div>
    <div class="plats">${cards}</div>`);
}

// ---------------- events ----------------
app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, c = st.c;
  try {
    switch (act) {
      case 'logout': await api('/api/auth/logout', { method: 'POST' }); st.user = null; st.csrf = null; location.hash = '#/login'; return boot();
      case 'filter': st.filter = el.dataset.f; return renderDashboard();
      case 'publish': await api(`/api/posts/${el.dataset.id}/publish`, { method: 'POST' }); toast('Publishing now…', 'ok'); await refreshPosts(); return route();
      case 'retry': await api(`/api/posts/${el.dataset.id}/retry`, { method: 'POST' }); toast('Retrying…'); await refreshPosts(); return route();
      case 'dup': st.c = null; return go(`#/compose?dup=${el.dataset.id}`);
      case 'del':
        if (!confirm('Delete this post? This only removes it from Autopost; anything already published stays live.')) return;
        await api(`/api/posts/${el.dataset.id}`, { method: 'DELETE' }); toast('Deleted'); await refreshPosts(); return route();
      case 'demo': await api('/api/accounts/demo', { method: 'POST', body: { platform: el.dataset.p } }); toast(`${P(el.dataset.p).name} demo account added`, 'ok'); st.accounts = (await api('/api/accounts')).accounts; return renderAccounts();
      case 'disconnect':
        if (!confirm('Disconnect this account? Scheduled posts to it will fail until you reconnect.')) return;
        await api(`/api/accounts/${el.dataset.id}`, { method: 'DELETE' }); st.accounts = (await api('/api/accounts')).accounts; toast('Disconnected'); return renderAccounts();
      case 'cal-nav': { const d = Number(el.dataset.d); const n = new Date(); st.cal = d === 0 ? new Date(n.getFullYear(), n.getMonth(), 1) : new Date(st.cal.getFullYear(), st.cal.getMonth() + d, 1); return renderCalendar(); }
      case 'cal-day': if (e.target.closest('.ev')) return; st.c = null; return go(`#/compose?date=${el.dataset.d}`);
      case 'cal-ev': { e.stopPropagation(); const p = st.posts.find((x) => x.id === el.dataset.id); if (!p) return; if (['draft', 'scheduled', 'failed'].includes(p.status)) { st.c = null; return go(`#/compose/${p.id}`); } return showPostModal(p); }
      // composer
      case 'toggle-acct': {
        if (el.classList.contains('off')) return toast(el.title, 'bad');
        const id = el.dataset.id;
        c.selected = c.selected.includes(id) ? c.selected.filter((x) => x !== id) : [...c.selected, id];
        const a = st.accounts.find((x) => x.id === id);
        if (c.selected.includes(id)) c.pv = a.platform;
        updAccts(); updTabs(); updCaption(); updPreview(); updIssues(); return;
      }
      case 'format': {
        c.format = el.dataset.f;
        const drop = selAccounts().filter((a) => !P(a.platform).formats.includes(c.format));
        if (drop.length) { c.selected = c.selected.filter((id) => !drop.some((a) => a.id === id)); toast(`${[...new Set(drop.map((a) => P(a.platform).name))].join(', ')} ${drop.length > 1 ? "don't" : "doesn't"} support ${c.format}s — deselected.`); }
        app.querySelectorAll('#c-format button').forEach((b) => b.classList.toggle('on', b.dataset.f === c.format));
        updAccts(); updTabs(); updCaption(); updPreview(); updIssues(); return;
      }
      case 'tab': {
        c.tab = el.dataset.t;
        if (c.tab !== 'all' && c.overrides[c.tab] == null) c.overrides[c.tab] = c.caption;
        app.querySelector('#c-caption').value = c.tab === 'all' ? c.caption : c.overrides[c.tab];
        if (c.tab !== 'all') c.pv = c.tab;
        updTabs(); updCaption(); updPreview(); app.querySelector('#c-caption').focus(); return;
      }
      case 'reset-ovr': delete c.overrides[c.tab]; c.tab = 'all'; app.querySelector('#c-caption').value = c.caption; updTabs(); updCaption(); updPreview(); updIssues(); return;
      case 'pick': return app.querySelector('#c-file').click();
      case 'rm-media': c.media.splice(Number(el.dataset.i), 1); updMedia(); updPreview(); updIssues(); return;
      case 'mv-media': { const i = Number(el.dataset.i), j = i + Number(el.dataset.d); [c.media[i], c.media[j]] = [c.media[j], c.media[i]]; updMedia(); updPreview(); return; }
      case 'pv': c.pv = el.dataset.p; c.idx = 0; updPreview(); return;
      case 'pv-prev': c.idx = Math.max(0, c.idx - 1); updPreview(); return;
      case 'pv-next': c.idx = Math.min(c.media.length - 1, c.idx + 1); updPreview(); return;
      case 'quick': {
        const n = new Date(); let d;
        if (el.dataset.q === '1h') d = new Date(n.getTime() + 60 * 60e3);
        else if (el.dataset.q === 'tom9') d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 9, 0);
        else if (el.dataset.q === 'tom18') d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 18, 0);
        else { const add = ((8 - n.getDay()) % 7) || 7; d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + add, 9, 0); }
        c.date = dateKey(d); c.time = timeKey(d);
        app.querySelector('#c-date').value = c.date; app.querySelector('#c-time').value = c.time; updWhen(); return;
      }
      case 'save-draft': return submitPost('draft');
      case 'post-now': return submitPost('now');
      case 'schedule': return submitPost('schedule');
    }
  } catch (err) { toast(err.message, 'bad'); }
});
app.addEventListener('change', async (e) => {
  if (e.target.dataset.act === 'board') {
    try { await api(`/api/accounts/${e.target.dataset.id}`, { method: 'PATCH', body: { boardId: e.target.value } }); toast('Board saved', 'ok'); st.accounts = (await api('/api/accounts')).accounts; }
    catch (err) { toast(err.message, 'bad'); }
  }
});

window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/compose')) st.c = null; route(); });

// Keep the dashboard/calendar live while things are publishing.
setInterval(async () => {
  if (!st.user || document.hidden || !/^\/(dashboard|calendar)?$/.test(st.route) && st.route !== '') return;
  const live = st.posts.some((p) => ['publishing', 'retrying'].includes(p.status) || (p.status === 'scheduled' && Date.parse(p.scheduledAt) < Date.now() + 20e3));
  if (!live) return;
  try {
    const before = JSON.stringify(st.posts.map((p) => [p.id, p.status]));
    await refreshPosts();
    if (JSON.stringify(st.posts.map((p) => [p.id, p.status])) !== before && !document.querySelector('.modal-bg')) route();
  } catch {}
}, 4000);

async function boot() {
  try {
    const me = await api('/api/me');
    st.user = me.user; st.csrf = me.csrf || null; st.signupOpen = !!me.signupOpen;
    if (st.user) await loadAll();
  } catch (e) { toast(e.message, 'bad'); }
  route();
}
boot();
