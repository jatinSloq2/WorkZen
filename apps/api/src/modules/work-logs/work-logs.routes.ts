import { Router } from 'express';
import { createWorkLogSchema, deleteWorkLogSchema, updateWorkLogSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './work-logs.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef/work-logs, after the tenant gate. The route
 * permission keeps viewers out. The service hides issues in projects the caller cannot see (404),
 * refuses archived projects and merged issues, and logs time only for the caller.
 */
export function createIssueWorkLogsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), c.forIssue);
  r.post('/', validateBody(createWorkLogSchema), requirePermission('worklogs.log'), c.create);
  return r;
}

/**
 * Mounted at /organizations/:orgId/work-logs. A person changes their own entries; only an owner or
 * an admin corrects somebody else's, with a reason, and the correction is audited.
 */
export function createWorkLogsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/:logId/history', requirePermission('members.view'), c.history);
  r.patch('/:logId', validateBody(updateWorkLogSchema), requirePermission('worklogs.log'), c.update);
  r.delete('/:logId', validateBody(deleteWorkLogSchema), requirePermission('worklogs.log'), c.remove);
  return r;
}
