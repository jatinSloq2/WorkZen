import type { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { enqueueEmail } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { openIntegrationSecret } from '../../lib/integration-secrets';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import * as audit from '../audit/audit.service';
import { visibleProjects } from '../projects/projects.repository';
import { sign, transport } from './webhooks.send';

export const RETRY_MINUTES = [1, 5, 30, 120, 720];
export const PAUSE_AFTER_FAILURES = 20;
const BATCH = 25;
const LEASE_MS = 60_000;

export const secretContext = (organizationId: string, id: string) => `webhook:${organizationId}:${id}`;

/** Sends what is due. A suspended or switched-off workspace keeps its rows until it is back. */
export async function deliverDue(now = new Date()) {
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: 'pending',
      nextAttemptAt: { lte: now },
      subscription: {
        status: 'active',
        organization: { suspendedAt: null, webhookSettings: { enabled: true } },
      },
    },
    orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
    take: BATCH,
    include: { subscription: { include: { createdBy: { select: { id: true, role: true } } } } },
  });
  await Promise.all(
    due.map(async (row) => {
      // The claim: only one worker moves next_attempt_at from the value it read.
      const claimed = await prisma.webhookDelivery.updateMany({
        where: { id: row.id, status: 'pending', nextAttemptAt: row.nextAttemptAt },
        data: { nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
      });
      if (claimed.count === 1) {
        await attempt(row, now).catch((err) => logger.error({ err, deliveryId: row.id }, 'Webhook delivery crashed'));
      }
    }),
  );
  return { due: due.length };
}

type Row = Prisma.WebhookDeliveryGetPayload<{
  include: { subscription: { include: { createdBy: { select: { id: true; role: true } } } } };
}>;

/** Access is checked again now: the creator may have lost the project since the event. */
async function mayStillReceive(row: Row) {
  const creator = row.subscription.createdBy;
  if (!creator) return false;
  if (!row.projectId) return true;
  return Boolean(
    await prisma.project.findFirst({
      where: {
        AND: [{ id: row.projectId, organizationId: row.organizationId }, visibleProjects(creator.role, creator.id)],
      },
      select: { id: true },
    }),
  );
}

async function attempt(row: Row, now: Date) {
  const { subscription } = row;
  if (!subscription.secret || !(await mayStillReceive(row))) {
    await prisma.webhookDelivery.updateMany({
      where: { id: row.id },
      data: { status: 'failed', error: 'The subscription can no longer see this project' },
    });
    return;
  }
  const body = typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload);
  const timestamp = Math.floor(now.getTime() / 1000);
  const secret = openIntegrationSecret(subscription.secret, secretContext(row.organizationId, subscription.id));

  let status: number | null = null;
  let response: string | null = null;
  let error: string | null = null;
  try {
    const result = await transport.send(
      subscription.url,
      {
        'content-type': 'application/json',
        'user-agent': 'Workhuddle-Webhooks/1',
        'x-workhuddle-event': row.eventType,
        'x-workhuddle-event-id': row.eventId,
        'x-workhuddle-signature': `t=${timestamp},v1=${sign(secret, timestamp, body)}`,
      },
      body,
    );
    status = result.status;
    response = result.body.slice(0, 500);
    if (status < 200 || status >= 300) error = `The receiver answered ${status}`;
  } catch (err) {
    error = (err as Error).message.slice(0, 300);
  }

  const attempts = row.attempts + 1;
  const wait = RETRY_MINUTES[attempts - 1];
  await prisma.webhookDelivery.updateMany({
    where: { id: row.id },
    data: {
      attempts,
      responseStatus: status,
      responseBody: response,
      error,
      ...(error === null
        ? { status: 'delivered', deliveredAt: now }
        : wait === undefined
          ? { status: 'failed' }
          : { nextAttemptAt: new Date(now.getTime() + wait * 60_000) }),
    },
  });

  if (error === null) {
    await prisma.webhookSubscription.updateMany({ where: { id: subscription.id }, data: { consecutiveFailures: 0 } });
    return;
  }
  await prisma.webhookSubscription.updateMany({
    where: { id: subscription.id },
    data: { consecutiveFailures: { increment: 1 } },
  });
  await pauseIfBroken(row.organizationId, subscription.id);
}

async function pauseIfBroken(organizationId: string, id: string) {
  const paused = await prisma.$transaction(async (tx) => {
    const changed = await tx.webhookSubscription.updateMany({
      where: { id, organizationId, status: 'active', consecutiveFailures: { gte: PAUSE_AFTER_FAILURES } },
      data: { status: 'paused' },
    });
    if (changed.count !== 1) return false;
    await audit.record(tx, {
      organizationId,
      actorId: null,
      action: 'webhook.paused',
      resourceType: 'webhook',
      resourceId: id,
      metadata: { reason: 'repeated_failures' },
    });
    return true;
  });
  if (!paused) return;
  const sub = await prisma.webhookSubscription.findFirst({
    where: { id, organizationId },
    select: { name: true, createdBy: { select: { user: { select: { email: true } } } } },
  });
  if (!sub?.createdBy) return;
  await enqueueEmail({
    to: sub.createdBy.user.email,
    subject: `Webhook "${sub.name}" was paused`,
    ...layout(
      'Webhook paused',
      `"${sub.name}" failed ${PAUSE_AFTER_FAILURES} times in a row, so it was paused. Fix the receiver, then resume it.`,
      { label: 'Open Workhuddle', url: env.WEB_ORIGIN },
      'You get this because you created the webhook.',
    ),
  });
}

/** The log is kept for 30 days. */
export async function purgeDeliveries(now = new Date()) {
  const before = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return prisma.webhookDelivery.deleteMany({ where: { createdAt: { lt: before }, status: { not: 'pending' } } });
}
