import type { Request, Response } from 'express';
import type { CreateWorkLogInput, DeleteWorkLogInput, UpdateWorkLogInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './work-logs.service';

const issueRef = (req: Request) => String(req.params.issueRef);
const logId = (req: Request) => String(req.params.logId);

export async function forIssue(req: Request, res: Response) {
  ok(res, await service.forIssue(orgContext(req), issueRef(req)));
}
export async function create(req: Request, res: Response) {
  const workLog = await service.create(orgContext(req), issueRef(req), req.body as CreateWorkLogInput);
  ok(res, { workLog }, 201);
}
export async function update(req: Request, res: Response) {
  const workLog = await service.update(orgContext(req), logId(req), req.body as UpdateWorkLogInput);
  ok(res, { workLog });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), logId(req), (req.body ?? {}) as DeleteWorkLogInput);
  ok(res, { deleted: true });
}
export async function history(req: Request, res: Response) {
  ok(res, { edits: await service.history(orgContext(req), logId(req)) });
}
