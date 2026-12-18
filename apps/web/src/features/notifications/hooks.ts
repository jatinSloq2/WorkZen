'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrg } from '@/features/organizations/org-context';
import { notificationsApi, notificationsKey, unreadKey } from './api';

/**
 * The unread count behind the bell. There is no socket in the browser: it polls every minute
 * and again whenever the tab is focused, which is the fallback the server design allows.
 */
export function useUnreadCount() {
  const { organization } = useOrg();
  return useQuery({
    queryKey: unreadKey(organization.id),
    queryFn: () => notificationsApi.unread(organization.id).then((r) => r.unread),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
}

export function useMarkRead() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(organization.id, id),
    onSuccess: ({ unread }) => {
      queryClient.setQueryData(unreadKey(organization.id), unread);
      void queryClient.invalidateQueries({
        queryKey: notificationsKey(organization.id),
        exact: false,
        predicate: (q) => q.queryKey[2] !== 'unread',
      });
    },
  });
}

export function useMarkAllRead() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => notificationsApi.markAllRead(organization.id),
    onSuccess: ({ unread }) => {
      queryClient.setQueryData(unreadKey(organization.id), unread);
      void queryClient.invalidateQueries({
        queryKey: notificationsKey(organization.id),
        predicate: (q) => q.queryKey[2] !== 'unread',
      });
    },
  });
}
