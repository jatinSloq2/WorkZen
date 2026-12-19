import type { Prisma } from '@prisma/client';
import { graceEndsAt } from '@work/shared';
import * as audit from '../audit/audit.service';
import * as repo from './billing.repository';
import type { SubscriptionRow } from './billing.repository';
import type { NormalizedEvent, ParsedWebhook } from './providers/types';

type Db = Prisma.TransactionClient;
type Update = Prisma.OrganizationSubscriptionUncheckedUpdateInput;

/** Set when a newly paid plan replaced an older provider subscription, which should now be cancelled. */
export type EventOutcome = { supersededProviderSubscriptionId?: string };

/**
 * Applies one verified, de-duplicated provider event to the stored subscription. Runs inside the
 * webhook's transaction, so everything here commits together with the event's processed_at.
 *
 * Rules that keep it safe to receive events twice, late, or out of order:
 *  - The organization is found by the provider's subscription id in OUR table. An organization id
 *    inside the payload is never trusted.
 *  - Events about the CURRENT provider subscription older than the newest one applied change
 *    nothing (payments are still recorded: they are facts).
 *  - The paid period only moves forward.
 *  - A failed payment starts the grace period once; more failures do not extend it.
 */
export async function applyEvent(
  tx: Db,
  parsed: ParsedWebhook,
  context: { provider: string; graceDays: number },
): Promise<EventOutcome> {
  const { event, occurredAt } = parsed;
  if (event.kind === 'ignored') return {};

  const found = await repo.findByProviderSubscriptionId(event.providerSubscriptionId, tx);
  if (!found) return {}; // not ours (or an older subscription we already replaced)

  await repo.lockSubscription(found.organizationId, tx);
  const sub = await repo.findSubscription(found.organizationId, tx);
  if (!sub) return {};

  const isPending = sub.pendingProviderSubscriptionId === event.providerSubscriptionId;
  const isCurrent = sub.providerSubscriptionId === event.providerSubscriptionId;
  if (!isPending && !isCurrent) return {};
  // Pending checkouts are a separate timeline: only events about the current subscription are ordered.
  const stale =
    isCurrent && sub.lastEventAt !== null && occurredAt.getTime() < sub.lastEventAt.getTime();

  switch (event.kind) {
    case 'payment_succeeded':
      return paymentSucceeded(tx, sub, event, { occurredAt, isPending, stale, provider: context.provider });
    case 'payment_failed':
      return paymentFailed(tx, sub, event, {
        occurredAt,
        isPending,
        stale,
        provider: context.provider,
        graceDays: context.graceDays,
      });
    case 'subscription_updated':
      return subscriptionUpdated(tx, sub, event, {
        occurredAt,
        isPending,
        stale,
        graceDays: context.graceDays,
      });
    case 'subscription_cancelled':
      if (isPending) {
        await clearPending(tx, sub);
        return {};
      }
      if (stale || sub.status === 'canceled') return {};
      await endSubscription(tx, sub, occurredAt, event.endedAt ?? occurredAt, 'provider_cancelled');
      return {};
  }
}

type Ctx = { occurredAt: Date; isPending: boolean; stale: boolean };

async function paymentSucceeded(
  tx: Db,
  sub: SubscriptionRow,
  event: Extract<NormalizedEvent, { kind: 'payment_succeeded' }>,
  ctx: Ctx & { provider: string },
): Promise<EventOutcome> {
  await repo.insertPayment(
    {
      organizationId: sub.organizationId,
      subscriptionId: sub.id,
      provider: ctx.provider,
      providerPaymentId: event.paymentId,
      providerInvoiceRef: event.invoiceRef,
      planCode: (ctx.isPending ? sub.pendingPlan?.code : sub.plan.code) ?? null,
      amountPaise: event.amountPaise,
      currency: event.currency,
      status: 'succeeded',
      paidAt: event.paidAt,
      failureReason: null,
      eventAt: ctx.occurredAt,
    },
    tx,
  );
  if (ctx.stale) return {};

  if (ctx.isPending) {
    return promote(tx, sub, ctx.occurredAt, event.periodStart, event.periodEnd);
  }

  const data: Update = { status: 'active', graceEndsAt: null, canceledAt: null };
  if (event.periodEnd && (!sub.currentPeriodEnd || event.periodEnd.getTime() > sub.currentPeriodEnd.getTime())) {
    data.currentPeriodStart = event.periodStart ?? sub.currentPeriodStart;
    data.currentPeriodEnd = event.periodEnd;
  }
  data.lastEventAt = newest(sub.lastEventAt, ctx.occurredAt);
  await repo.updateSubscription(sub.id, data, tx);
  return {};
}

async function paymentFailed(
  tx: Db,
  sub: SubscriptionRow,
  event: Extract<NormalizedEvent, { kind: 'payment_failed' }>,
  ctx: Ctx & { provider: string; graceDays: number },
): Promise<EventOutcome> {
  if (event.paymentId && event.amountPaise !== null) {
    await repo.insertPayment(
      {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        provider: ctx.provider,
        providerPaymentId: event.paymentId,
        providerInvoiceRef: null,
        planCode: (ctx.isPending ? sub.pendingPlan?.code : sub.plan.code) ?? null,
        amountPaise: event.amountPaise,
        currency: event.currency,
        status: 'failed',
        paidAt: null,
        failureReason: event.failureReason?.slice(0, 255) ?? null,
        eventAt: ctx.occurredAt,
      },
      tx,
    );
  }
  // A failed first payment of a new checkout changes nothing: the current plan stays as it is.
  if (ctx.isPending || ctx.stale) return {};
  await markPastDue(tx, sub, ctx.occurredAt, ctx.graceDays, event.failureReason);
  return {};
}

async function subscriptionUpdated(
  tx: Db,
  sub: SubscriptionRow,
  event: Extract<NormalizedEvent, { kind: 'subscription_updated' }>,
  ctx: Ctx & { graceDays: number },
): Promise<EventOutcome> {
  if (ctx.isPending) {
    if (event.status === 'active') {
      return promote(tx, sub, ctx.occurredAt, event.periodStart, event.periodEnd);
    }
    if (event.status === 'canceled') await clearPending(tx, sub);
    return {};
  }
  if (ctx.stale) return {};

  if (event.status === 'past_due') {
    await markPastDue(tx, sub, ctx.occurredAt, ctx.graceDays, null);
  } else if (event.status === 'canceled') {
    if (sub.status !== 'canceled') await endSubscription(tx, sub, ctx.occurredAt, ctx.occurredAt, 'provider_cancelled');
  } else if (event.status === 'active') {
    const data: Update = { status: 'active', graceEndsAt: null, canceledAt: null };
    if (event.periodEnd && (!sub.currentPeriodEnd || event.periodEnd.getTime() > sub.currentPeriodEnd.getTime())) {
      data.currentPeriodStart = event.periodStart ?? sub.currentPeriodStart;
      data.currentPeriodEnd = event.periodEnd;
    }
    data.lastEventAt = newest(sub.lastEventAt, ctx.occurredAt);
    await repo.updateSubscription(sub.id, data, tx);
  }
  return {};
}

/** The pending checkout was paid: it becomes the current subscription and its plan applies. */
async function promote(
  tx: Db,
  sub: SubscriptionRow,
  occurredAt: Date,
  periodStart: Date | null,
  periodEnd: Date | null,
): Promise<EventOutcome> {
  if (!sub.pendingPlanId || !sub.pendingProviderSubscriptionId || !sub.pendingPlan) return {};
  const superseded =
    sub.providerSubscriptionId && sub.providerSubscriptionId !== sub.pendingProviderSubscriptionId
      ? sub.providerSubscriptionId
      : undefined;
  await repo.updateSubscription(
    sub.id,
    {
      planId: sub.pendingPlanId,
      status: 'active',
      providerSubscriptionId: sub.pendingProviderSubscriptionId,
      pendingPlanId: null,
      pendingProviderSubscriptionId: null,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      graceEndsAt: null,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      // A new subscription starts its own timeline of events.
      lastEventAt: occurredAt,
    },
    tx,
  );
  await audit.record(tx, {
    organizationId: sub.organizationId,
    actorId: null,
    action: 'billing.plan_changed',
    resourceType: 'subscription',
    resourceId: sub.id,
    metadata: { from: sub.plan.code, to: sub.pendingPlan.code },
  });
  return superseded ? { supersededProviderSubscriptionId: superseded } : {};
}

async function clearPending(tx: Db, sub: SubscriptionRow) {
  await repo.updateSubscription(sub.id, { pendingPlanId: null, pendingProviderSubscriptionId: null }, tx);
}

/** Starts the grace period. A second failure inside it neither restarts nor extends it. */
async function markPastDue(
  tx: Db,
  sub: SubscriptionRow,
  occurredAt: Date,
  graceDays: number,
  reason: string | null,
) {
  if (sub.status === 'canceled') return; // an ended subscription is not revived by a failure
  const alreadyPastDue = sub.status === 'past_due' && sub.graceEndsAt !== null;
  const until = alreadyPastDue ? sub.graceEndsAt! : graceEndsAt(occurredAt, graceDays);
  await repo.updateSubscription(
    sub.id,
    {
      status: 'past_due',
      graceEndsAt: until,
      lastEventAt: newest(sub.lastEventAt, occurredAt),
    },
    tx,
  );
  if (!alreadyPastDue) {
    await audit.record(tx, {
      organizationId: sub.organizationId,
      actorId: null,
      action: 'billing.payment_failed',
      resourceType: 'subscription',
      resourceId: sub.id,
      metadata: { graceEndsAt: until.toISOString(), reason: reason?.slice(0, 120) ?? null },
    });
  }
}

/** The paid subscription is over. Data and members are untouched; only the member limit changes. */
export async function endSubscription(
  tx: Db,
  sub: SubscriptionRow,
  occurredAt: Date,
  endedAt: Date,
  reason: 'provider_cancelled' | 'grace_ended' | 'period_ended',
) {
  await repo.updateSubscription(
    sub.id,
    {
      status: 'canceled',
      canceledAt: endedAt,
      graceEndsAt: null,
      lastEventAt: newest(sub.lastEventAt, occurredAt),
    },
    tx,
  );
  await audit.record(tx, {
    organizationId: sub.organizationId,
    actorId: null,
    action: 'billing.subscription_ended',
    resourceType: 'subscription',
    resourceId: sub.id,
    metadata: { reason, plan: sub.plan.code },
  });
}

/** The later of two moments, so the "newest event applied" marker never moves back. */
const newest = (a: Date | null, b: Date): Date => (a && a.getTime() > b.getTime() ? a : b);
