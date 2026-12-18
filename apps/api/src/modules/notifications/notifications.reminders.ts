import { reminderDedupeKey, reminderDue, reminderState, todayIn } from '@work/shared';
import { prisma } from '../../lib/prisma';
import { createNotifications, type NotifyInput } from './notifications.fanout';

/**
 * Deadline reminders. A repeatable worker job calls `sendDeadlineReminders` every half hour.
 * For each organization, "today" is the date in the ORGANIZATION's time zone, and nothing goes out
 * before 08:00 there. An open issue that is due today or overdue gets one reminder per day, to
 * its assignee only; the dedupe key (`dl:<issue>:<date>`) makes a second run on the same day add
 * nothing. It never changes the issue, its status or its due date.
 */
export async function sendDeadlineReminders(now: Date = new Date()) {
  let created = 0;
  let orgCursor: string | undefined;
  for (;;) {
    const orgs = await prisma.organization.findMany({
      select: { id: true, timezone: true },
      orderBy: { id: 'asc' },
      take: 100,
      ...(orgCursor ? { cursor: { id: orgCursor }, skip: 1 } : {}),
    });
    if (orgs.length === 0) break;
    orgCursor = orgs[orgs.length - 1]!.id;

    for (const org of orgs) {
      if (!reminderDue(org.timezone, now)) continue;
      const today = todayIn(org.timezone, now);
      let cursor: string | undefined;
      for (;;) {
        const issues = await prisma.issue.findMany({
          where: {
            organizationId: org.id,
            deletedAt: null,
            mergedIntoId: null,
            assigneeId: { not: null },
            dueDate: { lte: new Date(`${today}T00:00:00.000Z`) },
            status: { category: { not: 'done' } },
            project: { archivedAt: null },
          },
          select: { id: true, assigneeId: true, projectId: true, dueDate: true },
          orderBy: { id: 'asc' },
          take: 500,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (issues.length === 0) break;
        cursor = issues[issues.length - 1]!.id;

        const inputs: NotifyInput[] = [];
        for (const issue of issues) {
          const dueDate = issue.dueDate!.toISOString().slice(0, 10);
          const state = reminderState(dueDate, today);
          if (!state || !issue.assigneeId) continue;
          inputs.push({
            memberId: issue.assigneeId,
            kind: 'deadline_reminder',
            issueId: issue.id,
            projectId: issue.projectId,
            data: { due: state, dueDate },
            dedupeKey: reminderDedupeKey(issue.id, today),
          });
        }
        // Rows that already exist (an earlier run today) are returned too; count only new ones.
        const before = await prisma.notification.count({
          where: { organizationId: org.id, dedupeKey: { in: inputs.map((i) => i.dedupeKey) } },
        });
        const made = await createNotifications(org.id, inputs, now);
        created += Math.max(0, made.length - before);
      }
    }
  }
  return { created };
}
