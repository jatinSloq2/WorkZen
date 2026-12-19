import type {
  AssignCheckDto,
  AssignCheckQuery,
  BulkAssignCheckDto,
  BulkAssignCheckInput,
  WorkloadDto,
  WorkloadQuery,
} from '@work/shared';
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
  bulkAssignCheck: (orgId: string, body: BulkAssignCheckInput) =>
    api<{ check: BulkAssignCheckDto }>(`${base(orgId)}/assign-check/bulk`, {
      method: 'POST',
      body,
    }).then((r) => r.check),
};
