import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError } from '../lib/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request protection for cookie sessions, on top of SameSite=Lax.
 * Browsers always send Origin on state-changing requests, so:
 *  - an Origin that is not the web app is refused;
 *  - a request with no Origin is only allowed when it carries no session cookie.
 */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    return origin === env.WEB_ORIGIN
      ? next()
      : next(
          new AppError(403, 'CSRF_ORIGIN', 'This request came from an origin that is not allowed'),
        );
  }
  if (req.cookies?.[env.SESSION_COOKIE_NAME]) {
    return next(new AppError(403, 'CSRF_ORIGIN', 'This request is missing an Origin header'));
  }
  next();
};
