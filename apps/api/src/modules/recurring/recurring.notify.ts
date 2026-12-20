import { recurringAutoPausedEventSchema } from '@work/shared';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { createNotifications } from '../notifications/notifications.fanout';

/**
 * Worker side of `recurring.auto_paused` (one line in the 8B handler table). The person who made
 * the rule is told. The notification carries the project id, so if they have lost access to a
 * private project it is hidden from them like any other notification. If the creator has left
 * there is nobody to tell. Safe to run twice: the dedupe key is the outbox event id.
 */
export async function notifyRecurringAutoPaused(
  ctx: { eventId: string; organizationId: string },
  event: { id: string; organizationId: string; type: string; payload: unknown },
) {
  const parsed = recurringAutoPausedEventSchema.safeParse(event.payload);
  if (!parsed.success) {
    logger.warn({ outboxEventId: event.id }, 'Recurring event payload is not valid');
    return;
  }
  if (!parsed.data.creatorId) return;
  // The outbox row's workspace is the authority: the rule must belong to it.
  const rule = await prisma.recurringRule.findFirst({
    where: { id: parsed.data.ruleId, organizationId: ctx.organizationId },
    select: { id: true, projectId: true },
  });
  if (!rule) return;
  await createNotifications(ctx.organizationId, [
    {
      memberId: parsed.data.creatorId,
      kind: 'recurring',
      projectId: rule.projectId,
      actorId: null,
      data: { event: 'auto_paused' },
      dedupeKey: `ev:${ctx.eventId}`,
    },
  ]);
}
