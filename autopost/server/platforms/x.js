// X (Twitter) API v2 with OAuth 2.0 + PKCE.
// Docs: docs.x.com/x-api/posts/creation-of-a-post, docs.x.com/x-api/media
import { api, poll, readMedia, isVideo, PlatformError, exchangeCodeStandard, refreshStandard } from './common.js';

const TOKEN = 'https://api.x.com/2/oauth2/token';
const MEDIA = 'https://api.x.com/2/media/upload';

async function uploadMedia(at, m) {
  const bytes = readMedia(m);
  if (!isVideo(m)) {
    const fd = new FormData();
    fd.append('media', new Blob([bytes], { type: m.mime }), m.file);
    fd.append('media_category', m.mime === 'image/gif' ? 'tweet_gif' : 'tweet_image');
    const { data } = await api(MEDIA, { method: 'POST', token: at, body: fd });
    return data.data?.id || data.id || data.media_id_string;
  }
  // Chunked upload for video.
  const { data: init } = await api(`${MEDIA}/initialize`, { method: 'POST', token: at, json: { media_type: m.mime, total_bytes: bytes.length, media_category: 'tweet_video' } });
  const id = init.data.id;
  const CHUNK = 4 * 1024 * 1024;
  for (let i = 0, seg = 0; i < bytes.length; i += CHUNK, seg++) {
    const fd = new FormData();
    fd.append('media', new Blob([bytes.subarray(i, i + CHUNK)]), 'chunk');
    fd.append('segment_index', String(seg));
    await api(`${MEDIA}/${id}/append`, { method: 'POST', token: at, body: fd });
  }
  const { data: fin } = await api(`${MEDIA}/${id}/finalize`, { method: 'POST', token: at });
  if (fin.data?.processing_info) {
    await poll(async () => {
      const { data } = await api(MEDIA, { token: at, query: { command: 'STATUS', media_id: id } });
      const s = data.data?.processing_info?.state;
      if (s === 'failed') throw new PlatformError('X could not process the video.');
      return !s || s === 'succeeded';
    }, { every: 5000 });
  }
  return id;
}

export default {
  id: 'x',
  name: 'X',
  formats: ['post'],
  limits: { chars: 280, media: 4, requiresMedia: false },
  note: 'Free tier allows a limited number of posts per month.',
  oauth: {
    authorizeUrl: 'https://x.com/i/oauth2/authorize',
    scopes: ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'],
    scopeSep: ' ',
    pkce: true,
  },

  exchange: (ctx) => exchangeCodeStandard(TOKEN, { ...ctx, auth: 'basic' }),
  needsRefresh: (t) => t.expiresAt && t.expiresAt - Date.now() < 5 * 60e3,
  refresh: (t, creds) => refreshStandard(TOKEN, t.refreshToken, creds, { auth: 'basic' }),

  async accounts(tokens) {
    const { data } = await api('https://api.x.com/2/users/me', { token: tokens.accessToken, query: { 'user.fields': 'profile_image_url,verified' } });
    const u = data.data;
    return [{ remoteId: u.id, name: u.name, handle: u.username, avatar: u.profile_image_url, meta: { verified: !!u.verified } }];
  },

  async publish({ tokens, account, caption, media }) {
    if (media.length > 4) throw new PlatformError('X allows up to 4 images, or 1 video.');
    const ids = [];
    for (const m of media) ids.push(await uploadMedia(tokens.accessToken, m));
    const body = { text: caption };
    if (ids.length) body.media = { media_ids: ids };
    const { data } = await api('https://api.x.com/2/tweets', { method: 'POST', token: tokens.accessToken, json: body });
    return { remoteId: data.data.id, url: `https://x.com/${account.handle}/status/${data.data.id}` };
  },
};
