/** The in-app month view. Everything is read as the person asking, so it shows only what they see. */
import { issueKey } from '@work/shared';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { isoOf, listHolidaysForMember } from '../holidays/holidays.repository';
import { visibleProjects } from '../projects/projects.repository';
import { approvalScope } from '../time-off/time-off.service';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const calendarViewSchema = z
  .object({
    from: day,
    to: day,
    scope: z.enum(['mine', 'all']).default('mine'),
    projectId: z.string().uuid().optional(),
  })
  .refine(
    (q) => {
      const span = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
      // A month view shows six weeks at most.
      return span >= 0 && span <= 62;
    },
    { message: 'Choose up to two months', path: ['to'] },
  );
export type CalendarViewQuery = z.infer<typeof calendarViewSchema>;

const ISSUES = 500;

export async function monthView(ctx: OrgContext, query: CalendarViewQuery) {
  const { organization, membership } = ctx;
  const organizationId = organization.id;
  const from = new Date(`${query.from}T00:00:00Z`);
  const to = new Date(`${query.to}T00:00:00Z`);
  const approvals = await approvalScope(ctx);
  const seesTeam = approvals.all || approvals.ids.size > 0;

  const [issues, holidays, leave] = await Promise.all([
    prisma.issue.findMany({
      where: {
        organizationId,
        dueDate: { gte: from, lte: to },
        deletedAt: null,
        mergedIntoId: null,
        ...(query.scope === 'mine' ? { assigneeId: membership.id } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
        project: {
          AND: [{ archivedAt: null }, visibleProjects(membership.role, membership.id)],
        },
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      take: ISSUES + 1,
      select: {
        id: true,
        number: true,
        title: true,
        dueDate: true,
        project: { select: { key: true } },
        status: { select: { category: true } },
      },
    }),
    listHolidaysForMember(organizationId, membership.id, from, to),
    prisma.timeOffEntry.findMany({
      where: {
        organizationId,
        startDate: { lte: to },
        endDate: { gte: from },
        OR: [
          { memberId: membership.id, status: { in: ['approved', 'pending'] } },
          ...(query.scope === 'all' && seesTeam
            ? [
                {
                  status: 'approved' as const,
                  ...(approvals.all ? {} : { memberId: { in: [...approvals.ids] } }),
                },
              ]
            : []),
        ],
      },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        memberId: true,
        startDate: true,
        endDate: true,
        status: true,
        type: true,
        member: { select: { user: { select: { name: true } } } },
      },
    }),
  ]);

  return {
    /** More issues are due than are returned. */
    truncated: issues.length > ISSUES,
    issues: issues.slice(0, ISSUES).map((i) => ({
      id: i.id,
      key: issueKey(i.project.key, i.number),
      title: i.title,
      date: isoOf(i.dueDate!),
      done: i.status.category === 'done',
    })),
    holidays: holidays.map((h) => ({ id: h.id, name: h.name, date: isoOf(h.date) })),
    timeOff: leave.map((l) => {
      const mine = l.memberId === membership.id;
      return {
        id: l.id,
        start: isoOf(l.startDate),
        end: isoOf(l.endDate),
        // Someone else's leave says only that they are away.
        label: mine
          ? `Time off: ${l.type}${l.status === 'pending' ? ' (waiting)' : ''}`
          : `${l.member.user.name}: Away`,
        mine,
      };
    }),
  };
}

export const timelineSchema = z.object({ projectId: z.string().uuid() });
export type TimelineQuery = z.infer<typeof timelineSchema>;

const TIMELINE = 300;

/** One project's dated work. Null when the person cannot see the project. */
export async function timeline(ctx: OrgContext, { projectId }: TimelineQuery) {
  const { organization, membership } = ctx;
  const organizationId = organization.id;
  const project = await prisma.project.findFirst({
    where: {
      AND: [{ id: projectId, organizationId }, visibleProjects(membership.role, membership.id)],
    },
    select: { id: true },
  });
  if (!project) return null;
  const where = { organizationId, projectId, deletedAt: null, mergedIntoId: null };
  const [issues, undated, milestones] = await Promise.all([
    prisma.issue.findMany({
      where: { ...where, OR: [{ startDate: { not: null } }, { dueDate: { not: null } }] },
      orderBy: [{ startDate: 'asc' }, { dueDate: 'asc' }, { id: 'asc' }],
      take: TIMELINE + 1,
      select: {
        id: true,
        number: true,
        title: true,
        startDate: true,
        dueDate: true,
        project: { select: { key: true } },
        status: { select: { category: true } },
        assignee: { select: { user: { select: { name: true } } } },
      },
    }),
    prisma.issue.count({ where: { ...where, startDate: null, dueDate: null } }),
    prisma.milestone.findMany({
      where: { organizationId, projectId, dueDate: { not: null } },
      orderBy: { dueDate: 'asc' },
      select: { id: true, name: true, dueDate: true, completedAt: true },
    }),
  ]);
  return {
    truncated: issues.length > TIMELINE,
    undated,
    issues: issues.slice(0, TIMELINE).map((i) => ({
      id: i.id,
      key: issueKey(i.project.key, i.number),
      title: i.title,
      // With one date only, the bar covers that day.
      start: isoOf((i.startDate ?? i.dueDate)!),
      end: isoOf((i.dueDate ?? i.startDate)!),
      done: i.status.category === 'done',
      assignee: i.assignee?.user.name ?? null,
    })),
    milestones: milestones.map((m) => ({
      id: m.id,
      name: m.name,
      date: isoOf(m.dueDate!),
      done: m.completedAt !== null,
    })),
  };
}
