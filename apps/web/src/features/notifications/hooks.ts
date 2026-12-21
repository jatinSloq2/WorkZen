'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrg } from '@/features/organizations/org-context';
import { pollingPlan } from '@/features/realtime/socket-logic';
import { useSocketStatus } from '@/features/realtime/socket-status';
import { notificationsApi, notificationsKey, unreadKey } from './api';

/**
 * The unread count behind the bell. While the live socket is connected (LiveNotifications), pushes
 * keep it current and it does not poll. When the socket is not connected it polls every minute and
 * again whenever the tab is focused, as the server design allows as a fallback.
 */
export function useUnreadCount() {
  const { organization } = useOrg();
  const plan = pollingPlan(useSocketStatus());
  return useQuery({
    queryKey: unreadKey(organization.id),
    queryFn: () => notificationsApi.unread(organization.id).then((r) => r.unread),
    refetchInterval: plan.refetchInterval,
    refetchOnWindowFocus: plan.refetchOnWindowFocus,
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
