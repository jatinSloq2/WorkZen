import type { Request, Response } from 'express';
import type { DailyFeedQuery, MyDailyUpdateQuery, SaveDailyUpdateInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './daily-updates.service';

export async function mine(req: Request, res: Response) {
  ok(res, await service.mine(orgContext(req), parsedQuery<MyDailyUpdateQuery>(req).date));
}
export async function save(req: Request, res: Response) {
  ok(res, await service.save(orgContext(req), req.body as SaveDailyUpdateInput));
}
export async function feed(req: Request, res: Response) {
  ok(res, await service.feed(orgContext(req), parsedQuery<DailyFeedQuery>(req)));
}
