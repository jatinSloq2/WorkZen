import type {
  BillingOverviewDto,
  ChangePlanInput,
  CheckoutDto,
  Paginated,
  PaymentDto,
  PlanDto,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/billing`;

export const billingKey = (orgId: string) => ['billing', orgId] as const;

export const billingApi = {
  plans: (orgId: string) => api<{ plans: PlanDto[] }>(`${base(orgId)}/plans`).then((r) => r.plans),
  overview: (orgId: string) => api<BillingOverviewDto>(base(orgId)),
  checkout: (orgId: string, body: ChangePlanInput) =>
    api<CheckoutDto>(`${base(orgId)}/checkout`, { method: 'POST', body }),
  cancel: (orgId: string) => api<BillingOverviewDto>(`${base(orgId)}/cancel`, { method: 'POST' }),
  resume: (orgId: string) => api<BillingOverviewDto>(`${base(orgId)}/resume`, { method: 'POST' }),
  payments: (orgId: string, page: number) =>
    api<Paginated<PaymentDto>>(`${base(orgId)}/payments${queryString({ page })}`),
};
