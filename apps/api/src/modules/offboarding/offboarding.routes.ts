import { Router } from 'express';
import { offboardInputSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './offboarding.controller';

/** Mounted at /organizations/:orgId/members. Owners and admins only; the service checks the target. */
export function createOffboardingRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('members.offboard');
  r.get('/:memberId/offboarding', use, c.preview);
  r.post('/:memberId/offboard', use, validateBody(offboardInputSchema), c.offboard);
  return r;
}
