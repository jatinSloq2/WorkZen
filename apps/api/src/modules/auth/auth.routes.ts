import { Router } from 'express';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import { validateBody } from '../../middleware/validate';
import { createDataExportRouter } from '../data-export/data-export.routes';
import { createSessionsRouter } from '../sessions/sessions.routes';
import { createTwoFactorRouter } from '../two-factor/two-factor.routes';
import * as c from './auth.controller';
import * as v from './auth.validators';
import { createGoogleRouter } from './google.routes';

export function createAuthRouter(limit: Limiters) {
  const r = Router();

  r.post('/register', limit.register, validateBody(v.registerSchema), c.register);
  r.post('/verify-email', limit.verifyEmail, validateBody(v.verifyEmailSchema), c.verifyEmail);
  r.post(
    '/resend-verification',
    limit.resendVerification,
    validateBody(v.resendVerificationSchema),
    c.resendVerification,
  );
  r.post('/login', limit.login, validateBody(v.loginSchema), c.login);
  r.post('/logout', c.logout);
  r.use('/google', createGoogleRouter(limit));
  r.post(
    '/forgot-password',
    limit.forgotPassword,
    validateBody(v.forgotPasswordSchema),
    c.forgotPassword,
  );
  r.post(
    '/reset-password',
    limit.resetPassword,
    validateBody(v.resetPasswordSchema),
    c.resetPassword,
  );

  r.get('/me', requireAuth, c.me);
  r.patch('/me', requireAuth, validateBody(v.updateProfileSchema), c.updateMe);
  r.post(
    '/change-password',
    requireAuth,
    limit.changePassword,
    validateBody(v.changePasswordSchema),
    c.changePassword,
  );

  // Phase 13A: two-factor sign-in and setup, the session list, and the personal data export.
  r.use(createTwoFactorRouter(limit));
  r.use('/sessions', createSessionsRouter());
  r.use('/me/data-export', createDataExportRouter(limit));

  return r;
}
