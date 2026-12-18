import { Router } from 'express';
import {
  blockerListQuerySchema,
  blockerSummaryQuerySchema,
  raiseBlockerSchema,
  resolveBlockerSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './blockers.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef/blockers, after the tenant gate. The service
 * hides issues in projects the caller cannot see (404) and applies the narrower rules: who may
 * resolve a blocker.
 */
export function createIssueBlockersRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('blockers.view'), c.forIssue);
  r.post('/', validateBody(raiseBlockerSchema), requirePermission('blockers.raise'), c.raise);
  r.post(
    '/:blockerId/resolve',
    validateBody(resolveBlockerSchema),
    requirePermission('blockers.resolve'),
    c.resolve,
  );
  return r;
}

/** Mounted at /organizations/:orgId/blockers: the dashboard. It only ever lists issues the viewer can open. */
export function createBlockersRouter() {
  const r = Router({ mergeParams: true });
  r.get('/summary', requirePermission('blockers.view'), validateQuery(blockerSummaryQuerySchema), c.summary);
  r.get('/', requirePermission('blockers.view'), validateQuery(blockerListQuerySchema), c.list);
  return r;
}
