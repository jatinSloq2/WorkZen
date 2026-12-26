import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AppError, fieldError } from '../../lib/errors';
import { sealIntegrationSecret } from '../../lib/integration-secrets';
import { prisma } from '../../lib/prisma';
import { assertSafeUrl } from '../../lib/safe-url';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { visibleProjects } from '../projects/projects.repository';
import { readEvents } from './webhooks.capture';
import { secretContext } from './webhooks.deliver';
import type { CreateWebhookInput, UpdateWebhookInput } from './webhooks.schemas';

const MAX_PER_ORGANIZATION = 20;
const notFound = () => new AppError(404, 'WEBHOOK_NOT_FOUND', 'Webhook not found');

const include = {
  createdBy: { select: { id: true, user: { select: { name: true } } } },
  project: { select: { id: true, key: true, name: true } },
} satisfies Prisma.WebhookSubscriptionInclude;
type Row = Prisma.WebhookSubscriptionGetPayload<{ include: typeof include }>;

/** Never includes the signing secret. */
const toDto = (row: Row) => ({
  id: row.id,
  name: row.name,
  url: row.url,
  events: readEvents(row.events),
  project: row.project,
  status: row.status,
  consecutiveFailures: row.consecutiveFailures,
  createdBy: row.createdBy ? { id: row.createdBy.id, name: row.createdBy.user.name } : null,
  createdAt: row.createdAt.toISOString(),
});

async function load(ctx: OrgContext, id: string) {
  const row = await prisma.webhookSubscription.findFirst({
    where: { id, organizationId: ctx.organization.id },
    include,
  });
  if (!row) throw notFound();
  return row;
}

/** Audit entries name the receiving host only: a webhook URL often contains a secret. */
const record = (
  db: Prisma.TransactionClient,
  ctx: OrgContext,
  action: 'webhook.created' | 'webhook.updated' | 'webhook.paused' | 'webhook.resumed' | 'webhook.deleted',
  row: { id: string; name: string; url: string },
) =>
  audit.record(db, {
    organizationId: ctx.organization.id,
    actorId: ctx.user.id,
    action,
    resourceType: 'webhook',
    resourceId: row.id,
    metadata: { name: row.name, host: new URL(row.url).host },
  });

export async function getSettings(ctx: OrgContext) {
  const row = await prisma.webhookSettings.findUnique({ where: { organizationId: ctx.organization.id } });
  return { enabled: row?.enabled ?? false };
}

export async function saveSettings(ctx: OrgContext, enabled: boolean) {
  const organizationId = ctx.organization.id;
  if ((await getSettings(ctx)).enabled === enabled) return { enabled };
  await prisma.$transaction(async (tx) => {
    await tx.webhookSettings.upsert({
      where: { organizationId },
      create: { organizationId, enabled },
      update: { enabled },
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'webhook.settings_changed',
      resourceType: 'webhook',
      metadata: { enabled },
    });
  });
  return { enabled };
}

export async function list(ctx: OrgContext) {
  const rows = await prisma.webhookSubscription.findMany({
    where: { organizationId: ctx.organization.id },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include,
  });
  return rows.map(toDto);
}

export async function create(ctx: OrgContext, input: CreateWebhookInput) {
  const organizationId = ctx.organization.id;
  if (!(await getSettings(ctx)).enabled) throw new AppError(409, 'WEBHOOKS_OFF', 'Turn webhooks on first');
  if ((await prisma.webhookSubscription.count({ where: { organizationId } })) >= MAX_PER_ORGANIZATION) {
    throw new AppError(409, 'TOO_MANY_WEBHOOKS', `A workspace can have ${MAX_PER_ORGANIZATION} webhooks`);
  }
  if (input.projectId) {
    const project = await prisma.project.findFirst({
      where: {
        AND: [{ id: input.projectId, organizationId }, visibleProjects(ctx.membership.role, ctx.membership.id)],
      },
      select: { id: true },
    });
    if (!project) throw fieldError(422, 'VALIDATION_FAILED', 'projectId', 'Choose a project');
  }
  await assertSafeUrl(input.url);

  const id = randomUUID();
  const secret = `whsec_${randomBytes(32).toString('base64url')}`;
  const sealed = sealIntegrationSecret(secret, secretContext(organizationId, id));
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.webhookSubscription.create({
      data: {
        id,
        organizationId,
        createdById: ctx.membership.id,
        name: input.name,
        url: input.url,
        events: input.events,
        projectId: input.projectId ?? null,
        secret: sealed,
      },
      include,
    });
    await record(tx, ctx, 'webhook.created', created);
    return created;
  });
  // The only time the secret is ever returned.
  return { webhook: toDto(row), secret };
}

export async function update(ctx: OrgContext, id: string, input: UpdateWebhookInput) {
  await load(ctx, id);
  if (input.url !== undefined) await assertSafeUrl(input.url);
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.webhookSubscription.update({ where: { id }, data: input, include });
    await record(tx, ctx, 'webhook.updated', updated);
    return updated;
  });
  return toDto(row);
}

export async function setPaused(ctx: OrgContext, id: string, paused: boolean) {
  const found = await load(ctx, id);
  if (found.status === 'disabled') {
    throw new AppError(409, 'WEBHOOK_DISABLED', 'Its creator left. Delete it and create it again');
  }
  const status = paused ? 'paused' : 'active';
  if (found.status === status) return toDto(found);
  await prisma.$transaction(async (tx) => {
    await tx.webhookSubscription.updateMany({
      where: { id, organizationId: ctx.organization.id },
      data: { status, consecutiveFailures: 0 },
    });
    await record(tx, ctx, paused ? 'webhook.paused' : 'webhook.resumed', found);
  });
  return toDto({ ...found, status, consecutiveFailures: 0 });
}

export async function remove(ctx: OrgContext, id: string) {
  const found = await load(ctx, id);
  await prisma.$transaction(async (tx) => {
    await tx.webhookSubscription.deleteMany({ where: { id, organizationId: ctx.organization.id } });
    await record(tx, ctx, 'webhook.deleted', found);
  });
}

/** The last 100, newest first. */
export async function deliveries(ctx: OrgContext, id: string) {
  await load(ctx, id);
  const rows = await prisma.webhookDelivery.findMany({
    where: { organizationId: ctx.organization.id, subscriptionId: id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    eventId: r.eventId,
    type: r.eventType,
    status: r.status,
    attempts: r.attempts,
    responseStatus: r.responseStatus,
    responseBody: r.responseBody,
    error: r.error,
    nextAttemptAt: r.status === 'pending' ? r.nextAttemptAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function sendTest(ctx: OrgContext, id: string) {
  const found = await load(ctx, id);
  if (found.status !== 'active') throw new AppError(409, 'WEBHOOK_NOT_ACTIVE', 'Resume the webhook first');
  const organizationId = ctx.organization.id;
  const waiting = await prisma.webhookDelivery.count({
    where: { organizationId, subscriptionId: id, eventType: 'ping', status: 'pending' },
  });
  if (waiting > 0) throw new AppError(409, 'TEST_PENDING', 'A test event is already on its way');
  const eventId = randomUUID();
  await prisma.webhookDelivery.create({
    data: {
      organizationId,
      subscriptionId: id,
      eventId,
      eventType: 'ping',
      payload: { id: eventId, type: 'ping', createdAt: new Date().toISOString(), organizationId },
    },
  });
  return { eventId };
}
