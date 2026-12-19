import type { Plan } from '@prisma/client';
import {
  billingState,
  effectiveLimit,
  isOverLimit,
  type BillingOverviewDto,
  type CheckoutDto,
  type PaymentDto,
  type PaymentListQuery,
  type PlanCode,
  type PlanDto,
  type OrganizationSubscriptionDto,
  type UsageDto,
} from '@work/shared';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as limits from './billing.limits';
import * as repo from './billing.repository';
import type { SubscriptionRow } from './billing.repository';
import { getBilling, type ConfiguredBilling } from './providers';

const notConfigured = () => new AppError(503, 'BILLING_NOT_CONFIGURED', 'Billing is not configured');

/** Billing actions that need a payment provider stop here when there is none. */
function requireBilling(): ConfiguredBilling {
  const billing = getBilling();
  if (!billing) throw notConfigured();
  return billing;
}

export const toPlanDto = (p: Plan): PlanDto => ({
  code: p.code as PlanCode,
  name: p.name,
  monthlyPricePaise: p.monthlyPricePaise,
  memberLimit: p.memberLimit,
  selfServe: p.isPublic && p.monthlyPricePaise !== null && p.monthlyPricePaise > 0,
  position: p.position,
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const toSubscriptionDto = (s: SubscriptionRow): OrganizationSubscriptionDto => ({
  status: s.status,
  plan: toPlanDto(s.plan),
  currentPeriodStart: iso(s.currentPeriodStart),
  currentPeriodEnd: iso(s.currentPeriodEnd),
  cancelAtPeriodEnd: s.cancelAtPeriodEnd,
  graceEndsAt: iso(s.graceEndsAt),
  canceledAt: iso(s.canceledAt),
  pendingPlanCode: (s.pendingPlan?.code as PlanCode | undefined) ?? null,
});

/** The plans anyone in the workspace can see. */
export async function plans(): Promise<PlanDto[]> {
  return (await repo.listPlans()).map(toPlanDto);
}

/** The current plan, the usage against its limit, and one word for the banner. */
export async function overview(ctx: OrgContext): Promise<BillingOverviewDto> {
  const now = new Date();
  const sub = await limits.getOrCreateSubscription(prisma, ctx.organization.id);
  const free = await limits.freeLimit(prisma);
  const input = limits.limitInputOf(sub, free.limit);
  const limit = effectiveLimit(input, now);
  const { members, openInvitations, used } = await limits.countUsage(
    prisma,
    ctx.organization.id,
    now,
  );
  const usage: UsageDto = {
    members,
    openInvitations,
    used,
    limit,
    planLimit: sub.plan.memberLimit,
    atLimit: limit !== null && used >= limit,
    overLimit: isOverLimit(used, limit),
  };
  return {
    configured: getBilling() !== null,
    subscription: toSubscriptionDto(sub),
    usage,
    state: billingState({ ...input, planCode: sub.plan.code }, now),
    graceDays: env.BILLING_GRACE_DAYS,
  };
}

const providerPlanIdOf = (plan: Plan, provider: string): string | null => {
  const ids = plan.providerPlanIds;
  if (ids === null || typeof ids !== 'object' || Array.isArray(ids)) return null;
  const id = (ids as Record<string, unknown>)[provider];
  return typeof id === 'string' && id.length > 0 ? id : null;
};

/**
 * Starts a checkout for the signed-in owner's OWN organization. Nothing is charged here and the
 * plan does not change here: the owner pays at the provider, and the signed webhook then activates
 * the plan. The provider is called outside any transaction (it is slow and cannot be rolled back).
 */
export async function startCheckout(ctx: OrgContext, planCode: PlanCode): Promise<CheckoutDto> {
  const { provider } = requireBilling();
  const { organization, user } = ctx;

  const plan = await repo.findPlanByCode(planCode);
  if (!plan || !toPlanDto(plan).selfServe) {
    throw new AppError(409, 'PLAN_NOT_SELF_SERVE', 'That plan cannot be bought online. Contact us');
  }
  const sub = await limits.getOrCreateSubscription(prisma, organization.id);
  if (sub.plan.code === plan.code && sub.status !== 'canceled') {
    throw new AppError(409, 'ALREADY_ON_PLAN', `This workspace is already on the ${plan.name} plan`);
  }

  let customerId = sub.providerCustomerId;
  if (!customerId) {
    customerId = (
      await provider.createCustomer({
        organizationId: organization.id,
        organizationName: organization.name,
        contactName: user.name,
        contactEmail: user.email,
      })
    ).customerId;
  }
  const checkout = await provider.createSubscription({
    organizationId: organization.id,
    customerId,
    plan: {
      code: plan.code,
      name: plan.name,
      monthlyPricePaise: plan.monthlyPricePaise!,
      providerPlanId: providerPlanIdOf(plan, provider.name),
    },
  });

  const replacedCheckout = sub.pendingProviderSubscriptionId;
  await prisma.$transaction(async (tx) => {
    await repo.updateSubscription(
      sub.id,
      {
        provider: provider.name,
        providerCustomerId: customerId,
        pendingPlanId: plan.id,
        pendingProviderSubscriptionId: checkout.providerSubscriptionId,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'billing.checkout_started',
      resourceType: 'subscription',
      resourceId: sub.id,
      metadata: { from: sub.plan.code, to: plan.code },
    });
  });

  // An unpaid checkout that was replaced is closed at the provider. Best effort.
  if (replacedCheckout) {
    await provider
      .cancelSubscription(replacedCheckout, { atPeriodEnd: false })
      .catch((err: unknown) =>
        logger.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'Could not close a replaced checkout'),
      );
  }
  return { planCode, checkoutUrl: checkout.checkoutUrl };
}

/** Cancels at the end of the paid period. Nothing ends now: members and data stay, and so does the plan until then. */
export async function cancel(ctx: OrgContext): Promise<BillingOverviewDto> {
  const { provider } = requireBilling();
  const sub = await limits.getOrCreateSubscription(prisma, ctx.organization.id);
  if (!sub.providerSubscriptionId || sub.plan.code === 'free' || sub.status === 'canceled') {
    throw new AppError(409, 'NOTHING_TO_CANCEL', 'There is no paid subscription to cancel');
  }
  if (!sub.cancelAtPeriodEnd) {
    await provider.cancelSubscription(sub.providerSubscriptionId, { atPeriodEnd: true });
    await prisma.$transaction(async (tx) => {
      if ((await repo.setCancelAtPeriodEnd(sub.id, false, true, tx)) !== 1) return;
      await audit.record(tx, {
        organizationId: ctx.organization.id,
        actorId: ctx.user.id,
        action: 'billing.canceled',
        resourceType: 'subscription',
        resourceId: sub.id,
        metadata: { plan: sub.plan.code, endsAt: iso(sub.currentPeriodEnd) },
      });
    });
  }
  return overview(ctx);
}

/** Undoes a cancellation that has not taken effect yet. */
export async function resume(ctx: OrgContext): Promise<BillingOverviewDto> {
  const { provider } = requireBilling();
  const sub = await limits.getOrCreateSubscription(prisma, ctx.organization.id);
  if (!sub.providerSubscriptionId || sub.status === 'canceled' || !sub.cancelAtPeriodEnd) {
    throw new AppError(409, 'NOT_CANCELING', 'This subscription is not set to cancel');
  }
  await provider.resumeSubscription(sub.providerSubscriptionId);
  await prisma.$transaction(async (tx) => {
    if ((await repo.setCancelAtPeriodEnd(sub.id, true, false, tx)) !== 1) return;
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'billing.resumed',
      resourceType: 'subscription',
      resourceId: sub.id,
      metadata: { plan: sub.plan.code },
    });
  });
  return overview(ctx);
}

export async function listPayments(ctx: OrgContext, query: PaymentListQuery) {
  const { rows, total } = await repo.listPayments(
    ctx.organization.id,
    skipTake(query.page, query.pageSize),
  );
  const items: PaymentDto[] = rows.map((p) => ({
    id: p.id,
    amountPaise: p.amountPaise,
    currency: p.currency,
    status: p.status,
    paidAt: iso(p.paidAt),
    failureReason: p.failureReason,
    invoiceRef: p.providerInvoiceRef,
    planCode: p.planCode,
    createdAt: p.createdAt.toISOString(),
  }));
  return pageOf(items, total, query.page, query.pageSize);
}
