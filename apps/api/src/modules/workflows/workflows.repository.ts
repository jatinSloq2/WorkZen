import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/**
 * Workflows are data. Until the Phase 19 builder every workspace has one workflow, its default,
 * and every project uses it. Keep every lookup of "the workflow of a project" behind
 * `defaultWorkflowId` so the builder has one place to change.
 */
export const defaultWorkflowId = async (organizationId: string, db: Db = prisma) =>
  (await db.workflow.findFirst({ where: { organizationId, isDefault: true }, select: { id: true } }))
    ?.id ?? null;

export const listStatuses = (organizationId: string, workflowId: string, db: Db = prisma) =>
  db.issueStatus.findMany({
    where: { organizationId, workflowId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, category: true, position: true },
  });

export const listTransitions = (organizationId: string, workflowId: string, db: Db = prisma) =>
  db.workflowTransition.findMany({
    where: { organizationId, workflowId },
    select: { fromStatusId: true, toStatusId: true, requiresReason: true },
  });

export const createTransitions = (
  data: Prisma.WorkflowTransitionUncheckedCreateInput[],
  db: Db = prisma,
) => db.workflowTransition.createMany({ data });

// ---------- Status history ----------

export const insertHistory = (data: Prisma.IssueStatusHistoryUncheckedCreateInput, db: Db) =>
  db.issueStatusHistory.create({ data });

export const listHistory = (organizationId: string, issueId: string) =>
  prisma.issueStatusHistory.findMany({
    where: { organizationId, issueId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: {
      from: { select: { id: true, name: true, category: true } },
      to: { select: { id: true, name: true, category: true } },
      actor: { select: { id: true, name: true } },
    },
  });

/** The last time the issue went (back) to In Progress. An approval older than this is stale. */
export const lastEnteredInProgress = async (organizationId: string, issueId: string, db: Db) =>
  (
    await db.issueStatusHistory.findFirst({
      where: { organizationId, issueId, to: { category: 'in_progress' } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true },
    })
  )?.createdAt ?? null;

/** The newest approval of the issue, or null. Phase 9 writes these rows. */
export const latestApproval = async (organizationId: string, issueId: string, db: Db) =>
  (
    await db.review.findFirst({
      where: { organizationId, issueId, decision: 'approved' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true },
    })
  )?.createdAt ?? null;

// ---------- Outbox ----------

export const createOutboxEvent = (
  data: { organizationId: string; type: string; payload: Prisma.InputJsonValue },
  db: Db,
) => db.outboxEvent.create({ data, select: { id: true } });
