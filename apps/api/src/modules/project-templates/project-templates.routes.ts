import { Router } from 'express';
import {
  createProjectFromTemplateSchema,
  createProjectTemplateFromProjectSchema,
  createProjectTemplateSchema,
  updateProjectTemplateSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './project-templates.controller';

/**
 * Mounted at /organizations/:orgId/project-templates, after the tenant gate.
 *
 * Reading and using a template need `projects.create` (whoever may create a project). Making,
 * changing and deleting need `project_templates.manage`. Validation runs before the permission
 * check, as everywhere else in this API.
 */
export function createProjectTemplatesRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('projects.create');
  const manage = requirePermission('project_templates.manage');

  r.get('/', use, c.list);
  r.post('/', validateBody(createProjectTemplateSchema), manage, c.create);
  // Before '/:templateId' so "from-project" is never read as an id.
  r.post(
    '/from-project',
    validateBody(createProjectTemplateFromProjectSchema),
    manage,
    c.createFromProject,
  );
  r.get('/:templateId', use, c.get);
  r.put('/:templateId', validateBody(updateProjectTemplateSchema), manage, c.update);
  r.delete('/:templateId', manage, c.remove);
  r.post(
    '/:templateId/projects',
    validateBody(createProjectFromTemplateSchema),
    use,
    c.createProjectFrom,
  );
  return r;
}
