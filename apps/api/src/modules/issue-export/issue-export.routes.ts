import { Router } from 'express';
import { issueExportQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { validateQuery } from '../../middleware/validate';
import * as c from './issue-export.controller';

/**
 * Mounted on /organizations/:orgId/exports/issues, after the tenant gate (a stranger gets 404).
 * Anyone who can read issues may export the ones they can see; the visibility rule is applied to
 * every row in the service, not here. It is not mounted under /issues because /issues/:issueRef
 * would take "export" for an issue reference.
 */
export function createIssueExportRouter(limit: Limiters) {
  const r = Router({ mergeParams: true });
  r.get(
    '/',
    requirePermission('members.view'),
    validateQuery(issueExportQuerySchema),
    limit.issueExport,
    c.exportCsv,
  );
  return r;
}
