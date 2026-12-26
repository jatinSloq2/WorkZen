'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError } from '@/lib/api-client';
import { busy } from '@/lib/busy';
import { authApi } from './api';

export const ME_KEY = ['me'] as const;

/** The signed-in user, or null when there is no valid session. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await authApi.me();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
}

let signingOut = false;

/** Ends the session and loads the sign-in page fresh, which also clears every cached query. */
export function useSignOut() {
  return useCallback(async () => {
    if (signingOut) return;
    signingOut = true;
    busy.block('Signing out…');
    try {
      await authApi.logout();
    } finally {
      // A full load drops cached data and cached redirects.
      window.location.assign('/login');
    }
  }, []);
}
