import type { AssignCheckDto, AssignCheckQuery, WorkloadDto, WorkloadQuery } from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/workload`;

export const workloadKey = (orgId: string) => ['workload', orgId] as const;

export const workloadApi = {
  get: (orgId: string, query: Partial<WorkloadQuery>) =>
    api<{ workload: WorkloadDto }>(`${base(orgId)}${queryString(query)}`).then((r) => r.workload),
  assignCheck: (orgId: string, query: Partial<AssignCheckQuery>) =>
    api<{ check: AssignCheckDto }>(`${base(orgId)}/assign-check${queryString(query)}`).then(
      (r) => r.check,
    ),
};
