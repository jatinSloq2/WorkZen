import type { Prisma } from '@prisma/client';
import type { CloneIssueInput, MergeIssueInput } from '@work/shared';
import {
  MAX_CLONE_SUBTREE,
  MAX_ISSUE_LINKS,
  MAX_SUBTASKS,
  STARTING_CATEGORIES,
  issueKey,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as attachmentsRepo from '../attachments/attachments.repository';
import * as commentsRepo from '../comments/comments.repository';
import * as customFields from '../custom-fields/custom-fields.service';
import { findMember } from '../members/members.repository';
import * as projectsRepo from '../projects/projects.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import * as repo from './issues.repository';
import * as workflowsRepo from '../workflows/workflows.repository';
import * as issues from './issues.service';

/** Clone, move and merge. Each one checks the same visibility and permission rules as an edit. */

// ---------- Clone ----------

/**
 * A copy in the same project, with a new number. It gets the fields, labels and custom values;
 * it does not get the assignee, the links or the comments, and it starts in Backlog or To Do. With
 * `includeChildren` the issues below it are copied too (at most MAX_CLONE_SUBTREE of them).
 */
export async function clone(ctx: OrgContext, ref: string, input: CloneIssueInput) {
  const { organization, membership, user } = ctx;
  const row = await issues.loadForEdit(ctx, ref);

  if (row.parentId) {
    const parent = await repo.findVisible(
      organization.id,
      { id: row.parentId },
      issues.visibleTo(ctx),
    );
    if (parent && parent._count.subtasks >= MAX_SUBTASKS) {
      throw new AppError(409, 'SUBTASK_LIMIT', `An issue can have up to ${MAX_SUBTASKS} children`);
    }
  }

  // Walk down level by level, so parents are always created before their children.
  const levels: Awaited<ReturnType<typeof repo.childrenForClone>>[] = [];
  if (input.includeChildren) {
    let frontier = [row.id];
    let total = 0;
    while (frontier.length > 0 && levels.length < 3) {
      const kids = await repo.childrenForClone(organization.id, frontier);
      if (kids.length === 0) break;
      total += kids.length;
      if (total > MAX_CLONE_SUBTREE) {
        throw new AppError(
          422,
          'CLONE_TOO_LARGE',
          `This issue has more than ${MAX_CLONE_SUBTREE} issues below it. Clone it without them`,
        );
      }
      levels.push(kids);
      frontier = kids.map((k) => k.id);
    }
  }

  const statuses = await repo.listDefaultStatuses(organization.id);
  const start = statuses.find((s) => STARTING_CATEGORIES.includes(s.category));
  if (!start)
    throw new AppError(500, 'ISSUE_SETUP_MISSING', 'This workspace has no workflow set up');

  const newId = await prisma.$transaction(async (tx) => {
    const make = async (
      src: {
        typeId: string;
        title: string;
        description: string | null;
        priority: Prisma.IssueUncheckedCreateInput['priority'];
        reviewerId: string | null;
        startDate: Date | null;
        dueDate: Date | null;
        estimateHours: Prisma.Decimal | null;
        labels: { labelId: string }[];
        id: string;
      },
      parentId: string | null,
      title: string,
    ) => {
      const number = await repo.nextIssueNumber(row.project.id, tx);
      const copy = await repo.createIssue(
        {
          organizationId: organization.id,
          projectId: row.project.id,
          number,
          typeId: src.typeId,
          statusId: start.id,
          parentId,
          title,
          description: src.description,
          priority: src.priority,
          reviewerId: src.reviewerId,
          reporterId: membership.id,
          startDate: src.startDate,
          dueDate: src.dueDate,
          estimateHours: src.estimateHours,
        },
        tx,
      );
      await repo.replaceLabels(
        organization.id,
        copy.id,
        src.labels.map((l) => l.labelId),
        tx,
      );
      await customFields.copyValues(tx, organization.id, src.id, copy.id);
      await workflowsRepo.insertHistory(
        {
          organizationId: organization.id,
          issueId: copy.id,
          fromStatusId: null,
          toStatusId: start.id,
          actorId: ctx.user.id,
        },
        tx,
      );
      return copy;
    };

    const copy = await make(
      {
        id: row.id,
        typeId: row.type.id,
        title: row.title,
        description: row.description,
        priority: row.priority,
        reviewerId: row.reviewer?.id ?? null,
        startDate: row.startDate,
        dueDate: row.dueDate,
        estimateHours: row.estimateHours,
        labels: row.labels.map((l) => ({ labelId: l.label.id })),
      },
      row.parentId,
      input.title ?? row.title,
    );

    const idMap = new Map<string, string>([[row.id, copy.id]]);
    let created = 0;
    for (const level of levels) {
      for (const kid of level) {
        const made = await make(kid, idMap.get(kid.parentId!)!, kid.title);
        idMap.set(kid.id, made.id);
        created += 1;
      }
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.cloned',
      resourceType: 'issue',
      resourceId: copy.id,
      metadata: {
        key: issueKey(row.project.key, copy.number),
        title: copy.title,
        from: issueKey(row.project.key, row.number),
        children: created,
      },
    });
    return copy.id;
  });
  return issues.get(ctx, newId);
}

// ---------- Move ----------

/**
 * Moves an issue, with everything below it, to another project. Each moved issue gets a new
 * number in the target and keeps its history (it is the same row). Its old key stays in
 * `issue_key_aliases`, so links and bookmarks to the old key still find it.
 *
 * Only a top-level issue moves: moving a child alone would split it from its parent, and a
 * parent must share its children's project. The caller loads the issue and checks bulk scope.
 */
export async function moveRow(ctx: OrgContext, row: repo.IssueRow, targetProjectId: string) {
  const { organization, user } = ctx;
  if (row.mergedIntoId) throw issues.mergedError();
  if (row.project.archivedAt) throw issues.archivedError();
  if (!issues.accessTo(ctx, row).canDelete) throw issues.forbidden();
  if (row.parentId) {
    throw fieldError(
      422,
      'MOVE_CHILD',
      'projectId',
      'Only a top-level issue can move. Take it out of its parent first',
    );
  }
  if (targetProjectId === row.project.id) {
    throw fieldError(422, 'SAME_PROJECT', 'projectId', 'The issue is already in that project');
  }
  const target = await projectsRepo.findVisible(
    organization.id,
    targetProjectId,
    visibleProjectsTo(ctx),
  );
  if (!target) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  if (target.archivedAt) throw issues.archivedError();

  const ids = await repo.subtreeIds(organization.id, row.id, prisma);
  const members = await repo.subtreeMembers(organization.id, ids);

  // Someone who cannot see a private project cannot work in it, so they cannot stay on its issues.
  if (target.visibility === 'private') {
    const people = new Set(members.flatMap((m) => [m.assigneeId, m.reviewerId]));
    for (const id of people) {
      if (!id) continue;
      const member = await findMember(organization.id, id);
      if (member && !(await issues.seesProject(organization.id, target.id, member))) {
        throw fieldError(
          422,
          'MOVE_PEOPLE_CANNOT_SEE_TARGET',
          'projectId',
          `${member.user.name} cannot see the private project ${target.key}. Add them first, or unassign them`,
        );
      }
    }
  }

  const from = issueKey(row.project.key, row.number);
  const newKeys = await prisma.$transaction(async (tx) => {
    let rootNumber = 0;
    for (const m of members) {
      const number = await repo.nextIssueNumber(target.id, tx);
      await repo.createAlias(
        {
          organizationId: organization.id,
          issueId: m.id,
          projectKey: row.project.key,
          number: m.number,
        },
        tx,
      );
      await tx.issue.update({ where: { id: m.id }, data: { projectId: target.id, number } });
      if (m.id === row.id) rootNumber = number;
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.moved',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key: issueKey(target.key, rootNumber),
        title: row.title,
        from,
        project: target.name,
        issues: members.length,
      },
    });
    return rootNumber;
  });
  return newKeys;
}

export async function move(ctx: OrgContext, ref: string, projectId: string) {
  const row = await issues.loadVisible(ctx, ref);
  if (!issues.accessTo(ctx, row).canDelete) throw issues.forbidden();
  await moveRow(ctx, row, projectId);
  return issues.get(ctx, row.id);
}

// ---------- Merge ----------

/**
 * Merges `ref` (the source) into another issue of the same project (the target survives). The
 * links of the source that the caller can see are copied onto the target, and so are its live
 * comments and attachments (Phase 8A). The source becomes read-only and points at
 * the target. A source with children is refused: merge or move them first.
 */
export async function merge(ctx: OrgContext, ref: string, input: MergeIssueInput) {
  const { organization, user } = ctx;
  const source = await issues.loadForEdit(ctx, ref);
  if (!issues.accessTo(ctx, source).canMerge) throw issues.forbidden();

  const filter = issues.refFilter(input.into);
  const target = filter
    ? await repo.findVisible(organization.id, filter, issues.visibleTo(ctx))
    : null;
  if (!target) {
    throw fieldError(422, 'ISSUE_NOT_FOUND', 'into', 'No issue in this workspace has that key');
  }
  if (target.id === source.id) {
    throw fieldError(422, 'MERGE_INTO_SELF', 'into', 'An issue cannot be merged into itself');
  }
  if (target.mergedIntoId) throw issues.mergedError();
  if (target.project.archivedAt) throw issues.archivedError();
  if (target.project.id !== source.project.id) {
    throw fieldError(
      422,
      'MERGE_OTHER_PROJECT',
      'into',
      'Issues merge within one project. Move the issue first',
    );
  }
  if (!issues.accessTo(ctx, target).canEdit) throw issues.forbidden();
  if (source._count.subtasks > 0) {
    throw new AppError(
      409,
      'MERGE_HAS_CHILDREN',
      `${issueKey(source.project.key, source.number)} has child issues. Move or merge them first`,
    );
  }

  const visible = issues.visibleTo(ctx);
  const links = await repo.listLinks(organization.id, source.id, visible);
  let copied = 0;
  await prisma.$transaction(async (tx) => {
    let have = await repo.countLinks(organization.id, target.id, tx);
    for (const l of links) {
      const otherId = l.sourceId === source.id ? l.targetId : l.sourceId;
      if (otherId === target.id || have >= MAX_ISSUE_LINKS) continue;
      let sourceId: string = otherId;
      let targetId: string = target.id;
      if (l.type === 'blocks') {
        // Whatever the source blocked, the target now blocks; whatever blocked the source blocks the target.
        if (l.sourceId === source.id) [sourceId, targetId] = [target.id, otherId];
      } else if (target.id < otherId) {
        [sourceId, targetId] = [target.id, otherId];
      }
      const exists =
        (await repo.findExistingLink(organization.id, sourceId, targetId, l.type, tx)) !== null ||
        (l.type === 'blocks' &&
          (await repo.findExistingLink(organization.id, targetId, sourceId, 'blocks', tx)) !==
            null);
      if (exists) continue;
      if (
        l.type === 'blocks' &&
        (await issues.blocksChainReaches(organization.id, targetId, sourceId))
      ) {
        continue;
      }
      await repo.createLink(
        { organizationId: organization.id, sourceId, targetId, type: l.type },
        tx,
      );
      copied += 1;
      have += 1;
    }
    // Comments move over with the merge (v2: "comments, links and attachments are copied over").
    const attachmentIds = await attachmentsRepo.copyToIssue(organization.id, source.id, target.id, tx);
    const comments = await commentsRepo.copyToIssue(
      organization.id,
      source.id,
      target.id,
      issueKey(source.project.key, source.number),
      attachmentIds,
      tx,
    );
    await repo.updateIssue(source.id, { mergedIntoId: target.id, mergedAt: new Date() }, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.merged',
      resourceType: 'issue',
      resourceId: source.id,
      metadata: {
        key: issueKey(source.project.key, source.number),
        title: source.title,
        into: { key: issueKey(target.project.key, target.number), title: target.title },
        links: copied,
        comments,
        attachments: attachmentIds.size,
      },
    });
  });
  return issues.get(ctx, target.id);
}
