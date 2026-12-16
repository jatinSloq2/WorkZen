import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { visibleProjects } from '../projects/projects.repository';

type Db = Prisma.TransactionClient;

/**
 * Who may see an issue: the issue is not deleted and its project is visible to the viewer.
 * Issues take their visibility from `visibleProjects`, so a private project's issues cannot
 * leak through a list, a link, a search or a report that forgot to check. Every query that
 * reads issues, now or later, puts this in its `where`.
 */
export function visibleIssues(role: string, membershipId: string): Prisma.IssueWhereInput {
  return { deletedAt: null, project: visibleProjects(role, membershipId) };
}

const person = { select: { id: true, user: { select: { name: true } } } } as const;

const summaryInclude = {
  project: {
    select: {
      id: true,
      key: true,
      name: true,
      archivedAt: true,
      ownerId: true,
      managerId: true,
      allowDoneWithOpenChildren: true,
    },
  },
  type: { select: { id: true, name: true, icon: true } },
  status: { select: { id: true, name: true, category: true } },
  assignee: person,
  reviewer: person,
  reporter: person,
  labels: { select: { label: { select: { id: true, name: true, color: true } } } },
  _count: { select: { subtasks: { where: { deletedAt: null } } } },
} satisfies Prisma.IssueInclude;

export type IssueRow = Prisma.IssueGetPayload<{ include: typeof summaryInclude }>;

// ---------- Setup: types, statuses, labels ----------

export const listIssueTypes = (organizationId: string) =>
  prisma.issueType.findMany({
    where: { organizationId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });

export const findIssueType = (organizationId: string, id: string, db: Db = prisma) =>
  db.issueType.findFirst({ where: { id, organizationId } });

/** The statuses of the workspace's default workflow, in order. */
export const listDefaultStatuses = (organizationId: string, db: Db = prisma) =>
  db.issueStatus.findMany({
    where: { organizationId, workflow: { isDefault: true } },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });

export const listLabels = (organizationId: string) =>
  prisma.label.findMany({ where: { organizationId }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });

/** The ids that really are labels of this workspace, so a foreign or made-up id is caught. */
export const findLabelIds = async (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? []
    : (
        await db.label.findMany({
          where: { organizationId, id: { in: ids } },
          select: { id: true },
        })
      ).map((l) => l.id);

// ---------- Reads ----------

export const findVisible = (
  organizationId: string,
  where: Prisma.IssueWhereInput,
  visible: Prisma.IssueWhereInput,
  db: Db = prisma,
) =>
  db.issue.findFirst({
    where: { AND: [{ organizationId }, where, visible] },
    include: summaryInclude,
  });

export async function listIssues(
  where: Prisma.IssueWhereInput,
  orderBy: Prisma.IssueOrderByWithRelationInput[],
  paging: { skip: number; take: number },
) {
  const [rows, total] = await Promise.all([
    prisma.issue.findMany({ where, orderBy, include: summaryInclude, ...paging }),
    prisma.issue.count({ where }),
  ]);
  return { rows, total };
}

/** The visible subtasks of an issue, oldest first. */
export const listSubtasks = (
  organizationId: string,
  parentId: string,
  visible: Prisma.IssueWhereInput,
) =>
  prisma.issue.findMany({
    where: { AND: [{ organizationId, parentId }, visible] },
    orderBy: [{ number: 'asc' }],
    include: summaryInclude,
  });

/** How many subtasks of each parent are in a done status, in one query. */
export async function doneSubtasks(parentIds: string[]) {
  if (parentIds.length === 0) return new Map<string, number>();
  const rows = await prisma.issue.groupBy({
    by: ['parentId'],
    where: {
      parentId: { in: parentIds },
      deletedAt: null,
      status: { category: 'done' },
    },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.parentId!, r._count._all]));
}

// ---------- Hierarchy ----------

type ChainLink = { id: string; parentId: string | null };

/**
 * The issue and its ancestors, the issue first, root last. Deleted rows count: a trashed parent
 * still holds its place, so restoring never breaks the depth rule. `limit` stops a corrupt loop.
 */
export async function chainUp(organizationId: string, id: string, db: Db = prisma, limit = 6) {
  const chain: ChainLink[] = [];
  let next: string | null = id;
  while (next !== null && chain.length < limit) {
    const row: ChainLink | null = await db.issue.findFirst({
      where: { id: next, organizationId },
      select: { id: true, parentId: true },
    });
    if (!row) break;
    chain.push(row);
    next = row.parentId;
  }
  return chain;
}

/** How many levels of descendants sit below the issue: 0 for a leaf, 1 when it has only children. */
export async function subtreeHeight(
  organizationId: string,
  id: string,
  db: Db = prisma,
  limit = 4,
) {
  let frontier = [id];
  let height = 0;
  while (height < limit) {
    const kids = await db.issue.findMany({
      where: { organizationId, parentId: { in: frontier } },
      select: { id: true },
    });
    if (kids.length === 0) break;
    height += 1;
    frontier = kids.map((k) => k.id);
  }
  return height;
}

/** Direct children that are not deleted and not in a done status. */
export const countOpenChildren = (organizationId: string, id: string, db: Db = prisma) =>
  db.issue.count({
    where: {
      organizationId,
      parentId: id,
      deletedAt: null,
      status: { category: { not: 'done' } },
    },
  });

/** Issue and done-issue counts per project, for the project cards and overview. */
export async function issueTotals(projectIds: string[]) {
  const totals = new Map<string, { total: number; done: number }>();
  if (projectIds.length === 0) return totals;
  const [all, done] = await Promise.all([
    prisma.issue.groupBy({
      by: ['projectId'],
      where: { projectId: { in: projectIds }, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.issue.groupBy({
      by: ['projectId'],
      where: { projectId: { in: projectIds }, deletedAt: null, status: { category: 'done' } },
      _count: { _all: true },
    }),
  ]);
  for (const r of all) totals.set(r.projectId, { total: r._count._all, done: 0 });
  for (const r of done) totals.get(r.projectId)!.done = r._count._all;
  return totals;
}

export const countOpenAssignedTo = (
  organizationId: string,
  membershipId: string,
  visible: Prisma.IssueWhereInput,
) =>
  prisma.issue.count({
    where: {
      AND: [
        { organizationId, assigneeId: membershipId, status: { category: { not: 'done' } } },
        { project: { archivedAt: null } },
        visible,
      ],
    },
  });

// ---------- Writes ----------

/**
 * Hands out the next number in a project. The UPDATE takes the project row's lock and keeps it
 * until the surrounding transaction ends, so two issues created at the same moment queue up
 * and get different numbers. Call it only inside the transaction that inserts the issue.
 */
export async function nextIssueNumber(projectId: string, db: Db) {
  const row = await db.project.update({
    where: { id: projectId },
    data: { issueCounter: { increment: 1 } },
    select: { issueCounter: true },
  });
  return row.issueCounter;
}

export const createIssue = (data: Prisma.IssueUncheckedCreateInput, db: Db = prisma) =>
  db.issue.create({ data, include: summaryInclude });

export const updateIssue = (id: string, data: Prisma.IssueUncheckedUpdateInput, db: Db = prisma) =>
  db.issue.update({ where: { id }, data, include: summaryInclude });

export const replaceLabels = async (
  organizationId: string,
  issueId: string,
  labelIds: string[],
  db: Db,
) => {
  await db.issueLabel.deleteMany({ where: { issueId } });
  if (labelIds.length > 0) {
    await db.issueLabel.createMany({
      data: labelIds.map((labelId) => ({ organizationId, issueId, labelId })),
    });
  }
};

/** Marks an issue and its subtasks deleted. Nothing is removed from the database. */
export const softDelete = (organizationId: string, id: string, now: Date, db: Db) =>
  db.issue.updateMany({
    where: { organizationId, deletedAt: null, OR: [{ id }, { parentId: id }] },
    data: { deletedAt: now },
  });

// ---------- Links ----------

const linkedIssue = {
  select: {
    id: true,
    number: true,
    title: true,
    project: { select: { key: true } },
    status: { select: { id: true, name: true, category: true } },
  },
} as const;

/** The links of an issue, hiding any whose other end the viewer may not see. */
export const listLinks = (
  organizationId: string,
  issueId: string,
  visible: Prisma.IssueWhereInput,
) =>
  prisma.issueRelationship.findMany({
    where: {
      organizationId,
      OR: [
        { sourceId: issueId, target: visible },
        { targetId: issueId, source: visible },
      ],
    },
    include: { source: linkedIssue, target: linkedIssue },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

export const countLinks = (organizationId: string, issueId: string, db: Db = prisma) =>
  db.issueRelationship.count({
    where: { organizationId, OR: [{ sourceId: issueId }, { targetId: issueId }] },
  });

export const findLink = (organizationId: string, id: string, db: Db = prisma) =>
  db.issueRelationship.findFirst({ where: { id, organizationId } });

export const findExistingLink = (
  organizationId: string,
  sourceId: string,
  targetId: string,
  type: 'blocks' | 'relates',
  db: Db = prisma,
) => db.issueRelationship.findFirst({ where: { organizationId, sourceId, targetId, type } });

export const createLink = (
  data: { organizationId: string; sourceId: string; targetId: string; type: 'blocks' | 'relates' },
  db: Db = prisma,
) => db.issueRelationship.create({ data });

export const deleteLink = (id: string, db: Db = prisma) =>
  db.issueRelationship.delete({ where: { id } });

/** The issues that `ids` block directly. Used to walk a chain of blockers. */
export const blockedBy = async (organizationId: string, ids: string[], db: Db = prisma) =>
  (
    await db.issueRelationship.findMany({
      where: { organizationId, type: 'blocks', sourceId: { in: ids } },
      select: { targetId: true },
    })
  ).map((r) => r.targetId);

/** Just enough of an issue to name it in the activity log. */
export const briefOf = (organizationId: string, id: string, db: Db = prisma) =>
  db.issue.findFirst({
    where: { id, organizationId },
    select: { id: true, number: true, title: true, project: { select: { key: true } } },
  });
