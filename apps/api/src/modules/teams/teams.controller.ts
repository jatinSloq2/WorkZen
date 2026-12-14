import type { Request, Response } from 'express';
import type {
  AddTeamMemberInput,
  ChangeTeamRoleInput,
  CreateTeamInput,
  TeamListQuery,
  UpdateTeamInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './teams.service';

const teamId = (req: Request) => String(req.params.teamId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<TeamListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { team: await service.get(orgContext(req), teamId(req)) });
}
export async function create(req: Request, res: Response) {
  ok(res, { team: await service.create(orgContext(req), req.body as CreateTeamInput) }, 201);
}
export async function update(req: Request, res: Response) {
  ok(res, {
    team: await service.update(orgContext(req), teamId(req), req.body as UpdateTeamInput),
  });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), teamId(req));
  ok(res, { message: 'Team deleted' });
}
export async function addMember(req: Request, res: Response) {
  const team = await service.addMember(
    orgContext(req),
    teamId(req),
    req.body as AddTeamMemberInput,
  );
  ok(res, { team }, 201);
}
export async function changeMemberRole(req: Request, res: Response) {
  const team = await service.changeMemberRole(
    orgContext(req),
    teamId(req),
    String(req.params.memberId),
    (req.body as ChangeTeamRoleInput).role,
  );
  ok(res, { team });
}
export async function removeMember(req: Request, res: Response) {
  await service.removeMember(orgContext(req), teamId(req), String(req.params.memberId));
  ok(res, { message: 'Removed from the team' });
}
