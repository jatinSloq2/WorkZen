import { Router } from 'express';
import {
  assignIssueSchema,
  createIssueLinkSchema,
  createIssueSchema,
  issueListQuerySchema,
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
  r.get('/:issueRef', requirePermission('members.view'), c.get);
  r.patch('/:issueRef', validateBody(updateIssueSchema), edit, c.update);
  // The assign rule depends on the target and the project, so the service applies it.
  r.post('/:issueRef/assign', validateBody(assignIssueSchema), edit, c.assign);
  // Phase 6 keeps it minimal: any workflow status. Phase 7 adds the transition rules.
  r.post('/:issueRef/transition', validateBody(transitionIssueSchema), edit, c.transition);
  r.delete('/:issueRef', edit, c.remove);

  r.post('/:issueRef/links', validateBody(createIssueLinkSchema), edit, c.addLink);
  r.delete('/:issueRef/links/:linkId', edit, c.removeLink);
  return r;
}
