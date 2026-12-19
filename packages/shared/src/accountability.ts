/**
 * Phase 9 (accountability and time): the outbox event contract and the limits shared by the
 * API and the web app.
 *
 * THE EVENT CONTRACT. These rows are shared with the Phase 8B (notifications) work. Do not rename
 * a type or a field. Each event is written to `outbox_events` in the same transaction as the
 * change it announces. The payload always carries `organizationId`, `issueId` and `actorId`
 * (an organization MEMBER id, or null when the system acted), plus the fields shown.
 *
 *   review.requested         { reviewerIds: [memberId] }   (empty when nobody in particular was asked)
 *   review.approved          { reviewId }
 *   review.changes_requested { reviewId }
 *   blocker.raised           { blockerId }
 *   blocker.resolved         { blockerId }
 *   timer.autostopped        { memberId, workLogId }       (actorId is null: the system stopped it)
 *
 * Note for the notifications work: Phase 7's `issue.status_changed` names its actor `actorUserId`
 * (a user id). The Phase 9 events follow the contract above and use `actorId` (a member id).
 */

export const OUTBOX_REVIEW_REQUESTED = 'review.requested';
export const OUTBOX_REVIEW_APPROVED = 'review.approved';
export const OUTBOX_REVIEW_CHANGES_REQUESTED = 'review.changes_requested';
export const OUTBOX_BLOCKER_RAISED = 'blocker.raised';
export const OUTBOX_BLOCKER_RESOLVED = 'blocker.resolved';
export const OUTBOX_TIMER_AUTOSTOPPED = 'timer.autostopped';

export const ACCOUNTABILITY_EVENT_TYPES = [
  OUTBOX_REVIEW_REQUESTED,
  OUTBOX_REVIEW_APPROVED,
  OUTBOX_REVIEW_CHANGES_REQUESTED,
  OUTBOX_BLOCKER_RAISED,
  OUTBOX_BLOCKER_RESOLVED,
  OUTBOX_TIMER_AUTOSTOPPED,
] as const;
export type AccountabilityEventType = (typeof ACCOUNTABILITY_EVENT_TYPES)[number];

type EventBase = {
  organizationId: string;
  issueId: string;
  /** The organization member who acted. Null when the system acted (an auto-stopped timer). */
  actorId: string | null;
};

export type ReviewRequestedEvent = EventBase & { reviewerIds: string[] };
export type ReviewApprovedEvent = EventBase & { reviewId: string };
export type ReviewChangesRequestedEvent = EventBase & { reviewId: string };
export type BlockerRaisedEvent = EventBase & { blockerId: string };
export type BlockerResolvedEvent = EventBase & { blockerId: string };
export type TimerAutostoppedEvent = EventBase & { memberId: string; workLogId: string };

export type AccountabilityEvent =
  | { type: typeof OUTBOX_REVIEW_REQUESTED; payload: ReviewRequestedEvent }
  | { type: typeof OUTBOX_REVIEW_APPROVED; payload: ReviewApprovedEvent }
  | { type: typeof OUTBOX_REVIEW_CHANGES_REQUESTED; payload: ReviewChangesRequestedEvent }
  | { type: typeof OUTBOX_BLOCKER_RAISED; payload: BlockerRaisedEvent }
  | { type: typeof OUTBOX_BLOCKER_RESOLVED; payload: BlockerResolvedEvent }
  | { type: typeof OUTBOX_TIMER_AUTOSTOPPED; payload: TimerAutostoppedEvent };

/** A person as the Phase 9 screens show them. `id` is an organization member id. */
export type MemberRefDto = { id: string; name: string };

/** A person taken from a user row (who acted). `id` is a user id. */
export type UserRefDto = { id: string; name: string };
