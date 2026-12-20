'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { collaborationApi } from './api';

/** Everything on an issue's discussion shares one prefix, so one call refreshes it all. */
export const collabKey = (orgId: string, issueId: string) => ['collab', orgId, issueId] as const;

export function useComments(orgId: string, issueId: string) {
  return useInfiniteQuery({
    queryKey: [...collabKey(orgId, issueId), 'comments'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => collaborationApi.comments.list(orgId, issueId, pageParam),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}

export function useTimeline(
  orgId: string,
  issueId: string,
  enabled: boolean,
  /** Show only these kinds. Empty: everything. */
  kinds: readonly string[] = [],
) {
  return useInfiniteQuery({
    // The kinds are part of the key, but the key still starts with the issue's, so a new comment
    // or a status change refreshes every filtered view too.
    queryKey: [...collabKey(orgId, issueId), 'timeline', kinds.join(',')],
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam }) =>
      collaborationApi.timeline(orgId, issueId, pageParam, kinds.length > 0 ? [...kinds] : undefined),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}

export function useAttachments(orgId: string, issueId: string) {
  return useQuery({
    queryKey: [...collabKey(orgId, issueId), 'attachments'],
    queryFn: async () => (await collaborationApi.attachments.list(orgId, issueId)).attachments,
  });
}

export function useIssueReactions(orgId: string, issueId: string) {
  return useQuery({
    queryKey: [...collabKey(orgId, issueId), 'issue-reactions'],
    queryFn: async () => (await collaborationApi.reactions.forIssue(orgId, issueId)).reactions,
  });
}

export function useSubscription(orgId: string, issueId: string) {
  return useQuery({
    queryKey: [...collabKey(orgId, issueId), 'subscription'],
    queryFn: async () => (await collaborationApi.subscription.get(orgId, issueId)).subscription,
  });
}

/** After anything that changes comments, files, reactions or following. Also refreshes the activity list. */
export function useCollabRefresh(orgId: string, issueId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: collabKey(orgId, issueId) });
    void queryClient.invalidateQueries({ queryKey: ['activity', orgId] });
  };
}
