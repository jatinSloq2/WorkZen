'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useOrg } from '@/features/organizations/org-context';
import { useSocketStatus } from '@/features/realtime/socket-status';
import { chatApi, chatKey } from './api';

/** No polling while the live socket is up. Without it, poll every `ms`. */
function usePolling(ms: number) {
  const connected = useSocketStatus() === 'connected';
  return { refetchInterval: connected ? (false as const) : ms, refetchOnWindowFocus: true };
}

export function useChatUnread() {
  const { organization } = useOrg();
  return useQuery({
    queryKey: [...chatKey(organization.id), 'unread'],
    queryFn: () => chatApi.unread(organization.id),
    ...usePolling(30_000),
  });
}

export function useConversations() {
  const { organization } = useOrg();
  return useQuery({
    queryKey: [...chatKey(organization.id), 'list'],
    queryFn: () => chatApi.list(organization.id),
    ...usePolling(20_000),
  });
}

export function useConversation(id: string) {
  const { organization } = useOrg();
  return useQuery({
    queryKey: [...chatKey(organization.id), 'conversation', id],
    queryFn: () => chatApi.get(organization.id, id),
    retry: false,
    ...usePolling(10_000),
  });
}

export function useMessages(id: string) {
  const { organization } = useOrg();
  return useInfiniteQuery({
    queryKey: [...chatKey(organization.id), 'messages', id],
    queryFn: ({ pageParam }) => chatApi.messages(organization.id, id, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    retry: false,
    ...usePolling(5_000),
  });
}
