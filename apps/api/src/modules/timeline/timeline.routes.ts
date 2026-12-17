import { Router } from 'express';
import { timelineQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './timeline.controller';

/** Mounted at /organizations/:orgId/issues/:issueRef/timeline. Anyone who can see the issue reads it. */
export function createTimelineRouter() {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('members.view'), validateQuery(timelineQuerySchema), c.list);
  return r;
}
