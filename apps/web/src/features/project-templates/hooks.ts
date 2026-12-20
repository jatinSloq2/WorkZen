'use client';

import { useQuery } from '@tanstack/react-query';
import { projectTemplatesApi } from './api';

export const projectTemplatesKey = (orgId: string) => ['project-templates', orgId] as const;

/** Project templates the person can use. Only asked for when they may create projects. */
export function useProjectTemplates(orgId: string, enabled = true) {
  return useQuery({
    queryKey: projectTemplatesKey(orgId),
    queryFn: () => projectTemplatesApi.list(orgId),
    enabled,
    staleTime: 15_000,
  });
}
