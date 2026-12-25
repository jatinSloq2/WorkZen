import {
  NOTIFICATION_KIND_LABELS,
  UNSUBSCRIBE_TOKEN_TTL_DAYS,
  groupDigestItems,
  isQuietNow,
  quietEndsAt,
  resolveChannels,
  resolvePreferences,
  summarizeNotification,
  type DigestItem,
  type NotificationData,
  type NotificationKind,
} from '@work/shared';
import { env } from '../../config/env';
import { generateToken, hashToken } from '../../lib/crypto';
import { layout } from '../../lib/email-template';
import { prisma } from '../../lib/prisma';
import { isOrgSuspended } from '../../lib/suspension';
import { toDto } from './notifications.dto';
import { toStoredPreferences } from './notifications.fanout';
import * as repo from './notifications.repository';

/**
 * Sending the emails, from the worker. A delivery row is both the lock and the record:
 *
 *   pending -> sending (claimed, atomically, before the mail server is touched)
 *   sending -> sent                      the one success
 *   sending -> pending                   a failed attempt, will be retried by the queue
 *   sending -> dead                      the last attempt failed: the dead-letter state
 *   pending -> skipped                   not sent on purpose (access lost, email turned off, read)
 *
 * Because the claim is a compare-and-set, a retry, a duplicate job or a second worker cannot send
 * a delivery that is already sent or being sent. Access is checked again here, at send time: a
 * person who lost the project since the notification was made gets no email, and never a title.
 */

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  messageId: string;
};
export type SendMail = (mail: Mail) => Promise<void>;
export type AttemptInfo = { number: number; max: number };
export type DeliveryOutcome =
  | { status: 'sent' | 'skipped' | 'noop' }
  | { status: 'deferred'; until: Date };

/** A `sending` row older than this belonged to a worker that died, and may be claimed again. */
const STALE_SENDING_MS = 10 * 60 * 1000;

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 255);

async function mintUnsubscribeUrl(organizationId: string, memberId: string, target: string, now: Date) {
  const token = generateToken();
  await repo.createUnsubscribeToken({
    organizationId,
    memberId,
    target,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + UNSUBSCRIBE_TOKEN_TTL_DAYS * 86_400_000),
  });
  return `${env.WEB_ORIGIN}/unsubscribe?token=${encodeURIComponent(token)}`;
}

const mailHeaders = (unsubscribeUrl: string) => ({ 'List-Unsubscribe': `<${unsubscribeUrl}>` });

async function recipientOf(organizationId: string, memberId: string) {
  const member = await prisma.organizationMember.findFirst({
    where: { id: memberId, organizationId },
    select: {
      id: true,
      role: true,
      user: { select: { email: true, name: true, emailVerifiedAt: true } },
      organization: { select: { slug: true, name: true, timezone: true } },
      notificationPreference: true,
    },
  });
  if (!member) return null;
  return {
    ...member,
    prefs: resolvePreferences(
      toStoredPreferences(member.notificationPreference),
      member.organization.timezone,
    ),
  };
}

/** Moves a delivery or digest run to a final state without sending. */
async function finishWithoutSending(
  target: 'notification' | 'digest',
  id: string,
  reason: string,
): Promise<DeliveryOutcome> {
  const data = { status: 'skipped' as const, lastError: reason };
  if (target === 'notification') {
    await prisma.notificationDelivery.updateMany({ where: { id, status: { in: ['pending', 'sending'] } }, data });
  } else {
    await prisma.notificationDigestRun.updateMany({ where: { id, status: { in: ['pending', 'sending'] } }, data });
  }
  return { status: 'skipped' };
}

/** Compare-and-set `pending` (or a stale `sending`) to `sending`. False: someone else has it. */
async function claim(target: 'notification' | 'digest', id: string, now: Date): Promise<boolean> {
  const where = {
    id,
    OR: [
      { status: 'pending' as const },
      { status: 'sending' as const, updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    ],
  };
  const data = { status: 'sending' as const, attempts: { increment: 1 } };
  const res =
    target === 'notification'
      ? await prisma.notificationDelivery.updateMany({ where, data })
      : await prisma.notificationDigestRun.updateMany({ where, data });
  return res.count === 1;
}

/** After the mail server answered. A failure goes back to `pending`, or to `dead` after the last try. */
async function settle(
  target: 'notification' | 'digest',
  id: string,
  attempt: AttemptInfo,
  error: unknown | null,
  now: Date,
) {
  const data =
    error === null
      ? { status: 'sent' as const, sentAt: now, lastError: null }
      : {
          status: attempt.number >= attempt.max ? ('dead' as const) : ('pending' as const),
          lastError: short(error),
        };
  if (target === 'notification') await prisma.notificationDelivery.update({ where: { id }, data });
  else await prisma.notificationDigestRun.update({ where: { id }, data });
}

/** Called by the worker for the last failure of a job that never got as far as the claim. */
export async function markDeadIfStillPending(
  target: 'notification' | 'digest',
  id: string,
  error: unknown,
) {
  const data = { status: 'dead' as const, lastError: short(error) };
  const where = { id, status: { in: ['pending' as const, 'sending' as const] } };
  if (target === 'notification') await prisma.notificationDelivery.updateMany({ where, data });
  else await prisma.notificationDigestRun.updateMany({ where, data });
}

// ---------- One notification ----------

export async function deliverNotificationEmail(
  deliveryId: string,
  attempt: AttemptInfo,
  send: SendMail,
  now: Date = new Date(),
): Promise<DeliveryOutcome> {
  const delivery = await prisma.notificationDelivery.findUnique({ where: { id: deliveryId } });
  if (!delivery) return { status: 'noop' };
  const stale = delivery.updatedAt.getTime() < now.getTime() - STALE_SENDING_MS;
  if (delivery.status !== 'pending' && !(delivery.status === 'sending' && stale)) {
    return { status: 'noop' };
  }

  const recipientId = await prisma.notification.findFirst({
    where: { id: delivery.notificationId, organizationId: delivery.organizationId },
    select: { memberId: true, kind: true },
  });
  const recipient = recipientId
    ? await recipientOf(delivery.organizationId, recipientId.memberId)
    : null;
  if (!recipientId || !recipient) return finishWithoutSending('notification', deliveryId, 'recipient gone');
  // Platform admin: no email for a suspended workspace, except about its data export.
  if (recipientId.kind !== 'data_export' && (await isOrgSuspended(delivery.organizationId))) {
    return finishWithoutSending('notification', deliveryId, 'workspace suspended');
  }

  // Access, checked at send time.
  const row = await repo.findDeliverable(delivery.organizationId, recipient, delivery.notificationId);
  if (!row) return finishWithoutSending('notification', deliveryId, 'no access');

  const kind = row.kind as NotificationKind;
  if (!resolveChannels(recipient.prefs, kind).email) {
    return finishWithoutSending('notification', deliveryId, 'email turned off');
  }
  if (recipient.prefs.digest !== 'off') {
    return finishWithoutSending('notification', deliveryId, 'person chose a digest');
  }
  if (row.readAt) return finishWithoutSending('notification', deliveryId, 'already read');

  const until = quietEndsAt(recipient.prefs.quietHours, now);
  if (until) return { status: 'deferred', until };

  if (!(await claim('notification', deliveryId, now))) return { status: 'noop' };

  try {
    const dto = toDto(recipient.organization.slug, row);
    const unsubscribeUrl = await mintUnsubscribeUrl(delivery.organizationId, recipient.id, kind, now);
    const link = `${env.WEB_ORIGIN}${dto.href}`;
    const intro = dto.issue ? `${dto.issue.key}: ${dto.issue.title}` : recipient.organization.name;
    const mail: Mail = {
      to: recipient.user.email,
      subject: oneLine(`${dto.summary}${dto.issue ? ` (${dto.issue.key})` : ''}`),
      ...layout(
        dto.summary,
        intro,
        { label: 'Open', url: link },
        undefined,
        { label: `Stop ${NOTIFICATION_KIND_LABELS[kind].toLowerCase()} emails`, url: unsubscribeUrl },
      ),
      headers: mailHeaders(unsubscribeUrl),
      messageId: `<${deliveryId}@workhuddle.mail>`,
    };
    await send(mail);
  } catch (err) {
    await settle('notification', deliveryId, attempt, err, now);
    throw err;
  }
  await settle('notification', deliveryId, attempt, null, now);
  return { status: 'sent' };
}

// ---------- A digest ----------

export async function deliverDigestEmail(
  runId: string,
  attempt: AttemptInfo,
  send: SendMail,
  now: Date = new Date(),
): Promise<DeliveryOutcome> {
  const run = await prisma.notificationDigestRun.findUnique({ where: { id: runId } });
  if (!run) return { status: 'noop' };
  const stale = run.updatedAt.getTime() < now.getTime() - STALE_SENDING_MS;
  if (run.status !== 'pending' && !(run.status === 'sending' && stale)) return { status: 'noop' };

  if (await isOrgSuspended(run.organizationId)) return finishWithoutSending('digest', runId, 'workspace suspended');
  const recipient = await recipientOf(run.organizationId, run.memberId);
  if (!recipient) return finishWithoutSending('digest', runId, 'recipient gone');

  if (recipient.prefs.digest === 'off') {
    // The person turned the digest off after it was made: give the items back, send nothing.
    await prisma.notification.updateMany({ where: { digestRunId: runId }, data: { digestRunId: null } });
    return finishWithoutSending('digest', runId, 'digest turned off');
  }
  if (isQuietNow(recipient.prefs.quietHours, now)) {
    return { status: 'deferred', until: quietEndsAt(recipient.prefs.quietHours, now)! };
  }

  // Access, checked at send time: what the person can no longer open is left out, and a digest
  // with nothing left is not sent.
  const rows = await repo.listDigestItems(run.organizationId, recipient, runId);
  if (rows.length === 0) return finishWithoutSending('digest', runId, 'nothing left to say');

  if (!(await claim('digest', runId, now))) return { status: 'noop' };

  try {
    const slug = recipient.organization.slug;
    const items: DigestItem[] = rows.map((r) => {
      const dto = toDto(slug, r);
      return {
        kind: dto.kind,
        summary: summarizeNotification(dto.kind, (r.data ?? null) as NotificationData | null, dto.actor?.name ?? null),
        issueKey: dto.issue?.key ?? null,
        issueTitle: dto.issue?.title ?? null,
        href: dto.href,
        createdAt: dto.createdAt,
      };
    });
    const groups = groupDigestItems(items);
    const unsubscribeUrl = await mintUnsubscribeUrl(run.organizationId, recipient.id, 'digest', now);
    const lines = groups.flatMap((g) => [
      '',
      `${g.label} (${g.total})`,
      ...g.items.map(
        (i) => `- ${i.issueKey ? `${i.issueKey} ${i.issueTitle}: ` : ''}${i.summary}\n  ${env.WEB_ORIGIN}${i.href}`,
      ),
      ...(g.more > 0 ? [`  and ${g.more} more in your inbox`] : []),
    ]);
    const heading = `${rows.length} unread ${rows.length === 1 ? 'notification' : 'notifications'}`;
    const base = layout(
      heading,
      `Your ${run.frequency} summary for ${recipient.organization.name}.`,
      { label: 'Open your inbox', url: `${env.WEB_ORIGIN}/w/${slug}` },
      undefined,
      { label: 'Stop these summaries', url: unsubscribeUrl },
    );
    // layout() holds one paragraph of text; the grouped lines follow it, in both parts.
    const listText = lines.join('\n');
    const listHtml = groups
      .map(
        (g) =>
          `<p style="margin:16px 0 4px;font-weight:700">${escapeHtml(g.label)} (${g.total})</p><ul style="margin:0;padding-left:18px;line-height:1.5">${g.items
            .map(
              (i) =>
                `<li><a href="${escapeHtml(env.WEB_ORIGIN + i.href)}">${escapeHtml(
                  `${i.issueKey ? `${i.issueKey} ${i.issueTitle}: ` : ''}${i.summary}`,
                )}</a></li>`,
            )
            .join('')}${g.more > 0 ? `<li>and ${g.more} more in your inbox</li>` : ''}</ul>`,
      )
      .join('');
    await send({
      to: recipient.user.email,
      subject: oneLine(`${heading} in ${recipient.organization.name}`),
      text: base.text.replace('\n\nOpen your inbox', `\n${listText}\n\nOpen your inbox`),
      html: base.html.replace('<p><a href=', `${listHtml}<p><a href=`),
      headers: mailHeaders(unsubscribeUrl),
      messageId: `<${runId}@workhuddle.mail>`,
    });
  } catch (err) {
    await settle('digest', runId, attempt, err, now);
    throw err;
  }
  await settle('digest', runId, attempt, null, now);
  return { status: 'sent' };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The sweep: deliveries whose job was never queued (Redis was down) are queued again. */
export async function listStuckDeliveries(olderThanMs: number, now: Date = new Date(), limit = 200) {
  const cutoff = new Date(now.getTime() - olderThanMs);
  const [notifications, digests] = await Promise.all([
    prisma.notificationDelivery.findMany({
      where: { status: 'pending', createdAt: { lt: cutoff } },
      select: { id: true },
      take: limit,
    }),
    prisma.notificationDigestRun.findMany({
      where: { status: 'pending', createdAt: { lt: cutoff } },
      select: { id: true },
      take: limit,
    }),
  ]);
  return {
    notifications: notifications.map((d) => d.id),
    digests: digests.map((d) => d.id),
  };
}
