import type { Prisma } from '@prisma/client';
import type {
  CommentAccessDto,
  CommentDto,
  CommentListQuery,
  CommentPageDto,
  CommentVersionDto,
  CreateCommentInput,
  MentionableDto,
  MentionableQuery,
  ReactionSummaryDto,
  RichDoc,
  UpdateCommentInput,
} from '@work/shared';
import {
  COMMENT_EDIT_HISTORY_LIMIT,
  EMPTY_DOC,
  MAX_MENTIONS_PER_COMMENT,
  MAX_REPLIES_PER_COMMENT,
  can,
  issueKey,
  keepRefs,
  sanitizeRichText,
  scopeFor,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as notify from '../notifications/notifications.events';
import * as issues from '../issues/issues.service';
import type { IssueRow } from '../issues/issues.repository';
import * as attachmentsRepo from '../attachments/attachments.repository';
import * as reactionsRepo from '../reactions/reactions.repository';
import * as repo from './comments.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');

// ---------- Loading ----------

/**
 * The issue a comment call is about. An issue the caller cannot see answers exactly like one that
 * does not exist. Writing also needs the right to comment, and the issue must not be read-only
 * (archived project, or merged into another issue).
 */
export async function loadIssueForRead(ctx: OrgContext, issueRef: string) {
  return issues.loadVisible(ctx, issueRef);
}

export async function loadIssueForWrite(ctx: OrgContext, issueRef: string) {
  const row = await issues.loadVisible(ctx, issueRef);
  if (!can(ctx.membership.role, 'comments.create')) throw issues.forbidden();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
  return row;
}

async function loadComment(ctx: OrgContext, issue: IssueRow, commentId: string) {
  if (!UUID.test(commentId)) throw notFound();
  const row = await repo.findComment(ctx.organization.id, issue.id, commentId);
  if (!row) throw notFound();
  return row;
}

// ---------- Permissions ----------

/** Owners and admins anywhere; managers only in projects they own or manage. */
function mayModerate(ctx: OrgContext, project: IssueRow['project']) {
  const scope = scopeFor(ctx.membership.role, 'comments.moderate');
  if (scope === 'all') return true;
  if (scope === 'own') return issues.runsProject(ctx, project);
  return false;
}

function accessTo(ctx: OrgContext, issue: IssueRow, c: repo.CommentRow): CommentAccessDto {
  const frozen = issue.project.archivedAt !== null || issue.mergedIntoId !== null;
  const live = c.deletedAt === null && !frozen && can(ctx.membership.role, 'comments.create');
  const mine = c.authorId === ctx.membership.id;
  return {
    canEdit: live && mine,
    canDelete: live && (mine || mayModerate(ctx, issue.project)),
    canReply: live && c.parentId === null,
  };
}

// ---------- Bodies ----------

/** A stored document, cleaned again on the way out. Anything unreadable becomes an empty one. */
export function readDoc(value: unknown): RichDoc {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return EMPTY_DOC;
    }
  }
  try {
    return sanitizeRichText(raw).doc;
  } catch {
    return EMPTY_DOC;
  }
}

/** The members named in a body who may be named: they exist here and can see the project. */
async function visibleMentions(ctx: OrgContext, issue: IssueRow, ids: string[]) {
  const members = await repo.findMembers(ctx.organization.id, ids.slice(0, MAX_MENTIONS_PER_COMMENT));
  const checked = await Promise.all(
    members.map(async (m) =>
      (await issues.seesProject(ctx.organization.id, issue.project.id, m)) ? m.id : null,
    ),
  );
  return new Set(checked.filter((id): id is string => id !== null));
}

/**
 * Turns a sanitized request body into what is stored: mentions of people who cannot see the
 * project become plain text, and images that are not live image attachments of this issue are
 * removed.
 */
async function prepareBody(ctx: OrgContext, issue: IssueRow, body: CreateCommentInput['body']) {
  const [mentions, images] = await Promise.all([
    visibleMentions(ctx, issue, body.mentionIds),
    // An image must be a live image attachment of this very issue, never someone else's file.
    attachmentsRepo.liveImageIds(ctx.organization.id, issue.id, body.imageIds),
  ]);
  const kept = keepRefs(body.doc, { mentions, images });
  const hasImage = JSON.stringify(kept.doc).includes('"type":"image"');
  if (kept.text.trim().length === 0 && !hasImage) {
    throw fieldError(422, 'VALIDATION_FAILED', 'body', 'Write something');
  }
  return { doc: kept.doc, text: kept.text, mentionIds: [...mentions] };
}

// ---------- DTOs ----------

type Reactions = Map<string, ReactionSummaryDto[]>;

async function reactionsFor(ctx: OrgContext, ids: string[]): Promise<Reactions> {
  return reactionsRepo.summarize(
    await reactionsRepo.forTargets(ctx.organization.id, ids),
    ctx.membership.id,
  );
}

export function toDto(
  ctx: OrgContext,
  issue: IssueRow,
  c: repo.CommentRow,
  replies: repo.CommentRow[],
  reactions: Reactions,
): CommentDto {
  const deleted = c.deletedAt !== null;
  return {
    id: c.id,
    issueId: c.issueId,
    parentId: c.parentId,
    author: c.author ? { id: c.author.id, name: c.author.user.name } : null,
    body: deleted ? null : readDoc(c.body),
    deleted,
    edited: c.editedAt !== null,
    editedAt: c.editedAt ? c.editedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    copiedFrom: c.copiedFromKey,
    access: accessTo(ctx, issue, c),
    reactions: deleted ? [] : (reactions.get(c.id) ?? []),
    replies: replies.map((r) => toDto(ctx, issue, r, [], reactions)),
  };
}

// ---------- Reading ----------

export async function list(
  ctx: OrgContext,
  issueRef: string,
  query: CommentListQuery,
): Promise<CommentPageDto> {
  const issue = await loadIssueForRead(ctx, issueRef);
  const { skip, take } = skipTake(query.page, query.pageSize);
  const { rows, total } = await repo.listTopLevel(ctx.organization.id, issue.id, skip, take);
  const replies = await repo.listReplies(
    ctx.organization.id,
    issue.id,
    rows.map((r) => r.id),
  );
  const byParent = new Map<string, repo.CommentRow[]>();
  for (const r of replies) {
    const key = r.parentId as string;
    byParent.set(key, [...(byParent.get(key) ?? []), r]);
  }
  const reactions = await reactionsFor(ctx, [...rows.map((r) => r.id), ...replies.map((r) => r.id)]);
  const items = rows.map((r) => toDto(ctx, issue, r, byParent.get(r.id) ?? [], reactions));
  return pageOf(items, total, query.page, query.pageSize);
}

/**
 * Every version of a comment, oldest first. Anyone who can see the issue can read it: the plan
 * wants a complete history, and an edit that nobody can inspect is not accountable.
 */
export async function history(
  ctx: OrgContext,
  issueRef: string,
  commentId: string,
): Promise<CommentVersionDto[]> {
  const issue = await loadIssueForRead(ctx, issueRef);
  const comment = await loadComment(ctx, issue, commentId);
  if (comment.deletedAt) throw notFound();
  const edits = await repo.listEdits(ctx.organization.id, comment.id);

  const who = (p: { id: string; user: { name: string } } | null) =>
    p ? { id: p.id, name: p.user.name } : null;
  // Each stored edit is the text that an edit replaced. So version 1 is the first snapshot and was
  // written at creation; version k + 1 was written when edit k happened, by that editor.
  const versions: CommentVersionDto[] = edits.map((e, i) => ({
    version: i + 1,
    body: readDoc(e.body),
    editor: i === 0 ? who(comment.author) : who(edits[i - 1]!.editor),
    at: (i === 0 ? comment.createdAt : edits[i - 1]!.createdAt).toISOString(),
    current: false,
  }));
  const last = edits[edits.length - 1];
  versions.push({
    version: edits.length + 1,
    body: readDoc(comment.body),
    editor: last ? who(last.editor) : who(comment.author),
    at: (last ? last.createdAt : comment.createdAt).toISOString(),
    current: true,
  });
  return versions;
}

// ---------- Writing ----------

const issueMeta = (issue: IssueRow) => ({
  issueId: issue.id,
  issueKey: issueKey(issue.project.key, issue.number),
});

export async function create(ctx: OrgContext, issueRef: string, input: CreateCommentInput) {
  const { organization, membership } = ctx;
  const issue = await loadIssueForWrite(ctx, issueRef);

  if (input.parentId) {
    const parent = await repo.findComment(organization.id, issue.id, input.parentId);
    if (!parent) throw fieldError(422, 'COMMENT_NOT_FOUND', 'parentId', 'That comment is not on this issue');
    if (parent.parentId !== null) {
      throw fieldError(422, 'REPLY_TO_REPLY', 'parentId', 'Replies cannot be replied to. Reply to the comment above');
    }
    if (parent.deletedAt) {
      throw new AppError(409, 'COMMENT_DELETED', 'That comment was deleted, so it cannot be replied to');
    }
    if ((await repo.countLiveReplies(organization.id, parent.id)) >= MAX_REPLIES_PER_COMMENT) {
      throw new AppError(409, 'TOO_MANY_REPLIES', 'This thread is full. Start a new comment instead');
    }
  }

  const body = await prepareBody(ctx, issue, input.body);

  const outboxIds: string[] = []; // Phase 8B: notification events, relayed after the commit
  const created = await prisma.$transaction(async (tx) => {
    const row = await repo.createComment(
      {
        organizationId: organization.id,
        issueId: issue.id,
        parentId: input.parentId ?? null,
        authorId: membership.id,
        body: body.doc as unknown as Prisma.InputJsonValue,
        bodyText: body.text,
      },
      tx,
    );
    await repo.replaceMentions(organization.id, issue.id, row.id, body.mentionIds, tx);
    await repo.ensureSubscriptions(
      organization.id,
      issue.id,
      [
        { memberId: membership.id, reason: 'commenter' as const },
        ...body.mentionIds
          .filter((id) => id !== membership.id)
          .map((memberId) => ({ memberId, reason: 'mentioned' as const })),
      ],
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: ctx.user.id,
      action: 'comment.created',
      resourceType: 'comment',
      resourceId: row.id,
      metadata: { ...issueMeta(issue), parentId: input.parentId ?? null },
    });
    outboxIds.push(
      ...(await notify.recordCommentEvents(tx, {
        organizationId: organization.id,
        issueId: issue.id,
        actorId: membership.id,
        commentId: row.id,
        mentionedIds: body.mentionIds.filter((id) => id !== membership.id),
      })),
    );
    return row;
  });
  await notify.relayEvents(outboxIds);

  return toDto(ctx, issue, created, [], new Map());
}

export async function update(
  ctx: OrgContext,
  issueRef: string,
  commentId: string,
  input: UpdateCommentInput,
) {
  const { organization, membership } = ctx;
  const issue = await loadIssueForWrite(ctx, issueRef);
  const comment = await loadComment(ctx, issue, commentId);
  if (comment.deletedAt) throw new AppError(409, 'COMMENT_DELETED', 'That comment was deleted');
  // Only the author edits. An admin who disagrees with a comment deletes it, in the open.
  if (comment.authorId !== membership.id) throw issues.forbidden('Only the author can edit a comment');
  if (comment.editCount >= COMMENT_EDIT_HISTORY_LIMIT) {
    throw new AppError(409, 'TOO_MANY_EDITS', 'This comment has been edited too many times');
  }

  const body = await prepareBody(ctx, issue, input.body);
  // Saving the same text again is not an edit, so it leaves no empty entry in the history.
  if (JSON.stringify(readDoc(comment.body)) === JSON.stringify(body.doc)) {
    return toDto(ctx, issue, comment, [], await reactionsFor(ctx, [comment.id]));
  }

  const outboxIds: string[] = []; // Phase 8B: only people newly named by this edit are mentioned
  const updated = await prisma.$transaction(async (tx) => {
    const mentionedBefore = await notify.mentionedBefore(tx, organization.id, comment.id);
    const changed = await repo.updateBodyIfUnchanged(
      organization.id,
      comment.id,
      comment.editCount,
      {
        body: body.doc as unknown as Prisma.InputJsonValue,
        bodyText: body.text,
        editedAt: new Date(),
      },
      tx,
    );
    if (changed.count !== 1) {
      throw new AppError(409, 'COMMENT_CHANGED', 'The comment changed while you were editing. Reload it and try again');
    }
    await repo.createEdit(
      {
        organizationId: organization.id,
        commentId: comment.id,
        editorId: membership.id,
        body: readDoc(comment.body) as unknown as Prisma.InputJsonValue,
        bodyText: comment.bodyText,
      },
      tx,
    );
    await repo.replaceMentions(organization.id, issue.id, comment.id, body.mentionIds, tx);
    await repo.ensureSubscriptions(
      organization.id,
      issue.id,
      body.mentionIds
        .filter((id) => id !== membership.id)
        .map((memberId) => ({ memberId, reason: 'mentioned' as const })),
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: ctx.user.id,
      action: 'comment.edited',
      resourceType: 'comment',
      resourceId: comment.id,
      metadata: { ...issueMeta(issue), version: comment.editCount + 2 },
    });
    outboxIds.push(
      ...(await notify.recordNewMentions(tx, {
        organizationId: organization.id,
        issueId: issue.id,
        actorId: membership.id,
        commentId: comment.id,
        mentionedIds: body.mentionIds,
        before: mentionedBefore,
      })),
    );
    return (await repo.findComment(organization.id, issue.id, comment.id, tx))!;
  });
  await notify.relayEvents(outboxIds);

  return toDto(ctx, issue, updated, [], await reactionsFor(ctx, [updated.id]));
}

export async function remove(ctx: OrgContext, issueRef: string, commentId: string) {
  const { organization, membership } = ctx;
  const issue = await loadIssueForWrite(ctx, issueRef);
  const comment = await loadComment(ctx, issue, commentId);
  if (comment.deletedAt) throw notFound();
  const mine = comment.authorId === membership.id;
  if (!mine && !mayModerate(ctx, issue.project)) throw issues.forbidden();

  await prisma.$transaction(async (tx) => {
    const done = await repo.softDelete(organization.id, comment.id, membership.id, tx);
    if (done.count !== 1) throw notFound();
    // A deleted comment names nobody. The text stays in the row, out of sight, for the audit trail.
    await repo.deleteMentions(organization.id, comment.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: ctx.user.id,
      action: 'comment.deleted',
      resourceType: 'comment',
      resourceId: comment.id,
      metadata: { ...issueMeta(issue), moderated: !mine },
    });
  });
}

/**
 * People who can be mentioned on this issue: members of this workspace whose name matches and who
 * can see the project. A private project lists only its own people, its owner, its manager and
 * admins, so the picker never offers someone the server would refuse.
 */
export async function mentionable(
  ctx: OrgContext,
  issueRef: string,
  query: MentionableQuery,
): Promise<MentionableDto[]> {
  const issue = await loadIssueForWrite(ctx, issueRef);
  const candidates = await repo.searchMembers(ctx.organization.id, query.q, 40);
  const checked = await Promise.all(
    candidates.map(async (m) =>
      (await issues.seesProject(ctx.organization.id, issue.project.id, m)) ? m : null,
    ),
  );
  return checked
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .slice(0, 8)
    .map((m) => ({ memberId: m.id, name: m.name }));
}
