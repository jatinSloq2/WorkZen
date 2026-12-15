import { Router } from 'express';
import { createLabelSchema, updateLabelSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './labels.controller';

/** Mounted at /organizations/:orgId/labels, after the tenant gate. */
export function createLabelsRouter() {
  const r = Router({ mergeParams: true });
  const manage = requirePermission('labels.manage');
  r.get('/', requirePermission('members.view'), c.list);
  r.post('/', validateBody(createLabelSchema), manage, c.create);
  r.patch('/:labelId', validateBody(updateLabelSchema), manage, c.update);
  r.delete('/:labelId', manage, c.remove);
  return r;
}
