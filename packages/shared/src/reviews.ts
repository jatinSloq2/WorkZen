import { z } from 'zod';
import type { StatusCategory } from './issues';
import type { MemberRefDto, UserRefDto } from './accountability';

/**
 * Reviews (Phase 9). The `reviews` table is THE approval record. One row is one entry in an
 * issue's review history: somebody asked for a review (`requested`), or somebody decided
 * (`approved`, `changes_requested`). Entries are only ever added.
 *
 * An approval counts until the work goes back to In Progress (the Phase 7 rule), after which it
 * is shown as stale and the work needs a new review.
 */

export const REVIEW_KINDS = ['requested', 'approved', 'changes_requested'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  requested: 'Asked for a review',
  approved: 'Approved',
  changes_requested: 'Asked for changes',
};

/** The comment of a decision. "Changes requested" is also the reason of the move back (500). */
export const REVIEW_COMMENT_MAX = 1000;
export const CHANGES_REASON_MAX = 500;
/** How many entries one issue's history returns. */
export const MAX_REVIEW_HISTORY = 200;

/** Statuses an issue can be decided in: waiting for review, or already past it into testing. */
export const REVIEWABLE_CATEGORIES: StatusCategory[] = ['in_review', 'testing'];

const optionalComment = z
  .string()
  .trim()
  .max(REVIEW_COMMENT_MAX, `Use ${REVIEW_COMMENT_MAX} characters or fewer`)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export const submitReviewSchema = z.object({
  /** Who to ask. Omitted means the issue's own reviewer, or nobody in particular. */
  reviewerId: z.string().uuid('Choose a person').nullable().optional(),
  comment: optionalComment,
});
export type SubmitReviewInput = z.infer<typeof submitReviewSchema>;

export const decideReviewSchema = z
  .object({
    decision: z.enum(['approved', 'changes_requested'], {
      required_error: 'Choose a decision',
      invalid_type_error: 'Choose a decision',
    }),
    comment: optionalComment,
  })
  .superRefine((v, ctx) => {
    if (v.decision !== 'changes_requested') return;
    const text = v.comment ?? '';
    if (text.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['comment'],
        message: 'Say what needs to change',
      });
    } else if (text.length > CHANGES_REASON_MAX) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['comment'],
        message: `Use ${CHANGES_REASON_MAX} characters or fewer`,
      });
    }
  });
export type DecideReviewInput = z.infer<typeof decideReviewSchema>;

// ---------- Responses ----------

export type ReviewEntryDto = {
  id: string;
  kind: ReviewKind;
  /** Who made the request or the decision. `id` is a user id. Null if that person was removed. */
  by: UserRefDto | null;
  /** For a request: the person who was asked. Null when nobody in particular was asked. */
  reviewer: MemberRefDto | null;
  comment: string | null;
  createdAt: string;
  /** An approval that was given before the work last went back to In Progress. */
  stale: boolean;
  /** The decider also did the work, and the project allows it. */
  selfApproved: boolean;
};

export type ReviewAccessDto = {
  /** Move the issue to In Review (or, if it is there, ask somebody) and record the request. */
  canSubmit: boolean;
  /** The issue is waiting for a decision and this person may give one. */
  canApprove: boolean;
  canRequestChanges: boolean;
  /** The only thing stopping this person from approving is that the work is their own. */
  selfApprovalBlocked: boolean;
  /** Why nothing can be done right now, in words for the screen. Null when something can. */
  note: string | null;
};

export type ReviewPanelDto = {
  reviewRequired: boolean;
  allowSelfApproval: boolean;
  statusCategory: StatusCategory;
  /** The request still waiting for a decision, if any. */
  pending: ReviewEntryDto | null;
  /** The approval that currently counts (not stale), if any. */
  approval: ReviewEntryDto | null;
  /** Newest first. */
  history: ReviewEntryDto[];
  access: ReviewAccessDto;
};
