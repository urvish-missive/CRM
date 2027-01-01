import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config();
dotenv.config({ path: path.join(serverRoot, '.env') });

// Allow configuring MySQL via DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME (URL-encoding credentials safely).
const rawDbUrl = process.env.DATABASE_URL?.trim() ?? '';
if ((!rawDbUrl || rawDbUrl.includes('${')) && process.env.DB_HOST?.trim() && process.env.DB_USER?.trim() && process.env.DB_NAME?.trim()) {
  const user = encodeURIComponent(process.env.DB_USER.trim());
  const pass = encodeURIComponent(process.env.DB_PASSWORD ?? '');
  const host = process.env.DB_HOST.trim();
  const port = process.env.DB_PORT?.trim() || '3306';
  const db = encodeURIComponent(process.env.DB_NAME.trim());
  const query = rawDbUrl.includes('?') ? rawDbUrl.slice(rawDbUrl.indexOf('?')) : '?connection_limit=5&pool_timeout=30';
  process.env.DATABASE_URL = `mysql://${user}:${pass}@${host}:${port}/${db}${query}`;
}

// Without a limit Prisma opens up to two connections per processor core, which uses up a shared host's allowance.
const dbUrl = process.env.DATABASE_URL?.trim();
if (dbUrl && !/[?&]connection_limit=/.test(dbUrl)) {
  process.env.DATABASE_URL = `${dbUrl}${dbUrl.includes('?') ? '&' : '?'}connection_limit=5${/[?&]pool_timeout=/.test(dbUrl) ? '' : '&pool_timeout=30'}`;
}

function validateMysqlUrl(val: string, ctx: z.RefinementCtx) {
  if (val.includes('${')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        'DATABASE_URL contains unexpanded ${...} placeholders. Set DB_HOST/DB_USER/DB_PASSWORD/DB_NAME or set a full mysql:// URL in server/.env.',
    });
    return;
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(val);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'DATABASE_URL must be a valid mysql:// URL' });
    return;
  }
  if (parsedUrl.protocol !== 'mysql:') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'DATABASE_URL must use the mysql:// protocol' });
  }
  if (!parsedUrl.hostname) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'DATABASE_URL has an empty host (if your password contains @, #, or :, URL-encode it or use DB_HOST/DB_USER/DB_PASSWORD/DB_NAME)',
    });
  }
  if (!parsedUrl.pathname || parsedUrl.pathname === '/') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'DATABASE_URL must include a database name' });
  }
}

/** An empty value in .env (KEY="") means "not set". */
const blankAsUnset = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim() || undefined : v), inner.optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5050),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required').superRefine(validateMysqlUrl),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  /** Public URL of the web app. Invite links point here. */
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  /** How long an invite link stays valid. */
  INVITE_TTL_DAYS: z.coerce.number().int().positive().max(90).default(7),

  /** Public URL of this API, used in email open/click tracking and unsubscribe links. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:5050'),
  /** Encrypts saved SMTP passwords. Any long random string; changing it makes saved passwords unreadable. */
  ENCRYPTION_KEY: blankAsUnset(z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters')),
  /** Signs tracking and unsubscribe links so they can't be forged. */
  TRACKING_SECRET: blankAsUnset(z.string().min(16, 'TRACKING_SECRET must be at least 16 characters')),

  /** Apollo.io API key: fills in a contact from a LinkedIn link. Optional: without it only the name is filled. */
  APOLLO_API_KEY: z.string().optional(),

  /** The background sender (campaign emails, automations). Turn off to run the API without sending anything. */
  WORKER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(3600).default(30),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = {
  ...parsed.data,
  CLIENT_URL: parsed.data.CLIENT_URL.replace(/\/+$/, ''),
  PUBLIC_API_URL: parsed.data.PUBLIC_API_URL.replace(/\/+$/, ''),
  APOLLO_API_KEY: parsed.data.APOLLO_API_KEY?.trim() || undefined,
};

export const isProd = env.NODE_ENV === 'production';
