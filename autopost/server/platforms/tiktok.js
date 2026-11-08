// TikTok Content Posting API (Direct Post).
// Docs: developers.tiktok.com/doc/content-posting-api-get-started
// Unaudited apps can only post privately (SELF_ONLY); PULL_FROM_URL needs PUBLIC_URL's domain verified in the TikTok portal.
import { api, poll, publicMediaUrl, isVideo, PlatformError, exchangeCodeStandard, refreshStandard } from './common.js';

const O = 'https://open.tiktokapis.com/v2';
const TOKEN = `${O}/oauth/token/`;

export default {
  id: 'tiktok',
  name: 'TikTok',
  formats: ['post'],
  limits: { chars: 2200, media: 35, requiresMedia: true },
  note: 'Unaudited apps can only post privately.',
  oauth: {
    authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    scopes: ['user.info.basic', 'video.publish'],
    scopeSep: ',',
    idParam: 'client_key',
    pkce: true,
  },

  exchange: (ctx) => exchangeCodeStandard(TOKEN, { ...ctx, idParam: 'client_key' }),
  needsRefresh: (t) => t.expiresAt && t.expiresAt - Date.now() < 30 * 60e3,
  refresh: (t, creds) => refreshStandard(TOKEN, t.refreshToken, creds, { idParam: 'client_key' }),

  async accounts(tokens) {
    const { data } = await api(`${O}/user/info/`, { token: tokens.accessToken, query: { fields: 'open_id,avatar_url,display_name,username' } });
    const u = data.data.user;
    return [{ remoteId: u.open_id, name: u.display_name, handle: u.username || u.display_name, avatar: u.avatar_url }];
  },

  async publish({ tokens, caption, media }) {
    const at = tokens.accessToken;
    if (!media.length) throw new PlatformError('TikTok needs a video or photos.');
    const { data: ci } = await api(`${O}/post/publish/creator_info/query/`, { method: 'POST', token: at, json: {} });
    const opts = ci.data.privacy_level_options || [];
    const privacy_level = opts.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : opts[0] || 'SELF_ONLY';

    let res;
    if (isVideo(media[0])) {
      res = await api(`${O}/post/publish/video/init/`, {
        method: 'POST', token: at,
        json: {
          post_info: { title: caption.slice(0, 2200), privacy_level, disable_comment: false, disable_duet: false, disable_stitch: false },
          source_info: { source: 'PULL_FROM_URL', video_url: publicMediaUrl(media[0]) },
        },
      });
    } else {
      const [title, ...rest] = caption.split('\n');
      res = await api(`${O}/post/publish/content/init/`, {
        method: 'POST', token: at,
        json: {
          post_info: { title: title.slice(0, 90), description: (rest.join('\n') || caption).slice(0, 4000), privacy_level, disable_comment: false, auto_add_music: true },
          source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: media.filter((m) => !isVideo(m)).map(publicMediaUrl) },
          post_mode: 'DIRECT_POST', media_type: 'PHOTO',
        },
      });
    }
    const publishId = res.data.data.publish_id;
    const final = await poll(async () => {
      const { data } = await api(`${O}/post/publish/status/fetch/`, { method: 'POST', token: at, json: { publish_id: publishId } });
      const s = data.data.status;
      if (s === 'FAILED') throw new PlatformError(`TikTok rejected the post: ${data.data.fail_reason || 'unknown reason'}`);
      return s === 'PUBLISH_COMPLETE' ? data.data : null;
    }, { every: 5000, timeout: 600000 });
    const postId = final.publicaly_available_post_id?.[0] || final.publicly_available_post_id?.[0];
    return { remoteId: postId || publishId, url: postId ? `https://www.tiktok.com/video/${postId}` : null };
  },
};
