'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ME_KEY, useMe } from '@/features/auth/hooks';
import { noteTyping } from '@/features/chat/typing';
import { applyMessage, applyStatus, refreshChat } from '@/features/chat/cache';
import { notificationsKey, unreadKey } from '@/features/notifications/api';
import { createEventConnection } from './event-source';
import { createSocketManager, type SocketManager } from './socket-manager';
import { setSocketStatus } from './socket-status';

/** At most one live connection per browser tab, even if this component were mounted twice. */
let active: SocketManager | null = null;

/**
 * Keeps the bell and chat live. While a person is signed in it holds one Server-Sent Events stream,
 * `/api/v1/events`, on the web app's own address, so the session cookie goes with it wherever the
 * API is hosted. It closes when the person signs out. If the stream cannot connect or drops, the
 * screens fall back to their slow checks until it is back.
 */
export function LiveNotifications() {
  const queryClient = useQueryClient();
  const me = useMe();
  const signedIn = Boolean(me.data);

  useEffect(() => {
    if (!signedIn) return;
    active?.stop();
    let hasConnected = false;
    const manager = createSocketManager({
      url: '/api/v1/events',
      createSocket: createEventConnection,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (timer) => window.clearTimeout(timer as number),
      random: Math.random,
      onStatus: (state, previous) => {
        setSocketStatus(state.status);
        if (state.status === 'connected' && previous.status !== 'connected') {
          // Anything pushed while it was down was missed: ask for the current counts once.
          // Not on the first connect: the page has only just loaded its chat data.
          if (hasConnected) void queryClient.invalidateQueries({ queryKey: ['chat'] });
          hasConnected = true;
          void queryClient.invalidateQueries({
            queryKey: ['notifications'],
            predicate: (q) => q.queryKey[2] === 'unread',
          });
        }
      },
      onUnread: ({ organizationId, unread }) => {
        queryClient.setQueryData(unreadKey(organizationId), unread);
      },
      onNew: ({ organizationId }) => {
        // The push also carries the notification, which is not kept: the inbox is fetched again.
        void queryClient.invalidateQueries({
          queryKey: notificationsKey(organizationId),
          predicate: (q) => q.queryKey[2] !== 'unread',
        });
      },
      onChat: (push) => {
        const { organizationId, conversationId, seq, message } = push;
        if (push.typing) noteTyping(conversationId, push.typing);
        else if (message) applyMessage(queryClient, { ...push, message });
        else if (push.receipts || push.presence) applyStatus(queryClient, push);
        else void refreshChat(queryClient, organizationId, conversationId, seq);
      },
      onTrouble: () => {
        // Refused again and again: check the session. If it is gone, `me` becomes null and this stops.
        void queryClient.invalidateQueries({ queryKey: ME_KEY });
      },
    });
    active = manager;
    manager.start();
    const online = () => manager.nudge();
    window.addEventListener('online', online);

    return () => {
      window.removeEventListener('online', online);
      manager.stop();
      if (active === manager) active = null;
      setSocketStatus('stopped');
    };
  }, [signedIn, queryClient]);

  return null;
}
