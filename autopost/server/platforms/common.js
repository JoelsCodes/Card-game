import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export class PlatformError extends Error {
  constructor(message, { transient = false, reauth = false, status } = {}) {
    super(message);
    this.transient = transient; // worth retrying later (rate limit, 5xx, still processing)
    this.reauth = reauth;       // token revoked/expired: user must reconnect
    this.status = status;
  }
}

/** fetch wrapper: JSON or form bodies, bearer auth, readable errors. */
export async function api(url, { method = 'GET', token, json, form, body, headers = {}, query, raw = false } = {}) {
  const u = new URL(url);
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined) u.searchParams.set(k, v);
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let b = body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(json); }
  if (form !== undefined) {
    h['Content-Type'] = 'application/x-www-form-urlencoded';
    b = new URLSearchParams(Object.entries(form).filter(([, v]) => v !== undefined)).toString();
  }
  let res;
  try {
    res = await fetch(u, { method, headers: h, body: b, signal: AbortSignal.timeout(60000) });
  } catch (e) {
    throw new PlatformError(`Network error contacting ${u.host}: ${e.message}`, { transient: true });
  }
  if (raw) return res;
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok || data.error?.code && data.error.code !== 'ok') {
    const msg = data.error?.message || data.error_description || data.detail || data.message || data.title
      || (typeof data.error === 'string' ? data.error : '') || text.slice(0, 300) || res.statusText;
    throw new PlatformError(`${u.host} ${res.status}: ${msg}`, {
      status: res.status,
      transient: res.status === 429 || res.status >= 500,
      reauth: res.status === 401 || data.error?.code === 190,
    });
  }
  return { data, headers: res.headers };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll fn() until it returns a truthy value (or throws). */
export async function poll(fn, { every = 3000, timeout = 300000, what = 'media processing' } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(every);
  }
  throw new PlatformError(`Timed out waiting for ${what}`, { transient: true });
}

export const publicMediaUrl = (m) => `${config.publicUrl}/media/${m.file}`;
export const readMedia = (m) => fs.readFileSync(path.join(config.uploadDir, m.file));
export const isVideo = (m) => m.mime.startsWith('video/');

export const basicAuth = (creds) =>
  'Basic ' + Buffer.from(`${encodeURIComponent(creds.clientId)}:${encodeURIComponent(creds.clientSecret)}`).toString('base64');

/** Standard authorization-code exchange (form body). */
export async function exchangeCodeStandard(tokenUrl, { code, verifier, redirectUri, creds, auth = 'body', idParam = 'client_id' }) {
  const form = { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier };
  const headers = {};
  if (auth === 'basic') headers.Authorization = basicAuth(creds);
  else { form[idParam] = creds.clientId; form.client_secret = creds.clientSecret; }
  const { data } = await api(tokenUrl, { method: 'POST', form, headers });
  return normaliseTokens(data);
}

export async function refreshStandard(tokenUrl, refreshToken, creds, { auth = 'body', idParam = 'client_id' } = {}) {
  const form = { grant_type: 'refresh_token', refresh_token: refreshToken };
  const headers = {};
  if (auth === 'basic') headers.Authorization = basicAuth(creds);
  else { form[idParam] = creds.clientId; form.client_secret = creds.clientSecret; }
  const { data } = await api(tokenUrl, { method: 'POST', form, headers });
  return normaliseTokens(data, refreshToken);
}

export function normaliseTokens(d, prevRefresh) {
  const t = d.data && d.data.access_token ? d.data : d;
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token || prevRefresh || null,
    expiresAt: t.expires_in ? Date.now() + Number(t.expires_in) * 1000 : null,
    refreshExpiresAt: t.refresh_token_expires_in ? Date.now() + Number(t.refresh_token_expires_in) * 1000 : null,
    extra: { open_id: t.open_id, user_id: t.user_id },
  };
}
