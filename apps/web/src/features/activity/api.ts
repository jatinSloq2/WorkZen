import type {
  ActivityDto,
  ActivityResourceType,
  AuditRetentionDto,
  AuditRetentionInput,
  Paginated,
} from '@work/shared';
import { ApiError, api, queryString } from '@/lib/api-client';

export type ActivityFilters = {
  from?: string;
  to?: string;
  actorId?: string;
  action?: string;
  resourceType?: ActivityResourceType;
};

export const activityApi = {
  list: (orgId: string, query: ActivityFilters & { page: number }) =>
    api<Paginated<ActivityDto>>(`/organizations/${orgId}/activity${queryString(query)}`),

  /** Downloads the filtered log as a CSV. `truncated` is true when the row cap cut it short. */
  async exportCsv(orgId: string, query: ActivityFilters) {
    const res = await fetch(`/api/v1/organizations/${orgId}/activity/export${queryString(query)}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new ApiError(res.status, undefined, json?.message ?? 'The export failed. Try again.');
    }
    return {
      blob: await res.blob(),
      filename:
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ??
        'audit-log.csv',
      truncated: res.headers.get('X-Export-Truncated') === 'true',
      rows: Number(res.headers.get('X-Export-Rows') ?? 0),
      total: Number(res.headers.get('X-Export-Total') ?? 0),
    };
  },

  getRetention: (orgId: string) =>
    api<{ retention: AuditRetentionDto }>(`/organizations/${orgId}/activity/retention`).then(
      (r) => r.retention,
    ),
  setRetention: (orgId: string, body: AuditRetentionInput) =>
    api<{ retention: AuditRetentionDto }>(`/organizations/${orgId}/activity/retention`, {
      method: 'PUT',
      body,
    }).then((r) => r.retention),
};
