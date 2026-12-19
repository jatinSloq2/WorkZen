import type { Prisma } from '@prisma/client';
import { issueKey } from '@work/shared';
import * as audit from '../audit/audit.service';
import * as customFields from '../custom-fields/custom-fields.service';
import * as notify from '../notifications/notifications.events';
import * as workflowsRepo from '../workflows/workflows.repository';
import * as repo from './issues.repository';

type Db = Prisma.TransactionClient;

/**
 * Everything createIssueWithin needs, already checked. The caller has resolved and validated the
 * type, project, status, assignee, reviewer, labels, custom values and parent; this file only
 * writes (see docs/decisions.md, "Create-issue refactor").
 */
export type CreateIssueWithinParams = {
  organizationId: string;
  /** Who is creating: the user (history and audit) and the member (reporter and events). */
  actor: { userId: string; memberId: string };
  /** The project the issue goes into. Its counter is locked and advanced for the number. */
  project: { id: string; key: string; name: string };
  typeId: string;
  /** A starting status (Backlog or To Do category). The caller has checked that. */
  statusId: string;
  /** The parent's id. It may be a row created earlier in the same transaction. */
  parentId: string | null;
  title: string;
  description: string | null;
  priority: Prisma.IssueUncheckedCreateInput['priority'];
  startDate: Date | null;
  dueDate: Date | null;
  estimateHours: number | null;
  /** The resolved assignee, or null. Adds the `issue.assigned` entry and the assignment event. */
  assignee: { id: string; user: { name: string } } | null;
  reviewerId: string | null;
  labelIds: string[];
  /** Checked custom field values (customFields.prepare). */
  customValues: customFields.PreparedValues;
  /** Extra facts for the `issue.created` entry (for example `{ template: '<id>' }`). */
  source?: Record<string, string | number | boolean | null>;
};

export type CreatedIssue = {
  id: string;
  key: string;
  number: number;
  title: string;
  /**
   * Outbox rows written for this issue. The caller must pass them to `relayEvents`
   * (notifications.events) AFTER its transaction commits, never before.
   */
  outboxIds: string[];
};

/**
 * THE one place that writes a new issue. It runs inside the caller's transaction `tx` and never
 * opens one, so a caller can create a parent and its children atomically: a child sees its
 * uncommitted parent because every statement uses `tx`.
 *
 * Steps, in this order: next number from the locked project counter, the issue row, label links,
 * custom values, the status history starting point, the `issue.created` audit entry, and, with an
 * assignee, the `issue.assigned` entry and the assignment outbox event.
 *
 * It does no permission or visibility check. Any feature that creates issues in bulk or on a
 * schedule calls this function; nobody repeats its steps.
 */
export async function createIssueWithin(
  tx: Db,
  params: CreateIssueWithinParams,
): Promise<CreatedIssue> {
  const { organizationId, actor, project, assignee } = params;
  const outboxIds: string[] = [];

  const number = await repo.nextIssueNumber(project.id, tx);
  const row = await repo.createIssue(
    {
      organizationId,
      projectId: project.id,
      number,
      typeId: params.typeId,
      statusId: params.statusId,
      parentId: params.parentId,
      title: params.title,
      description: params.description,
      priority: params.priority,
      assigneeId: assignee?.id ?? null,
      reviewerId: params.reviewerId,
      reporterId: actor.memberId,
      startDate: params.startDate,
      dueDate: params.dueDate,
      estimateHours: params.estimateHours,
    },
    tx,
  );
  await repo.replaceLabels(organizationId, row.id, params.labelIds, tx);
  await customFields.save(tx, organizationId, row.id, params.customValues);
  // The starting point of the status history: no "from", just where the issue began.
  await workflowsRepo.insertHistory(
    {
      organizationId,
      issueId: row.id,
      fromStatusId: null,
      toStatusId: params.statusId,
      actorId: actor.userId,
    },
    tx,
  );
  const key = issueKey(project.key, number);
  await audit.record(tx, {
    organizationId,
    actorId: actor.userId,
    action: 'issue.created',
    resourceType: 'issue',
    resourceId: row.id,
    metadata: {
      key,
      title: row.title,
      project: project.name,
      parent: params.parentId,
      ...params.source,
    },
  });
  if (assignee) {
    await audit.record(tx, {
      organizationId,
      actorId: actor.userId,
      action: 'issue.assigned',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key,
        title: row.title,
        from: null,
        to: { id: assignee.id, name: assignee.user.name },
      },
    });
    outboxIds.push(
      ...(await notify.recordAssigned(tx, {
        organizationId,
        issueId: row.id,
        actorId: actor.memberId,
        fromId: null,
        toId: assignee.id,
      })),
    );
  }
  return { id: row.id, key, number, title: row.title, outboxIds };
}
