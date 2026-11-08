import instagram from './instagram.js';
import facebook from './facebook.js';
import x from './x.js';
import linkedin from './linkedin.js';
import tiktok from './tiktok.js';
import threads from './threads.js';
import pinterest from './pinterest.js';
import { sleep } from './common.js';
import { config } from '../config.js';

export const PLATFORMS = { instagram, facebook, x, linkedin, tiktok, threads, pinterest };

/** Public description for the UI (never includes secrets). */
export function describe() {
  return Object.values(PLATFORMS).map((p) => ({
    id: p.id, name: p.name, formats: p.formats, limits: p.limits, note: p.note || '',
    configured: !!config.platforms[p.id],
    redirectUri: `${config.publicUrl}/oauth/${p.id}/callback`,
  }));
}

/** Demo publishing: lets you try the whole flow without API keys. Nothing leaves the server. */
export async function demoPublish({ account, post }) {
  await sleep(800);
  const id = Math.random().toString(36).slice(2, 12);
  return { remoteId: `demo_${id}`, url: null, demo: true, note: `Simulated ${post.format} to ${PLATFORMS[account.platform].name}` };
}
