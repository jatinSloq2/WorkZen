import type { NotificationDigest, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { accessWhere, type Viewer } from './notifications.access';

type Db = Prisma.TransactionClient;

const rowInclude = {
  actor: { select: { id: true, user: { select: { name: true } } } },
  issue: {
    select: { number: true, title: true, project: { select: { key: true, name: true } } },
  },
} as const;

export type NotificationRow = Prisma.NotificationGetPayload<{ include: typeof rowInclude }>;

/** The inbox filter: this person's in-app rows that they may still read. */
const inboxWhere = (
  organizationId: string,
  viewer: Viewer,
  unreadOnly: boolean,
): Prisma.NotificationWhereInput => ({
  organizationId,
  memberId: viewer.id,
  inApp: true,
  ...(unreadOnly ? { readAt: null } : {}),
  ...accessWhere(viewer),
});

/**
 * One page of the inbox. The rows, the issue and project names and the actor come back in a
 * fixed number of queries, whatever the page size; there is no per-row lookup, and visibility is
 * part of the same `where`.
 */
export async function listInbox(
  organizationId: string,
  viewer: Viewer,
  unreadOnly: boolean,
  skip: number,
  take: number,
) {
  const where = inboxWhere(organizationId, viewer, unreadOnly);
  const [rows, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      include: rowInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    }),
    prisma.notification.count({ where }),
  ]);
  return { rows, total };
}

/** Unread, visible, in-app. Hidden rows are not counted: a count would leak them. */
export const countUnread = (organizationId: string, viewer: Viewer) =>
  prisma.notification.count({ where: inboxWhere(organizationId, viewer, true) });

export const findReadable = (organizationId: string, viewer: Viewer, id: string, db: Db = prisma) =>
  db.notification.findFirst({
    where: { id, ...inboxWhere(organizationId, viewer, false) },
    include: rowInclude,
  });

export const markRead = (organizationId: string, memberId: string, id: string, now: Date) =>
  prisma.notification.updateMany({
    where: { id, organizationId, memberId, readAt: null },
    data: { readAt: now },
  });

/** Everything of this person's that is unread. Returns nothing: a count of hidden rows would leak. */
export const markAllRead = (organizationId: string, memberId: string, now: Date) =>
  prisma.notification.updateMany({
    where: { organizationId, memberId, readAt: null },
    data: { readAt: now },
  });

// ---------- Preferences ----------

export const findPreference = (organizationId: string, memberId: string, db: Db = prisma) =>
  db.notificationPreference.findUnique({
    where: { organizationId_memberId: { organizationId, memberId } },
  });

export const findPreferences = (organizationId: string, memberIds: string[]) =>
  prisma.notificationPreference.findMany({
    where: { organizationId, memberId: { in: memberIds } },
  });

export const upsertPreference = (
  organizationId: string,
  memberId: string,
  data: {
    kinds?: Prisma.InputJsonValue;
    quietEnabled?: boolean;
    quietStart?: string;
    quietEnd?: string;
    timezone?: string;
    digest?: NotificationDigest;
  },
  db: Db = prisma,
) =>
  db.notificationPreference.upsert({
    where: { organizationId_memberId: { organizationId, memberId } },
    create: { organizationId, memberId, ...data },
    update: data,
  });

// ---------- Unsubscribe tokens ----------

export const createUnsubscribeToken = (
  data: { organizationId: string; memberId: string; target: string; tokenHash: string; expiresAt: Date },
  db: Db = prisma,
) => db.notificationUnsubscribeToken.create({ data });

/** Spends a token. True only for the call that spent it: the token works once. */
export async function spendUnsubscribeToken(tokenHash: string, now: Date, db: Db) {
  const row = await db.notificationUnsubscribeToken.findUnique({ where: { tokenHash } });
  if (!row || row.usedAt || row.expiresAt <= now) return null;
  const spent = await db.notificationUnsubscribeToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: now },
  });
  return spent.count === 1 ? row : null;
}

export const purgeUnsubscribeTokens = (cutoff: Date) =>
  prisma.notificationUnsubscribeToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] },
  });

/** A row the person may still read, whether or not it is shown in the inbox (email-only rows too). */
export const findDeliverable = (organizationId: string, viewer: Viewer, id: string) =>
  prisma.notification.findFirst({
    where: { id, organizationId, memberId: viewer.id, ...accessWhere(viewer) },
    include: rowInclude,
  });

/** The unread rows a digest holds, minus any the person may no longer read. */
export const listDigestItems = (organizationId: string, viewer: Viewer, digestRunId: string) =>
  prisma.notification.findMany({
    where: {
      organizationId,
      memberId: viewer.id,
      digestRunId,
      readAt: null,
      ...accessWhere(viewer),
    },
    include: rowInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
