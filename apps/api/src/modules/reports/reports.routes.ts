import { Router } from 'express';
import { myReportQuerySchema, organizationReportQuerySchema, scopedReportQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { validateQuery } from '../../middleware/validate';
import * as c from './reports.controller';

/**
 * Mounted on /organizations/:orgId/reports, after the tenant gate (a stranger gets 404). The
 * project and team checks, and the visibility rule, are in the service. There is deliberately no
 * route that takes a person's id: no report is about somebody else.
 */
export function createReportsRouter(limit: Limiters) {
  const r = Router({ mergeParams: true });
  const view = requirePermission('reports.view');
  const org = requirePermission('reports.organization');
  const team = requirePermission('reports.team');
  const organizationQ = validateQuery(organizationReportQuerySchema);
  const scopedQ = validateQuery(scopedReportQuerySchema);
  const mineQ = validateQuery(myReportQuerySchema);

  r.get('/scopes', view, c.scopes);

  r.get('/organization', org, organizationQ, limit.reportView, c.organization);
  r.get('/organization/export', org, organizationQ, limit.reportExport, c.exportOrganization);
  r.get('/projects/:projectId', view, scopedQ, limit.reportView, c.project);
  r.get('/projects/:projectId/export', view, scopedQ, limit.reportExport, c.exportProject);
  r.get('/teams/:teamId', team, scopedQ, limit.reportView, c.team);
  r.get('/teams/:teamId/export', team, scopedQ, limit.reportExport, c.exportTeam);
  r.get('/mine', view, mineQ, limit.reportView, c.mine);
  r.get('/mine/export', view, mineQ, limit.reportExport, c.exportMine);
  return r;
}
