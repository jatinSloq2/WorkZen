import { OUTBOX_ISSUE_STATUS_CHANGED } from '@work/shared';
import { logger } from '../lib/logger';
import { OUTBOX_INTEGRATIONS_DISABLED } from '../modules/integrations/integrations.lifecycle';
import { handleIntegrationsDisabled } from '../modules/integrations/integrations.notify';
import { prisma } from '../lib/prisma';
import { dispatchNotificationEvent } from '../modules/notifications/notifications.handlers';
import { isOrgSuspended } from '../lib/suspension';
import { handlePlatformOutboxEvent } from '../modules/platform-admin/platform-admin.notify';
import { enqueueOutboxEvent } from './queues';

/**
 * The relay half of the transactional outbox. A change writes an `outbox_events` row inside its own
 * transaction (so the change and the promise to announce it succeed or fail together). Afterwards
 * the API calls `relayOutboxEvent`, which hands the row id to BullMQ. If that call fails, the
 * sweep below finds the row again, so no event is lost and none is sent for a rolled-back change.
 */

/** Best effort, after the commit. Never throws: the sweep is the safety net. */
export async function relayOutboxEvent(id: string) {
  try {
    await enqueueOutboxEvent(id);
  } catch (err) {
    logger.warn({ err, outboxEventId: id }, 'Could not queue outbox event; the sweep will retry');
  }
}

/** Queues events that were never relayed (or never finished) for more than `olderThanMs`. */
export async function sweepOutbox(olderThanMs = 30_000, now = new Date(), limit = 200) {
  const rows = await prisma.outboxEvent.findMany({
    where: { processedAt: null, createdAt: { lt: new Date(now.getTime() - olderThanMs) } },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  for (const r of rows) await relayOutboxEvent(r.id);
  return { queued: rows.length };
}

/**
 * Worker side. Phase 7 only records that the event was seen; Phase 8 replaces the body of the
 * `issue.status_changed` branch with real notifications (in-app inbox and email, with
 * preferences). Marking `processedAt` last makes a retry safe.
 */
export async function handleOutboxEvent(id: string) {
  const event = await prisma.outboxEvent.findUnique({ where: { id } });
  if (!event || event.processedAt) return;
  // Platform admin: suspension notices to the owner are handled by their own module.
  if (event.type.startsWith('platform.')) {
    await handlePlatformOutboxEvent({ id: event.id, organizationId: event.organizationId, type: event.type });
    await prisma.outboxEvent.update({ where: { id }, data: { processedAt: new Date() } });
    return;
  }
  // A suspended workspace sends no notifications. Its data export still tells the owner it failed.
  if (!event.type.startsWith('data_export.') && (await isOrgSuspended(event.organizationId))) {
    await prisma.outboxEvent.update({ where: { id }, data: { processedAt: new Date() } });
    return;
  }
  // Phase I0: connections turned off because their creator left.
  if (event.type === OUTBOX_INTEGRATIONS_DISABLED) {
    await handleIntegrationsDisabled({ organizationId: event.organizationId, payload: event.payload });
    await prisma.outboxEvent.update({ where: { id }, data: { processedAt: new Date() } });
    return;
  }
  if (event.type === OUTBOX_ISSUE_STATUS_CHANGED) {
    logger.info({ outboxEventId: id, organizationId: event.organizationId }, 'Status change event');
  }
  // Phase 8B: notifications. Unknown event types are ignored; a throw leaves the event
  // unprocessed so the queue retries it, and every notification is deduplicated by event id.
  await dispatchNotificationEvent({
    id: event.id,
    organizationId: event.organizationId,
    type: event.type,
    payload: event.payload,
  });
  await prisma.outboxEvent.update({ where: { id }, data: { processedAt: new Date() } });
}
