import { Router } from 'express';
import {
  createIssueTemplateSchema,
  issueTemplateListQuerySchema,
  updateIssueTemplateSchema,
  useIssueTemplateSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './issue-templates.controller';

/**
 * Mounted at /organizations/:orgId/issue-templates, after the tenant gate.
 *
 * Reading and using a template need `issues.create` (the same people who can create issues). Making,
 * changing and deleting need `templates.manage`; the service then narrows managers to templates
 * limited to projects they belong to, and hides templates that live only in private projects the
 * caller cannot open (404).
 */
export function createIssueTemplatesRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('issues.create');
  const manage = requirePermission('templates.manage');

  r.get('/', use, validateQuery(issueTemplateListQuerySchema), c.list);
  r.post('/', validateBody(createIssueTemplateSchema), manage, c.create);
  r.get('/:templateId', use, c.get);
  r.put('/:templateId', validateBody(updateIssueTemplateSchema), manage, c.update);
  r.delete('/:templateId', manage, c.remove);
  r.post('/:templateId/issues', validateBody(useIssueTemplateSchema), use, c.use);
  return r;
}
