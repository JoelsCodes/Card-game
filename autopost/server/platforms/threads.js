// Threads API. Docs: developers.facebook.com/docs/threads
import { api, poll, sleep, publicMediaUrl, isVideo, PlatformError, normaliseTokens } from './common.js';

const G = 'https://graph.threads.net/v1.0';

export default {
  id: 'threads',
  name: 'Threads',
  formats: ['post'],
  limits: { chars: 500, media: 20, requiresMedia: false },
  oauth: {
    authorizeUrl: 'https://threads.net/oauth/authorize',
    scopes: ['threads_basic', 'threads_content_publish'],
    scopeSep: ',',
  },

  async exchange({ code, redirectUri, creds }) {
    const { data: short } = await api('https://graph.threads.net/oauth/access_token', {
      method: 'POST',
      form: { client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code },
    });
    const { data } = await api('https://graph.threads.net/access_token', {
      query: { grant_type: 'th_exchange_token', client_secret: creds.clientSecret, access_token: short.access_token },
    });
    return normaliseTokens(data);
  },

  needsRefresh: (t) => t.expiresAt && t.expiresAt - Date.now() < 7 * 864e5,
  async refresh(t) {
    const { data } = await api('https://graph.threads.net/refresh_access_token', { query: { grant_type: 'th_refresh_token', access_token: t.accessToken } });
    return normaliseTokens(data);
  },

  async accounts(tokens) {
    const { data } = await api(`${G}/me`, { query: { fields: 'id,username,name,threads_profile_picture_url', access_token: tokens.accessToken } });
    return [{ remoteId: data.id, name: data.name || data.username, handle: data.username, avatar: data.threads_profile_picture_url }];
  },

  async publish({ tokens, caption, media, link }) {
    const at = tokens.accessToken;
    const create = async (p) => (await api(`${G}/me/threads`, { method: 'POST', form: { ...p, access_token: at } })).data.id;
    const one = (m, extra = {}) => create({ media_type: isVideo(m) ? 'VIDEO' : 'IMAGE', [isVideo(m) ? 'video_url' : 'image_url']: publicMediaUrl(m), ...extra });
    const ready = (id) => poll(async () => {
      const { data } = await api(`${G}/${id}`, { query: { fields: 'status,error_message', access_token: at } });
      if (data.status === 'ERROR') throw new PlatformError(`Threads could not process the media: ${data.error_message || ''}`);
      return data.status === 'FINISHED' || !data.status;
    });

    let id;
    if (!media.length) id = await create({ media_type: 'TEXT', text: caption, ...(link ? { link_attachment: link } : {}) });
    else if (media.length === 1) id = await one(media[0], { text: caption });
    else {
      const kids = [];
      for (const m of media) kids.push(await one(m, { is_carousel_item: 'true' }));
      for (const k of kids) await ready(k);
      id = await create({ media_type: 'CAROUSEL', children: kids.join(','), text: caption });
    }
    if (media.length) { await sleep(3000); await ready(id); }
    const { data } = await api(`${G}/me/threads_publish`, { method: 'POST', form: { creation_id: id, access_token: at } });
    let url = null;
    try { url = (await api(`${G}/${data.id}`, { query: { fields: 'permalink', access_token: at } })).data.permalink; } catch {}
    return { remoteId: data.id, url };
  },
};
