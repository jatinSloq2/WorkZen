import { Router } from 'express';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import { validateBody } from '../../middleware/validate';
import * as c from './auth.controller';
import * as v from './auth.validators';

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

  return r;
}
