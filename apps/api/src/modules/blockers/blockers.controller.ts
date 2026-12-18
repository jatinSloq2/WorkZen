import type { Request, Response } from 'express';
import type {
  BlockerListQuery,
  BlockerSummaryQuery,
  RaiseBlockerInput,
  ResolveBlockerInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './blockers.service';

const issueRef = (req: Request) => String(req.params.issueRef);

export async function forIssue(req: Request, res: Response) {
  ok(res, await service.forIssue(orgContext(req), issueRef(req)));
}
export async function raise(req: Request, res: Response) {
  const blocker = await service.raise(orgContext(req), issueRef(req), req.body as RaiseBlockerInput);
  ok(res, { blocker }, 201);
}
export async function resolve(req: Request, res: Response) {
  const blocker = await service.resolve(
    orgContext(req),
    issueRef(req),
    String(req.params.blockerId),
    req.body as ResolveBlockerInput,
  );
  ok(res, { blocker });
}
export async function summary(req: Request, res: Response) {
  ok(res, await service.summary(orgContext(req), parsedQuery<BlockerSummaryQuery>(req)));
}
export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<BlockerListQuery>(req)));
}
