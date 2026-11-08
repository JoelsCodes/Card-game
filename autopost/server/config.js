import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependencies). Real environment variables win.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const env = process.env;
const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true, mode: 0o700 });

function loadSecret() {
  if (env.APP_SECRET && env.APP_SECRET.length >= 32) return env.APP_SECRET;
  const f = path.join(dataDir, '.secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  console.warn('[config] APP_SECRET not set; generated one in data/.secret. Set APP_SECRET in production.');
  return s;
}

const port = Number(env.PORT || 3000);
const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, '');

export const PLATFORM_IDS = ['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'threads', 'pinterest'];
const platforms = {};
for (const p of PLATFORM_IDS) {
  const id = env[`${p.toUpperCase()}_CLIENT_ID`], secret = env[`${p.toUpperCase()}_CLIENT_SECRET`];
  platforms[p] = id && secret ? { clientId: id, clientSecret: secret } : null;
}

export const config = {
  port,
  publicUrl,
  secureCookies: publicUrl.startsWith('https://'),
  appSecret: loadSecret(),
  dataDir,
  uploadDir: path.join(dataDir, 'uploads'),
  allowSignup: env.ALLOW_SIGNUP === 'true',
  schedulerIntervalMs: Number(env.SCHEDULER_INTERVAL_MS || 15000),
  maxUploadBytes: Number(env.MAX_UPLOAD_MB || 200) * 1024 * 1024,
  platforms,
};
