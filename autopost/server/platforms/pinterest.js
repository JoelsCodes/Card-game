// Pinterest API v5. Docs: developers.pinterest.com/docs/api/v5/
import { api, publicMediaUrl, isVideo, PlatformError, exchangeCodeStandard, refreshStandard } from './common.js';

const P = 'https://api.pinterest.com/v5';
const TOKEN = `${P}/oauth/token`;

export default {
  id: 'pinterest',
  name: 'Pinterest',
  formats: ['post'],
  limits: { chars: 500, media: 5, requiresMedia: true, imagesOnly: true },
  note: 'Pins go to the board you choose on the Accounts page.',
  oauth: {
    authorizeUrl: 'https://www.pinterest.com/oauth/',
    scopes: ['user_accounts:read', 'boards:read', 'pins:read', 'pins:write'],
    scopeSep: ',',
  },

  exchange: (ctx) => exchangeCodeStandard(TOKEN, { ...ctx, auth: 'basic' }),
  needsRefresh: (t) => t.expiresAt && t.expiresAt - Date.now() < 864e5,
  refresh: (t, creds) => refreshStandard(TOKEN, t.refreshToken, creds, { auth: 'basic' }),

  async accounts(tokens) {
    const { data: u } = await api(`${P}/user_account`, { token: tokens.accessToken });
    const { data: b } = await api(`${P}/boards`, { token: tokens.accessToken, query: { page_size: 100 } });
    const boards = (b.items || []).map((x) => ({ id: x.id, name: x.name }));
    return [{ remoteId: u.username, name: u.business_name || u.username, handle: u.username, avatar: u.profile_image, meta: { boards, boardId: boards[0]?.id || null } }];
  },

  async publish({ tokens, account, caption, media, link }) {
    const boardId = account.meta?.boardId;
    if (!boardId) throw new PlatformError('Choose a Pinterest board for this account on the Accounts page.');
    const imgs = media.filter((m) => !isVideo(m));
    if (!imgs.length) throw new PlatformError('Pinterest pins need an image.');
    const [first, ...rest] = caption.split('\n');
    const media_source = imgs.length === 1
      ? { source_type: 'image_url', url: publicMediaUrl(imgs[0]) }
      : { source_type: 'multiple_image_urls', items: imgs.map((m) => ({ url: publicMediaUrl(m) })) };
    const { data } = await api(`${P}/pins`, {
      method: 'POST', token: tokens.accessToken,
      json: { board_id: boardId, title: first.slice(0, 100), description: (rest.join('\n').trim() || caption).slice(0, 500), link: link || undefined, media_source },
    });
    return { remoteId: data.id, url: `https://www.pinterest.com/pin/${data.id}/` };
  },
};
