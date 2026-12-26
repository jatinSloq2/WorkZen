import type { Cycle } from '@work/shared';
import type { CheckoutDto, BillingDto, PlanDto, PlanInput } from '@work/shared';
import { api } from '@/lib/api-client';

export const billingApi = {
  get: (orgId: string) => api<BillingDto>(`/organizations/${orgId}/billing`),
  checkout: (orgId: string, planId: string, cycle: Cycle) =>
    api<CheckoutDto>(`/organizations/${orgId}/billing/checkout`, {
      method: 'POST',
      body: { planId, cycle },
    }),
  verify: (orgId: string, body: { orderId: string; paymentId: string; signature: string }) =>
    api<BillingDto>(`/organizations/${orgId}/billing/verify`, { method: 'POST', body }),
  plans: () => api<PlanDto[]>('/platform-admin/plans'),
  save: (input: PlanInput, id?: string) =>
    api<PlanDto>(`/platform-admin/plans${id ? `/${id}` : ''}`, {
      method: id ? 'PATCH' : 'POST',
      body: input,
    }),
  assign: (orgId: string, planId: string) =>
    api<BillingDto>(`/platform-admin/organizations/${orgId}/plan`, {
      method: 'PUT',
      body: { planId },
    }),
};

export const price = (plan: PlanDto) =>
  plan.priceMonthly === 0 && !plan.trialDays
    ? 'Free'
    : plan.trialDays
      ? `Free for ${plan.trialDays} days`
      : plan.priceMonthly === null
        ? 'Contact us'
        : `${plan.currency} ${plan.priceMonthly} a month`;

export const cap = (n: number | null) => (n === null ? 'Unlimited' : String(n));
