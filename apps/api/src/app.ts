import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { csrfProtection } from './middleware/csrf';
import { errorHandler, notFound } from './middleware/error-handler';
import { createLimiters, type RateLimitSettings } from './middleware/rate-limit';
import { createAuthRouter } from './modules/auth/auth.routes';
import { createInvitationsRouter } from './modules/invitations/invitations.routes';
import { createOrganizationsRouter } from './modules/organizations/organizations.routes';
import { healthRouter } from './modules/health/health.routes';
import { createBillingWebhookRouter } from './modules/billing/billing.routes';

export function createApp(options: { rateLimit?: RateLimitSettings } = {}) {
  const limiters = createLimiters(
    options.rateLimit ?? {
      enabled: env.RATE_LIMIT_ENABLED && env.NODE_ENV !== 'test',
      store: env.NODE_ENV === 'test' ? 'memory' : 'redis',
    },
  );

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = String(req.headers['x-request-id'] ?? randomUUID());
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
    }),
  );
  app.use(helmet());
  // Phase 15: the billing webhook needs the raw body for its signature, so it is mounted before
  // the JSON parser. Only this path is affected.
  app.use('/api/v1/billing/webhook', createBillingWebhookRouter());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(csrfProtection);
  api.use(healthRouter);
  api.use('/auth', createAuthRouter(limiters));
  api.use('/organizations', createOrganizationsRouter(limiters));
  api.use('/invitations', createInvitationsRouter(limiters));
  app.use('/api/v1', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
