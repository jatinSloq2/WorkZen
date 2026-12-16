import type {
  DecideTimeOffInput,
  RequestTimeOffInput,
  TimeOffDto,
  TimeOffListQuery,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/time-off`;

export const timeOffKey = (orgId: string) => ['time-off', orgId] as const;

export const timeOffApi = {
  list: (orgId: string, query: Partial<TimeOffListQuery>) =>
    api<{ entries: TimeOffDto[] }>(`${base(orgId)}${queryString(query)}`).then((r) => r.entries),
  request: (orgId: string, body: RequestTimeOffInput) =>
    api<{ entry: TimeOffDto }>(base(orgId), { method: 'POST', body }).then((r) => r.entry),
  decide: (orgId: string, entryId: string, body: DecideTimeOffInput) =>
    api<{ entry: TimeOffDto }>(`${base(orgId)}/${entryId}/decision`, {
      method: 'POST',
      body,
    }).then((r) => r.entry),
  cancel: (orgId: string, entryId: string) =>
    api<{ message: string }>(`${base(orgId)}/${entryId}`, { method: 'DELETE' }),
};
