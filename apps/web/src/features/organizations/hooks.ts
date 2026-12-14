'use client';

import { useQuery } from '@tanstack/react-query';
import { organizationsApi } from './api';

export const ORGS_KEY = ['organizations'] as const;
export const overviewKey = (orgId: string) => ['organizations', orgId, 'overview'] as const;

export const useOrganizations = () =>
  useQuery({ queryKey: ORGS_KEY, queryFn: organizationsApi.list, staleTime: 60_000 });

export const useOverview = (orgId: string) =>
  useQuery({ queryKey: overviewKey(orgId), queryFn: () => organizationsApi.overview(orgId) });

const LAST_KEY = 'wz-last-workspace';
export const rememberWorkspace = (slug: string) => {
  try {
    localStorage.setItem(LAST_KEY, slug);
  } catch {
    /* storage can be blocked; the first workspace is a fine fallback */
  }
};
export const lastWorkspace = (): string | null => {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
};
