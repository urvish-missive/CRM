import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverRoot, '.env') });

const rawDbUrl = process.env.DATABASE_URL?.trim() ?? '';
if (
  (!rawDbUrl || rawDbUrl.includes('${')) &&
  process.env.DB_HOST?.trim() &&
  process.env.DB_USER?.trim() &&
  process.env.DB_NAME?.trim()
) {
  const user = encodeURIComponent(process.env.DB_USER.trim());
  const pass = encodeURIComponent(process.env.DB_PASSWORD ?? '');
  const host = process.env.DB_HOST.trim();
  const port = process.env.DB_PORT?.trim() || '3306';
  const db = encodeURIComponent(process.env.DB_NAME.trim());
  const query = rawDbUrl.includes('?') ? rawDbUrl.slice(rawDbUrl.indexOf('?')) : '?connection_limit=5&pool_timeout=30';
  process.env.DATABASE_URL = `mysql://${user}:${pass}@${host}:${port}/${db}${query}`;
}

const require = createRequire(import.meta.url);
const prismaCli = require.resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [prismaCli, ...process.argv.slice(2)], {
  cwd: serverRoot,
  env: process.env,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
