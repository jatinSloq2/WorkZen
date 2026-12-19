import { Router } from 'express';
import { timesheetQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './timesheets.controller';

/**
 * Mounted at /organizations/:orgId/timesheets, after the tenant gate. The service limits whose
 * week the caller may open to their reach (owner and admin everyone, manager their projects,
 * team lead their teams, employee themselves).
 */
export function createTimesheetsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('timesheets.view'), validateQuery(timesheetQuerySchema), c.get);
  return r;
}
