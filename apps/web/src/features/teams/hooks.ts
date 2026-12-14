'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { overviewKey } from '@/features/organizations/hooks';
import { departmentsApi } from './api';

export const teamsKey = (orgId: string) => ['teams', orgId] as const;
export const teamKey = (orgId: string, teamId: string) => ['team', orgId, teamId] as const;
export const departmentsKey = (orgId: string) => ['departments', orgId] as const;

/** A workspace has at most 100 departments, so one page holds them all. Good for select boxes. */
export const useDepartments = (orgId: string) =>
  useQuery({
    queryKey: [...departmentsKey(orgId), 'all'],
    queryFn: () => departmentsApi.list(orgId, { page: 1, pageSize: 100 }),
    staleTime: 30_000,
  });

/**
 * One call that refreshes everything a team change can touch:
 * team lists and details, the people directory, person pages and the overview counts.
 */
export function useRefreshTeams(orgId: string) {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      teamsKey(orgId),
      ['team', orgId],
      departmentsKey(orgId),
      ['people', orgId],
      ['person', orgId],
      overviewKey(orgId),
    ]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
}
