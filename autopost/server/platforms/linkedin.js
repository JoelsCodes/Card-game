// LinkedIn member posts via the Posts API ("Share on LinkedIn" + "Sign In with LinkedIn using OpenID Connect" products).
// Docs: learn.microsoft.com/linkedin/marketing/community-management/shares/posts-api
import { api, poll, readMedia, isVideo, PlatformError, exchangeCodeStandard, refreshStandard } from './common.js';

const REST = 'https://api.linkedin.com/rest';
const TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const H = { 'LinkedIn-Version': '202410', 'X-Restli-Protocol-Version': '2.0.0' };

async function uploadImage(at, owner, m) {
  const { data } = await api(`${REST}/images?action=initializeUpload`, { method: 'POST', token: at, headers: H, json: { initializeUploadRequest: { owner } } });
  const { uploadUrl, image } = data.value;
  await api(uploadUrl, { method: 'PUT', token: at, body: readMedia(m), headers: { 'Content-Type': m.mime } });
  return image;
}

async function uploadVideo(at, owner, m) {
  const bytes = readMedia(m);
  const { data } = await api(`${REST}/videos?action=initializeUpload`, {
    method: 'POST', token: at, headers: H,
    json: { initializeUploadRequest: { owner, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } },
  });
  const { video, uploadInstructions, uploadToken } = data.value;
  const etags = [];
  for (const ins of uploadInstructions) {
    const res = await api(ins.uploadUrl, { method: 'PUT', body: bytes.subarray(ins.firstByte, ins.lastByte + 1), headers: { 'Content-Type': 'application/octet-stream' }, raw: true });
    if (!res.ok) throw new PlatformError(`LinkedIn video upload failed (${res.status})`, { transient: res.status >= 500 });
    etags.push(res.headers.get('etag'));
  }
  await api(`${REST}/videos?action=finalizeUpload`, { method: 'POST', token: at, headers: H, json: { finalizeUploadRequest: { video, uploadToken: uploadToken || '', uploadedPartIds: etags } } });
  await poll(async () => {
    const { data: v } = await api(`${REST}/videos/${encodeURIComponent(video)}`, { token: at, headers: H });
    if (v.status === 'PROCESSING_FAILED') throw new PlatformError('LinkedIn could not process the video.');
    return v.status === 'AVAILABLE';
  }, { every: 5000 });
  return video;
}

export default {
  id: 'linkedin',
  name: 'LinkedIn',
  formats: ['post'],
  limits: { chars: 3000, media: 9, requiresMedia: false },
  note: 'Access tokens last 60 days; reconnect when prompted.',
  oauth: {
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    scopes: ['openid', 'profile', 'w_member_social'],
    scopeSep: ' ',
  },

  exchange: (ctx) => exchangeCodeStandard(TOKEN, ctx),
  needsRefresh: (t) => t.refreshToken && t.expiresAt && t.expiresAt - Date.now() < 864e5,
  refresh: (t, creds) => refreshStandard(TOKEN, t.refreshToken, creds),

  async accounts(tokens) {
    const { data } = await api('https://api.linkedin.com/v2/userinfo', { token: tokens.accessToken });
    return [{ remoteId: data.sub, name: data.name, handle: data.name, avatar: data.picture, meta: { headline: '' } }];
  },

  async publish({ tokens, account, caption, media }) {
    const at = tokens.accessToken, owner = `urn:li:person:${account.remoteId}`;
    const body = {
      author: owner,
      commentary: caption.replace(/([\\|{}@\[\]()<>#*_~])/g, '\\$1'), // LinkedIn "little" text format escaping
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    };
    if (media.length === 1) {
      const id = isVideo(media[0]) ? await uploadVideo(at, owner, media[0]) : await uploadImage(at, owner, media[0]);
      body.content = { media: { id } };
    } else if (media.length > 1) {
      if (media.some(isVideo)) throw new PlatformError('LinkedIn multi-media posts support images only.');
      const images = [];
      for (const m of media) images.push({ id: await uploadImage(at, owner, m) });
      body.content = { multiImage: { images } };
    }
    const { headers } = await api(`${REST}/posts`, { method: 'POST', token: at, headers: H, json: body });
    const urn = headers.get('x-restli-id');
    return { remoteId: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}` : null };
  },
};
