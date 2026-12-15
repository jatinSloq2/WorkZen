'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IssueDetailDto } from '@work/shared';
import { overviewKey } from '@/features/organizations/hooks';
import { projectsKey } from '@/features/projects/hooks';
import { issuesApi } from './api';

export const issuesKey = (orgId: string) => ['issues', orgId] as const;
export const issueKey = (orgId: string, ref: string) => ['issue', orgId, ref] as const;
export const issueMetaKey = (orgId: string) => ['issue-meta', orgId] as const;

/** Types, statuses and labels. They change rarely, so they stay cached for a while. */
export function useIssueMeta(orgId: string) {
  return useQuery({
    queryKey: issueMetaKey(orgId),
    queryFn: () => issuesApi.meta(orgId),
    staleTime: 5 * 60_000,
  });
}

/**
 * After any change to an issue. The mutation returns the fresh issue, so it goes straight into
 * the cache under both its id and its key; lists, project counts and the overview refetch.
 */
export function useIssueCache(orgId: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: issuesKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: projectsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: ['project', orgId] });
    void queryClient.invalidateQueries({ queryKey: overviewKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: ['activity', orgId] });
  };
  return {
    set(issue: IssueDetailDto) {
      queryClient.setQueryData(issueKey(orgId, issue.id), issue);
      queryClient.setQueryData(issueKey(orgId, issue.key), issue);
      // The parent shows its subtasks and the other end of a link shows this issue.
      void queryClient.invalidateQueries({ queryKey: ['issue', orgId] });
      refresh();
    },
    refresh,
    invalidateMeta: () => queryClient.invalidateQueries({ queryKey: issueMetaKey(orgId) }),
  };
}
