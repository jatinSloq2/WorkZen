import type { Prisma } from '@prisma/client';
import type { TrashedIssueDto, TrashListQuery } from '@work/shared';
import { TRASH_RETENTION_DAYS, issueKey, scopeFor } from '@work/shared';
import { AppError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { belongsTo } from '../projects/projects.repository';
import * as repo from './issues.repository';
import * as issues from './issues.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const trashNotFound = () => new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found in the trash');

/**
 * What the `issues.restore` scope lets the caller see in the trash and bring back: owners and
 * admins everything; managers the issues of projects they belong to; employees their own (the
 * ones they reported or deleted). Private projects stay hidden through `visibleTrashed`.
 */
function scopeWhere(ctx: OrgContext): Prisma.IssueWhereInput {
  const scope = scopeFor(ctx.membership.role, 'issues.restore');
  const me = ctx.membership.id;
  if (scope === 'all') return {};
  if (scope === 'project') return { project: belongsTo(me) };
  if (scope === 'own') return { OR: [{ reporterId: me }, { deletedById: me }] };
  return { id: { in: [] } };
}

const visible = (ctx: OrgContext): Prisma.IssueWhereInput => ({
  AND: [repo.visibleTrashed(ctx.membership.role, ctx.membership.id), scopeWhere(ctx)],
});

function toDto(row: repo.TrashRow, children: number, now: Date): TrashedIssueDto {
  const deletedAt = row.deletedAt!;
  const purgesAt = new Date(deletedAt.getTime() + TRASH_RETENTION_DAYS * DAY_MS);
  return {
    id: row.id,
    key: issueKey(row.project.key, row.number),
    title: row.title,
    project: { id: row.project.id, key: row.project.key, name: row.project.name },
    type: row.type,
    deletedAt: deletedAt.toISOString(),
    deletedBy: row.deletedBy ? { id: row.deletedBy.id, name: row.deletedBy.user.name } : null,
    childCount: children,
    purgesAt: purgesAt.toISOString(),
    daysLeft: Math.max(0, Math.ceil((purgesAt.getTime() - now.getTime()) / DAY_MS)),
    canRestore: !row.project.archivedAt,
    parent: row.parent
      ? {
          id: row.parent.id,
          key: issueKey(row.parent.project.key, row.parent.number),
          title: row.parent.title,
          status: row.parent.status,
        }
      : null,
  };
}

export async function list(ctx: OrgContext, query: TrashListQuery) {
  const where: Prisma.IssueWhereInput = {
    AND: [
      { organizationId: ctx.organization.id },
      visible(ctx),
      repo.trashRootsOnly,
      ...(query.projectId ? [{ projectId: query.projectId }] : []),
    ],
  };
  const { rows, total } = await repo.listTrash(where, skipTake(query.page, query.pageSize));
  const below = await repo.countTrashedBelow(
    ctx.organization.id,
    rows.map((r) => r.id),
  );
  const now = new Date();
  return pageOf(
    rows.map((r) => toDto(r, below.get(r.id) ?? 0, now)),
    total,
    query.page,
    query.pageSize,
  );
}

/**
 * Brings an issue back from the trash with the children that were deleted together with it. The
 * rows are only unmarked, so the number, comments, links and history are exactly as they were.
 */
export async function restore(ctx: OrgContext, id: string) {
  const { organization, user } = ctx;
  const row = await repo.findTrashed(organization.id, id, visible(ctx));
  if (!row || !row.deletedAt) throw trashNotFound();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.parent && row.parent.deletedAt) {
    throw new AppError(
      409,
      'PARENT_IN_TRASH',
      `${issueKey(row.parent.project.key, row.parent.number)} is in the trash too. Restore it first`,
    );
  }
  const deletedAt = row.deletedAt;
  await prisma.$transaction(async (tx) => {
    const count = await repo.restoreSubtree(organization.id, row.id, deletedAt, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.restored',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key: issueKey(row.project.key, row.number),
        title: row.title,
        project: row.project.name,
        issues: count,
      },
    });
  });
  return issues.get(ctx, row.id);
}
