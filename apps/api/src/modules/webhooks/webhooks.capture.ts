import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { issueKey } from '@work/shared';
import { visibleProjects } from '../projects/projects.repository';
import type { WebhookEvent } from './webhooks.schemas';

/**
 * Called by `audit.record`, so every way of changing an issue (web, API, bulk, import, recurring,
 * offboarding) is covered by one hook, inside the change's own transaction. Only ids, keys, titles,
 * names of changed fields and status names go out: never descriptions, comments or reasons.
 */
const EVENTS: Record<string, WebhookEvent> = {
  'issue.created': 'issue.created',
  'issue.updated': 'issue.updated',
  'issue.transitioned': 'issue.status_changed',
  'issue.assigned': 'issue.assigned',
  'comment.created': 'comment.added',
  'blocker.raised': 'blocker.raised',
  'blocker.resolved': 'blocker.resolved',
  'review.requested': 'review.requested',
  'review.approved': 'review.decided',
  'review.changes_requested': 'review.decided',
};

type Entry = {
  organizationId: string;
  actorId: string | null;
  action: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
};

export const readEvents = (value: unknown): string[] =>
  (typeof value === 'string' ? JSON.parse(value) : value) as string[];

function dataOf(action: string, m: Record<string, unknown>) {
  switch (action) {
    case 'issue.updated': return { fields: m.fields };
    case 'issue.transitioned': return { from: m.from, to: m.to };
    case 'issue.assigned': return { assignee: m.to };
    case 'comment.created': return { parentId: m.parentId };
    case 'blocker.raised':
    case 'blocker.resolved': return { blockerId: m.blockerId };
    case 'review.requested': return { reviewId: m.reviewId };
    case 'review.approved': return { reviewId: m.reviewId, decision: 'approved' };
    case 'review.changes_requested': return { reviewId: m.reviewId, decision: 'changes_requested' };
    default: return {};
  }
}

export async function capture(db: Prisma.TransactionClient, entry: Entry) {
  const type = EVENTS[entry.action];
  if (!type) return;
  const { organizationId } = entry;
  const subscriptions = (
    await db.webhookSubscription.findMany({
      where: { organizationId, status: 'active', organization: { webhookSettings: { enabled: true } } },
      include: { createdBy: { select: { id: true, role: true } } },
    })
  ).filter((s) => readEvents(s.events).includes(type));
  if (subscriptions.length === 0) return;

  const m = entry.metadata ?? {};
  const isComment = entry.action === 'comment.created';
  const issueId = isComment ? (m.issueId as string) : entry.resourceId;
  if (!issueId) return;
  const issue = await db.issue.findFirst({
    where: { id: issueId, organizationId },
    select: { id: true, number: true, title: true, projectId: true, project: { select: { key: true } } },
  });
  if (!issue) return;
  const actor = entry.actorId
    ? await db.organizationMember.findFirst({
        where: { organizationId, userId: entry.actorId },
        select: { id: true, user: { select: { name: true } } },
      })
    : null;

  const eventId = randomUUID();
  const payload = {
    id: eventId,
    type,
    createdAt: new Date().toISOString(),
    organizationId,
    project: { id: issue.projectId, key: issue.project.key },
    issue: { id: issue.id, key: issueKey(issue.project.key, issue.number), title: issue.title },
    actor: actor ? { id: actor.id, name: actor.user.name } : null,
    data: { ...dataOf(entry.action, m), ...(isComment ? { commentId: entry.resourceId } : {}) },
  };

  for (const s of subscriptions) {
    if (!s.createdBy || (s.projectId && s.projectId !== issue.projectId)) continue;
    const sees = await db.project.findFirst({
      where: { AND: [{ id: issue.projectId, organizationId }, visibleProjects(s.createdBy.role, s.createdBy.id)] },
      select: { id: true },
    });
    if (!sees) continue;
    await db.webhookDelivery.create({
      data: {
        organizationId,
        subscriptionId: s.id,
        eventId,
        eventType: type,
        projectId: issue.projectId,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  }
}
