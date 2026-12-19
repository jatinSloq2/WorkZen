import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

/** A secret that may be missing or left blank in .env, but is checked when it is there. */
const optionalSecret = (min: number) =>
  z.preprocess((v) => (v === '' ? undefined : v), z.string().min(min).optional());

/**
 * The two-factor encryption key: 32 bytes, written as 64 hex characters or as base64 (what
 * scripts/ensure-env.mjs generates). Missing in .env is allowed only outside production; the
 * two-factor features then cannot encrypt anything and fail when used.
 */
const encryptionKey = z.string().transform((value, ctx) => {
  const v = value.trim();
  const key = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64');
  if (key.length !== 32) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be 32 bytes, as 64 hex characters or base64' });
    return z.NEVER;
  }
  return key;
});

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().url(),
  // Turn on for managed databases. Local development uses a plain connection.
  DATABASE_SSL: bool.default('false'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),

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
  EMAIL_FROM: z.string().min(3).default('Workzen <no-reply@localhost>'),

  // Private S3-compatible storage for attachments (Phase 8A). Without a bucket the API runs
  // normally and uploads answer 503. For local MinIO: S3_ENDPOINT=http://localhost:9000.
  S3_BUCKET: z.string().min(3).optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // MinIO and most self-hosted stores need path-style URLs. AWS S3 works with either.
  S3_FORCE_PATH_STYLE: bool.default('true'),

  // Phase 13A: encrypts authenticator secrets and keys the recovery-code hash. Required.
  TWO_FACTOR_ENCRYPTION_KEY: encryptionKey,

  // Phase 15: billing. With BILLING_PROVIDER=none (the default) the app runs on the Free plan and
  // the billing actions that need a provider answer 503. An empty value counts as unset.
  BILLING_PROVIDER: z.enum(['none', 'razorpay']).default('none'),
  RAZORPAY_KEY_ID: optionalSecret(1),
  RAZORPAY_KEY_SECRET: optionalSecret(1),
  // The secret that signs webhooks. Set in the provider's dashboard; never sent to the browser.
  BILLING_WEBHOOK_SECRET: optionalSecret(16),
  // Days a paid plan keeps working after a payment fails.
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(60).default(7),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  if (e.BILLING_PROVIDER === 'razorpay') {
    const missing = [
      ['RAZORPAY_KEY_ID', e.RAZORPAY_KEY_ID],
      ['RAZORPAY_KEY_SECRET', e.RAZORPAY_KEY_SECRET],
      ['BILLING_WEBHOOK_SECRET', e.BILLING_WEBHOOK_SECRET],
    ].filter(([, value]) => !value);
    if (missing.length > 0) {
      const lines = missing.map(([name]) => `  - ${name}: required when BILLING_PROVIDER=razorpay`);
      throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
    }
  }
  return { ...e, COOKIE_SECURE: e.COOKIE_SECURE ?? e.NODE_ENV === 'production' };
}

export const env = load();
export type Env = typeof env;
