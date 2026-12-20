import type {
  CreateRecurringRuleInput,
  RecurringRuleDto,
  RecurringRunNowDto,
  RecurringRunsPageDto,
  UpdateRecurringRuleInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/recurring`;
type Rule = { rule: RecurringRuleDto };

export const recurringApi = {
  list: (orgId: string, projectId?: string) =>
    api<{ rules: RecurringRuleDto[] }>(`${base(orgId)}${queryString({ projectId })}`).then((r) => r.rules),
  create: (orgId: string, body: CreateRecurringRuleInput) =>
    api<Rule>(base(orgId), { method: 'POST', body }).then((r) => r.rule),
  update: (orgId: string, id: string, body: UpdateRecurringRuleInput) =>
    api<Rule>(`${base(orgId)}/${id}`, { method: 'PUT', body }).then((r) => r.rule),
  pause: (orgId: string, id: string) =>
    api<Rule>(`${base(orgId)}/${id}/pause`, { method: 'POST' }).then((r) => r.rule),
  resume: (orgId: string, id: string) =>
    api<Rule>(`${base(orgId)}/${id}/resume`, { method: 'POST' }).then((r) => r.rule),
  remove: (orgId: string, id: string) =>
    api<{ deleted: true }>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
  runNow: (orgId: string, id: string) =>
    api<RecurringRunNowDto>(`${base(orgId)}/${id}/run-now`, { method: 'POST' }),
  runs: (orgId: string, id: string, page: number) =>
    api<RecurringRunsPageDto>(`${base(orgId)}/${id}/runs${queryString({ page })}`),
};
