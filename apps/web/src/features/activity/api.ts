import type { ActivityDto, Paginated } from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export const activityApi = {
  list: (orgId: string, query: { page: number; action?: string }) =>
    api<Paginated<ActivityDto>>(`/organizations/${orgId}/activity${queryString(query)}`),
};
