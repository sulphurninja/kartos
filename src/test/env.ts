import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';

function parse(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2]!;
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]!] = v;
  }
  return out;
}

/**
 * Load .env.local, then point MONGODB_URI at a fresh kartos_e2e_<random>
 * database on the same cluster, so tests never touch real data. Must run
 * before anything imports '@/lib/db' (it reads the URI at import time).
 */
export function useE2eDatabase(): string {
  // @next/env skips .env.local when NODE_ENV=test, so read it directly.
  const file = path.join(process.cwd(), '.env.local');
  if (fs.existsSync(file)) {
    for (const [k, v] of Object.entries(parse(fs.readFileSync(file, 'utf8')))) process.env[k] ??= v;
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set (.env.local)');
  const dbName = `kartos_e2e_${randomBytes(4).toString('hex')}`;
  const [base, query] = uri.split('?');
  // scheme://user:pass@hosts[/db] → keep everything before the db path.
  const afterAuth = Math.max(base!.indexOf('//') + 2, base!.lastIndexOf('@') + 1);
  const slash = base!.indexOf('/', afterAuth);
  const hostPart = slash === -1 ? base! : base!.slice(0, slash);
  process.env.MONGODB_URI = `${hostPart}/${dbName}${query ? `?${query}` : ''}`;
  process.env.APP_URL ??= 'http://localhost:3100';
  return dbName;
}
