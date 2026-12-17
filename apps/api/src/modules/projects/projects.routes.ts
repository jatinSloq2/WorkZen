import { Router } from 'express';
import {
  addProjectMemberSchema,
  addProjectTeamSchema,
  createMilestoneSchema,
  createProjectSchema,
  projectListQuerySchema,
  updateMilestoneSchema,
  updateProjectSchema,
} from '@work/shared';
import * as customFields from '../custom-fields/custom-fields.controller';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as workflows from '../workflows/workflows.controller';
import * as c from './projects.controller';

/**
 * Mounted at /organizations/:orgId/projects, after the tenant gate.
 * The route permission is the coarse check ("may this role ever do this"). The service then
 * hides projects the caller cannot see (404) and narrows a manager to the projects they run.
 */
export function createProjectsRouter() {
  const r = Router({ mergeParams: true });
  const manage = requirePermission('projects.manage');

  r.get('/', requirePermission('members.view'), validateQuery(projectListQuerySchema), c.list);
  r.post('/', validateBody(createProjectSchema), requirePermission('projects.create'), c.create);
  r.get('/:projectId', requirePermission('members.view'), c.get);
  r.get('/:projectId/workflow', requirePermission('members.view'), workflows.forProject);
  r.patch('/:projectId', validateBody(updateProjectSchema), manage, c.update);
  r.get(
    '/:projectId/custom-fields',
    requirePermission('members.view'),
    customFields.listForProject,
  );
  r.post('/:projectId/archive', requirePermission('projects.archive'), c.archive);
  r.post('/:projectId/unarchive', requirePermission('projects.archive'), c.unarchive);

  r.post('/:projectId/members', validateBody(addProjectMemberSchema), manage, c.addMember);
  r.delete('/:projectId/members/:memberId', manage, c.removeMember);
  r.post('/:projectId/teams', validateBody(addProjectTeamSchema), manage, c.addTeam);
  r.delete('/:projectId/teams/:teamId', manage, c.removeTeam);

  r.post('/:projectId/milestones', validateBody(createMilestoneSchema), manage, c.addMilestone);
  r.patch(
    '/:projectId/milestones/:milestoneId',
    validateBody(updateMilestoneSchema),
    manage,
    c.updateMilestone,
  );
  r.delete('/:projectId/milestones/:milestoneId', manage, c.removeMilestone);
  return r;
}
