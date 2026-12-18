import { Router } from 'express';
import { auditExportQuerySchema, auditRetentionSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './audit.controller';

/**
 * Mounted on /organizations/:orgId/activity, after the list route that already lives there.
 * Every route sits behind requireAuth and requireOrgMember, so a stranger gets 404 first.
 */
export function createAuditRouter() {
  const r = Router({ mergeParams: true });

  r.get('/export', requirePermission('audit.export'), validateQuery(auditExportQuerySchema), c.exportCsv);
  r.get('/retention', requirePermission('audit.retention'), c.getRetention);
  r.put(
    '/retention',
    validateBody(auditRetentionSchema),
    requirePermission('audit.retention'),
    c.setRetention,
  );

  return r;
}
