/** The daily unread email: from 08:00 in the workspace's time zone, names of chats only. */
import { env } from '../../config/env';
import { enqueueEmail } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import * as chat from './chat.service';

function local(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

export async function sendChatDigests(now = new Date()) {
  const rows = await prisma.chatDigest.findMany({
    include: { member: { include: { user: true, organization: true } } },
  });
  let sent = 0;
  for (const row of rows) {
    const { user, organization, ...membership } = row.member;
    if (organization.suspendedAt) continue;
    const { date, hour } = local(now, organization.timezone);
    if (hour < 8 || row.lastSentOn === date) continue;
    // Claimed first, so two workers cannot send the same day twice.
    const claimed = await prisma.chatDigest.updateMany({
      where: {
        organizationId: row.organizationId,
        memberId: row.memberId,
        OR: [{ lastSentOn: null }, { lastSentOn: { not: date } }],
      },
      data: { lastSentOn: date },
    });
    if (claimed.count !== 1) continue;
    try {
      const all = await chat.list({ user, organization, membership });
      const unread = all.filter((c) => c.unread > 0 && !c.muted);
      if (unread.length === 0) continue;
      const total = unread.reduce((sum, c) => sum + c.unread, 0);
      await enqueueEmail({
        to: user.email,
        subject: `${total} unread ${total === 1 ? 'message' : 'messages'} in "${organization.name}"`,
        ...layout(
          'Unread chat messages',
          unread.map((c) => `${c.title}: ${c.unread}`).join(', '),
          { label: 'Open chat', url: `${env.WEB_ORIGIN}/w/${organization.slug}/chat` },
          'You asked for this once a day. Turn it off on the Chat screen.',
        ),
      });
      sent += 1;
    } catch (err) {
      logger.warn({ err, memberId: row.memberId }, 'Could not send chat digest');
    }
  }
  return { sent };
}
