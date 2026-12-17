import type { Request, Response } from 'express';
import type { TimelineQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './timeline.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), String(req.params.issueRef), parsedQuery<TimelineQuery>(req)));
}
