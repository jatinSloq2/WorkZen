import { Router } from 'express';
import { searchQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './search.controller';

/**
 * Mounted at /organizations/:orgId/search, after the tenant gate (a stranger gets 404 there).
 * Any member may search: what comes back is limited to what that member may already see, so the
 * route needs no permission of its own beyond membership.
 */
export function createSearchRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(searchQuerySchema), c.search);
  return r;
}
