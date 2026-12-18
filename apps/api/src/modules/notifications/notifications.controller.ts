import type { Request, Response } from 'express';
import type {
  NotificationListQuery,
  UnsubscribeInput,
  UpdateNotificationPreferencesInput,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './notifications.service';
import { notificationIdParamSchema } from './notifications.validators';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<NotificationListQuery>(req)));
}
export async function unreadCount(req: Request, res: Response) {
  ok(res, await service.unreadCount(orgContext(req)));
}
export async function markRead(req: Request, res: Response) {
  const parsed = notificationIdParamSchema.safeParse(req.params);
  if (!parsed.success) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
  ok(res, await service.markRead(orgContext(req), parsed.data.id));
}
export async function markAllRead(req: Request, res: Response) {
  ok(res, await service.markAllRead(orgContext(req)));
}
export async function getPreferences(req: Request, res: Response) {
  ok(res, { preferences: await service.getPreferences(orgContext(req)) });
}
export async function updatePreferences(req: Request, res: Response) {
  ok(res, {
    preferences: await service.updatePreferences(
      orgContext(req),
      req.body as UpdateNotificationPreferencesInput,
    ),
  });
}
export async function unsubscribe(req: Request, res: Response) {
  ok(res, { result: await service.unsubscribeWithToken((req.body as UnsubscribeInput).token) });
}
