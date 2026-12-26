import { z } from 'zod';

const limit = z.number().int().min(0).max(1_000_000).nullable();

/** A null limit means unlimited. A null price is shown as "Contact us". */
export const planSchema = z.object({
  code: z.string().regex(/^[a-z0-9-]{2,32}$/, 'Use lower case letters, numbers and dashes'),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200),
  priceMonthly: limit,
  priceQuarterly: limit,
  priceYearly: limit,
  currency: z.string().length(3),
  maxMembers: limit,
  maxProjects: limit,
  trialDays: z.number().int().min(1).max(365).nullable(),
  active: z.boolean(),
  /** Set for a custom plan that only one workspace can have. */
  organizationId: z.string().uuid().nullable(),
});
export const assignPlanSchema = z.object({ planId: z.string().uuid() });

export type PlanInput = z.infer<typeof planSchema>;
export type PlanDto = PlanInput & { id: string };
export type BillingDto = {
  plan: PlanDto;
  trialEndsAt: string | null;
  /** Set after an online payment. Manually assigned plans do not expire. */
  paidUntil: string | null;
  paymentsEnabled: boolean;
  payments: PaymentDto[];
  cycle: Cycle | null;
  quotes: QuoteDto[];
  expired: boolean;
  usage: { members: number; projects: number };
  plans: PlanDto[];
};

export const checkoutSchema = z.object({
  planId: z.string().uuid(),
  cycle: z.enum(['monthly', 'quarterly', 'yearly']),
});
export const verifyPaymentSchema = z.object({
  orderId: z.string().min(1).max(64),
  paymentId: z.string().min(1).max(64),
  signature: z.string().min(1).max(128),
});

export type CheckoutDto = { keyId: string; orderId: string; amount: number; currency: string; name: string };
export type PaymentDto = { id: string; planName: string; amount: number; currency: string; paidAt: string };

export const CYCLES = ['monthly', 'quarterly', 'yearly'] as const;
export type Cycle = (typeof CYCLES)[number];

/** Money is in paise. `reason` says why a plan cannot be bought. */
export type QuoteDto = {
  planId: string;
  cycle: Cycle;
  price: number;
  credit: number;
  payable: number;
  days: number;
  reason: string | null;
};
