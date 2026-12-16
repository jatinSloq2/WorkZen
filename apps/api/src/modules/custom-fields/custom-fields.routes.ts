import { Router } from 'express';
import {
  createCustomFieldSchema,
  customFieldListQuerySchema,
  updateCustomFieldSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './custom-fields.controller';

/**
 * Mounted at /organizations/:orgId/custom-fields, after the tenant gate. Everyone can read the
 * fields they may use; only owners and admins change them. `GET /projects/:id/custom-fields`
 * (in the projects router) lists the fields of one project.
 */
export function createCustomFieldsRouter() {
  const r = Router({ mergeParams: true });
  const manage = requirePermission('custom_fields.manage');

  r.get('/', requirePermission('members.view'), validateQuery(customFieldListQuerySchema), c.list);
  r.post('/', validateBody(createCustomFieldSchema), manage, c.create);
  r.patch('/:fieldId', validateBody(updateCustomFieldSchema), manage, c.update);
  r.delete('/:fieldId', manage, c.remove);
  r.post('/:fieldId/purge', manage, c.purge);
  return r;
}
