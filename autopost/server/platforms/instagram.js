// Instagram API with Instagram Login (professional accounts: Business or Creator).
// Docs: developers.facebook.com/docs/instagram-platform
import { api, poll, publicMediaUrl, isVideo, PlatformError, normaliseTokens } from './common.js';

const G = 'https://graph.instagram.com/v21.0';

export default {
  id: 'instagram',
  name: 'Instagram',
  formats: ['post', 'story', 'reel'],
  limits: { chars: 2200, media: 10, requiresMedia: true, hashtags: 30 },
  note: 'Business or Creator account required.',
  oauth: {
    authorizeUrl: 'https://www.instagram.com/oauth/authorize',
    scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
    scopeSep: ',',
  },

  async exchange({ code, redirectUri, creds }) {
    const { data: short } = await api('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      form: { client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code },
    });
    // Swap the 1-hour token for a 60-day one.
    const { data } = await api('https://graph.instagram.com/access_token', {
      query: { grant_type: 'ig_exchange_token', client_secret: creds.clientSecret, access_token: short.access_token },
    });
    return normaliseTokens(data);
  },

  async accounts(tokens) {
    const { data } = await api(`${G}/me`, { query: { fields: 'user_id,username,name,profile_picture_url', access_token: tokens.accessToken } });
    return [{ remoteId: data.user_id || data.id, name: data.name || data.username, handle: data.username, avatar: data.profile_picture_url }];
  },

  needsRefresh: (t) => t.expiresAt && t.expiresAt - Date.now() < 7 * 864e5,
  async refresh(tokens) {
    const { data } = await api('https://graph.instagram.com/refresh_access_token', { query: { grant_type: 'ig_refresh_token', access_token: tokens.accessToken } });
    return normaliseTokens(data);
  },

  async publish({ tokens, account, post, caption, media }) {
    const at = tokens.accessToken, uid = account.remoteId;
    if (!media.length) throw new PlatformError('Instagram needs at least one photo or video.');
    const container = async (params) => (await api(`${G}/${uid}/media`, { method: 'POST', form: { ...params, access_token: at } })).data.id;
    const mediaParam = (m) => (isVideo(m) ? { video_url: publicMediaUrl(m) } : { image_url: publicMediaUrl(m) });
    const waitReady = (id) => poll(async () => {
      const { data } = await api(`${G}/${id}`, { query: { fields: 'status_code,status', access_token: at } });
      if (data.status_code === 'ERROR') throw new PlatformError(`Instagram could not process the media: ${data.status || 'unknown error'}`);
      return data.status_code === 'FINISHED' || !data.status_code;
    });

    let id;
    if (post.format === 'story') {
      id = await container({ media_type: 'STORIES', ...mediaParam(media[0]) });
    } else if (post.format === 'reel' || (media.length === 1 && isVideo(media[0]))) {
      id = await container({ media_type: 'REELS', video_url: publicMediaUrl(media[0]), caption, share_to_feed: 'true' });
    } else if (media.length === 1) {
      id = await container({ image_url: publicMediaUrl(media[0]), caption });
    } else {
      const children = [];
      for (const m of media) {
        const cid = await container({ is_carousel_item: 'true', ...(isVideo(m) ? { media_type: 'VIDEO' } : {}), ...mediaParam(m) });
        if (isVideo(m)) await waitReady(cid);
        children.push(cid);
      }
      id = await container({ media_type: 'CAROUSEL', children: children.join(','), caption });
    }
    await waitReady(id);
    const { data: pub } = await api(`${G}/${uid}/media_publish`, { method: 'POST', form: { creation_id: id, access_token: at } });
    let url = null;
    try { url = (await api(`${G}/${pub.id}`, { query: { fields: 'permalink', access_token: at } })).data.permalink; } catch {}
    return { remoteId: pub.id, url };
  },
};
