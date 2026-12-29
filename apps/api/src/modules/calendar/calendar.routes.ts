import { createHash } from 'node:crypto';
import { Router, type Request, type RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { getRedis } from '../../lib/redis';
import { orgContext } from '../../middleware/organization';
import type { RateLimitSettings } from '../../middleware/rate-limit';
import { parsedQuery, validateBody, validateQuery } from '../../middleware/validate';
import { requireIntegrationsManage } from '../integrations/integrations.permissions';
import * as service from './calendar.service';
import {
  calendarViewSchema,
  monthView,
  timeline,
  timelineSchema,
  type CalendarViewQuery,
  type TimelineQuery,
} from './calendar.view';

const notFound = () => new AppError(404, 'FEED_NOT_FOUND', 'Calendar feed not found');

function kindOf(req: Request): service.FeedKind {
  const kind = String(req.params.kind) as service.FeedKind;
  if (!service.FEED_KINDS.includes(kind)) throw notFound();
  return kind;
}

/** Mounted at /organizations/:orgId/calendar-feeds. Each member manages only their own links. */
export function createCalendarFeedsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', async (req, res) => ok(res, await service.overview(orgContext(req))));
  r.put(
    '/settings',
    requireIntegrationsManage,
    validateBody(z.object({ enabled: z.boolean() }).strict()),
    async (req, res) => ok(res, await service.saveSettings(orgContext(req), req.body.enabled)),
  );
  r.post('/:kind', async (req, res) =>
    ok(res, await service.createFeed(orgContext(req), kindOf(req)), 201),
  );
  r.delete('/:kind', async (req, res) => {
    await service.revokeFeed(orgContext(req), kindOf(req));
    ok(res, { revoked: true });
  });
  return r;
}

/** Mounted at /organizations/:orgId/calendar, for every member. */
export function createCalendarViewRouter() {
  const r = Router({ mergeParams: true });
  r.get('/timeline', validateQuery(timelineSchema), async (req, res) => {
    const found = await timeline(orgContext(req), parsedQuery<TimelineQuery>(req));
    if (!found) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    ok(res, found);
  });
  r.get('/', validateQuery(calendarViewSchema), async (req, res) =>
    ok(res, await monthView(orgContext(req), parsedQuery<CalendarViewQuery>(req))),
  );
  return r;
}

const TOKEN = /^(wh_cal_[\w-]{43})\.ics$/;

/** Mounted at /api/calendar. No session and no cookie: the long link is the credential. */
export function createCalendarFeedRouter(settings: RateLimitSettings) {
  const off: RequestHandler = (_req, _res, next) => next();
  const limiter = (name: string, options: Parameters<typeof rateLimit>[0]) =>
    settings.enabled
      ? rateLimit({
          standardHeaders: 'draft-7',
          legacyHeaders: false,
          handler: (_req, _res, next) =>
            next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later')),
          store:
            settings.store === 'redis'
              ? new RedisStore({
                  prefix: `rl:${name}:`,
                  sendCommand: (...args: string[]) =>
                    getRedis().call(args[0]!, ...args.slice(1)) as never,
                })
              : undefined,
          ...options,
        })
      : off;

  // Guessing: counted per address, only for requests that did not find a feed.
  const misses = limiter('calendar-miss', {
    windowMs: 15 * 60_000,
    limit: 100,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 404,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
  });
  // Calendar services share addresses, so real use is limited per link.
  const perFeed = limiter('calendar-feed', {
    windowMs: 60 * 60_000,
    limit: 60,
    keyGenerator: (req) => createHash('sha256').update(req.path).digest('hex'),
  });

  const r = Router();
  r.get('/:file', misses, perFeed, async (req, res) => {
    const token = TOKEN.exec(String(req.params.file))?.[1];
    const body = token ? await service.readFeed(token) : null;
    if (body === null) throw notFound();
    res.set({
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="workhuddle.ics"',
      'cache-control': 'private, max-age=900',
    });
    res.send(body);
  });
  return r;
}
