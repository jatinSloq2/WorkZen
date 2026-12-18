import type { Prisma } from '@prisma/client';
import { MAX_BLOCKER_ROWS } from '@work/shared';
import { prisma } from '../../lib/prisma';
import { visibleIssues } from '../issues/issues.repository';

type Db = Prisma.TransactionClient;

const person = { select: { id: true, user: { select: { name: true } } } } as const;
const status = { select: { id: true, name: true, category: true } } as const;

const include = {
  issue: {
    select: {
      id: true,
      number: true,
      title: true,
      mergedIntoId: true,
      project: {
        select: { id: true, key: true, name: true, archivedAt: true, ownerId: true, managerId: true },
      },
      status,
      assignee: person,
    },
  },
  raisedBy: person,
  resolvedBy: person,
  blockingIssue: {
    select: { id: true, number: true, title: true, project: { select: { key: true } }, status },
  },
} satisfies Prisma.BlockerInclude;

export type BlockerRow = Prisma.BlockerGetPayload<{ include: typeof include }>;

const newestFirst = [{ raisedAt: 'desc' }, { id: 'desc' }] satisfies Prisma.BlockerOrderByWithRelationInput[];

export const listForIssue = (organizationId: string, issueId: string) =>
  prisma.blocker.findMany({ where: { organizationId, issueId }, include, orderBy: newestFirst, take: 200 });

export const findOne = (organizationId: string, issueId: string, id: string, db: Db = prisma) =>
  db.blocker.findFirst({ where: { id, organizationId, issueId }, include });

export const findById = (organizationId: string, id: string, db: Db = prisma) =>
  db.blocker.findFirst({ where: { id, organizationId }, include });

export const countOpen = (organizationId: string, issueId: string, db: Db = prisma) =>
  db.blocker.count({ where: { organizationId, issueId, resolvedAt: null } });

export const create = (data: Prisma.BlockerUncheckedCreateInput, db: Db) =>
  db.blocker.create({ data, select: { id: true } });

/** Resolves only a blocker that is still open. 0 means somebody else got there first. */
export const resolveIfOpen = async (
  organizationId: string,
  id: string,
  data: { resolvedById: string; resolvedAt: Date; resolutionNote: string },
  db: Db,
) =>
  (await db.blocker.updateMany({ where: { id, organizationId, resolvedAt: null }, data })).count;

/** Which of these issues the viewer may open. Used to hide the link to a private blocking issue. */
export { visibleIssueIds } from '../accountability/accountability.access';

export type DashboardFilter = {
  state: 'open' | 'resolved' | 'all';
  projectId?: string | undefined;
  assigneeId?: string | undefined;
  raisedById?: string | undefined;
  minAgeDays?: number | undefined;
};

/**
 * The dashboard's where clause. Blockers of issues the viewer cannot open are never selected
 * (the same `visibleIssues` filter as every issue read), merged and deleted issues are left out,
 * and archived projects only show up when asked for by id.
 */
export function dashboardWhere(
  organizationId: string,
  role: string,
  memberId: string,
  f: DashboardFilter,
  now: Date,
): Prisma.BlockerWhereInput {
  const issueParts: Prisma.IssueWhereInput[] = [
    visibleIssues(role, memberId),
    { mergedIntoId: null },
    f.projectId ? { projectId: f.projectId } : { project: { archivedAt: null } },
  ];
  if (f.assigneeId === 'none') issueParts.push({ assigneeId: null });
  else if (f.assigneeId) issueParts.push({ assigneeId: f.assigneeId });
  const where: Prisma.BlockerWhereInput = { organizationId, issue: { AND: issueParts } };
  if (f.state === 'open') where.resolvedAt = null;
  if (f.state === 'resolved') where.resolvedAt = { not: null };
  if (f.raisedById) where.raisedById = f.raisedById;
  if (f.minAgeDays !== undefined) {
    where.raisedAt = { lte: new Date(now.getTime() - f.minAgeDays * 86_400_000) };
  }
  return where;
}

export async function listDashboard(where: Prisma.BlockerWhereInput, skip: number, take: number) {
  const [rows, total] = await Promise.all([
    prisma.blocker.findMany({
      where,
      include,
      // Oldest open work first. Never ordered by who has the most.
      orderBy: [{ raisedAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    }),
    prisma.blocker.count({ where }),
  ]);
  return { rows, total };
}

/** Light rows for the per-project and per-person summary. */
export const summaryRows = (where: Prisma.BlockerWhereInput) =>
  prisma.blocker.findMany({
    where,
    select: {
      raisedAt: true,
      resolvedAt: true,
      issue: {
        select: {
          project: { select: { id: true, key: true, name: true } },
          assignee: person,
        },
      },
    },
    orderBy: [{ raisedAt: 'asc' }, { id: 'asc' }],
    take: MAX_BLOCKER_ROWS,
  });
