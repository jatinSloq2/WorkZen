import type { Prisma } from '@prisma/client';
import type {
  DecideReviewInput,
  ReviewAccessDto,
  ReviewEntryDto,
  ReviewPanelDto,
  StatusCategory,
  SubmitReviewInput,
} from '@work/shared';
import {
  OUTBOX_REVIEW_APPROVED,
  OUTBOX_REVIEW_CHANGES_REQUESTED,
  OUTBOX_REVIEW_REQUESTED,
  REVIEWABLE_CATEGORIES,
  can,
  issueKey,
  scopeFor,
} from '@work/shared';
import { relayOutboxEvent } from '../../jobs/outbox';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as events from '../accountability/accountability.events';
import * as audit from '../audit/audit.service';
import type { IssueRow } from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import { findMember } from '../members/members.repository';
import { leadsATeamWith } from '../teams/teams.repository';
import * as workflows from '../workflows/workflows.service';
import * as workflowsRepo from '../workflows/workflows.repository';
import * as repo from './reviews.repository';

// ---------- DTOs ----------

function toEntry(r: repo.ReviewRow, reworkedAt: Date | null): ReviewEntryDto {
  const by = r.decision === 'requested' ? r.requestedBy : r.decidedBy;
  return {
    id: r.id,
    kind: r.decision,
    by: by ? { id: by.id, name: by.name } : null,
    reviewer: r.reviewer ? { id: r.reviewer.id, name: r.reviewer.user.name } : null,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
    // The Phase 7 rule: an approval counts only if it is newer than the last move back to In Progress.
    stale: r.decision === 'approved' && reworkedAt !== null && !(r.createdAt > reworkedAt),
    selfApproved: r.selfApproved,
  };
}

// ---------- State and permissions ----------

type State = {
  history: repo.ReviewRow[];
  reworkedAt: Date | null;
  settings: { reviewRequired: boolean; allowSelfApproval: boolean };
  /** The request that is still waiting for a decision (the newest entry, if it is a request). */
  pending: repo.ReviewRow | null;
  lastRequest: repo.ReviewRow | null;
};

async function loadState(ctx: OrgContext, row: IssueRow): Promise<State> {
  const orgId = ctx.organization.id;
  const [history, reworkedAt, settings] = await Promise.all([
    repo.listForIssue(orgId, row.id),
    workflowsRepo.lastEnteredInProgress(orgId, row.id, prisma),
    repo.projectSettings(orgId, row.project.id),
  ]);
  return {
    history,
    reworkedAt,
    settings: settings ?? { reviewRequired: row.project.reviewRequired, allowSelfApproval: false },
    pending: history[0]?.decision === 'requested' ? history[0] : null,
    lastRequest: history.find((h) => h.decision === 'requested') ?? null,
  };
}

/** The person the work was handed to: the request's reviewer, else the issue's own reviewer. */
const namedReviewerId = (row: IssueRow, state: State) =>
  state.pending?.reviewerId ?? row.reviewer?.id ?? null;

/**
 * Who may decide. Owners and admins anywhere; managers in projects they belong to; team leads for
 * people in their own teams; an employee only when named as the reviewer. Whoever is named as the
 * reviewer may decide, as long as their role can approve at all (a viewer cannot).
 */
async function mayDecide(ctx: OrgContext, row: IssueRow, state: State) {
  const scope = scopeFor(ctx.membership.role, 'work.approve');
  if (!scope) return false;
  if (namedReviewerId(row, state) === ctx.membership.id) return true;
  if (scope === 'all') return true;
  if (scope === 'project') return issues.belongsToProject(ctx, row.project);
  if (scope === 'team') {
    const person = row.assignee?.id ?? row.reporter?.id ?? null;
    return person ? leadsATeamWith(ctx.organization.id, ctx.membership.id, person) : false;
  }
  return false;
}

/** The decider did the work: they are the assignee, or they are the one who asked for the review. */
const isOwnWork = (ctx: OrgContext, row: IssueRow, state: State) =>
  row.assignee?.id === ctx.membership.id || state.lastRequest?.requestedById === ctx.user.id;

const frozen = (row: IssueRow) => row.project.archivedAt !== null || row.mergedIntoId !== null;

const decidable = (category: StatusCategory) => REVIEWABLE_CATEGORIES.includes(category);

async function accessTo(ctx: OrgContext, row: IssueRow, state: State): Promise<ReviewAccessDto> {
  const category = row.status.category;
  const canSubmit =
    can(ctx.membership.role, 'reviews.request') &&
    !frozen(row) &&
    state.settings.reviewRequired &&
    category !== 'done';
  const decide = !frozen(row) && decidable(category) && (await mayDecide(ctx, row, state));
  const selfBlocked = decide && isOwnWork(ctx, row, state) && !state.settings.allowSelfApproval;
  let note: string | null = null;
  if (frozen(row)) note = 'This issue is read-only';
  else if (!state.settings.reviewRequired) note = 'Review is turned off for this project';
  else if (selfBlocked) note = 'You did this work, so someone else has to approve it';
  return {
    canSubmit,
    canApprove: decide && !selfBlocked,
    canRequestChanges: decide,
    selfApprovalBlocked: selfBlocked,
    note,
  };
}

async function panelOf(ctx: OrgContext, row: IssueRow, state?: State): Promise<ReviewPanelDto> {
  const s = state ?? (await loadState(ctx, row));
  const history = s.history.map((h) => toEntry(h, s.reworkedAt));
  const newestApproval = history.find((h) => h.kind === 'approved') ?? null;
  return {
    reviewRequired: s.settings.reviewRequired,
    allowSelfApproval: s.settings.allowSelfApproval,
    statusCategory: row.status.category,
    pending: s.pending ? (history.find((h) => h.id === s.pending!.id) ?? null) : null,
    approval: newestApproval && !newestApproval.stale ? newestApproval : null,
    history,
    access: await accessTo(ctx, row, s),
  };
}

// ---------- Reads ----------

/** The review panel of an issue the caller can see: state, history (who, when, decision, why). */
export async function panel(ctx: OrgContext, ref: string) {
  const row = await issues.loadVisible(ctx, ref);
  return panelOf(ctx, row);
}

// ---------- Writes ----------

async function resolveReviewer(ctx: OrgContext, row: IssueRow, reviewerId: string) {
  const member = await findMember(ctx.organization.id, reviewerId);
  if (!member || !can(member.role, 'work.approve')) {
    throw fieldError(422, 'REVIEWER_INVALID', 'reviewerId', 'This person cannot review work');
  }
  if (!(await issues.seesProject(ctx.organization.id, row.project.id, member))) {
    throw fieldError(422, 'REVIEWER_INVALID', 'reviewerId', 'This person cannot open this project');
  }
  return member;
}

/**
 * "Submit for review". Moves the issue to In Review through `applyTransition` (the only status
 * path), records who was asked (the named person, else the issue's reviewer, else nobody in
 * particular) and writes `review.requested`, all in the transaction of the move. If the issue is
 * already In Review (someone moved it on the board) only the request is recorded.
 */
export async function submit(ctx: OrgContext, ref: string, input: SubmitReviewInput) {
  const row = await issues.loadForEdit(ctx, ref);
  if (!can(ctx.membership.role, 'reviews.request')) throw issues.forbidden();
  const settings = await repo.projectSettings(ctx.organization.id, row.project.id);
  if (!settings?.reviewRequired) {
    throw new AppError(409, 'REVIEW_NOT_REQUIRED', 'Review is turned off for this project');
  }
  if (row.status.category === 'done') {
    throw new AppError(409, 'ISSUE_DONE', 'This issue is already done');
  }

  const named = input.reviewerId ? await resolveReviewer(ctx, row, input.reviewerId) : null;
  const reviewerId = named?.id ?? row.reviewer?.id ?? null;
  const key = issueKey(row.project.key, row.number);

  const write = async (tx: Prisma.TransactionClient) => {
    const entry = await repo.createEntry(
      {
        organizationId: ctx.organization.id,
        issueId: row.id,
        decision: 'requested',
        requestedById: ctx.user.id,
        reviewerId,
        comment: input.comment ?? null,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'review.requested',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: { key, title: row.title, reviewId: entry.id, reviewerId, comment: input.comment ?? null },
    });
    const eventId = await events.emit(tx, ctx.organization.id, {
      type: OUTBOX_REVIEW_REQUESTED,
      payload: {
        organizationId: ctx.organization.id,
        issueId: row.id,
        actorId: ctx.membership.id,
        reviewerIds: reviewerId ? [reviewerId] : [],
      },
    });
    return [eventId];
  };

  if (row.status.category === 'in_review') {
    const ids = await prisma.$transaction(write);
    for (const id of ids) await relayOutboxEvent(id);
  } else {
    const rules = await workflows.loadRules(ctx.organization.id);
    const target = rules.statuses.find((s) => s.category === 'in_review');
    if (!target) throw new AppError(409, 'STATUS_UNKNOWN', 'This workspace has no In Review status');
    await issues.applyTransition(ctx, row, target.id, undefined, { within: write });
  }
  return panelOf(ctx, await issues.loadVisible(ctx, row.id));
}

/**
 * Approve, or send the work back. Needs the issue to be waiting for a decision (In Review, or
 * already in Testing), the right to decide, and for an approval, that the work is not the
 * decider's own unless the project allows it. "Changes requested" needs a reason and moves the
 * issue back to In Progress through `applyTransition`, in the same transaction as the entry.
 */
export async function decide(ctx: OrgContext, ref: string, input: DecideReviewInput) {
  const row = await issues.loadVisible(ctx, ref);
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
  if (!decidable(row.status.category)) {
    throw new AppError(409, 'NOT_IN_REVIEW', 'This issue is not waiting for a review');
  }
  const state = await loadState(ctx, row);
  if (!(await mayDecide(ctx, row, state))) {
    throw issues.forbidden('You are not allowed to decide on this review');
  }
  const key = issueKey(row.project.key, row.number);
  const own = isOwnWork(ctx, row, state);
  const comment = input.comment ?? null;

  if (input.decision === 'approved') {
    if (own && !state.settings.allowSelfApproval) {
      throw new AppError(
        403,
        'SELF_APPROVAL_NOT_ALLOWED',
        'You did this work, so someone else has to approve it',
      );
    }
    const ids = await prisma.$transaction(async (tx) => {
      const entry = await repo.createEntry(
        {
          organizationId: ctx.organization.id,
          issueId: row.id,
          decision: 'approved',
          decidedById: ctx.user.id,
          comment,
          selfApproved: own,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: ctx.organization.id,
        actorId: ctx.user.id,
        action: 'review.approved',
        resourceType: 'issue',
        resourceId: row.id,
        metadata: { key, title: row.title, reviewId: entry.id, comment, selfApproved: own },
      });
      return [
        await events.emit(tx, ctx.organization.id, {
          type: OUTBOX_REVIEW_APPROVED,
          payload: {
            organizationId: ctx.organization.id,
            issueId: row.id,
            actorId: ctx.membership.id,
            reviewId: entry.id,
          },
        }),
      ];
    });
    for (const id of ids) await relayOutboxEvent(id);
  } else {
    const rules = await workflows.loadRules(ctx.organization.id);
    const target = rules.statuses.find((s) => s.category === 'in_progress');
    if (!target) throw new AppError(409, 'STATUS_UNKNOWN', 'This workspace has no In Progress status');
    await issues.applyTransition(ctx, row, target.id, comment ?? undefined, {
      within: async (tx) => {
        const entry = await repo.createEntry(
          {
            organizationId: ctx.organization.id,
            issueId: row.id,
            decision: 'changes_requested',
            decidedById: ctx.user.id,
            comment,
          },
          tx,
        );
        await audit.record(tx, {
          organizationId: ctx.organization.id,
          actorId: ctx.user.id,
          action: 'review.changes_requested',
          resourceType: 'issue',
          resourceId: row.id,
          metadata: { key, title: row.title, reviewId: entry.id, comment },
        });
        return [
          await events.emit(tx, ctx.organization.id, {
            type: OUTBOX_REVIEW_CHANGES_REQUESTED,
            payload: {
              organizationId: ctx.organization.id,
              issueId: row.id,
              actorId: ctx.membership.id,
              reviewId: entry.id,
            },
          }),
        ];
      },
    });
  }
  return panelOf(ctx, await issues.loadVisible(ctx, row.id));
}
