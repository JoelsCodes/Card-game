// Small JSON-file store with atomic writes. Fine for a single instance;
// swap for Postgres/SQLite if you run several servers.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const file = path.join(config.dataDir, 'db.json');
const empty = { users: [], sessions: [], accounts: [], posts: [], media: [], oauthStates: [] };

export const db = fs.existsSync(file)
  ? { ...structuredClone(empty), ...JSON.parse(fs.readFileSync(file, 'utf8')) }
  : structuredClone(empty);

let timer = null;
function write() {
  timer = null;
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function save(now = false) {
  if (now) { clearTimeout(timer); return write(); }
  if (!timer) timer = setTimeout(write, 50);
}

export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
