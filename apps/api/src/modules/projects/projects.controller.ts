import type { Request, Response } from 'express';
import type {
  AddProjectMemberInput,
  AddProjectTeamInput,
  CreateMilestoneInput,
  CreateProjectInput,
  ProjectListQuery,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './projects.service';

const pid = (req: Request) => String(req.params.projectId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<ProjectListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { project: await service.get(orgContext(req), pid(req)) });
}
export async function create(req: Request, res: Response) {
  ok(res, { project: await service.create(orgContext(req), req.body as CreateProjectInput) }, 201);
}
export async function update(req: Request, res: Response) {
  ok(res, {
    project: await service.update(orgContext(req), pid(req), req.body as UpdateProjectInput),
  });
}
export async function archive(req: Request, res: Response) {
  ok(res, { project: await service.setArchived(orgContext(req), pid(req), true) });
}
export async function unarchive(req: Request, res: Response) {
  ok(res, { project: await service.setArchived(orgContext(req), pid(req), false) });
}
export async function addMember(req: Request, res: Response) {
  const project = await service.addMember(
    orgContext(req),
    pid(req),
    req.body as AddProjectMemberInput,
  );
  ok(res, { project }, 201);
}
export async function removeMember(req: Request, res: Response) {
  ok(res, {
    project: await service.removeMember(orgContext(req), pid(req), String(req.params.memberId)),
  });
}
export async function addTeam(req: Request, res: Response) {
  const project = await service.addTeam(orgContext(req), pid(req), req.body as AddProjectTeamInput);
  ok(res, { project }, 201);
}
export async function removeTeam(req: Request, res: Response) {
  ok(res, {
    project: await service.removeTeam(orgContext(req), pid(req), String(req.params.teamId)),
  });
}
export async function addMilestone(req: Request, res: Response) {
  const project = await service.addMilestone(
    orgContext(req),
    pid(req),
    req.body as CreateMilestoneInput,
  );
  ok(res, { project }, 201);
}
export async function updateMilestone(req: Request, res: Response) {
  const project = await service.updateMilestone(
    orgContext(req),
    pid(req),
    String(req.params.milestoneId),
    req.body as UpdateMilestoneInput,
  );
  ok(res, { project });
}
export async function removeMilestone(req: Request, res: Response) {
  ok(res, {
    project: await service.removeMilestone(
      orgContext(req),
      pid(req),
      String(req.params.milestoneId),
    ),
  });
}
