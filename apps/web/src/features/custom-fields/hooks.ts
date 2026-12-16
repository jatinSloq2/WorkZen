'use client';

import { useQuery } from '@tanstack/react-query';
import { customFieldsApi } from './api';

export const customFieldsKey = (orgId: string) => ['custom-fields', orgId] as const;

/**
 * The live fields that apply to a project (or, without one, every field the viewer can see).
 * Pass `enabled: false` to wait until a project is chosen.
 */
export function useCustomFields(orgId: string, projectId?: string, enabled = true) {
  const query = useQuery({
    queryKey: [...customFieldsKey(orgId), 'live', projectId ?? 'all'],
    queryFn: () => customFieldsApi.list(orgId, { projectId }),
    enabled,
    staleTime: 30_000,
  });
  return { fields: query.data ?? [], isLoading: query.isLoading };
}
