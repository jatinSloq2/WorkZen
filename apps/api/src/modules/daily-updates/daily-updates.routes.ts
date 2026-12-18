import { Router } from 'express';
import { dailyFeedQuerySchema, myDailyUpdateQuerySchema, saveDailyUpdateSchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './daily-updates.controller';

/**
 * Mounted at /organizations/:orgId/daily-updates, after the tenant gate. A person writes only
 * their own update for today. The feed shows teammates' updates, and only for the issues the
 * reader may open.
 */
export function createDailyUpdatesRouter() {
  const r = Router({ mergeParams: true });
  r.get('/me', requirePermission('members.view'), validateQuery(myDailyUpdateQuerySchema), c.mine);
  r.put('/me', validateBody(saveDailyUpdateSchema), requirePermission('daily_updates.write'), c.save);
  r.get('/', requirePermission('daily_updates.view'), validateQuery(dailyFeedQuerySchema), c.feed);
  return r;
}
