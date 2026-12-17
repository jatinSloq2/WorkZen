import type { Request, Response } from 'express';
import type { AssignCheckQuery, WorkloadQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './workload.service';

export async function get(req: Request, res: Response) {
  ok(res, { workload: await service.get(orgContext(req), parsedQuery<WorkloadQuery>(req)) });
}

export async function assignCheck(req: Request, res: Response) {
  ok(res, {
    check: await service.checkAssignCapacity(orgContext(req), parsedQuery<AssignCheckQuery>(req)),
  });
}
