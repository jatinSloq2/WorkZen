import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { belongsTo } from '../projects/projects.repository';
import { visibleIssues } from '../issues/issues.repository';

/** Members who can be given work. Viewers are read-only and never carry a workload. */
const workers = { role: { not: 'viewer' } } satisfies Prisma.OrganizationMemberWhereInput;

const person = { select: { id: true, role: true, user: { select: { name: true } } } } as const;

export type PersonRow = Prisma.OrganizationMemberGetPayload<typeof person>;

export const listWorkers = (organizationId: string, ids?: string[]) =>
  prisma.organizationMember.findMany({
    where: { organizationId, ...workers, ...(ids ? { id: { in: ids } } : {}) },
    ...person,
    orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
  });

export const findWorker = (organizationId: string, id: string) =>
  prisma.organizationMember.findFirst({ where: { organizationId, id, ...workers }, ...person });

/** Everyone in the projects a person owns, manages, belongs to or reaches through a team. */
export async function projectPeopleIds(
  organizationId: string,
  memberId: string,
): Promise<string[]> {
  const projects = await prisma.project.findMany({
    where: { organizationId, archivedAt: null, ...belongsTo(memberId) },
    select: {
      ownerId: true,
      managerId: true,
      members: { select: { memberId: true } },
      teams: { select: { team: { select: { members: { select: { memberId: true } } } } } },
    },
  });
  const ids = new Set<string>();
  for (const p of projects) {
    if (p.ownerId) ids.add(p.ownerId);
    if (p.managerId) ids.add(p.managerId);
    for (const m of p.members) ids.add(m.memberId);
    for (const t of p.teams) for (const m of t.team.members) ids.add(m.memberId);
  }
  return [...ids];
}

/** Teams, with their members, that this person leads. */
export const listLedTeams = (organizationId: string, leadId: string) =>
  prisma.team.findMany({
    where: { organizationId, members: { some: { memberId: leadId, role: 'lead' } } },
    select: { id: true, name: true, members: { select: { memberId: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

export const listAllTeams = (organizationId: string) =>
  prisma.team.findMany({
    where: { organizationId },
    select: { id: true, name: true, members: { select: { memberId: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

/** Teams each of these people belongs to. */
export const listTeamLinks = (organizationId: string, memberIds: string[]) =>
  prisma.teamMember.findMany({
    where: { organizationId, memberId: { in: memberIds } },
    select: { teamId: true, memberId: true },
  });

/** Every capacity entry that has started by `to`, oldest first, so the entry in force on any day is the last one up to it. */
export const listCapacity = (organizationId: string, memberIds: string[], to: Date) =>
  prisma.employeeCapacity.findMany({
    where: { organizationId, memberId: { in: memberIds }, effectiveFrom: { lte: to } },
    orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
  });

/**
 * Open work for these people that matters to a period: due inside it, due before it (overdue),
 * or with no due date. Only
 * issues the viewer may see (`visibleIssues`), so a private project's issues never reach someone
 * outside it. Archived projects, merged duplicates and finished work are left out.
 */
export const listOpenIssues = (
  organizationId: string,
  assigneeIds: string[],
  /** Last day of the period. Everything due on or before it that is still open is read. */
  to: Date,
  viewer: { role: string; membershipId: string },
) =>
  prisma.issue.findMany({
    where: {
      AND: [
        {
          organizationId,
          assigneeId: { in: assigneeIds },
          mergedIntoId: null,
          project: { archivedAt: null },
          status: { category: { not: 'done' } },
          // Due after the period matters to a later one, so it is not read here.
          OR: [{ dueDate: { lte: to } }, { dueDate: null }],
        },
        visibleIssues(viewer.role, viewer.membershipId),
      ],
    },
    select: {
      id: true,
      number: true,
      title: true,
      priority: true,
      dueDate: true,
      estimateHours: true,
      assigneeId: true,
      project: { select: { id: true, key: true, name: true } },
    },
    orderBy: [{ dueDate: 'asc' }, { project: { key: 'asc' } }, { number: 'asc' }],
  });

/**
 * Which of these issues still have an open child: a child that is not Done, not in the trash and
 * not merged away. Those parents carry no hours of their own; their children do.
 */
export async function parentsWithOpenChildren(
  organizationId: string,
  parentIds: string[],
): Promise<Set<string>> {
  if (parentIds.length === 0) return new Set();
  const rows = await prisma.issue.findMany({
    where: {
      organizationId,
      parentId: { in: parentIds },
      deletedAt: null,
      mergedIntoId: null,
      status: { category: { not: 'done' } },
    },
    select: { parentId: true },
    distinct: ['parentId'],
  });
  return new Set(rows.flatMap((r) => (r.parentId ? [r.parentId] : [])));
}

/** The issues of a bulk assign that the viewer may see, with what the capacity check needs. */
export const findIssuesForBulkCheck = (
  organizationId: string,
  ids: string[],
  viewer: { role: string; membershipId: string },
) =>
  prisma.issue.findMany({
    where: {
      AND: [
        { organizationId, id: { in: ids }, mergedIntoId: null, project: { archivedAt: null } },
        visibleIssues(viewer.role, viewer.membershipId),
      ],
    },
    select: {
      id: true,
      estimateHours: true,
      dueDate: true,
      assigneeId: true,
      status: { select: { category: true } },
    },
  });

export const findIssueForCheck = (
  organizationId: string,
  id: string,
  viewer: { role: string; membershipId: string },
) =>
  prisma.issue.findFirst({
    where: { AND: [{ id, organizationId }, visibleIssues(viewer.role, viewer.membershipId)] },
    select: { id: true, estimateHours: true, dueDate: true },
  });
