import { env } from '../../config/env';
import { enqueueEmail } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import * as integrations from '../integrations/integrations.service';
import { slack, SlackError } from './slack.client';

const RETRY_MINUTES = [1, 5, 30];
const REVOKED = ['token_revoked', 'invalid_auth', 'account_inactive', 'not_authed'];
const CHANNEL = ['channel_not_found', 'is_archived', 'not_in_channel'];

async function tellOwners(organizationId: string, message: string) {
  const owners = await prisma.organizationMember.findMany({
    where: { organizationId, role: 'owner' },
    select: { user: { select: { email: true } }, organization: { select: { name: true } } },
  });
  for (const owner of owners) {
    await enqueueEmail({
      to: owner.user.email,
      subject: `Slack needs attention in "${owner.organization.name}"`,
      ...layout(
        'Slack needs attention',
        message,
        { label: 'Open Workhuddle', url: env.WEB_ORIGIN },
        'You get this because you own the workspace.',
      ),
    });
  }
}

/** Posts what is due. A suspended or switched-off workspace posts nothing. */
export async function deliverSlack(now = new Date()) {
  const due = await prisma.slackMessage.findMany({
    where: { status: 'pending', nextAttemptAt: { lte: now } },
    orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
    take: 20,
    include: { link: true },
  });
  for (const row of due) {
    // The claim: only one worker moves next_attempt_at from the value it read.
    const claimed = await prisma.slackMessage.updateMany({
      where: { id: row.id, status: 'pending', nextAttemptAt: row.nextAttemptAt },
      data: { nextAttemptAt: new Date(now.getTime() + 5 * 60_000) },
    });
    if (claimed.count !== 1) continue;
    const connection = await integrations.usableConnection(
      row.organizationId,
      row.link.connectionId,
    );
    if (!connection?.secret) continue;

    try {
      let text = row.text;
      if (row.targetMemberId) {
        const member = await prisma.organizationMember.findFirst({
          where: { id: row.targetMemberId, organizationId: row.organizationId },
          select: { user: { select: { email: true, emailVerifiedAt: true } } },
        });
        const id = member?.user.emailVerifiedAt
          ? await slack.userByEmail(connection.secret, member.user.email)
          : null;
        if (id) text = `${text} (<@${id}>)`;
      }
      await slack.post(connection.secret, row.link.channelId, text);
      await prisma.slackMessage.updateMany({ where: { id: row.id }, data: { status: 'sent' } });
      await integrations.recordUse(row.organizationId, connection.id);
      if (row.link.lastError) {
        await prisma.slackChannelLink.updateMany({
          where: { projectId: row.projectId },
          data: { lastError: null },
        });
      }
    } catch (err) {
      const code = err instanceof SlackError ? err.code : 'network';
      const wait = RETRY_MINUTES[row.attempts];
      const permanent = REVOKED.includes(code) || CHANNEL.includes(code) || wait === undefined;
      await prisma.slackMessage.updateMany({
        where: { id: row.id },
        data: permanent
          ? { status: 'failed', attempts: row.attempts + 1 }
          : {
              attempts: row.attempts + 1,
              nextAttemptAt: new Date(now.getTime() + wait * 60_000),
            },
      });
      logger.warn({ code, projectId: row.projectId }, 'Slack message not posted');
      if (REVOKED.includes(code)) {
        await integrations.recordError(row.organizationId, connection.id, `Slack refused: ${code}`);
        await tellOwners(row.organizationId, 'Slack no longer accepts the connection. Connect it again.');
      } else if (CHANNEL.includes(code)) {
        // One channel's problem does not stop the other projects. Told once, not per message.
        const first = await prisma.slackChannelLink.updateMany({
          where: { projectId: row.projectId, lastError: null },
          data: { lastError: code },
        });
        if (first.count > 0) {
          await tellOwners(
            row.organizationId,
            `Messages cannot be posted to #${row.link.channelName}. Invite the app or choose another channel.`,
          );
        }
      }
    }
  }
  return { due: due.length };
}

export const purgeSlack = (now = new Date()) =>
  prisma.slackMessage.deleteMany({
    where: {
      status: { not: 'pending' },
      createdAt: { lt: new Date(now.getTime() - 7 * 24 * 60 * 60_000) },
    },
  });
