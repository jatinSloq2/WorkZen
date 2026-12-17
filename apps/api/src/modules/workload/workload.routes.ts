import { Router } from 'express';
import { assignCheckQuerySchema, workloadQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './workload.controller';

/**
 * Mounted at /organizations/:orgId/workload, after the tenant gate. `workload.view` keeps
 * viewers out; the service then limits whose workload the caller sees.
 */
export function createWorkloadRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('workload.view'), validateQuery(workloadQuerySchema), c.get);
  // Checking before assigning needs only the right to assign. It warns and never blocks.
  r.get(
    '/assign-check',
    requirePermission('issues.assign'),
    validateQuery(assignCheckQuerySchema),
    c.assignCheck,
  );
  return r;
}
