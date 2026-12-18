import type { Prisma } from '@prisma/client';
import {
  OUTBOX_COMMENT_CREATED,
  OUTBOX_ISSUE_ASSIGNED,
  OUTBOX_MENTION_CREATED,
  OUTBOX_TIME_OFF_DECIDED,
  OUTBOX_TIME_OFF_REQUESTED,
} from '@work/shared';
import { relayOutboxEvent } from '../../jobs/outbox';
import { prisma } from '../../lib/prisma';
import { createOutboxEvent } from '../workflows/workflows.repository';

/**
 * What the writing side calls. Other modules add one line inside their own transaction to record
 * an event, and one line after the commit to hand the event ids to the queue (`relayEvents`).
 * Nothing here notifies anyone: that is `notifications.handlers`, in the worker.
 */

type Tx = Prisma.TransactionClient;

const record = async (tx: Tx, organizationId: string, type: string, payload: object) =>
  (
    await createOutboxEvent(
      { organizationId, type, payload: { organizationId, ...payload } as Prisma.InputJsonValue },
      tx,
    )
  ).id;

/** After the commit. Never throws; the outbox sweep covers a missed hand-off. */
export async function relayEvents(ids: string[]) {
  for (const id of ids) await relayOutboxEvent(id);
}

type IssueEvent = { organizationId: string; issueId: string; actorId: string };

/** A new comment: `comment.created`, and `mention.created` when it names anyone. */
export async function recordCommentEvents(
  tx: Tx,
  p: IssueEvent & { commentId: string; mentionedIds: string[] },
): Promise<string[]> {
  const { organizationId, ...rest } = p;
  const ids = [await record(tx, organizationId, OUTBOX_COMMENT_CREATED, rest)];
  if (p.mentionedIds.length > 0) {
    ids.push(await record(tx, organizationId, OUTBOX_MENTION_CREATED, rest));
  }
  return ids;
}

/** Who a comment already named, read before an edit replaces its mentions. */
export async function mentionedBefore(tx: Tx, organizationId: string, commentId: string) {
  const rows = await tx.mention.findMany({
    where: { organizationId, commentId },
    select: { mentionedMemberId: true },
  });
  return new Set(rows.map((r) => r.mentionedMemberId));
}

/** An edit: only people the comment did not name before are mentioned now. */
export async function recordNewMentions(
  tx: Tx,
  p: IssueEvent & { commentId: string; mentionedIds: string[]; before: Set<string> },
): Promise<string[]> {
  const fresh = p.mentionedIds.filter((id) => id !== p.actorId && !p.before.has(id));
  if (fresh.length === 0) return [];
  const { organizationId, before: _before, ...rest } = p;
  return [await record(tx, organizationId, OUTBOX_MENTION_CREATED, { ...rest, mentionedIds: fresh })];
}

/** An issue got a new assignee (not an unassign). */
export async function recordAssigned(
  tx: Tx,
  p: IssueEvent & { fromId: string | null; toId: string | null },
): Promise<string[]> {
  if (!p.toId) return [];
  const { organizationId, ...rest } = p;
  return [await record(tx, organizationId, OUTBOX_ISSUE_ASSIGNED, rest)];
}

type TimeOffEvent = {
  organizationId: string;
  actorId: string;
  entryId: string;
  memberId: string;
  startDate: string;
  endDate: string;
};

export async function recordTimeOffRequested(
  tx: Tx,
  p: TimeOffEvent & { approverIds: string[] },
): Promise<string[]> {
  if (p.approverIds.length === 0) return [];
  const { organizationId, ...rest } = p;
  return [await record(tx, organizationId, OUTBOX_TIME_OFF_REQUESTED, rest)];
}

export async function recordTimeOffDecided(
  tx: Tx,
  p: TimeOffEvent & { decision: 'approved' | 'rejected' },
): Promise<string[]> {
  const { organizationId, ...rest } = p;
  return [await record(tx, organizationId, OUTBOX_TIME_OFF_DECIDED, rest)];
}

/**
 * Who decides this person's time off: owners and admins, their reporting manager, and the lead
 * of any team they are in. The same rule as `approvalScope` in the time off service, from the
 * other side. Never the person themselves, and never a viewer.
 */
export async function approverIdsFor(organizationId: string, memberId: string): Promise<string[]> {
  const [admins, profile, leads] = await Promise.all([
    prisma.organizationMember.findMany({
      where: { organizationId, role: { in: ['owner', 'admin'] } },
      select: { id: true },
    }),
    prisma.employeeProfile.findFirst({
      where: { organizationId, memberId },
      select: { reportingManager: { select: { id: true, role: true } } },
    }),
    prisma.teamMember.findMany({
      where: {
        organizationId,
        role: 'lead',
        member: { role: 'team_lead' },
        team: { members: { some: { memberId } } },
      },
      select: { memberId: true },
    }),
  ]);
  const manager = profile?.reportingManager;
  const ids = new Set([
    ...admins.map((a) => a.id),
    ...(manager && manager.role !== 'viewer' ? [manager.id] : []),
    ...leads.map((l) => l.memberId),
  ]);
  ids.delete(memberId);
  return [...ids];
}
