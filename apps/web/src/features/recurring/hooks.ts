'use client';

import { useQuery } from '@tanstack/react-query';
import { recurringApi } from './api';

export const recurringKey = (orgId: string) => ['recurring', orgId] as const;

export function useRecurringRules(orgId: string, projectId?: string, enabled = true) {
  return useQuery({
    queryKey: [...recurringKey(orgId), 'list', projectId ?? 'all'],
    queryFn: () => recurringApi.list(orgId, projectId),
    enabled,
    staleTime: 10_000,
  });
}

export function useRecurringRuns(orgId: string, ruleId: string, page: number) {
  return useQuery({
    queryKey: [...recurringKey(orgId), 'runs', ruleId, page],
    queryFn: () => recurringApi.runs(orgId, ruleId, page),
  });
}
