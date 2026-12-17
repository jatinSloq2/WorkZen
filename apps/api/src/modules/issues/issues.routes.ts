import { Router } from 'express';
import {
  assignIssueSchema,
  bulkIssuesSchema,
  cloneIssueSchema,
  createIssueLinkSchema,
  createIssueSchema,
  issueListQuerySchema,
  mergeIssueSchema,
  moveIssueSchema,
  trashListQuerySchema,
  transitionIssueSchema,
  updateIssueSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './issues.controller';

/**
 * Mounted at /organizations/:orgId/issues, after the tenant gate. The route permission is the
 * coarse check. The service then hides issues in projects the caller cannot see (404) and
 * applies the narrower rules: who may assign to whom, who may delete.
 *
 * `:issueRef` is an issue id or a key such as WZ-12.
 */
export function createIssuesRouter() {
  const r = Router({ mergeParams: true });
  const edit = requirePermission('issues.create');

  // Registered before /:issueRef so "meta" is not read as an issue.
  r.get('/meta', requirePermission('members.view'), c.meta);
  r.get('/', requirePermission('members.view'), validateQuery(issueListQuerySchema), c.list);
  r.post('/', validateBody(createIssueSchema), edit, c.create);
  // Registered before /:issueRef too: "bulk" and "trash" are not issue references.
  r.post('/bulk', validateBody(bulkIssuesSchema), requirePermission('issues.bulk'), c.bulk);
  r.get(
    '/trash',
    requirePermission('issues.restore'),
    validateQuery(trashListQuerySchema),
    c.trash,
  );
  r.post('/trash/:issueId/restore', requirePermission('issues.restore'), c.restore);
  r.get('/:issueRef', requirePermission('members.view'), c.get);
  r.patch('/:issueRef', validateBody(updateIssueSchema), edit, c.update);
  // The assign rule depends on the target and the project, so the service applies it.
  r.post('/:issueRef/assign', validateBody(assignIssueSchema), edit, c.assign);
  // Phase 7: the workflow rules decide. Refusals are 409 with a code, or 422 for a missing reason.
  r.post('/:issueRef/transition', validateBody(transitionIssueSchema), edit, c.transition);
  r.get('/:issueRef/history', requirePermission('members.view'), c.statusHistory);
  r.delete('/:issueRef', edit, c.remove);
  r.post('/:issueRef/clone', validateBody(cloneIssueSchema), edit, c.clone);
  r.post('/:issueRef/move', validateBody(moveIssueSchema), edit, c.move);
  r.post('/:issueRef/merge', validateBody(mergeIssueSchema), edit, c.merge);

  r.post('/:issueRef/links', validateBody(createIssueLinkSchema), edit, c.addLink);
  r.delete('/:issueRef/links/:linkId', edit, c.removeLink);
  return r;
}
