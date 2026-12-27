'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useOrg } from '@/features/organizations/org-context';
import { useSocketStatus } from '@/features/realtime/socket-status';
import { chatApi, chatKey } from './api';
import { refreshChat } from './cache';

/** Without a live socket, the one and only timed request. */
const FALLBACK_MS = 60_000;
const FAST_FALLBACK_MS = 20_000;

/**
 * Chat data stays fresh until something says it changed (a socket push, or the check below), so
 * moving between screens does not fetch it again.
 */
const cached = { staleTime: Infinity, refetchOnWindowFocus: false } as const;

/**
 * The badge. Mounted once, in the top bar. When the socket is not connected this is the only poll:
 * if it reports new messages, the screens that are open reload. It runs faster on the chat screen.
 */
export function useChatUnread(onChatScreen: boolean) {
  const { organization } = useOrg();
  const client = useQueryClient();
  const connected = useSocketStatus() === 'connected';
  const query = useQuery({
    queryKey: [...chatKey(organization.id), 'unread'],
    queryFn: () => chatApi.unread(organization.id),
    ...cached,
    refetchInterval: connected ? false : onChatScreen ? FAST_FALLBACK_MS : FALLBACK_MS,
  });

  const changes = query.data?.changes;
  const seen = useRef<{ org: string; changes: number }>(undefined);
  useEffect(() => {
    if (changes === undefined) return;
    const before = seen.current;
    seen.current = { org: organization.id, changes };
    if (connected || !before || before.org !== organization.id || before.changes === changes) return;
    // Which conversation moved is not known, so reload the open one.
    const open = client
      .getQueryCache()
      .findAll({ queryKey: [...chatKey(organization.id), 'messages'], type: 'active' });
    for (const id of new Set(open.map((q) => String(q.queryKey[3])))) {
      void refreshChat(client, organization.id, id);
    }
  }, [changes, connected, client, organization.id]);

  return query.data?.unread ?? 0;
}

export function useConversations() {
  const { organization } = useOrg();
  return useQuery({
    queryKey: [...chatKey(organization.id), 'list'],
    queryFn: () => chatApi.list(organization.id),
    ...cached,
  });
}

/** Read from the list. Only one that is not listed (an empty direct chat) is asked for. */
export function useConversation(id: string) {
  const { organization } = useOrg();
  const list = useConversations();
  const listed = list.data?.find((c) => c.id === id);
  const single = useQuery({
    queryKey: [...chatKey(organization.id), 'conversation', id],
    queryFn: () => chatApi.get(organization.id, id),
    enabled: !listed && !list.isPending,
    retry: false,
    ...cached,
  });
  const data = listed ?? single.data;
  return { data, isError: !data && single.isError };
}

export function useMessages(id: string) {
  const { organization } = useOrg();
  const connected = useSocketStatus() === 'connected';
  return useInfiniteQuery({
    queryKey: [...chatKey(organization.id), 'messages', id],
    queryFn: ({ pageParam }) => chatApi.messages(organization.id, id, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    retry: false,
    ...cached,
    // Without the live stream a conversation opened again may be behind.
    refetchOnMount: connected ? true : 'always',
  });
}

/** Who is in a conversation. Not asked for direct chats, or by someone who has left. */
export function useMembers(id: string, enabled: boolean) {
  const { organization } = useOrg();
  return useQuery({
    queryKey: [...chatKey(organization.id), 'members', id],
    queryFn: () => chatApi.members(organization.id, id),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

/** False while the page is drawn on the server, where the reader's time zone is not known. */
export function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}
