// Facebook Pages via the Graph API. Each Page you manage becomes a connected account.
// Docs: developers.facebook.com/docs/pages-api
import { api, poll, publicMediaUrl, isVideo, PlatformError, normaliseTokens } from './common.js';

const G = 'https://graph.facebook.com/v21.0';

export default {
  id: 'facebook',
  name: 'Facebook',
  formats: ['post', 'story', 'reel'],
  limits: { chars: 63206, media: 10, requiresMedia: false },
  note: 'Publishes to Facebook Pages you manage.',
  oauth: {
    authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    scopeSep: ',',
  },

  async exchange({ code, redirectUri, creds }) {
    const { data: short } = await api(`${G}/oauth/access_token`, {
      query: { client_id: creds.clientId, client_secret: creds.clientSecret, redirect_uri: redirectUri, code },
    });
    // Long-lived user token -> Page tokens derived from it do not expire.
    const { data } = await api(`${G}/oauth/access_token`, {
      query: { grant_type: 'fb_exchange_token', client_id: creds.clientId, client_secret: creds.clientSecret, fb_exchange_token: short.access_token },
    });
    return normaliseTokens(data);
  },

  async accounts(tokens) {
    const { data } = await api(`${G}/me/accounts`, { query: { fields: 'id,name,username,access_token,picture{url}', limit: 100, access_token: tokens.accessToken } });
    if (!data.data?.length) throw new PlatformError('No Facebook Pages found on this login. Create a Page or grant access to one.');
    return data.data.map((p) => ({
      remoteId: p.id, name: p.name, handle: p.username || p.name, avatar: p.picture?.data?.url,
      tokens: { accessToken: p.access_token, refreshToken: null, expiresAt: null },
    }));
  },

  async publish({ tokens, account, post, caption, media, link }) {
    const at = tokens.accessToken, page = account.remoteId;
    const POST = async (edge, form) => (await api(`${G}/${page}/${edge}`, { method: 'POST', form: { ...form, access_token: at } })).data;

    if (post.format === 'story') {
      const m = media[0];
      if (!m) throw new PlatformError('A story needs a photo or video.');
      if (!isVideo(m)) {
        const photo = await POST('photos', { url: publicMediaUrl(m), published: 'false' });
        const r = await POST('photo_stories', { photo_id: photo.id });
        return { remoteId: r.post_id || photo.id, url: `https://www.facebook.com/${page}` };
      }
      const start = await POST('video_stories', { upload_phase: 'start' });
      await api(start.upload_url, { method: 'POST', headers: { Authorization: `OAuth ${at}`, file_url: publicMediaUrl(m) } });
      const r = await POST('video_stories', { upload_phase: 'finish', video_id: start.video_id });
      return { remoteId: r.post_id || start.video_id, url: `https://www.facebook.com/${page}` };
    }

    if (media.length === 1 && isVideo(media[0])) {
      const edge = post.format === 'reel' ? 'video_reels' : 'videos';
      if (edge === 'video_reels') {
        const s = await POST('video_reels', { upload_phase: 'start' });
        await api(`https://rupload.facebook.com/video-upload/v21.0/${s.video_id}`, { method: 'POST', headers: { Authorization: `OAuth ${at}`, file_url: publicMediaUrl(media[0]) } });
        await POST('video_reels', { upload_phase: 'finish', video_id: s.video_id, video_state: 'PUBLISHED', description: caption });
        return { remoteId: s.video_id, url: `https://www.facebook.com/reel/${s.video_id}` };
      }
      const r = await POST('videos', { file_url: publicMediaUrl(media[0]), description: caption });
      return { remoteId: r.id, url: `https://www.facebook.com/${r.id}` };
    }
    if (media.length === 1) {
      const r = await POST('photos', { url: publicMediaUrl(media[0]), caption });
      return { remoteId: r.post_id || r.id, url: `https://www.facebook.com/${r.post_id || r.id}` };
    }
    const form = { message: caption };
    if (link) form.link = link;
    for (const [i, m] of media.entries()) {
      if (isVideo(m)) throw new PlatformError('Facebook multi-media posts support photos only. Post the video on its own.');
      const p = await POST('photos', { url: publicMediaUrl(m), published: 'false' });
      form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: p.id });
    }
    const r = await POST('feed', form);
    return { remoteId: r.id, url: `https://www.facebook.com/${r.id}` };
  },
};
