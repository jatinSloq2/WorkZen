import { issueKey } from '@work/shared';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { isoOf, listHolidaysForMember } from '../holidays/holidays.repository';
import { visibleProjects } from '../projects/projects.repository';
import { approvalScope } from '../time-off/time-off.service';
import type { CalendarEvent } from './ics';

const LIMIT = 1000;
const day = 86_400_000;

/** 90 days back to two years ahead. */
const range = (now: Date) => ({
  from: new Date(now.getTime() - 90 * day),
  to: new Date(now.getTime() + 730 * day),
});

/** Team time off is for people who approve someone's leave: owners, admins, leads and managers. */
export async function seesTeam(ctx: OrgContext) {
  const scope = await approvalScope(ctx);
  return scope.all || scope.ids.size > 0;
}

/** Every query is made as the feed's owner, as they are today. */
export async function myDue(ctx: OrgContext, now = new Date()): Promise<CalendarEvent[]> {
  const { organization, membership } = ctx;
  const { from, to } = range(now);
  const issues = await prisma.issue.findMany({
    where: {
      organizationId: organization.id,
      assigneeId: membership.id,
      dueDate: { gte: from, lte: to },
      deletedAt: null,
      mergedIntoId: null,
      status: { category: { not: 'done' } },
      project: { AND: [{ archivedAt: null }, visibleProjects(membership.role, membership.id)] },
    },
    orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    take: LIMIT,
    select: { id: true, number: true, title: true, dueDate: true, project: { select: { key: true } } },
  });
  return issues.map((i) => {
    const key = issueKey(i.project.key, i.number);
    const date = isoOf(i.dueDate!);
    return {
      uid: `due-${i.id}`,
      start: date,
      end: date,
      summary: `${key} ${i.title}`,
      url: `${env.WEB_ORIGIN}/w/${organization.slug}/issues/${key}`,
    };
  });
}

export async function myTimeOff(ctx: OrgContext, now = new Date()): Promise<CalendarEvent[]> {
  const { from, to } = range(now);
  const rows = await prisma.timeOffEntry.findMany({
    where: {
      organizationId: ctx.organization.id,
      memberId: ctx.membership.id,
      status: { in: ['approved', 'pending'] },
      endDate: { gte: from },
      startDate: { lte: to },
    },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    take: LIMIT,
  });
  return rows.map((r) => ({
    uid: `timeoff-${r.id}`,
    start: isoOf(r.startDate),
    end: isoOf(r.endDate),
    summary: `Time off: ${r.type}${r.halfDay ? ' (half day)' : ''}${r.status === 'pending' ? ', waiting' : ''}`,
    tentative: r.status === 'pending',
  }));
}

/** Other people's leave says "Away" and nothing about the type or the reason. */
export async function teamTimeOff(ctx: OrgContext, now = new Date()): Promise<CalendarEvent[]> {
  const scope = await approvalScope(ctx);
  if (!scope.all && scope.ids.size === 0) return [];
  const { from, to } = range(now);
  const rows = await prisma.timeOffEntry.findMany({
    where: {
      organizationId: ctx.organization.id,
      memberId: scope.all ? { not: ctx.membership.id } : { in: [...scope.ids] },
      status: 'approved',
      endDate: { gte: from },
      startDate: { lte: to },
    },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    take: LIMIT,
    select: {
      id: true,
      startDate: true,
      endDate: true,
      halfDay: true,
      member: { select: { user: { select: { name: true } } } },
    },
  });
  return rows.map((r) => ({
    uid: `away-${r.id}`,
    start: isoOf(r.startDate),
    end: isoOf(r.endDate),
    summary: `${r.member.user.name}: Away${r.halfDay ? ' (half day)' : ''}`,
  }));
}

/** The same rule the workload screen uses: the workspace calendar and the person's teams'. */
export async function holidays(ctx: OrgContext, now = new Date()): Promise<CalendarEvent[]> {
  const { from, to } = range(now);
  const rows = await listHolidaysForMember(ctx.organization.id, ctx.membership.id, from, to);
  return rows.map((h) => ({
    uid: `holiday-${h.id}`,
    start: isoOf(h.date),
    end: isoOf(h.date),
    summary: `${h.name}${h.halfDay ? ' (half day)' : ''}`,
  }));
}
