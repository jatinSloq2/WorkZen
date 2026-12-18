import {
  DIGEST_MAX_ITEMS,
  digestDue,
  digestPeriodKey,
  isQuietNow,
  resolvePreferences,
} from '@work/shared';
import { enqueueNotificationEmail } from '../../jobs/queues';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { accessWhere } from './notifications.access';
import { toStoredPreferences } from './notifications.fanout';

/**
 * Daily and weekly summaries. A repeatable worker job calls `createDueDigests` every few
 * minutes; it is safe to call as often as that because one digest per person per period is a
 * unique key (`member_id, frequency, period_key`).
 *
 * For each person who chose a digest: if this period's digest is due (from 08:00 local time, or
 * Monday 08:00 for weekly), they are not in quiet hours, and there is no run for the period yet,
 * the unread email-bound items they may still read are claimed (`digest_run_id`) and one email
 * job is queued. A period with nothing to say is recorded as `skipped`, which sends nothing and
 * is not looked at again. Access is checked here and again when the email is built.
 */
export async function createDueDigests(now: Date = new Date()) {
  const result = { created: 0, empty: 0 };
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.notificationPreference.findMany({
      where: { digest: { in: ['daily', 'weekly'] } },
      include: { member: { select: { id: true, role: true, organization: { select: { timezone: true } } } } },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]!.id;

    for (const row of rows) {
      const frequency = row.digest as 'daily' | 'weekly';
      const prefs = resolvePreferences(toStoredPreferences(row), row.member.organization.timezone);
      const tz = prefs.quietHours.timezone;
      if (!digestDue(frequency, tz, now) || isQuietNow(prefs.quietHours, now)) continue;
      const periodKey = digestPeriodKey(frequency, tz, now);
      const exists = await prisma.notificationDigestRun.findUnique({
        where: { memberId_frequency_periodKey: { memberId: row.memberId, frequency, periodKey } },
        select: { id: true },
      });
      if (exists) continue;

      try {
        const items = await prisma.notification.findMany({
          where: {
            organizationId: row.organizationId,
            memberId: row.memberId,
            byEmail: true,
            readAt: null,
            digestRunId: null,
            ...accessWhere(row.member),
          },
          orderBy: { createdAt: 'desc' },
          take: DIGEST_MAX_ITEMS,
          select: { id: true },
        });
        const run = await prisma.$transaction(async (tx) => {
          const created = await tx.notificationDigestRun.create({
            data: {
              organizationId: row.organizationId,
              memberId: row.memberId,
              frequency,
              periodKey,
              status: items.length === 0 ? 'skipped' : 'pending',
              itemCount: items.length,
            },
          });
          if (items.length > 0) {
            await tx.notification.updateMany({
              where: { id: { in: items.map((i) => i.id) }, digestRunId: null },
              data: { digestRunId: created.id },
            });
          }
          return created;
        });
        if (items.length === 0) {
          result.empty += 1;
          continue;
        }
        result.created += 1;
        await enqueueNotificationEmail({ target: 'digest', id: run.id }).catch((err) =>
          logger.warn({ err, digestRunId: run.id }, 'Could not queue digest email'),
        );
      } catch (err) {
        // A second worker made the same run first (unique key): nothing to do.
        if ((err as { code?: string }).code === 'P2002') continue;
        throw err;
      }
    }
  }
  return result;
}
