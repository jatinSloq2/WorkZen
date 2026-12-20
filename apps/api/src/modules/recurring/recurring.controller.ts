import type { Request, Response } from 'express';
import type {
  CreateRecurringRuleInput,
  RecurringListQuery,
  RecurringRunsQuery,
  UpdateRecurringRuleInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './recurring.service';

const ruleId = (req: Request) => String(req.params.ruleId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<RecurringListQuery>(req)));
}
export async function get(req: Request, res: Response) {
  ok(res, await service.get(orgContext(req), ruleId(req)));
}
export async function create(req: Request, res: Response) {
  ok(res, await service.create(orgContext(req), req.body as CreateRecurringRuleInput), 201);
}
export async function update(req: Request, res: Response) {
  ok(res, await service.update(orgContext(req), ruleId(req), req.body as UpdateRecurringRuleInput));
}
export async function pause(req: Request, res: Response) {
  ok(res, await service.pause(orgContext(req), ruleId(req)));
}
export async function resume(req: Request, res: Response) {
  ok(res, await service.resume(orgContext(req), ruleId(req)));
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), ruleId(req));
  ok(res, { deleted: true });
}
export async function runNow(req: Request, res: Response) {
  ok(res, await service.runNow(orgContext(req), ruleId(req)), 201);
}
export async function runs(req: Request, res: Response) {
  ok(res, await service.listRuns(orgContext(req), ruleId(req), parsedQuery<RecurringRunsQuery>(req)));
}
