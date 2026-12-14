import { Router } from 'express';
import {
  createDepartmentSchema,
  departmentListQuerySchema,
  updateDepartmentSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './departments.controller';

/** Mounted at /organizations/:orgId/departments, after the tenant gate. */
export function createDepartmentsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(departmentListQuerySchema), c.list);
  r.post(
    '/',
    validateBody(createDepartmentSchema),
    requirePermission('departments.manage'),
    c.create,
  );
  r.patch(
    '/:departmentId',
    validateBody(updateDepartmentSchema),
    requirePermission('departments.manage'),
    c.update,
  );
  r.delete('/:departmentId', requirePermission('departments.manage'), c.remove);
  return r;
}
