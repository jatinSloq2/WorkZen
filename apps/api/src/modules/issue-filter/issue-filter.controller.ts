import type { Request, Response } from 'express';
import type { IssueFilteredListQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './issue-filter.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<IssueFilteredListQuery>(req)));
}
