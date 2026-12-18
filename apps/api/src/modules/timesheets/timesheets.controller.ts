import type { Request, Response } from 'express';
import type { TimesheetQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './timesheets.service';

export async function get(req: Request, res: Response) {
  ok(res, { timesheet: await service.get(orgContext(req), parsedQuery<TimesheetQuery>(req)) });
}
