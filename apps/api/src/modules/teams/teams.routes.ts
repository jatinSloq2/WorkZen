import { Router } from 'express';
import {
  addTeamMemberSchema,
  changeTeamRoleSchema,
  createTeamSchema,
  teamListQuerySchema,
  updateTeamSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './teams.controller';

/**
 * Mounted at /organizations/:orgId/teams, after the tenant gate.
 * Route-level permissions are the coarse check; the service narrows "team lead" to the teams they lead.
 */
export function createTeamsRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(teamListQuerySchema), c.list);
  r.post('/', validateBody(createTeamSchema), requirePermission('teams.administer'), c.create);
  r.get('/:teamId', requirePermission('members.view'), c.get);
  r.patch('/:teamId', validateBody(updateTeamSchema), requirePermission('teams.manage'), c.update);
  r.delete('/:teamId', requirePermission('teams.administer'), c.remove);

  r.post(
    '/:teamId/members',
    validateBody(addTeamMemberSchema),
    requirePermission('teams.manage'),
    c.addMember,
  );
  r.patch(
    '/:teamId/members/:memberId',
    validateBody(changeTeamRoleSchema),
    requirePermission('teams.administer'),
    c.changeMemberRole,
  );
  r.delete('/:teamId/members/:memberId', requirePermission('teams.manage'), c.removeMember);
  return r;
}
