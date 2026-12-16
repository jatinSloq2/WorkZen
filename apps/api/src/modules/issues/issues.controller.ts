import type { Request, Response } from 'express';
import type {
  AssignIssueInput,
  CreateIssueInput,
  CreateIssueLinkInput,
  IssueListQuery,
  TransitionIssueInput,
  UpdateIssueInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './issues.service';

const ref = (req: Request) => String(req.params.issueRef);

export async function meta(req: Request, res: Response) {
  ok(res, await service.meta(orgContext(req)));
}
export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<IssueListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, { issue: await service.get(orgContext(req), ref(req)) });
}
export async function create(req: Request, res: Response) {
  ok(res, { issue: await service.create(orgContext(req), req.body as CreateIssueInput) }, 201);
}
export async function update(req: Request, res: Response) {
  ok(res, { issue: await service.update(orgContext(req), ref(req), req.body as UpdateIssueInput) });
}
export async function assign(req: Request, res: Response) {
  ok(res, { issue: await service.assign(orgContext(req), ref(req), req.body as AssignIssueInput) });
}
export async function transition(req: Request, res: Response) {
  const body = req.body as TransitionIssueInput;
  ok(res, { issue: await service.transition(orgContext(req), ref(req), body) });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), ref(req));
  ok(res, { deleted: true });
}
export async function addLink(req: Request, res: Response) {
  const issue = await service.addLink(orgContext(req), ref(req), req.body as CreateIssueLinkInput);
  ok(res, { issue }, 201);
}
export async function removeLink(req: Request, res: Response) {
  ok(res, {
    issue: await service.removeLink(orgContext(req), ref(req), String(req.params.linkId)),
  });
}
