import { z } from 'zod';
import type { BillingState, BillingStatus } from './billing-rules';

export const PLAN_CODES = ['free', 'starter', 'growth', 'business', 'enterprise'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** The plans a workspace can buy by itself. Free is the default and Enterprise is by conversation. */
export const SELF_SERVE_PLAN_CODES = ['starter', 'growth', 'business'] as const;

export const changePlanSchema = z.object({
  planCode: z.enum(SELF_SERVE_PLAN_CODES, {
    errorMap: () => ({ message: 'Choose Starter, Growth or Business' }),
  }),
});
export type ChangePlanInput = z.infer<typeof changePlanSchema>;

export const paymentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

export type PlanDto = {
  code: PlanCode;
  name: string;
  /** Whole paise per month. Null for Enterprise, which has no list price. */
  monthlyPricePaise: number | null;
  /** Null means no limit. */
  memberLimit: number | null;
  /** Can be bought without talking to anyone. */
  selfServe: boolean;
  position: number;
};

export type OrganizationSubscriptionDto = {
  status: BillingStatus;
  plan: PlanDto;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  graceEndsAt: string | null;
  canceledAt: string | null;
  /** A checkout that was started and not finished yet. */
  pendingPlanCode: PlanCode | null;
};

export type UsageDto = {
  members: number;
  openInvitations: number;
  /** Members plus open invitations: what counts against the limit. */
  used: number;
  /** The limit that applies right now. Null means no limit. */
  limit: number | null;
  /** The plan's own limit, which can be higher than `limit` after a lapse. */
  planLimit: number | null;
  atLimit: boolean;
  overLimit: boolean;
};

export type BillingOverviewDto = {
  /** False when no payment provider is set up. The workspace still runs on its plan. */
  configured: boolean;
  subscription: OrganizationSubscriptionDto;
  usage: UsageDto;
  state: BillingState;
  graceDays: number;
};

export type CheckoutDto = { planCode: PlanCode; checkoutUrl: string };

export type PaymentDto = {
  id: string;
  amountPaise: number;
  currency: string;
  status: 'succeeded' | 'failed';
  paidAt: string | null;
  failureReason: string | null;
  /** The provider's own invoice reference. Not a tax invoice. */
  invoiceRef: string | null;
  planCode: string | null;
  createdAt: string;
};
