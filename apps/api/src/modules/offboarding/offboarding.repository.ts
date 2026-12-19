import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { visibleProjects } from '../projects/projects.repository';

type Db = Prisma.TransactionClient;

/** The project fields `resolveAssignee` and the preview read. Same shape as an issue row's project. */
export const projectSelect = {
  id: true,
  key: true,
  name: true,
  archivedAt: true,
  ownerId: true,
  managerId: true,
  allowDoneWithOpenChildren: true,
  reviewRequired: true,
  testingRequired: true,
} satisfies Prisma.ProjectSelect;

/** Open means not Done; trashed and merged issues are not work anyone can do. */
const openAssignedTo = (organizationId: string, memberId: string): Prisma.IssueWhereInput => ({
  organizationId,
  assigneeId: memberId,
  deletedAt: null,
  mergedIntoId: null,
  status: { category: { not: 'done' } },
});

/** Exact counts of the person's open issues per project, however many there are. */
export async function openIssueCounts(organizationId: string, memberId: string, db: Db | typeof prisma = prisma) {
  const groups = await db.issue.groupBy({
    by: ['projectId'],
    where: openAssignedTo(organizationId, memberId),
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.projectId, g._count._all]));
}

export const projectsByIds = (organizationId: string, ids: string[], db: Db | typeof prisma = prisma) =>
  db.project.findMany({ where: { organizationId, id: { in: ids } }, select: projectSelect });

/** Which of these projects the caller may open: the one definition of visibility. */
export async function openableProjectIds(
  organizationId: string,
  caller: { id: string; role: string },
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await prisma.project.findMany({
    where: { organizationId, id: { in: ids }, ...visibleProjects(caller.role, caller.id) },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

export const listOpenIssues = (
  organizationId: string,
  memberId: string,
  projectId: string,
  take: number,
  db: Db | typeof prisma = prisma,
) =>
  db.issue.findMany({
    where: { ...openAssignedTo(organizationId, memberId), projectId },
    orderBy: [{ number: 'asc' }],
    take,
    select: {
      id: true,
      number: true,
      title: true,
      status: { select: { name: true } },
      project: { select: { key: true } },
      assignee: { select: { id: true, user: { select: { name: true } } } },
    },
  });

/**
 * Issues where the person is the one asked to review and nothing has been decided since: the
 * newest review entry of the issue is a `requested` entry naming them, and the issue is still
 * being reviewed or tested.
 */
export async function pendingReviewIssues(organizationId: string, memberId: string, db: Db | typeof prisma = prisma) {
  const asked = await db.review.findMany({
    where: {
      organizationId,
      reviewerId: memberId,
      decision: 'requested',
      issue: { deletedAt: null, mergedIntoId: null, status: { category: { in: ['in_review', 'testing'] } } },
    },
    select: { issueId: true },
    distinct: ['issueId'],
  });
  if (asked.length === 0) return [];
  const newest = await db.review.findMany({
    where: { organizationId, issueId: { in: asked.map((a) => a.issueId) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    distinct: ['issueId'],
    select: { issueId: true, decision: true, reviewerId: true },
  });
  const ids = newest
    .filter((n) => n.decision === 'requested' && n.reviewerId === memberId)
    .map((n) => n.issueId);
  if (ids.length === 0) return [];
  return db.issue.findMany({
    where: { organizationId, id: { in: ids } },
    orderBy: [{ projectId: 'asc' }, { number: 'asc' }],
    select: {
      id: true,
      number: true,
      title: true,
      projectId: true,
      reviewerId: true,
      project: { select: { key: true } },
    },
  });
}

export const openBlockersRaisedBy = (organizationId: string, memberId: string, db: Db | typeof prisma = prisma) =>
  db.blocker.findMany({
    where: { organizationId, raisedById: memberId, resolvedAt: null, issue: { deletedAt: null } },
    orderBy: [{ raisedAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      issue: { select: { projectId: true, number: true, title: true, project: { select: { key: true } } } },
    },
  });

export const pendingTimeOffOf = (organizationId: string, memberId: string, db: Db | typeof prisma = prisma) =>
  db.timeOffEntry.findMany({
    where: { organizationId, memberId, status: 'pending' },
    select: { id: true, startDate: true, endDate: true },
  });

/** Pending requests of other people that this person would be asked to decide. */
export const countPendingToDecide = (organizationId: string, memberId: string, byMembers: string[] | 'all') =>
  prisma.timeOffEntry.count({
    where: {
      organizationId,
      status: 'pending',
      memberId: byMembers === 'all' ? { not: memberId } : { in: byMembers.filter((m) => m !== memberId) },
    },
  });

/** Projects the person owns or manages that are still live. These block removal. */
export const liveProjectsRunBy = (organizationId: string, memberId: string, db: Db | typeof prisma = prisma) =>
  db.project.findMany({
    where: { organizationId, archivedAt: null, OR: [{ ownerId: memberId }, { managerId: memberId }] },
    orderBy: [{ key: 'asc' }],
    select: projectSelect,
  });

export const teamsOf = (organizationId: string, memberId: string, db: Db | typeof prisma = prisma) =>
  db.teamMember.findMany({
    where: { organizationId, memberId },
    select: { role: true, team: { select: { id: true, name: true } } },
    orderBy: [{ team: { name: 'asc' } }],
  });

export const activeSessionCount = (userId: string) =>
  prisma.session.count({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } });

export const membershipCount = (userId: string, db: Db | typeof prisma = prisma) =>
  db.organizationMember.count({ where: { userId } });
