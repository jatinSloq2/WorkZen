import { Router } from 'express';
import {
  notificationListQuerySchema,
  unsubscribeSchema,
  updateNotificationPreferencesSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './notifications.controller';

/** Mounted at /organizations/:orgId/notifications. Everyone reads only their own. */
export function createNotificationsRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('notifications.use');
  r.get('/', use, validateQuery(notificationListQuerySchema), c.list);
  r.get('/unread-count', use, c.unreadCount);
  r.post('/read-all', use, c.markAllRead);
  r.get('/preferences', use, c.getPreferences);
  r.put('/preferences', use, validateBody(updateNotificationPreferencesSchema), c.updatePreferences);
  r.post('/:id/read', use, c.markRead);
  return r;
}

/** Mounted at /notifications. The token in the email is the credential, so no login and no organization. */
export function createPublicNotificationsRouter(limit: Limiters) {
  const r = Router();
  r.post('/unsubscribe', limit.unsubscribe, validateBody(unsubscribeSchema), c.unsubscribe);
  return r;
}
