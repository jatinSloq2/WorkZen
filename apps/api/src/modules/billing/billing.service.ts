import { Prisma } from '@prisma/client';
import { CYCLES, type BillingDto, type Cycle, type PlanDto, type PlanInput } from '@work/shared';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { quote, type Held } from './pricing';
import { paymentsEnabled } from './razorpay';
import { termsOf, type Terms } from './terms';

const DAY_MS = 86_400_000;

const UNLIMITED: PlanDto = {
  id: '',
  code: 'unlimited',
  name: 'Unlimited',
  description: '',
  priceMonthly: null,
  priceQuarterly: null,
  priceYearly: null,
  currency: 'INR',
  maxMembers: null,
  maxProjects: null,
  trialDays: null,
  active: true,
  organizationId: null,
};

/** The workspace's plan. Without a row it is on the trial, counted from the day it was created. */
async function current(organizationId: string) {
  const sub = await prisma.orgSubscription.findUnique({ where: { organizationId } });
  // If the plan rows are missing, do not block anyone.
  let plan: PlanDto =
    (await prisma.plan.findUnique({ where: sub ? { id: sub.planId } : { code: 'trial' } })) ??
    UNLIMITED;
  let endsAt = sub?.trialEndsAt ?? null;
  if (!sub && plan.trialDays) {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    endsAt = new Date(org.createdAt.getTime() + plan.trialDays * DAY_MS);
  }
  // The limits they bought win over later edits to the plan.
  if (sub?.terms) plan = { ...plan, ...(sub.terms as Terms) };
  // A paid period that ran out drops to the free plan instead of blocking the workspace.
  const paidUntil = sub?.paidUntil ?? null;
  if (paidUntil && paidUntil < new Date()) {
    plan = (await prisma.plan.findUnique({ where: { code: 'trial' } })) ?? UNLIMITED;
    endsAt = null;
  }
  return { plan, endsAt, paidUntil, expired: !!endsAt && endsAt < new Date() };
}

const countMembers = (organizationId: string) =>
  prisma.organizationMember.count({ where: { organizationId } });
const countProjects = (organizationId: string) =>
  prisma.project.count({ where: { organizationId, archivedAt: null } });

/**
 * Throws when one more member or project would not fit. Pending invitations hold a seat when
 * inviting; `ignoreEmail` is the address being re-invited, which already holds one.
 */
export async function assertWithinLimit(
  organizationId: string,
  kind: 'members' | 'projects',
  invite?: { ignoreEmail: string },
) {
  const { plan, expired } = await current(organizationId);
  if (expired) {
    throw new AppError(402, 'TRIAL_ENDED', 'Your free trial has ended. Choose a plan to continue.');
  }
  const max = kind === 'members' ? plan.maxMembers : plan.maxProjects;
  if (max === null) return;
  let used = await (kind === 'members' ? countMembers : countProjects)(organizationId);
  if (invite) {
    used += await prisma.invitation.count({
      where: {
        organizationId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        email: { not: invite.ignoreEmail },
      },
    });
  }
  if (used >= max) {
    throw new AppError(
      402,
      'PLAN_LIMIT',
      `The ${plan.name} plan allows ${max} ${kind}. Upgrade your plan to add more.`,
    );
  }
}

/** The paid or assigned plan a new purchase has to build on. */
export async function heldBy(organizationId: string): Promise<Held | null> {
  const sub = await prisma.orgSubscription.findUnique({ where: { organizationId } });
  if (!sub?.terms) return null;
  const terms = sub.terms as Terms;
  return {
    planId: sub.planId,
    terms,
    cycle: sub.cycle as Cycle | null,
    paidUntil: sub.paidUntil,
    dayRate: sub.dayRate,
    assigned: !sub.paidUntil,
  };
}

/** Active plans anyone may see, plus this workspace's own custom plans. */
export const listPlans = (organizationId?: string): Promise<PlanDto[]> =>
  prisma.plan.findMany({
    where: {
      active: true,
      OR: [{ organizationId: null }, ...(organizationId ? [{ organizationId }] : [])],
    },
    orderBy: { maxMembers: 'asc' },
  });

export async function overview(organizationId: string): Promise<BillingDto> {
  const { plan, endsAt, paidUntil, expired } = await current(organizationId);
  const [members, projects, plans, payments] = await Promise.all([
    countMembers(organizationId),
    countProjects(organizationId),
    listPlans(organizationId),
    prisma.payment.findMany({
      where: { organizationId, paidAt: { not: null } },
      orderBy: { paidAt: 'desc' },
      take: 12,
    }),
  ]);
  const held = await heldBy(organizationId);
  const quotes = plans
    .filter((p) => !p.trialDays)
    .flatMap((p) => CYCLES.map((cycle) => quote(held, p, cycle)))
    .filter((q) => q !== null);
  return {
    cycle: held?.paidUntil && held.paidUntil > new Date() ? held.cycle : null,
    quotes,
    plan,
    trialEndsAt: endsAt?.toISOString() ?? null,
    expired,
    usage: { members, projects },
    plans,
    paidUntil: paidUntil?.toISOString() ?? null,
    paymentsEnabled: paymentsEnabled(),
    payments: payments.map((p) => ({
      id: p.id,
      planName: p.planName,
      amount: p.amount,
      currency: p.currency,
      paidAt: p.paidAt!.toISOString(),
    })),
  };
}

export const allPlans = () => prisma.plan.findMany({ orderBy: { maxMembers: 'asc' } });

export async function savePlan(input: PlanInput, id?: string): Promise<PlanDto> {
  if (id) {
    const old = await prisma.plan.findUnique({ where: { id } });
    if (!old) throw new AppError(404, 'NOT_FOUND', 'Plan not found');
    // Every new workspace starts on this plan, so it must stay available.
    if (old.code === 'trial' && (input.code !== 'trial' || !input.active || input.organizationId)) {
      throw new AppError(409, 'TRIAL_PLAN', 'The free trial plan cannot be renamed or disabled');
    }
  }
  try {
    return id
      ? await prisma.plan.update({ where: { id }, data: input })
      : await prisma.plan.create({ data: input });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, 'PLAN_EXISTS', 'That code is already used');
    throw err;
  }
}

export async function assignPlan(organizationId: string, planId: string) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  const org = await prisma.organization.findUnique({ where: { id: organizationId } });
  if (!plan || !org) throw new AppError(404, 'NOT_FOUND', 'Plan or workspace not found');
  if (plan.organizationId && plan.organizationId !== organizationId) {
    throw new AppError(409, 'PLAN_PRIVATE', 'That custom plan belongs to another workspace');
  }
  const sub = await prisma.orgSubscription.findUnique({ where: { organizationId } });
  // The free plan is never frozen, so changes to it reach free workspaces.
  const terms = plan.code === 'trial' ? Prisma.DbNull : termsOf(plan);
  if (sub?.planId === planId) {
    // Assigning the same plan again applies its latest terms and keeps the dates.
    await prisma.orgSubscription.update({ where: { organizationId }, data: { terms } });
  } else {
    const trialEndsAt = plan.trialDays ? new Date(Date.now() + plan.trialDays * DAY_MS) : null;
    const data = { planId, trialEndsAt, paidUntil: null, terms, cycle: null, dayRate: null };
    await prisma.orgSubscription.upsert({
      where: { organizationId },
      create: { organizationId, ...data },
      update: data,
    });
  }
  return overview(organizationId);
}
