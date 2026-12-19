'use client';

import { useQuery } from '@tanstack/react-query';
import { templatesApi } from './api';

export const templatesKey = (orgId: string) => ['issue-templates', orgId] as const;

/** Templates the person can use, all of them or only those that fit one project. */
export function useTemplates(orgId: string, projectId?: string, enabled = true) {
  return useQuery({
    queryKey: [...templatesKey(orgId), projectId ?? 'all'],
    queryFn: () => templatesApi.list(orgId, projectId),
    enabled,
    staleTime: 15_000,
  });
}
