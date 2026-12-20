import { Router } from 'express';
import {
  createRecurringRuleSchema,
  recurringListQuerySchema,
  recurringRunsQuerySchema,
  updateRecurringRuleSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './recurring.controller';

/**
 * Mounted at /organizations/:orgId/recurring, after the tenant gate. Every route needs
 * `recurring.manage`; the service then narrows managers to projects they belong to, and answers
 * 404 for a rule or project the caller may not reach.
 */
export function createRecurringRouter(limit: Limiters) {
  const r = Router({ mergeParams: true });
  const manage = requirePermission('recurring.manage');

  r.get('/', manage, validateQuery(recurringListQuerySchema), c.list);
  r.post('/', manage, validateBody(createRecurringRuleSchema), c.create);
  r.get('/:ruleId', manage, c.get);
  r.put('/:ruleId', manage, validateBody(updateRecurringRuleSchema), c.update);
  r.delete('/:ruleId', manage, c.remove);
  r.post('/:ruleId/pause', manage, c.pause);
  r.post('/:ruleId/resume', manage, c.resume);
  r.post('/:ruleId/run-now', manage, limit.recurringRunNow, c.runNow);
  r.get('/:ruleId/runs', manage, validateQuery(recurringRunsQuerySchema), c.runs);
  return r;
}
