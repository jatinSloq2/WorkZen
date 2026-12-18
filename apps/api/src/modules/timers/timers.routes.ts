import { Router } from 'express';
import { startTimerSchema, stopTimerSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import * as c from './timers.controller';

/**
 * Mounted at /organizations/:orgId/timer, after the tenant gate. A person only ever sees and
 * controls their own timer.
 */
export function createTimersRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), c.state);
  r.post('/', validateBody(startTimerSchema), requirePermission('worklogs.log'), c.start);
  r.post('/stop', validateBody(stopTimerSchema), requirePermission('worklogs.log'), c.stop);
  r.delete('/', requirePermission('worklogs.log'), c.discard);
  return r;
}
