import type { ZodTypeAny, z } from 'zod';
import {
  OUTBOX_DATA_EXPORT_FAILED,
  OUTBOX_IMPORT_FINISHED,
  OUTBOX_RECURRING_AUTO_PAUSED,
  OUTBOX_BLOCKER_RAISED,
  OUTBOX_BLOCKER_RESOLVED,
  OUTBOX_COMMENT_CREATED,
  OUTBOX_ISSUE_ASSIGNED,
  OUTBOX_ISSUE_STATUS_CHANGED,
  OUTBOX_MENTION_CREATED,
  OUTBOX_REVIEW_APPROVED,
  OUTBOX_REVIEW_CHANGES_REQUESTED,
  OUTBOX_REVIEW_REQUESTED,
  OUTBOX_TIMER_AUTOSTOPPED,
  OUTBOX_TIME_OFF_DECIDED,
  OUTBOX_TIME_OFF_REQUESTED,
  blockerEventSchema,
  commentCreatedEventSchema,
  issueAssignedEventSchema,
  issueStatusChangedEventSchema,
  mentionCreatedEventSchema,
  reviewDecidedEventSchema,
  reviewRequestedEventSchema,
  timeOffDecidedEventSchema,
  timeOffRequestedEventSchema,
  timerAutostoppedEventSchema,
  type NotificationData,
  type NotificationKind,
} from '@work/shared';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { notifyDataExportFailed } from '../workspace-export/workspace-export.notify';
import { notifyRecurringAutoPaused } from '../recurring/recurring.notify';
import { notifyImportFinished } from '../csv-import/csv-import.notify';
import { createNotifications, type NotifyInput } from './notifications.fanout';

/**
 * Worker side of the notification events. `dispatchNotificationEvent` is called by the outbox
 * handler (`jobs/outbox.ts`) for every event; types it does not know are ignored. Handlers are
 * safe to run twice: every notification carries `ev:<outbox id>` as its dedupe key.
 *
 * The recipients of an issue event are the people who follow the issue (`issue_subscriptions`)
 * plus its assignee, reporter and reviewer, minus the person who did it. Two kinds name their
 * people outright (a review request, a mention, an assignment). Who may SEE the issue is not
 * decided here: `createNotifications` drops anyone who cannot open the project.
 *
 * The organization of an event is the outbox row's `organizationId`; the one in the payload is
 * ignored, so a payload cannot aim at another workspace.
 */

export type OutboxEventRow = { id: string; organizationId: string; type: string; payload: unknown };
type Ctx = { eventId: string; organizationId: string };

type ActorFields = { actorId?: string | null; actorUserId?: string | null };

/** The member who did it. Phase 7 payloads carry a user id, the Phase 9 contract a member id. */
async function actorMemberId(organizationId: string, p: ActorFields): Promise<string | null> {
  if (p.actorId) {
    const m = await prisma.organizationMember.findFirst({
      where: { id: p.actorId, organizationId },
      select: { id: true },
    });
    return m?.id ?? null;
  }
  if (p.actorUserId) {
    const m = await prisma.organizationMember.findFirst({
      where: { userId: p.actorUserId, organizationId },
      select: { id: true },
    });
    return m?.id ?? null;
  }
  return null;
}

/** The issue as it is now. An issue in the trash, or gone, gets no notifications. */
const loadIssue = (organizationId: string, issueId: string) =>
  prisma.issue.findFirst({
    where: { id: issueId, organizationId, deletedAt: null },
    select: { id: true, projectId: true, assigneeId: true, reporterId: true, reviewerId: true },
  });
type IssueRef = NonNullable<Awaited<ReturnType<typeof loadIssue>>>;

async function issueAudience(organizationId: string, issue: IssueRef): Promise<string[]> {
  const subs = await prisma.issueSubscription.findMany({
    where: { organizationId, issueId: issue.id },
    select: { memberId: true },
  });
  const ids = [
    ...subs.map((s) => s.memberId),
    issue.assigneeId,
    issue.reporterId,
    issue.reviewerId,
  ].filter((v): v is string => !!v);
  return [...new Set(ids)];
}

function parse<S extends ZodTypeAny>(schema: S, event: OutboxEventRow): z.infer<S> | null {
  const parsed = schema.safeParse(event.payload);
  if (!parsed.success) {
    // Retrying cannot fix a bad payload, so say so once and let the event finish.
    logger.warn({ outboxEventId: event.id, type: event.type }, 'Notification event payload is not valid');
    return null;
  }
  return parsed.data;
}

type IssueNotice = {
  kind: NotificationKind;
  data?: NotificationData | null;
  /** Use these people instead of the followers. */
  only?: string[];
  /** Also drop these (people who get another kind for the same event). */
  except?: string[];
  /** Keep the actor in the list (an automatic action has no real actor). */
  includeActor?: boolean;
};

async function notifyAboutIssue(
  ctx: Ctx,
  payload: ActorFields & { issueId: string },
  notice: IssueNotice,
) {
  const issue = await loadIssue(ctx.organizationId, payload.issueId);
  if (!issue) return;
  const actor = await actorMemberId(ctx.organizationId, payload);
  const audience = notice.only ?? (await issueAudience(ctx.organizationId, issue));
  const skip = new Set([...(notice.except ?? []), ...(notice.includeActor || !actor ? [] : [actor])]);
  const inputs: NotifyInput[] = audience
    .filter((memberId) => !skip.has(memberId))
    .map((memberId) => ({
      memberId,
      kind: notice.kind,
      issueId: issue.id,
      projectId: issue.projectId,
      actorId: actor,
      data: notice.data ?? null,
      dedupeKey: `ev:${ctx.eventId}`,
    }));
  await createNotifications(ctx.organizationId, inputs);
}

type Handler = (ctx: Ctx, event: OutboxEventRow) => Promise<void>;

const HANDLERS: Record<string, Handler> = {
  [OUTBOX_ISSUE_STATUS_CHANGED]: async (ctx, event) => {
    const p = parse(issueStatusChangedEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, {
      kind: 'status_change',
      data: { from: p.from.name, to: p.to.name },
    });
  },

  [OUTBOX_COMMENT_CREATED]: async (ctx, event) => {
    const p = parse(commentCreatedEventSchema, event);
    if (!p) return;
    // People named in the comment get a mention, not also a comment.
    await notifyAboutIssue(ctx, p, { kind: 'comment', except: p.mentionedIds });
  },

  [OUTBOX_MENTION_CREATED]: async (ctx, event) => {
    const p = parse(mentionCreatedEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, { kind: 'mention', only: p.mentionedIds });
  },

  [OUTBOX_ISSUE_ASSIGNED]: async (ctx, event) => {
    const p = parse(issueAssignedEventSchema, event);
    if (!p || !p.toId) return;
    await notifyAboutIssue(ctx, p, { kind: 'assignment', only: [p.toId] });
  },

  // Phase 9 contract ---------------------------------------------------------------------

  [OUTBOX_REVIEW_REQUESTED]: async (ctx, event) => {
    const p = parse(reviewRequestedEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, {
      kind: 'review',
      data: { event: 'requested' },
      only: p.reviewerIds,
    });
  },
  [OUTBOX_REVIEW_APPROVED]: async (ctx, event) => {
    const p = parse(reviewDecidedEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, { kind: 'review', data: { event: 'approved' } });
  },
  [OUTBOX_REVIEW_CHANGES_REQUESTED]: async (ctx, event) => {
    const p = parse(reviewDecidedEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, { kind: 'review', data: { event: 'changes_requested' } });
  },
  [OUTBOX_BLOCKER_RAISED]: async (ctx, event) => {
    const p = parse(blockerEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, { kind: 'blocker', data: { event: 'raised' } });
  },
  [OUTBOX_BLOCKER_RESOLVED]: async (ctx, event) => {
    const p = parse(blockerEventSchema, event);
    if (!p) return;
    await notifyAboutIssue(ctx, p, { kind: 'blocker', data: { event: 'resolved' } });
  },
  [OUTBOX_TIMER_AUTOSTOPPED]: async (ctx, event) => {
    const p = parse(timerAutostoppedEventSchema, event);
    if (!p) return;
    // The system stopped it, so there is no actor to leave out: the timer's owner is told.
    await notifyAboutIssue(ctx, p, {
      kind: 'timer_autostopped',
      only: [p.memberId],
      includeActor: true,
    });
  },

  // Time off (Phase 10 left it open) ----------------------------------------------------

  [OUTBOX_TIME_OFF_REQUESTED]: async (ctx, event) => {
    const p = parse(timeOffRequestedEventSchema, event);
    if (!p) return;
    const requester = p.memberId;
    await createNotifications(
      ctx.organizationId,
      p.approverIds
        .filter((id) => id !== requester)
        .map((memberId) => ({
          memberId,
          kind: 'time_off_requested' as const,
          actorId: requester,
          subjectMemberId: requester,
          data: { startDate: p.startDate, endDate: p.endDate },
          dedupeKey: `ev:${ctx.eventId}`,
        })),
    );
  },
  [OUTBOX_TIME_OFF_DECIDED]: async (ctx, event) => {
    const p = parse(timeOffDecidedEventSchema, event);
    if (!p) return;
    const decider = await actorMemberId(ctx.organizationId, p);
    if (decider === p.memberId) return; // an owner who decides their own request needs no message
    await createNotifications(ctx.organizationId, [
      {
        memberId: p.memberId,
        kind: 'time_off_decided',
        actorId: decider,
        subjectMemberId: p.memberId,
        data: { decision: p.decision, startDate: p.startDate, endDate: p.endDate },
        dedupeKey: `ev:${ctx.eventId}`,
      },
    ]);
  },

  // Phase 12B-3: a workspace data export failed; the owner is told (logic in its own module).
  [OUTBOX_DATA_EXPORT_FAILED]: notifyDataExportFailed,

  // Phase 12A-3: a recurring task paused itself; its creator is told (logic in its own module).
  [OUTBOX_RECURRING_AUTO_PAUSED]: notifyRecurringAutoPaused,

  // Phase 12B-2b: a CSV import ended; the person who confirmed it is told (logic in its own module).
  [OUTBOX_IMPORT_FINISHED]: notifyImportFinished,
};

export async function dispatchNotificationEvent(event: OutboxEventRow): Promise<void> {
  const handler = HANDLERS[event.type];
  if (!handler) return;
  await handler({ eventId: event.id, organizationId: event.organizationId }, event);
}
