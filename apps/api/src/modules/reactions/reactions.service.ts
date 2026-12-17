import { REACTION_EMOJIS, can, reactionEmojiSchema, type ReactionSummaryDto } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import type { OrgContext } from '../../middleware/organization';
import * as commentsRepo from '../comments/comments.repository';
import * as issues from '../issues/issues.service';
import * as repo from './reactions.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseEmoji(value: string) {
  const parsed = reactionEmojiSchema.safeParse(value);
  if (!parsed.success) {
    throw fieldError(422, 'VALIDATION_FAILED', 'emoji', `Use one of ${REACTION_EMOJIS.join(' ')}`);
  }
  return parsed.data;
}

async function loadForWrite(ctx: OrgContext, issueRef: string) {
  const row = await issues.loadVisible(ctx, issueRef);
  if (!can(ctx.membership.role, 'reactions.create')) throw issues.forbidden();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
  return row;
}

/** The comment this call is about, or null for a reaction on the issue itself. */
async function targetOf(ctx: OrgContext, issueId: string, commentId: string | undefined) {
  if (commentId === undefined) return { targetId: issueId, commentId: null };
  const notFound = new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  if (!UUID.test(commentId)) throw notFound;
  const comment = await commentsRepo.findComment(ctx.organization.id, issueId, commentId);
  // A deleted comment is gone from view, so it cannot be reacted to.
  if (!comment || comment.deletedAt) throw notFound;
  return { targetId: comment.id, commentId: comment.id };
}

async function summaryOf(ctx: OrgContext, targetId: string): Promise<ReactionSummaryDto[]> {
  const rows = await repo.forTargets(ctx.organization.id, [targetId]);
  return repo.summarize(rows, ctx.membership.id).get(targetId) ?? [];
}

export async function listForIssue(ctx: OrgContext, issueRef: string) {
  const issue = await issues.loadVisible(ctx, issueRef);
  return summaryOf(ctx, issue.id);
}

export async function react(
  ctx: OrgContext,
  issueRef: string,
  commentId: string | undefined,
  emojiParam: string,
  on: boolean,
) {
  const emoji = parseEmoji(emojiParam);
  const issue = await loadForWrite(ctx, issueRef);
  const target = await targetOf(ctx, issue.id, commentId);
  if (on) {
    await repo.add({
      organizationId: ctx.organization.id,
      issueId: issue.id,
      commentId: target.commentId,
      memberId: ctx.membership.id,
      emoji,
    });
  } else {
    await repo.remove(ctx.organization.id, target.targetId, ctx.membership.id, emoji);
  }
  return summaryOf(ctx, target.targetId);
}
