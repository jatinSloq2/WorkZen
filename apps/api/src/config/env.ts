import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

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
  EMAIL_FROM: z.string().min(3).default('Work Platform <no-reply@localhost>'),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  return { ...e, COOKIE_SECURE: e.COOKIE_SECURE ?? e.NODE_ENV === 'production' };
}

export const env = load();
export type Env = typeof env;
