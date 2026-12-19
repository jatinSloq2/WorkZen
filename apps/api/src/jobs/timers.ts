import {
  AUTOSTOP_AFTER_MINUTES,
  AUTOSTOP_AFTER_MS,
  OUTBOX_TIMER_AUTOSTOPPED,
  autoStopOutcome,
  workDateOf,
} from '@work/shared';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import * as events from '../modules/accountability/accountability.events';
import * as audit from '../modules/audit/audit.service';
import { relayOutboxEvent } from './outbox';

/**
 * Stops timers that ran for more than 12 hours (a forgotten timer). For each one, in ONE
 * transaction: the running timer is deleted, a work log of exactly 12 hours is created and flagged
 * "needs review" (the time the worker noticed is not recorded: nobody knows when the person really
 * stopped), the system is written to the audit log and `timer.autostopped` goes to the outbox.
 * The person can then fix the flagged log. A timer that somebody stops at the same moment is
 * skipped: whoever deletes the row first wins, and the other side does nothing.
 */
export async function autoStopTimers(now = new Date(), limit = 200) {
  const cutoff = new Date(now.getTime() - AUTOSTOP_AFTER_MS);
  const due = await prisma.timer.findMany({
    where: { startedAt: { lt: cutoff } },
    orderBy: { startedAt: 'asc' },
    take: limit,
  });
  if (due.length === 0) return { stopped: 0 };

  const orgs = await prisma.organization.findMany({
    where: { id: { in: [...new Set(due.map((t) => t.organizationId))] } },
    select: { id: true, timezone: true },
  });
  const zone = new Map(orgs.map((o) => [o.id, o.timezone]));

  let stopped = 0;
  for (const timer of due) {
    try {
      const { minutes } = autoStopOutcome(timer.startedAt);
      const eventId = await prisma.$transaction(async (tx) => {
        const gone = await tx.timer.deleteMany({ where: { id: timer.id } });
        if (gone.count === 0) return null; // stopped by the person a moment ago
        const workDate = workDateOf(timer.startedAt, zone.get(timer.organizationId) ?? 'UTC');
        const log = await tx.workLog.create({
          data: {
            organizationId: timer.organizationId,
            issueId: timer.issueId,
            memberId: timer.memberId,
            workDate: new Date(`${workDate}T00:00:00.000Z`),
            minutes,
            note: null,
            source: 'timer',
            needsReview: true,
          },
          select: { id: true },
        });
        await audit.record(tx, {
          organizationId: timer.organizationId,
          actorId: null,
          action: 'timer.autostopped',
          resourceType: 'work_log',
          resourceId: log.id,
          metadata: { memberId: timer.memberId, issueId: timer.issueId, minutes, startedAt: timer.startedAt.toISOString() },
        });
        return events.emit(tx, timer.organizationId, {
          type: OUTBOX_TIMER_AUTOSTOPPED,
          payload: {
            organizationId: timer.organizationId,
            issueId: timer.issueId,
            actorId: null,
            memberId: timer.memberId,
            workLogId: log.id,
          },
        });
      });
      if (eventId) {
        stopped += 1;
        await relayOutboxEvent(eventId);
      }
    } catch (err) {
      // One bad timer must not keep the others running.
      logger.warn({ err, timerId: timer.id }, 'Could not auto-stop a timer');
    }
  }
  return { stopped, limitMinutes: AUTOSTOP_AFTER_MINUTES };
}
