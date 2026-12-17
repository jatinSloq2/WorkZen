import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { ATTACHMENT_IMAGE_TYPES } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  uploadedBy: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.AttachmentInclude;

export type AttachmentRow = Prisma.AttachmentGetPayload<{ include: typeof include }>;

export const listLive = (organizationId: string, issueId: string) =>
  prisma.attachment.findMany({
    where: { organizationId, issueId, deletedAt: null },
    include,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

export const countLive = (organizationId: string, issueId: string) =>
  prisma.attachment.count({ where: { organizationId, issueId, deletedAt: null } });

/** One live attachment of this issue. Always scoped by organization and issue. */
export const findLive = (organizationId: string, issueId: string, id: string) =>
  prisma.attachment.findFirst({ where: { id, organizationId, issueId, deletedAt: null }, include });

export const create = (data: Prisma.AttachmentUncheckedCreateInput, db: Db = prisma) =>
  db.attachment.create({ data, include });

export const softDelete = (organizationId: string, id: string, deletedById: string, db: Db) =>
  db.attachment.updateMany({
    where: { id, organizationId, deletedAt: null },
    data: { deletedAt: new Date(), deletedById },
  });

/** Of these ids, the ones that are live images of this issue. Only these may appear in a comment. */
export async function liveImageIds(organizationId: string, issueId: string, ids: string[]) {
  if (ids.length === 0) return new Set<string>();
  const rows = await prisma.attachment.findMany({
    where: {
      organizationId,
      issueId,
      id: { in: ids },
      deletedAt: null,
      contentType: { in: [...ATTACHMENT_IMAGE_TYPES] },
    },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/**
 * Copies the live attachments of one issue onto another, for a merge. The copy points at the same
 * stored object. Returns old id to new id, so comment images can follow.
 */
export async function copyToIssue(
  organizationId: string,
  fromIssueId: string,
  toIssueId: string,
  db: Db,
) {
  const rows = await db.attachment.findMany({
    where: { organizationId, issueId: fromIssueId, deletedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const ids = new Map<string, string>(rows.map((r) => [r.id, randomUUID()]));
  if (rows.length > 0) {
    await db.attachment.createMany({
      data: rows.map((r) => ({
        id: ids.get(r.id)!,
        organizationId,
        issueId: toIssueId,
        uploadedById: r.uploadedById,
        filename: r.filename,
        contentType: r.contentType,
        size: r.size,
        storageKey: r.storageKey,
        copiedFromId: r.id,
        createdAt: r.createdAt,
      })),
    });
  }
  return ids;
}
