import type { Request, Response } from 'express';
import type { DecideTimeOffInput, RequestTimeOffInput, TimeOffListQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './time-off.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<TimeOffListQuery>(req)));
}

export async function request(req: Request, res: Response) {
  const entry = await service.request(orgContext(req), req.body as RequestTimeOffInput);
  ok(res, { entry }, 201);
}

export async function decide(req: Request, res: Response) {
  const entry = await service.decide(
    orgContext(req),
    String(req.params.entryId),
    req.body as DecideTimeOffInput,
  );
  ok(res, { entry });
}

export async function cancel(req: Request, res: Response) {
  await service.cancel(orgContext(req), String(req.params.entryId));
  ok(res, { message: 'Time off cancelled' });
}
