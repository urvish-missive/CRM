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

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5050),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required').superRefine(validateMysqlUrl),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  TRACKING_SECRET: z.string().min(16, 'TRACKING_SECRET must be at least 16 characters'),
  /** Encrypts stored SMTP passwords. Changing it makes saved sender passwords unreadable. */
  ENCRYPTION_KEY: z.string().min(16, 'ENCRYPTION_KEY must be at least 16 characters'),
  /** Optional: the SDK also picks up `ant auth login` credentials when this is unset. */
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  /** Where uploaded attachments are stored (relative to the server folder, or absolute). */
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(10),
  PUBLIC_API_URL: z.string().url().default('http://localhost:5050'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: bool,
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM_NAME: z.string().default('Email Automation'),
  MAIL_FROM_EMAIL: z.string().email().default('hello@example.com'),
  SEND_RATE_PER_SECOND: z.coerce.number().int().positive().default(10),
  RUN_WORKERS_IN_API: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === 'true' || v === '1'),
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
  PUBLIC_API_URL: parsed.data.PUBLIC_API_URL.replace(/\/+$/, ''),
  UPLOAD_DIR: path.isAbsolute(parsed.data.UPLOAD_DIR)
    ? parsed.data.UPLOAD_DIR
    : path.resolve(serverRoot, parsed.data.UPLOAD_DIR),
};

export const isProd = env.NODE_ENV === 'production';
