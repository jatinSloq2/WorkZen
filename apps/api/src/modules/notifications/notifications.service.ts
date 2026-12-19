import type { Prisma } from '@prisma/client';
import {
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_KINDS,
  mergeKindOverrides,
  resolvePreferences,
  type NotificationKind,
  type NotificationListQuery,
  type NotificationPageDto,
  type NotificationPreferencesDto,
  type UnsubscribeResultDto,
  type UpdateNotificationPreferencesInput,
} from '@work/shared';
import { hashToken } from '../../lib/crypto';
import { AppError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { toDto } from './notifications.dto';
import { toStoredPreferences } from './notifications.fanout';
import * as repo from './notifications.repository';

/** Every read and write here is for the signed-in person's own rows, inside their organization. */

const viewerOf = (ctx: OrgContext) => ({ id: ctx.membership.id, role: ctx.membership.role });
const notFound = () => new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');

export async function list(ctx: OrgContext, query: NotificationListQuery): Promise<NotificationPageDto> {
  const viewer = viewerOf(ctx);
  const { skip, take } = skipTake(query.page, query.pageSize);
  const [{ rows, total }, unread] = await Promise.all([
    repo.listInbox(ctx.organization.id, viewer, query.filter === 'unread', skip, take),
    repo.countUnread(ctx.organization.id, viewer),
  ]);
  const items = rows.map((r) => toDto(ctx.organization.slug, r));
  return { ...pageOf(items, total, query.page, query.pageSize), unread };
}

export async function unreadCount(ctx: OrgContext) {
  return { unread: await repo.countUnread(ctx.organization.id, viewerOf(ctx)) };
}

/** A row the person may no longer read is "not found", the same as a row that is not theirs. */
export async function markRead(ctx: OrgContext, id: string) {
  const viewer = viewerOf(ctx);
  const row = await repo.findReadable(ctx.organization.id, viewer, id);
  if (!row) throw notFound();
  if (!row.readAt) await repo.markRead(ctx.organization.id, viewer.id, id, new Date());
  return { unread: await repo.countUnread(ctx.organization.id, viewer) };
}

export async function markAllRead(ctx: OrgContext) {
  const viewer = viewerOf(ctx);
  await repo.markAllRead(ctx.organization.id, viewer.id, new Date());
  return { unread: await repo.countUnread(ctx.organization.id, viewer) };
}

// ---------- Preferences ----------

const toPreferencesDto = (
  row: Parameters<typeof toStoredPreferences>[0],
  organizationTimezone: string,
): NotificationPreferencesDto => ({
  ...resolvePreferences(toStoredPreferences(row), organizationTimezone),
  organizationTimezone,
});

export async function getPreferences(ctx: OrgContext) {
  const row = await repo.findPreference(ctx.organization.id, ctx.membership.id);
  return toPreferencesDto(row, ctx.organization.timezone);
}

export async function updatePreferences(ctx: OrgContext, input: UpdateNotificationPreferencesInput) {
  const row = await prisma.$transaction(async (tx) => {
    const current = await repo.findPreference(ctx.organization.id, ctx.membership.id, tx);
    const data: Parameters<typeof repo.upsertPreference>[2] = {};
    if (input.kinds) {
      const merged = mergeKindOverrides(
        (current?.kinds ?? null) as Parameters<typeof mergeKindOverrides>[0],
        input.kinds,
      );
      data.kinds = merged as Prisma.InputJsonValue;
    }
    if (input.quietHours) {
      data.quietEnabled = input.quietHours.enabled;
      data.quietStart = input.quietHours.start;
      data.quietEnd = input.quietHours.end;
      data.timezone = input.quietHours.timezone;
    } else if (!current) {
      data.timezone = ctx.organization.timezone;
    }
    if (input.digest) data.digest = input.digest;
    return repo.upsertPreference(ctx.organization.id, ctx.membership.id, data, tx);
  });
  return toPreferencesDto(row, ctx.organization.timezone);
}

// ---------- Unsubscribe link (no login) ----------

/**
 * The link in an email. The token is single use and random; only its hash is stored. Spending it
 * and applying the change happen in one transaction, so a token that is spent always changed
 * something, and a second try finds nothing.
 */
export async function unsubscribeWithToken(token: string): Promise<UnsubscribeResultDto> {
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const spent = await repo.spendUnsubscribeToken(hashToken(token), now, tx);
    if (!spent) return null;
    const member = await tx.organizationMember.findFirst({
      where: { id: spent.memberId, organizationId: spent.organizationId },
      select: { organization: { select: { timezone: true } } },
    });
    if (!member) return null;
    const current = await repo.findPreference(spent.organizationId, spent.memberId, tx);
    if (spent.target === 'digest') {
      await repo.upsertPreference(
        spent.organizationId,
        spent.memberId,
        { digest: 'off', ...(current ? {} : { timezone: member.organization.timezone }) },
        tx,
      );
      return { target: 'digest' as const, label: 'Summary emails' };
    }
    if (!(NOTIFICATION_KINDS as readonly string[]).includes(spent.target)) return null;
    const kind = spent.target as NotificationKind;
    const merged = mergeKindOverrides((current?.kinds ?? null) as Parameters<typeof mergeKindOverrides>[0], {
      [kind]: { email: false },
    });
    await repo.upsertPreference(
      spent.organizationId,
      spent.memberId,
      {
        kinds: merged as Prisma.InputJsonValue,
        ...(current ? {} : { timezone: member.organization.timezone }),
      },
      tx,
    );
    return { target: kind, label: NOTIFICATION_KIND_LABELS[kind] };
  });
  if (!result) {
    throw new AppError(400, 'INVALID_TOKEN', 'This link is not valid, has expired, or was already used');
  }
  return result;
}
