// True-to-platform post previews. Each renderer returns HTML for the phone screen.
import { I } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Escape, then highlight #hashtags, @mentions and links the way feeds do. */
export function rich(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+)|(^|[\s(])([#@][\p{L}\p{N}_.]+)/gu, (m, url, pre, tag) =>
    url ? `<span class="hl">${url.length > 32 ? url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 28) + '…' : url.replace(/^https?:\/\/(www\.)?/, '')}</span>` : `${pre}<span class="hl">${tag}</span>`);
}

/** Truncate like the platform does, with its "more" label. */
function clip(text, max, label = 'more', lines = 0) {
  let t = text;
  let cut = false;
  if (lines) {
    const ls = t.split('\n');
    if (ls.length > lines) { t = ls.slice(0, lines).join('\n'); cut = true; }
  }
  if (t.length > max) { t = t.slice(0, max).replace(/\s+\S*$/, ''); cut = true; }
  return rich(t) + (cut ? `<span class="more">… ${label}</span>` : '');
}

const initials = (n) => esc(String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase());
export const avatar = (a, cls = '') => `<span class="av ${cls}">${a?.avatar ? `<img src="${esc(a.avatar)}" alt="" referrerpolicy="no-referrer">` : initials(a?.name)}</span>`;

const isVid = (m) => m?.mime?.startsWith('video/');
const mediaEl = (m) => (isVid(m)
  ? `<video src="${esc(m.url)}" muted loop autoplay playsinline></video>`
  : `<img src="${esc(m.url)}" alt="">`);
const ratio = (m, min, max, fallback = 1) => {
  const r = m?.width && m?.height ? m.width / m.height : fallback;
  return Math.min(max, Math.max(min, r));
};
const placeholder = (h = 'Add a photo or video') => `<div class="ph"><div style="text-align:center">${I.image}<div style="font-size:12px;margin-top:4px">${h}</div></div></div>`;

function carousel(media, idx, aspect, { dots = false, count = true } = {}) {
  const i = Math.min(idx, media.length - 1);
  const m = media[i];
  return `<div class="mbox" style="aspect-ratio:${aspect}">${m ? mediaEl(m) : placeholder()}
    ${media.length > 1 && count ? `<span class="cnum">${i + 1}/${media.length}</span>` : ''}
    ${media.length > 1 && i > 0 ? `<button class="carrow l" data-act="pv-prev">${I.left}</button>` : ''}
    ${media.length > 1 && i < media.length - 1 ? `<button class="carrow r" data-act="pv-next">${I.right}</button>` : ''}
  </div>${dots && media.length > 1 ? `<div class="cdots">${media.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>` : ''}`;
}

/** Facebook / LinkedIn / X style grid for multiple images. */
function grid(media, { radius = 0, max = 4, aspect = '1.2' } = {}) {
  if (!media.length) return '';
  if (media.length === 1) return `<div class="mbox" style="aspect-ratio:${ratio(media[0], 0.8, 1.91, 1.2)};border-radius:${radius}px">${mediaEl(media[0])}</div>`;
  const shown = media.slice(0, max), extra = media.length - shown.length;
  const n = shown.length;
  const tpl = n === 2 ? 'grid-template-columns:1fr 1fr' : n === 3 ? 'grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr' : 'grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr';
  return `<div class="mgrid-pv" style="${tpl};aspect-ratio:${aspect};border-radius:${radius}px;overflow:hidden">${shown.map((m, k) =>
    `<div class="mbox" style="${n === 3 && k === 0 ? 'grid-row:span 2;' : ''}">${mediaEl(m)}${k === n - 1 && extra > 0 ? `<div class="plus">+${extra}</div>` : ''}</div>`).join('')}</div>`;
}

const statusBar = (dark) => `<div class="sbar" style="${dark ? 'color:#fff' : ''}"><span>9:41</span><span class="isl"></span><span class="ic"><i style="width:17px;height:10px"></i><i style="width:24px;height:11px;border-radius:3px"></i></span></div>`;
const ghost = () => `<div class="ghostpost"><span class="gav"></span><div style="flex:1"><div class="gl" style="width:40%"></div><div class="gl"></div><div class="gl" style="width:75%"></div></div></div>`;

// ---------------- Instagram ----------------
function instagram(d) {
  const a = d.account, user = esc(a.handle || a.name);
  if (d.format === 'story') return storyLike(d, 'ig');
  if (d.format === 'reel') return vertical(d, 'reel');
  return `<div class="screen ig">${statusBar()}
    <div class="apphead"><span style="font:600 22px/1 'Segoe Script','Brush Script MT',cursive">Instagram</span><span class="spacer"></span>${I.heart}${I.plane}</div>
    <div class="feedscroll">
      <div class="ig-h"><span class="ring">${avatar(a)}</span><b style="font-size:13.5px">${user}</b><span class="spacer"></span>${I.dots}</div>
      ${carousel(d.media, d.idx, ratio(d.media[d.idx] || d.media[0], 0.8, 1.91), { dots: false })}
      <div class="ig-acts">${I.heart}${I.bubble}${I.plane}${d.media.length > 1 ? `<span class="cdots" style="flex:1;padding:0">${d.media.map((_, k) => `<i class="${k === Math.min(d.idx, d.media.length - 1) ? 'on' : ''}"></i>`).join('')}</span>` : '<span class="spacer"></span>'}${I.bookmark}</div>
      <div style="padding:0 12px 4px;font-weight:600;font-size:13.5px">Be the first to like this</div>
      ${d.caption ? `<div class="ig-cap"><b>${user}</b> ${clip(d.caption, 125, 'more', 2)}</div>` : ''}
      <div class="ig-time">Just now</div>
      ${ghost()}
    </div>
    <div class="tabbar">${I.home}${I.search}${I.square}${I.reel}${avatar(a, 'xs').replace('class="av xs"', 'class="av" style="width:24px;height:24px;font-size:10px"')}</div>
  </div>`;
}

// ---------------- Facebook ----------------
function facebook(d) {
  const a = d.account;
  if (d.format === 'story') return storyLike(d, 'fb');
  if (d.format === 'reel') return vertical(d, 'fbreel');
  const linkCard = d.link && !d.media.length ? `<div class="fb-link"><div class="d">${esc(hostOf(d.link))}</div><div class="t">${esc(hostOf(d.link))}</div></div>` : '';
  return `<div class="screen fb">${statusBar()}
    <div class="apphead" style="color:#0866ff;font-size:26px;letter-spacing:-.04em;border:0">facebook<span class="spacer"></span><span style="color:#050505;display:flex;gap:12px">${I.plus}${I.search}</span></div>
    <div class="feedscroll fb-feed"><div class="blk">
      <div class="fb-h">${avatar(a)}<div class="grow"><div class="fb-name">${esc(a.name)}</div><div class="fb-sub">Just now · ${I.globe}</div></div><span style="color:#65676b">${I.dots}</span></div>
      ${d.caption ? `<div class="fb-t">${clip(d.caption, d.media.length ? 240 : 480, 'See more')}</div>` : ''}
      ${grid(d.media, { aspect: d.media.length === 2 ? '1.5' : '1' })}${linkCard}
      <div class="fb-react"><span>Be the first to react</span><span></span></div>
      <div class="fb-acts"><span>${I.thumb} Like</span><span>${I.bubbleR} Comment</span><span>${I.share} Share</span></div>
    </div><div class="blk">${ghost()}</div></div>
  </div>`;
}

// ---------------- X ----------------
function x(d) {
  const a = d.account, lim = d.limits?.chars || 280;
  let text = rich(d.caption);
  if (d.caption.length > lim) text = rich(d.caption.slice(0, lim)) + `<span class="over">${esc(d.caption.slice(lim))}</span>`;
  return `<div class="screen">${statusBar()}
    <div class="apphead" style="justify-content:center;border-color:#eff3f4"><span class="pb pb-x" style="width:26px;height:26px;background:none;color:#000">${'<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round"><path d="M5 4l14 16M19 4 5 20"/></svg>'}</span></div>
    <div class="feedscroll">
      <div class="xp">${avatar(a)}<div class="grow">
        <div class="xp-n"><b>${esc(a.name)}</b>${a.meta?.verified ? I.verified : ''}<span>@${esc(a.handle || a.name)} · now</span><span class="spacer"></span><span style="color:#536471">${I.dots}</span></div>
        ${d.caption ? `<div class="xp-t">${text}</div>` : ''}
        ${d.media.length ? `<div class="xp-m">${grid(d.media.slice(0, 4), { aspect: d.media.length === 1 ? ratio(d.media[0], 0.75, 1.91, 1.78) : '1.78' })}</div>` : ''}
        <div class="xp-a"><span>${I.bubbleR}</span><span>${I.repost}</span><span>${I.heart}</span><span>${I.bars}</span><span style="gap:12px">${I.bookmark}${I.share}</span></div>
      </div></div>
      <div style="padding:0 14px">${ghost()}</div>
    </div>
  </div>`;
}

// ---------------- LinkedIn ----------------
function linkedin(d) {
  const a = d.account;
  return `<div class="screen">${statusBar()}
    <div class="apphead" style="gap:10px;border:0">${avatar(a).replace('class="av "', 'class="av" style="width:30px;height:30px;font-size:11px"')}<span style="flex:1;height:32px;background:#edf3f8;border-radius:4px;display:flex;align-items:center;gap:6px;padding:0 10px;color:#666;font-weight:400">${I.search.replace('class="ico"', 'class="ico sm"')} Search</span></div>
    <div class="feedscroll li-feed"><div class="li">
      <div class="li-h">${avatar(a)}<div class="grow"><div class="li-n">${esc(a.name)} <span style="color:rgba(0,0,0,.6);font-weight:400">· You</span></div><div class="li-s">${esc(a.meta?.headline || 'Your headline')}</div><div class="li-s">now · ${I.globe}</div></div><span style="color:#666">${I.dots}</span></div>
      ${d.caption ? `<div class="li-t">${clip(d.caption, 210, 'more', 3)}</div>` : ''}
      ${grid(d.media, { aspect: '1' })}
      <div class="li-r"><span>Be the first to react</span></div>
      <div class="li-acts"><span>${I.thumb}Like</span><span>${I.bubbleR}Comment</span><span>${I.repost}Repost</span><span>${I.plane}Send</span></div>
    </div><div class="li">${ghost()}</div></div>
  </div>`;
}

// ---------------- TikTok ----------------
function tiktok(d) { return vertical(d, 'tiktok'); }

// ---------------- Threads ----------------
function threads(d) {
  const a = d.account, lim = d.limits?.chars || 500;
  return `<div class="screen">${statusBar()}
    <div class="apphead" style="justify-content:center;font-size:24px;border-color:#eee">@</div>
    <div class="feedscroll">
      <div class="th">${avatar(a)}<div class="grow">
        <div class="th-n"><b>${esc(a.handle || a.name)}</b><span>now</span><span class="spacer"></span><span style="color:#999">${I.dots}</span></div>
        ${d.caption ? `<div class="th-t">${rich(d.caption.slice(0, lim))}</div>` : ''}
        ${d.caption.length > lim ? `<div class="th-over">Over the ${lim}-character limit by ${d.caption.length - lim}</div>` : ''}
        ${d.media.length ? `<div class="th-m">${d.media.map((m) => `<div class="mbox" style="height:${d.media.length > 1 ? 220 : 280}px;aspect-ratio:${ratio(m, 0.6, 1.6, 0.8)};${d.media.length === 1 ? 'max-width:100%' : ''}">${mediaEl(m)}</div>`).join('')}</div>` : ''}
        <div class="th-a">${I.heart}${I.bubbleR}${I.repost}${I.plane}</div>
      </div></div>
      <div style="border-top:1px solid #eee">${ghost()}</div>
    </div>
  </div>`;
}

// ---------------- Pinterest ----------------
function pinterest(d) {
  const a = d.account;
  const [title, ...rest] = (d.caption || '').split('\n');
  const desc = rest.join('\n').trim();
  return `<div class="screen">${statusBar()}
    <div class="feedscroll"><div class="pin-wrap">
      <div class="pin-card"><div style="position:relative">${carousel(d.media, d.idx, ratio(d.media[d.idx] || d.media[0], 0.5, 1.5, 0.67), { count: true })}<span class="pin-top">Save</span></div>
        <div class="pin-b">
          ${d.link ? `<span class="pin-link">${esc(hostOf(d.link))}</span>` : ''}
          ${title ? `<h3>${esc(title.slice(0, 100))}</h3>` : '<h3 style="color:#bbb">Pin title</h3>'}
          ${desc ? `<p>${esc(desc)}</p>` : ''}
          <div class="pin-u">${avatar(a)}${esc(a.name)}<span class="spacer"></span><span style="background:#efefef;border-radius:20px;padding:8px 14px">Follow</span></div>
        </div>
      </div>
    </div></div>
  </div>`;
}

// ---------------- full-screen formats ----------------
function storyLike(d, kind) {
  const a = d.account, i = Math.min(d.idx, Math.max(0, d.media.length - 1)), m = d.media[i];
  return `<div class="screen dark"><div class="vert">
    <div class="bgm">${m ? mediaEl(m) : `<div class="mbox" style="height:100%;background:#222">${placeholder('Stories need a photo or video')}</div>`}</div>
    <div class="shade-t"></div><div class="shade-b" style="height:140px"></div>
    ${statusBar(true)}
    <div class="st-bars">${(d.media.length ? d.media : [0]).map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
    <div class="st-h">${avatar(a)}<span>${esc(kind === 'fb' ? a.name : a.handle || a.name)}</span><span style="opacity:.7;font-weight:400">1m</span><span class="spacer"></span>${I.dots}${I.x}</div>
    ${d.media.length > 1 && i > 0 ? `<button class="carrow l" data-act="pv-prev">${I.left}</button>` : ''}
    ${d.media.length > 1 && i < d.media.length - 1 ? `<button class="carrow r" data-act="pv-next">${I.right}</button>` : ''}
    <div class="st-f">${kind === 'fb' ? `<div class="reply">Reply…</div>${I.thumb}${I.heart}` : `<div class="reply">Send message</div>${I.heart}${I.plane}`}</div>
  </div></div>`;
}

function vertical(d, kind) {
  const a = d.account, i = Math.min(d.idx, Math.max(0, d.media.length - 1)), m = d.media[i];
  const tk = kind === 'tiktok';
  const acts = tk
    ? `<div style="position:relative;margin-bottom:6px">${avatar(a).replace('class="av "', 'class="av" style="width:46px;height:46px;border:1.5px solid #fff"')}<span style="position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);background:#fe2c55;border-radius:50%;width:20px;height:20px;display:grid;place-items:center">${I.plus.replace('class="ico"', 'class="ico" style="width:13px;height:13px"')}</span></div>
       <div>${I.heartF}<div>0</div></div><div>${I.bubble}<div>0</div></div><div>${I.bookmark}<div>0</div></div><div>${I.share}<div>Share</div></div>
       <div style="width:40px;height:40px;border-radius:50%;background:radial-gradient(#555 30%,#111 32%);border:6px solid #222"></div>`
    : `<div>${I.heart}<div>Like</div></div><div>${I.bubble}<div>0</div></div><div>${I.plane}</div><div>${I.dots}</div>`;
  return `<div class="screen dark"><div class="vert">
    <div class="bgm">${m ? mediaEl(m) : `<div class="mbox" style="height:100%;background:#1a1a1a">${placeholder(tk ? 'Add a video or photos' : 'Reels need a video')}</div>`}</div>
    <div class="shade-t"></div><div class="shade-b"></div>
    ${statusBar(true)}
    ${tk ? `<div class="vnav"><span>Following</span><span class="on">For You</span></div>` : `<div class="vnav" style="justify-content:flex-start;padding-left:16px;font-size:20px"><span class="on" style="border:0">Reels</span></div>`}
    ${tk && d.media.length > 1 && !isVid(m) ? `<div style="position:absolute;bottom:96px;left:0;right:0;z-index:2" class="cdots">${d.media.map((_, k) => `<i class="${k === i ? 'on' : ''}" style="${k === i ? 'background:#fff' : 'background:rgba(255,255,255,.4)'}"></i>`).join('')}</div>` : ''}
    ${d.media.length > 1 && i > 0 ? `<button class="carrow l" data-act="pv-prev">${I.left}</button>` : ''}
    ${d.media.length > 1 && i < d.media.length - 1 ? `<button class="carrow r" data-act="pv-next">${I.right}</button>` : ''}
    <div class="side-acts">${acts}</div>
    <div class="v-meta" style="${tk ? 'bottom:70px' : ''}">
      <div class="u">${tk ? '' : avatar(a)}<span>${tk ? '' : ''}${esc(tk ? a.name : a.handle || a.name)}</span>${tk ? '' : '<span class="follow">Follow</span>'}</div>
      ${d.caption ? `<div class="c">${rich(d.caption)}</div>` : ''}
      <div class="snd">${I.music} ${tk ? 'original sound - ' + esc(a.name) : esc(a.handle || a.name) + ' · Original audio'}</div>
    </div>
    ${tk ? `<div class="tabbar" style="position:absolute;bottom:0;left:0;right:0;z-index:3;font-size:10px;color:#fff">${I.home}${I.users}<span style="width:44px;height:28px;border-radius:8px;background:#fff;color:#000;display:grid;place-items:center;box-shadow:-3px 0 0 #25f4ee,3px 0 0 #fe2c55">${I.plus}</span>${I.bubble}${I.user}</div>` : ''}
  </div></div>`;
}

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }

const R = { instagram, facebook, x, linkedin, tiktok, threads, pinterest };
export function renderPreview(d) {
  return (R[d.platform] || x)(d);
}
