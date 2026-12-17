import { Router } from 'express';
import { requirePermission } from '../../middleware/organization';
import * as c from './subscriptions.controller';

/** Mounted at /organizations/:orgId/issues/:issueRef/subscription. */
export function createSubscriptionsRouter() {
  const r = Router({ mergeParams: true });
  const view = requirePermission('members.view');
  r.get('/', view, c.get);
  r.put('/', view, c.subscribe);
  r.delete('/', view, c.unsubscribe);
  return r;
}
