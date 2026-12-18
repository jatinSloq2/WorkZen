import type { Prisma } from '@prisma/client';
import type { BulkIssuesInput, BulkItemResult, BulkResultDto } from '@work/shared';
import { issueKey, scopeFor } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as notify from '../notifications/notifications.events';
import { leadsATeamWith } from '../teams/teams.repository';
import * as repo from './issues.repository';
import * as issues from './issues.service';
import { moveRow } from './issues.transfer.service';

/**
 * Bulk actions. One request names up to 200 issues and one action. Every issue goes through the
 * same checks as a single change, on its own: its own visibility, its own permission, its own
 * rules. One refusal never blocks the others, and nothing is all-or-nothing. The answer lists
 * what happened to each issue: done, refused (a rule or a permission said no) or failed (an
 * unexpected error; it is logged and the issue is untouched).
 */

/** "Bulk" permission per issue: the scope of `issues.bulk` decides which issues the caller reaches. */
async function mayBulk(ctx: OrgContext, row: repo.IssueRow) {
  const scope = scopeFor(ctx.membership.role, 'issues.bulk');
  const me = ctx.membership.id;
  switch (scope) {
    case 'all':
      return true;
    case 'project':
      return (
        issues.runsProject(ctx, row.project) || (await issues.belongsToProject(ctx, row.project))
      );
    case 'team':
      return (
        row.assignee?.id === me ||
        row.reporter?.id === me ||
        (row.assignee !== null && (await leadsATeamWith(ctx.organization.id, me, row.assignee.id)))
      );
    case 'own':
    case 'self':
      return row.assignee?.id === me || row.reporter?.id === me;
    default:
      return false;
  }
}

/** Records a plain field change the way a single edit does. */
async function updateFields(
  ctx: OrgContext,
  row: repo.IssueRow,
  fields: string[],
  data: Prisma.IssueUncheckedUpdateInput,
  labelIds?: string[],
) {
  await prisma.$transaction(async (tx) => {
    await repo.updateIssue(row.id, data, tx);
    if (labelIds) await repo.replaceLabels(ctx.organization.id, row.id, labelIds, tx);
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'issue.updated',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key: issueKey(row.project.key, row.number),
        title: row.title,
        fields,
        bulk: true,
      },
    });
  });
}

async function applyOne(ctx: OrgContext, row: repo.IssueRow, input: BulkIssuesInput) {
  if (input.action === 'delete') return issues.trashRow(ctx, row);
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
  const mayEdit = issues.accessTo(ctx, row).canEdit;

  switch (input.action) {
    case 'status': {
      if (!mayEdit) throw issues.forbidden();
      await issues.applyTransition(ctx, row, input.statusId, input.reason);
      return;
    }
    case 'assignee': {
      if (input.assigneeId === (row.assignee?.id ?? null)) return;
      const target = await issues.resolveAssignee(
        ctx,
        row.project,
        input.assigneeId,
        row.assignee?.id ?? null,
      );
      const outboxIds: string[] = []; // Phase 8B
      await prisma.$transaction(async (tx) => {
        await repo.updateIssue(row.id, { assigneeId: target?.id ?? null }, tx);
        outboxIds.push(
          ...(await notify.recordAssigned(tx, {
            organizationId: ctx.organization.id,
            issueId: row.id,
            actorId: ctx.membership.id,
            fromId: row.assignee?.id ?? null,
            toId: target?.id ?? null,
          })),
        );
        await audit.record(tx, {
          organizationId: ctx.organization.id,
          actorId: ctx.user.id,
          action: 'issue.assigned',
          resourceType: 'issue',
          resourceId: row.id,
          metadata: {
            key: issueKey(row.project.key, row.number),
            title: row.title,
            from: row.assignee ? { id: row.assignee.id, name: row.assignee.user.name } : null,
            to: target ? { id: target.id, name: target.user.name } : null,
            bulk: true,
          },
        });
      });
      await notify.relayEvents(outboxIds);
      return;
    }
    case 'priority': {
      if (!mayEdit) throw issues.forbidden();
      if (input.priority === row.priority) return;
      await updateFields(ctx, row, ['priority'], { priority: input.priority });
      return;
    }
    case 'labels': {
      if (!mayEdit) throw issues.forbidden();
      const wanted = await issues.resolveLabels(ctx.organization.id, input.labelIds);
      const current = row.labels.map((l) => l.label.id);
      const next =
        input.mode === 'set'
          ? wanted
          : input.mode === 'add'
            ? [...new Set([...current, ...wanted])]
            : current.filter((id) => !wanted.includes(id));
      if ([...next].sort().join() === [...current].sort().join()) return;
      await updateFields(ctx, row, ['labels'], {}, next);
      return;
    }
    case 'due_date': {
      if (!mayEdit) throw issues.forbidden();
      const start = issues.dateOnly(row.startDate);
      if (input.dueDate && start && input.dueDate < start) {
        throw fieldError(
          422,
          'VALIDATION_FAILED',
          'dueDate',
          'The due date is before the start date',
        );
      }
      if (input.dueDate === issues.dateOnly(row.dueDate)) return;
      await updateFields(ctx, row, ['due date'], { dueDate: issues.toDate(input.dueDate) });
      return;
    }
    case 'move':
      await moveRow(ctx, row, input.projectId);
      return;
  }
}

export async function run(ctx: OrgContext, input: BulkIssuesInput): Promise<BulkResultDto> {
  const ids = [...new Set(input.issueIds)];
  const results: BulkItemResult[] = [];
  for (const issueId of ids) {
    let key: string | null = null;
    try {
      // Not found and not visible look the same, and the key stays hidden.
      const row = await issues.loadVisible(ctx, issueId);
      key = issueKey(row.project.key, row.number);
      if (!(await mayBulk(ctx, row))) {
        throw issues.forbidden('You cannot change this issue in bulk');
      }
      await applyOne(ctx, row, input);
      results.push({ issueId, key, outcome: 'done' });
    } catch (err) {
      if (err instanceof AppError) {
        results.push({ issueId, key, outcome: 'refused', code: err.code, message: err.message });
      } else {
        logger.error({ err, issueId, action: input.action }, 'Bulk issue change failed');
        results.push({
          issueId,
          key,
          outcome: 'failed',
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong. Nothing changed for this issue',
        });
      }
    }
  }
  const summary = { done: 0, refused: 0, failed: 0 };
  for (const r of results) summary[r.outcome] += 1;
  return { action: input.action, results, summary };
}
