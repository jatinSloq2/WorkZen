import { Router, type RequestHandler } from 'express';
import { cancelTwoFactorResetSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './two-factor-reset.controller';

/** Mounted at /organizations/:orgId/members. Owners and admins; the service checks the target. */
export function createTwoFactorResetRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('members.reset_2fa');
  r.get('/:memberId/two-factor-reset', use, c.state);
  r.post('/:memberId/two-factor-reset', use, c.request);
  r.delete('/:memberId/two-factor-reset', use, c.cancel);
  return r;
}

/** Mounted at /two-factor-resets, outside any workspace: the person has no session to use. */
export function createPublicTwoFactorResetRouter(limit: { cancelTwoFactorReset: RequestHandler }) {
  const r = Router();
  r.post('/cancel', limit.cancelTwoFactorReset, validateBody(cancelTwoFactorResetSchema), c.cancelWithToken);
  return r;
}
