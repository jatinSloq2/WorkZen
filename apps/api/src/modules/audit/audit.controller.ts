import type { Request, Response } from 'express';
import type { ActivityListQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './audit.service';

export async function list(req: Request, res: Response) {
  const { organization } = orgContext(req);
  ok(res, await service.list(organization.id, parsedQuery<ActivityListQuery>(req)));
}
