import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const person = { select: { id: true, user: { select: { name: true } } } } as const;

const include = { author: person } satisfies Prisma.CommentInclude;

export type CommentRow = Prisma.CommentGetPayload<{ include: typeof include }>;

/**
 * Top-level comments of an issue, oldest first. A deleted comment stays only while a live reply
 * hangs under it, so the thread keeps its shape; otherwise it disappears from the list.
 */
export async function listTopLevel(
  organizationId: string,
  issueId: string,
  skip: number,
  take: number,
) {
  const where: Prisma.CommentWhereInput = {
    organizationId,
    issueId,
    parentId: null,
    OR: [{ deletedAt: null }, { replies: { some: { deletedAt: null } } }],
  };
  const [rows, total] = await Promise.all([
    prisma.comment.findMany({
      where,
      include,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    }),
    prisma.comment.count({ where }),
  ]);
  return { rows, total };
}

/** Live comments of an issue in time order, replies included, for the activity timeline. */
export async function listLive(
  organizationId: string,
  issueId: string,
  order: 'asc' | 'desc',
  take: number,
) {
  const where = { organizationId, issueId, deletedAt: null };
  const [rows, total] = await Promise.all([
    prisma.comment.findMany({
      where,
      include,
      orderBy: [{ createdAt: order }, { id: order }],
      take,
    }),
    prisma.comment.count({ where }),
  ]);
  return { rows, total };
}

export const listReplies = (organizationId: string, issueId: string, parentIds: string[]) =>
  parentIds.length === 0
    ? Promise.resolve([] as CommentRow[])
    : prisma.comment.findMany({
        where: { organizationId, issueId, parentId: { in: parentIds }, deletedAt: null },
        include,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

/** A comment of this issue, deleted or not. Always scoped by organization and issue. */
export const findComment = (organizationId: string, issueId: string, id: string, db: Db = prisma) =>
  db.comment.findFirst({ where: { id, organizationId, issueId }, include });

export const countLiveReplies = (organizationId: string, parentId: string, db: Db = prisma) =>
  db.comment.count({ where: { organizationId, parentId, deletedAt: null } });

export const createComment = (
  data: Prisma.CommentUncheckedCreateInput,
  db: Db = prisma,
) => db.comment.create({ data, include });

/**
 * Optimistic edit: only applies if the comment still has the edit count the caller read, so two
 * edits at the same moment cannot both save a snapshot of the same text.
 */
export const updateBodyIfUnchanged = (
  organizationId: string,
  id: string,
  expectedEditCount: number,
  data: { body: Prisma.InputJsonValue; bodyText: string; editedAt: Date },
  db: Db,
) =>
  db.comment.updateMany({
    where: { id, organizationId, editCount: expectedEditCount, deletedAt: null },
    data: { ...data, editCount: { increment: 1 } },
  });

export const createEdit = (
  data: {
    organizationId: string;
    commentId: string;
    editorId: string;
    body: Prisma.InputJsonValue;
    bodyText: string;
  },
  db: Db,
) => db.commentEdit.create({ data });

export const listEdits = (organizationId: string, commentId: string) =>
  prisma.commentEdit.findMany({
    where: { organizationId, commentId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { editor: person },
  });

export const softDelete = (
  organizationId: string,
  id: string,
  deletedById: string,
  db: Db,
) =>
  db.comment.updateMany({
    where: { id, organizationId, deletedAt: null },
    data: { deletedAt: new Date(), deletedById },
  });

// ---------- Mentions and subscriptions ----------

/** The members of this workspace among `ids`. Anyone else is not a person who can be named. */
export const findMembers = (organizationId: string, ids: string[]) =>
  ids.length === 0
    ? Promise.resolve([] as { id: string; role: string }[])
    : prisma.organizationMember.findMany({
        where: { organizationId, id: { in: ids } },
        select: { id: true, role: true },
      });

/** Members whose name contains `q`, by name. The caller still checks who can see the project. */
export async function searchMembers(organizationId: string, q: string, take: number) {
  const rows = await prisma.organizationMember.findMany({
    where: { organizationId, ...(q ? { user: { name: { contains: q } } } : {}) },
    select: { id: true, role: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } },
    take,
  });
  return rows.map((r) => ({ id: r.id, role: r.role, name: r.user.name }));
}

/** Makes the stored mentions of a comment exactly `memberIds`. */
export async function replaceMentions(
  organizationId: string,
  issueId: string,
  commentId: string,
  memberIds: string[],
  db: Db,
) {
  await db.mention.deleteMany({
    where: { organizationId, commentId, mentionedMemberId: { notIn: memberIds } },
  });
  if (memberIds.length > 0) {
    await db.mention.createMany({
      data: memberIds.map((mentionedMemberId) => ({
        organizationId,
        issueId,
        commentId,
        mentionedMemberId,
      })),
      skipDuplicates: true,
    });
  }
}

export const deleteMentions = (organizationId: string, commentId: string, db: Db) =>
  db.mention.deleteMany({ where: { organizationId, commentId } });

/** Follows the issue for these people. Someone already following keeps their existing row. */
export const ensureSubscriptions = (
  organizationId: string,
  issueId: string,
  entries: { memberId: string; reason: 'manual' | 'commenter' | 'mentioned' }[],
  db: Db,
) =>
  entries.length === 0
    ? Promise.resolve()
    : db.issueSubscription.createMany({
        data: entries.map((e) => ({ organizationId, issueId, ...e })),
        skipDuplicates: true,
      });

// ---------- Merge ----------

/** Points each image node at the copy of its attachment. An image with no copy is dropped. */
function remapImages(value: Prisma.InputJsonValue, ids: ReadonlyMap<string, string>): Prisma.InputJsonValue {
  const visit = (node: unknown): unknown[] => {
    if (typeof node !== 'object' || node === null) return [node];
    const n = node as { type?: string; attrs?: { attachmentId?: string }; content?: unknown[] };
    if (n.type === 'image') {
      const next = ids.get(String(n.attrs?.attachmentId));
      return next ? [{ ...n, attrs: { ...n.attrs, attachmentId: next } }] : [];
    }
    return Array.isArray(n.content) ? [{ ...n, content: n.content.flatMap(visit) }] : [n];
  };
  return (visit(value)[0] ?? value) as Prisma.InputJsonValue;
}

const asJson = (v: Prisma.JsonValue): Prisma.InputJsonValue =>
  (typeof v === 'string' ? JSON.parse(v) : v) as Prisma.InputJsonValue;

/**
 * Copies the live comments of one issue onto another, for a merge. Authors, text and dates are
 * kept; the copy remembers where it came from. Threads keep their shape: a reply whose parent was
 * deleted becomes a top-level comment. Edit history, mentions and reactions stay with the original,
 * so copying never names anyone or notifies anyone. Returns how many were copied.
 */
export async function copyToIssue(
  organizationId: string,
  fromIssueId: string,
  toIssueId: string,
  fromKey: string,
  /** Old attachment id to the id of its copy, so pictures in a copied comment still load. */
  attachmentIds: ReadonlyMap<string, string>,
  db: Db,
) {
  const rows = await db.comment.findMany({
    where: { organizationId, issueId: fromIssueId, deletedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const ids = new Map(rows.map((r) => [r.id, randomUUID()]));
  // Parents are inserted before their replies, so the same-issue parent key always has a target.
  const ordered = [...rows.filter((r) => !r.parentId), ...rows.filter((r) => r.parentId)];
  const data = ordered.map(
    (r): Prisma.CommentCreateManyInput => ({
      id: ids.get(r.id)!,
      organizationId,
      issueId: toIssueId,
      parentId: r.parentId ? (ids.get(r.parentId) ?? null) : null,
      authorId: r.authorId,
      body: remapImages(asJson(r.body), attachmentIds),
      bodyText: r.bodyText,
      editedAt: r.editedAt,
      copiedFromKey: fromKey,
      createdAt: r.createdAt,
    }),
  );
  for (let i = 0; i < data.length; i += 200) {
    await db.comment.createMany({ data: data.slice(i, i + 200) });
  }
  return data.length;
}
