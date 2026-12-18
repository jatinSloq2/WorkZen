import { Router } from 'express';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import { validateBody } from '../../middleware/validate';
import * as c from './two-factor.controller';
import * as v from './two-factor.validators';

/** Mounted on /auth, so these are /auth/2fa/... and /auth/login/2fa. */
export function createTwoFactorRouter(limit: Limiters) {
  const r = Router();

  // Not signed in yet: the challenge token from a correct password is the credential.
  r.post('/login/2fa', limit.twoFactorLogin, validateBody(v.twoFactorLoginSchema), c.login);

  r.get('/2fa', requireAuth, c.status);
  r.post(
    '/2fa/enroll',
    requireAuth,
    limit.twoFactorManage,
    validateBody(v.twoFactorEnrollSchema),
    c.enroll,
  );
  r.post(
    '/2fa/confirm',
    requireAuth,
    limit.twoFactorManage,
    validateBody(v.twoFactorConfirmSchema),
    c.confirm,
  );
  r.post(
    '/2fa/disable',
    requireAuth,
    limit.twoFactorManage,
    validateBody(v.twoFactorDisableSchema),
    c.disable,
  );
  r.post(
    '/2fa/recovery-codes',
    requireAuth,
    limit.twoFactorManage,
    validateBody(v.regenerateRecoveryCodesSchema),
    c.regenerate,
  );

  return r;
}
