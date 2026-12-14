import type { Request, Response } from 'express';
import type { ChangeRoleInput, MemberListQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './members.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<MemberListQuery>(req)));
}

export async function changeRole(req: Request, res: Response) {
  const member = await service.changeRole(
    orgContext(req),
    String(req.params.memberId),
    (req.body as ChangeRoleInput).role,
  );
  ok(res, { member });
}

export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), String(req.params.memberId));
  ok(res, { message: 'Member removed' });
}

export async function transferOwnership(req: Request, res: Response) {
  await service.transferOwnership(orgContext(req), String(req.params.memberId));
  ok(res, { message: 'Ownership transferred' });
}
