import { Router } from 'express';
import { decideTimeOffSchema, requestTimeOffSchema, timeOffListQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './time-off.controller';

/**
 * Mounted at /organizations/:orgId/time-off, after the tenant gate. Which entries a person may
 * see, decide or cancel depends on who they are, so the service decides; the route only keeps
 * out roles that can never ask for or decide leave (viewers).
 */
export function createTimeOffRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(timeOffListQuerySchema), c.list);
  r.post('/', validateBody(requestTimeOffSchema), requirePermission('timeoff.request'), c.request);
  r.post(
    '/:entryId/decision',
    validateBody(decideTimeOffSchema),
    requirePermission('timeoff.approve'),
    c.decide,
  );
  r.delete('/:entryId', c.cancel);
  return r;
}
