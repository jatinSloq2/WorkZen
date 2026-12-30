import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

/** 32 bytes written as 64 hex characters or as base64. */
function toKey32(value: string, ctx: z.RefinementCtx): Buffer {
  const raw = value.trim();
  const key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Must be 32 bytes, as 64 hex characters or base64: openssl rand -base64 32',
    });
    return z.NEVER;
  }
  return key;
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().url(),
  // Turn on for managed databases. Local development uses a plain connection.
  DATABASE_SSL: bool.default('false'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  // Set to false on databases without usable FULLTEXT indexes (TiDB). Search then uses LIKE.
  DATABASE_FULLTEXT: bool.default('true'),
  // One Google OAuth client, used to send platform email through Gmail (scope gmail.send) and for
  // "Sign in with Google" (redirect URI: <WEB_ORIGIN>/api/v1/auth/google/callback).
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),

  WEB_ORIGIN: z
    .string()
    .url()
    .transform((v) => new URL(v).origin),

  SESSION_COOKIE_NAME: z.string().min(1).default('wp_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: bool.optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_ENABLED: bool.default('true'),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: bool.default('false'),
  EMAIL_FROM: z.string().min(3).default('Workhuddle <no-reply@localhost>'),

  // Private S3-compatible storage for attachments (Phase 8A). Without a bucket the API runs
  // normally and uploads answer 503. For local MinIO: S3_ENDPOINT=http://localhost:9000.
  S3_BUCKET: z.string().min(3).optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // MinIO and most self-hosted stores need path-style URLs. AWS S3 works with either.
  S3_FORCE_PATH_STYLE: bool.default('true'),

  // Phase 13A. Encrypts two-factor secrets at rest (AES-256-GCM). 32 random bytes, written as 64 hex
  // characters or as base64: `openssl rand -base64 32`. Required, so a missing key stops the API at
  // startup instead of failing the first enrolment. Changing it makes stored secrets unreadable.
  TWO_FACTOR_ENCRYPTION_KEY: z
    .string({ required_error: 'Set it to 32 random bytes: openssl rand -base64 32' })
    .transform(toKey32),

  // Phase I0. Encrypts integration secrets, with the same format as the key above but a separate
  // value. Required in production; without it elsewhere, saving a secret answers 503.
  INTEGRATION_ENCRYPTION_KEY: z.string().min(1).transform(toKey32).optional(),

  // Phase I4. The GitHub App. All six, or GitHub stays unavailable.
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_SLUG: z.string().optional(),
  GITHUB_APP_CLIENT_ID: z.string().optional(),
  GITHUB_APP_CLIENT_SECRET: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),

  // The same value in the web app. It lets the proxy pass on the visitor's address.
  PROXY_SHARED_SECRET: z.string().min(16).optional(),

  // Slack app (Integrations). Both, or Slack stays unavailable.
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),

  // Phase 13B. How long an admin-started two-factor reset waits before it takes effect. The person
  // gets an email and can cancel until then. At least 1 hour (tests use 1).
  TWO_FACTOR_RESET_DELAY_HOURS: z.coerce.number().min(1).default(48),

  // Phase 12C. The storage sweep (jobs/storage-sweep.ts) deletes attachment files that no live
  // attachment uses any more, once the newest row that pointed at them is older than this many days.
  STORAGE_SWEEP_GRACE_DAYS: z.coerce.number().min(1).default(7),
  // Also delete attachment files that have no row at all (for example after an issue was purged
  // from the trash). Off by default: it lists the bucket, and a bucket shared with another
  // environment would look full of files with no row here. Turn it on only for a bucket that this
  // database owns alone.
  STORAGE_SWEEP_UNREFERENCED: bool.default('false'),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === 'production' && !e.INTEGRATION_ENCRYPTION_KEY) {
    throw new Error(
      'Invalid environment configuration:\n  - INTEGRATION_ENCRYPTION_KEY: Required in production: openssl rand -base64 32',
    );
  }
  return { ...e, COOKIE_SECURE: e.COOKIE_SECURE ?? e.NODE_ENV === 'production' };
}

export const env = load();
export type Env = typeof env;
