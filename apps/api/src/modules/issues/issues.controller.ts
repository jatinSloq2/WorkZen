import type { Request, Response } from 'express';
import type {
  AssignIssueInput,
  BulkIssuesInput,
  CloneIssueInput,
  CreateIssueInput,
  CreateIssueLinkInput,
  IssueListQuery,
  MergeIssueInput,
  MoveIssueInput,
  TrashListQuery,
  TransitionIssueInput,
  UpdateIssueInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as bulkService from './issues.bulk.service';
import * as service from './issues.service';
import * as transfer from './issues.transfer.service';
import * as trashService from './issues.trash.service';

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
export async function statusHistory(req: Request, res: Response) {
  ok(res, { history: await service.statusHistory(orgContext(req), ref(req)) });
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

// Bulk, clone, move, merge (Phase 6). A bulk request is always 200: the body says what happened to each issue.
export async function bulk(req: Request, res: Response) {
  ok(res, await bulkService.run(orgContext(req), req.body as BulkIssuesInput));
}
export async function clone(req: Request, res: Response) {
  const issue = await transfer.clone(orgContext(req), ref(req), req.body as CloneIssueInput);
  ok(res, { issue }, 201);
}
export async function move(req: Request, res: Response) {
  const { projectId } = req.body as MoveIssueInput;
  ok(res, { issue: await transfer.move(orgContext(req), ref(req), projectId) });
}
export async function merge(req: Request, res: Response) {
  ok(res, { issue: await transfer.merge(orgContext(req), ref(req), req.body as MergeIssueInput) });
}

// Trash
export async function trash(req: Request, res: Response) {
  ok(res, await trashService.list(orgContext(req), parsedQuery<TrashListQuery>(req)));
}
export async function restore(req: Request, res: Response) {
  ok(res, { issue: await trashService.restore(orgContext(req), String(req.params.issueId)) });
}
