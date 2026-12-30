import { ok } from './lib/http';
import { razorpayWebhook } from './modules/billing/payments.service';
import { listPlans } from './modules/billing/billing.service';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { eventsHandler } from './realtime/sse';
import { logger } from './lib/logger';
import { scrubKeys } from './lib/scrub';
import { createPublicApiRouter } from './modules/public-api/public-api.routes';
import { githubWebhook } from './modules/github/github.events';
import { clientIp } from './middleware/client-ip';
import { createCalendarFeedRouter } from './modules/calendar/calendar.routes';
import { csrfProtection } from './middleware/csrf';
import { errorHandler, notFound } from './middleware/error-handler';
import { createLimiters, type RateLimitSettings } from './middleware/rate-limit';
import { createAuthRouter } from './modules/auth/auth.routes';
import { createInvitationsRouter } from './modules/invitations/invitations.routes';
import { createPublicNotificationsRouter } from './modules/notifications/notifications.routes';
import { createPublicTwoFactorResetRouter } from './modules/two-factor-reset/two-factor-reset.routes';
import { createOrganizationsRouter } from './modules/organizations/organizations.routes';
import { createPlatformAdminRouter } from './modules/platform-admin/platform-admin.routes';
import { healthRouter } from './modules/health/health.routes';

export function createApp(options: { rateLimit?: RateLimitSettings } = {}) {
  const rateLimit: RateLimitSettings = options.rateLimit ?? {
    enabled: env.RATE_LIMIT_ENABLED && env.NODE_ENV !== 'test',
    store: env.NODE_ENV === 'test' ? 'memory' : 'redis',
  };
  const limiters = createLimiters(rateLimit);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  // First, so logs, sessions and every limit see the visitor's own address.
  app.use(clientIp(env.PROXY_SHARED_SECRET));

  app.use(
    pinoHttp({
      logger,
      // Phase I1: an API key sent in a URL by mistake must not reach the logs.
      serializers: {
        req: (req: { url?: string; query?: unknown }) => ({
          ...req,
          url: scrubKeys(req.url),
          query: scrubKeys(req.query),
          // Phase I3: a calendar link is a secret and sits in the path.
          params: scrubKeys((req as { params?: unknown }).params),
        }),
      },
      genReqId: (req, res) => {
        const id = String(req.headers['x-request-id'] ?? randomUUID());
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
    }),
  );
  app.use(helmet());
  // Before the JSON parser and CSRF check: the signature covers the raw bytes Razorpay sent.
  app.post('/api/v1/webhooks/razorpay', express.raw({ type: '*/*', limit: '200kb' }), razorpayWebhook);
  // Phase I4: signed by GitHub over the raw bytes, so also before the JSON parser and CSRF check.
  app.post('/api/v1/webhooks/github', express.raw({ type: '*/*', limit: '5mb' }), githubWebhook);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Phase I1: the public API authenticates with a key, not a cookie, so it has no CSRF check.
  app.use('/api/public/v1', createPublicApiRouter(rateLimit));
  // Phase I3: calendar apps read a secret link. No cookie, so no CSRF check.
  app.use('/api/calendar', createCalendarFeedRouter(rateLimit));

  const api = express.Router();
  api.use(csrfProtection);
  api.use(healthRouter);
  // Live updates as Server-Sent Events.
  api.get('/events', eventsHandler);
  api.get('/plans', async (_req, res) => ok(res, await listPlans()));
  api.use('/auth', createAuthRouter(limiters));
  api.use('/organizations', createOrganizationsRouter(limiters));
  api.use('/invitations', createInvitationsRouter(limiters));
  api.use('/notifications', createPublicNotificationsRouter(limiters));
  api.use('/two-factor-resets', createPublicTwoFactorResetRouter(limiters)); // Phase 13B
  api.use('/platform-admin', createPlatformAdminRouter(limiters)); // Platform admin: staff only, its own gate
  app.use('/api/v1', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
