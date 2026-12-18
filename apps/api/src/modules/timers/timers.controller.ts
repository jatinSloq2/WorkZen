import type { Request, Response } from 'express';
import type { StartTimerInput, StopTimerInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './timers.service';

export async function state(req: Request, res: Response) {
  ok(res, await service.state(orgContext(req)));
}
export async function start(req: Request, res: Response) {
  ok(res, await service.start(orgContext(req), (req.body as StartTimerInput).issueId), 201);
}
export async function stop(req: Request, res: Response) {
  ok(res, await service.stop(orgContext(req), (req.body ?? {}) as StopTimerInput));
}
export async function discard(req: Request, res: Response) {
  ok(res, await service.discard(orgContext(req)));
}
