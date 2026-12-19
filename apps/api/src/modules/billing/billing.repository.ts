import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const withPlans = { plan: true, pendingPlan: true } as const;
export type SubscriptionRow = Prisma.OrganizationSubscriptionGetPayload<{
  include: typeof withPlans;
}>;

// ---------- Plans (global) ----------

export const listPlans = (db: Db = prisma) =>
  db.plan.findMany({ where: { isPublic: true }, orderBy: [{ position: 'asc' }, { code: 'asc' }] });

export const findPlanByCode = (code: string, db: Db = prisma) =>
  db.plan.findUnique({ where: { code } });

// ---------- Subscriptions (one per organization) ----------

export const findSubscription = (organizationId: string, db: Db = prisma) =>
  db.organizationSubscription.findUnique({ where: { organizationId }, include: withPlans });

export const createFreeSubscription = (organizationId: string, planId: string, db: Db = prisma) =>
  db.organizationSubscription.create({ data: { organizationId, planId, status: 'active' } });

/** Finds the row whose current or pending provider subscription id this is. */
export const findByProviderSubscriptionId = (providerSubscriptionId: string, db: Db = prisma) =>
  db.organizationSubscription.findFirst({
    where: {
      OR: [{ providerSubscriptionId }, { pendingProviderSubscriptionId: providerSubscriptionId }],
    },
    select: { id: true, organizationId: true },
  });

/**
 * Takes a row lock on the organization's subscription until the transaction ends. Adding members
 * and applying provider events for one organization then happen one at a time.
 */
export const lockSubscription = (organizationId: string, db: Db) =>
  db.$queryRaw`SELECT id FROM subscriptions WHERE organization_id = ${organizationId} FOR UPDATE`;

export const updateSubscription = (
  id: string,
  data: Prisma.OrganizationSubscriptionUncheckedUpdateInput,
  db: Db = prisma,
) => db.organizationSubscription.update({ where: { id }, data });

/** Update only if the flag still has the value the caller saw. Returns how many rows changed. */
export const setCancelAtPeriodEnd = async (
  id: string,
  from: boolean,
  to: boolean,
  db: Db = prisma,
) =>
  (
    await db.organizationSubscription.updateMany({
      where: { id, cancelAtPeriodEnd: from },
      data: { cancelAtPeriodEnd: to },
    })
  ).count;

// ---------- Usage ----------

export const countMembers = (organizationId: string, db: Db = prisma) =>
  db.organizationMember.count({ where: { organizationId } });

/**
 * Invitations that can still be accepted (not accepted, not revoked, not expired).
 * `replacingEmail`: inviting that address again replaces its open invitation, so it is not counted.
 * `excludeInvitationId`: the invitation being accepted turns into a member, so it is not counted.
 */
export const countOpenInvitations = (
  organizationId: string,
  now: Date,
  exclude: { replacingEmail?: string; excludeInvitationId?: string } = {},
  db: Db = prisma,
) =>
  db.invitation.count({
    where: {
      organizationId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
      ...(exclude.excludeInvitationId ? { id: { not: exclude.excludeInvitationId } } : {}),
      ...(exclude.replacingEmail ? { email: { not: exclude.replacingEmail } } : {}),
    },
  });

// ---------- Payments (append-only) ----------

export const listPayments = async (
  organizationId: string,
  paging: { skip: number; take: number },
) => {
  const where = { organizationId };
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paging,
    }),
    prisma.payment.count({ where }),
  ]);
  return { rows, total };
};

const MAX_INT32 = 2_147_483_647;

/**
 * Inserts a payment. The same provider payment and status twice is stored once.
 *
 * skipDuplicates makes this INSERT IGNORE, and MySQL then turns an out-of-range value into a
 * silently clamped one instead of an error. So the amount is checked here: a bad amount must fail
 * the whole event (rolled back, answered 500, retried) and never be stored as a wrong number.
 */
export const insertPayment = (data: Prisma.PaymentUncheckedCreateInput, db: Db) => {
  const amount = data.amountPaise;
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_INT32) {
    throw new Error('Payment amount is not a valid amount in paise');
  }
  return db.payment.createMany({ data: [data], skipDuplicates: true });
};

// ---------- Webhook events ----------

export const insertWebhookEvent = (
  data: { provider: string; providerEventId: string; type: string; payload: Prisma.InputJsonValue },
  db: Db = prisma,
) => db.webhookEvent.create({ data });

export const findWebhookEvent = (provider: string, providerEventId: string, db: Db = prisma) =>
  db.webhookEvent.findUnique({ where: { provider_providerEventId: { provider, providerEventId } } });

export const lockWebhookEvent = (id: string, db: Db) =>
  db.$queryRaw`SELECT id FROM webhook_events WHERE id = ${id} FOR UPDATE`;

export const markEventProcessed = (id: string, now: Date, db: Db) =>
  db.webhookEvent.update({ where: { id }, data: { processedAt: now, error: null } });

export const markEventError = (id: string, error: string, db: Db = prisma) =>
  db.webhookEvent.update({ where: { id }, data: { error: error.slice(0, 500) } });
