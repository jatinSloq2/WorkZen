import { Router } from 'express';
import {
  peopleListQuerySchema,
  setCapacitySchema,
  updateEmployeeProfileSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './people.controller';

/**
 * Mounted at /organizations/:orgId/people, after the tenant gate. :memberId is the membership id.
 * Who may edit which field, and whose capacity they may see, depends on the person, so the service decides.
 */
export function createPeopleRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(peopleListQuerySchema), c.list);
  r.get('/:memberId', requirePermission('members.view'), c.get);
  r.patch('/:memberId', validateBody(updateEmployeeProfileSchema), c.updateProfile);

  r.get('/:memberId/capacity', c.getCapacity);
  r.put('/:memberId/capacity', validateBody(setCapacitySchema), c.setCapacity);
  r.delete('/:memberId/capacity/:capacityId', c.removeCapacity);
  return r;
}
