'use client';

import { useQuery } from '@tanstack/react-query';
import type { ProjectWorkflowDto } from '@work/shared';
import { api } from '@/lib/api-client';

export const projectWorkflowKey = (orgId: string, projectId: string) =>
  ['project-workflow', orgId, projectId] as const;

/** The columns, the moves a project allows and its review and testing switches. */
export function useProjectWorkflow(orgId: string, projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: projectWorkflowKey(orgId, projectId ?? ''),
    queryFn: () =>
      api<{ workflow: ProjectWorkflowDto }>(
        `/organizations/${orgId}/projects/${projectId}/workflow`,
      ).then((r) => r.workflow),
    enabled: enabled && Boolean(projectId),
    // Owners can switch review and testing in the project settings, so do not keep it for long.
    staleTime: 30_000,
  });
}
