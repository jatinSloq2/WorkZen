import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { AppError } from '../../lib/errors';
import { getRedis } from '../../lib/redis';
import type { RateLimitSettings } from '../../middleware/rate-limit';
import { caller } from './public-api.auth';

/** A test can lower these. */
export const apiLimits = { perKeyPerHour: 600, badKeysPer15Minutes: 100 };

const store = (settings: RateLimitSettings, name: string) =>
  settings.store === 'redis'
    ? new RedisStore({
        prefix: `rl:${name}:`,
        sendCommand: (...args: string[]) => getRedis().call(args[0]!, ...args.slice(1)) as never,
      })
    : undefined;

/** `express-rate-limit` sends Retry-After with every 429. */
export function createApiLimiters(settings: RateLimitSettings) {
  const off: RequestHandler = (_req, _res, next) => next();
  if (!settings.enabled) return { badKeys: off, perKey: off };
  const handler: RequestHandler = (_req, _res, next) =>
    next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again after the Retry-After time'));
  const common = { standardHeaders: 'draft-7' as const, legacyHeaders: false, handler };
  return {
    // Per address, counting only refused keys, before any database lookup succeeds.
    badKeys: rateLimit({
      ...common,
      windowMs: 15 * 60_000,
      limit: () => apiLimits.badKeysPer15Minutes,
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401,
      store: store(settings, 'api-bad-key'),
      keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
    }),
    perKey: rateLimit({
      ...common,
      windowMs: 60 * 60_000,
      limit: () => apiLimits.perKeyPerHour,
      store: store(settings, 'api-key'),
      keyGenerator: (req) => caller(req).keyId,
    }),
  };
}
