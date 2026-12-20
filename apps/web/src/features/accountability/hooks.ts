'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';
import { useIssueCache } from '@/features/issues/hooks';
import { accountabilityKey } from './api';

export const messageOf = (err: unknown, fallback = 'Something went wrong. Try again.') =>
  err instanceof ApiError ? err.message : fallback;

/** First message per field of an API validation error. */
export function fieldErrorsOf(err: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (err instanceof ApiError && err.fieldErrors) {
    for (const [k, v] of Object.entries(err.fieldErrors)) out[k] = v[0] ?? '';
  }
  return out;
}

/**
 * After a review, blocker or time change. Reviews and blockers can move the issue (status,
 * blocked flag), so the issue and its lists refresh too.
 */
export function useAccountabilityRefresh(orgId: string) {
  const queryClient = useQueryClient();
  const cache = useIssueCache(orgId);
  return {
    time: () => queryClient.invalidateQueries({ queryKey: accountabilityKey(orgId) }),
    all: () => {
      void queryClient.invalidateQueries({ queryKey: accountabilityKey(orgId) });
      cache.refresh();
      void queryClient.invalidateQueries({ queryKey: ['issue', orgId] });
      // The issue's timeline lists blockers and reviews too.
      void queryClient.invalidateQueries({ queryKey: ['collab', orgId] });
    },
  };
}
