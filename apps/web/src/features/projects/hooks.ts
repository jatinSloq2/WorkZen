'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetailDto } from '@work/shared';
import { overviewKey } from '@/features/organizations/hooks';

export const projectsKey = (orgId: string) => ['projects', orgId] as const;
export const projectKey = (orgId: string, id: string) => ['project', orgId, id] as const;

/**
 * After any change to a project. The mutation already returns the fresh project, so it goes
 * straight into the cache; lists and the overview counts are refetched.
 */
export function useProjectCache(orgId: string) {
  const queryClient = useQueryClient();
  return {
    set(project: ProjectDetailDto) {
      queryClient.setQueryData(projectKey(orgId, project.id), project);
      void queryClient.invalidateQueries({ queryKey: projectsKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: overviewKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: ['activity', orgId] });
    },
  };
}
