import type { Prisma } from '@prisma/client';
import {
  quietEndsAt,
  resolveChannels,
  resolvePreferences,
  type NotificationData,
  type NotificationKind,
  type NotificationPreferences,
  type StoredPreferences,
} from '@work/shared';
import { enqueueNotificationEmail, publishNotificationPush } from '../../jobs/queues';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { reachesTimeOffOf, visibleProjectIds } from './notifications.access';
import { findPreferences } from './notifications.repository';

/**
 * The one place notifications are created. Every kind goes through `createNotifications`, so
 * every kind gets the same three checks: the person is a member of this organization, they can
 * still open the project the notification is about, and their preferences ask for it.
 * Creating the same notification twice (a retried event, a second reminder run) is one row, because
 * `(member_id, dedupe_key)` is unique.
 */

export type NotifyInput = {
  memberId: string;
  kind: NotificationKind;
  issueId?: string | null;
  projectId?: string | null;
  actorId?: string | null;
  subjectMemberId?: string | null;
  data?: NotificationData | null;
  dedupeKey: string;
};

export type CreatedNotification = {
  id: string;
  memberId: string;
  userId: string;
  kind: NotificationKind;
  inApp: boolean;
  deliveryId: string | null;
};

export const toStoredPreferences = (
  row: {
    kinds: Prisma.JsonValue | null;
    quietEnabled: boolean;
    quietStart: string;
    quietEnd: string;
    timezone: string;
    digest: 'off' | 'daily' | 'weekly';
  } | null,
): StoredPreferences =>
  row
    ? {
        kinds: (row.kinds ?? null) as NonNullable<StoredPreferences>['kinds'],
        quietEnabled: row.quietEnabled,
        quietStart: row.quietStart,
        quietEnd: row.quietEnd,
        timezone: row.timezone,
        digest: row.digest,
      }
    : null;

export async function createNotifications(
  organizationId: string,
  inputs: NotifyInput[],
  now: Date = new Date(),
): Promise<CreatedNotification[]> {
  // One row per person and key, even if the caller listed someone twice.
  const seen = new Set<string>();
  let wanted = inputs.filter((i) => {
    const key = `${i.memberId}|${i.dedupeKey}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (wanted.length === 0) return [];

  const memberIds = [...new Set(wanted.map((i) => i.memberId))];
  const [members, organization, prefRows] = await Promise.all([
    prisma.organizationMember.findMany({
      where: { organizationId, id: { in: memberIds } },
      select: { id: true, role: true, userId: true },
    }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true, suspendedAt: true } }),
    findPreferences(organizationId, memberIds),
  ]);
  if (!organization) return [];
  // Platform admin: a suspended workspace makes no notifications, except the data export's own.
  if (organization.suspendedAt) {
    wanted = wanted.filter((i) => i.kind === 'data_export');
    if (wanted.length === 0) return [];
  }
  const memberById = new Map(members.map((m) => [m.id, m]));
  const prefsById = new Map<string, NotificationPreferences>(
    members.map((m) => [
      m.id,
      resolvePreferences(
        toStoredPreferences(prefRows.find((p) => p.memberId === m.id) ?? null),
        organization.timezone,
      ),
    ]),
  );

  // Access, checked now: one project query per person, however many notifications they get.
  const projectsOf = new Map<string, Set<string>>();
  for (const i of wanted) {
    if (i.projectId) {
      const set = projectsOf.get(i.memberId) ?? new Set<string>();
      set.add(i.projectId);
      projectsOf.set(i.memberId, set);
    }
  }
  const visible = new Map<string, Set<string>>();
  await Promise.all(
    [...projectsOf].map(async ([memberId, projectIds]) => {
      const member = memberById.get(memberId);
      if (member) visible.set(memberId, await visibleProjectIds(organizationId, member, [...projectIds]));
    }),
  );

  const allowed: NotifyInput[] = [];
  await Promise.all(
    wanted.map(async (i) => {
      const member = memberById.get(i.memberId);
      if (!member) return;
      if (i.projectId && !visible.get(i.memberId)?.has(i.projectId)) return;
      if (i.kind === 'time_off_requested') {
        if (!i.subjectMemberId) return;
        if (!(await reachesTimeOffOf(organizationId, member, i.subjectMemberId))) return;
      }
      const channels = resolveChannels(prefsById.get(i.memberId)!, i.kind);
      if (channels.inApp || channels.email) allowed.push(i);
    }),
  );
  if (allowed.length === 0) return [];

  await prisma.notification.createMany({
    data: allowed.map((i) => {
      const channels = resolveChannels(prefsById.get(i.memberId)!, i.kind);
      return {
        organizationId,
        memberId: i.memberId,
        kind: i.kind,
        issueId: i.issueId ?? null,
        projectId: i.projectId ?? null,
        actorId: i.actorId ?? null,
        subjectMemberId: i.subjectMemberId ?? null,
        data: (i.data ?? undefined) as Prisma.InputJsonValue | undefined,
        dedupeKey: i.dedupeKey,
        inApp: channels.inApp,
        byEmail: channels.email,
      };
    }),
    skipDuplicates: true,
  });

  // Read the rows back (new ones and ones a retried event had already made).
  const keys = new Set(allowed.map((i) => `${i.memberId}|${i.dedupeKey}`));
  const saved = (
    await prisma.notification.findMany({
      where: {
        organizationId,
        memberId: { in: [...new Set(allowed.map((i) => i.memberId))] },
        dedupeKey: { in: [...new Set(allowed.map((i) => i.dedupeKey))] },
      },
      select: { id: true, memberId: true, dedupeKey: true, kind: true, inApp: true, byEmail: true },
    })
  ).filter((r) => keys.has(`${r.memberId}|${r.dedupeKey}`));

  // An email per notification, unless the person chose a digest: then it waits for the digest.
  const emailRows = saved.filter((r) => r.byEmail && prefsById.get(r.memberId)?.digest === 'off');
  const deliveryOf = new Map<string, string>();
  if (emailRows.length > 0) {
    await prisma.notificationDelivery.createMany({
      data: emailRows.map((r) => ({ organizationId, notificationId: r.id })),
      skipDuplicates: true,
    });
    const deliveries = await prisma.notificationDelivery.findMany({
      where: { organizationId, notificationId: { in: emailRows.map((r) => r.id) }, status: 'pending' },
      select: { id: true, notificationId: true },
    });
    for (const d of deliveries) deliveryOf.set(d.notificationId, d.id);
  }

  const created: CreatedNotification[] = saved.map((r) => ({
    id: r.id,
    memberId: r.memberId,
    userId: memberById.get(r.memberId)!.userId,
    kind: r.kind as NotificationKind,
    inApp: r.inApp,
    deliveryId: deliveryOf.get(r.id) ?? null,
  }));

  // After the rows exist. A failure here is not fatal: the delivery sweep re-queues emails and the
  // web app polls on refocus.
  for (const c of created) {
    if (c.deliveryId) {
      const until = quietEndsAt(prefsById.get(c.memberId)!.quietHours, now);
      const delay = until ? until.getTime() - now.getTime() : 0;
      await enqueueNotificationEmail({ target: 'notification', id: c.deliveryId }, delay).catch((err) =>
        logger.warn({ err, deliveryId: c.deliveryId }, 'Could not queue notification email'),
      );
    }
    if (c.inApp) {
      await publishNotificationPush({
        organizationId,
        memberId: c.memberId,
        userId: c.userId,
        notificationId: c.id,
      }).catch((err) => logger.warn({ err }, 'Could not publish notification push'));
    }
  }
  return created;
}
