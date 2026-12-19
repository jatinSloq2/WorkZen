import { Router } from 'express';
import { decideReviewSchema, submitReviewSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './reviews.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef/reviews, after the tenant gate. The route
 * permission is the coarse check. The service hides issues in projects the caller cannot see
 * (404) and applies the narrower rules: who may decide, and nobody approves their own work
 * unless the project allows it.
 */
export function createReviewsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), c.panel);
  r.post('/submit', requirePermission('reviews.request'), validateBody(submitReviewSchema), c.submit);
  // `work.approve` is the coarse gate: it keeps viewers out. The service decides the rest.
  r.post('/decision', validateBody(decideReviewSchema), requirePermission('work.approve'), c.decide);
  return r;
}
