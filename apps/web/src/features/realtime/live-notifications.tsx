'use client';

import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useEffect } from 'react';
import { ME_KEY, useMe } from '@/features/auth/hooks';
import { chatKey } from '@/features/chat/api';
import { notificationsKey, unreadKey } from '@/features/notifications/api';
import { createSocketManager, type SocketManager } from './socket-manager';
import { resolveSocketUrl } from './socket-logic';
import { setSocketStatus } from './socket-status';

/** At most one live connection per browser tab, even if this component were mounted twice. */
let active: SocketManager | null = null;

/**
 * Keeps the bell live. While a person is signed in it holds one Socket.IO connection to the API,
 * authenticated by the session cookie, and on a push updates the unread count and refreshes the
 * inbox. It closes when the person signs out or has no session. If the socket cannot connect or
 * drops, nothing breaks: the unread count goes back to polling (see useUnreadCount) until it is
 * connected again.
 *
 * It uses websocket only, not long polling. The API accepts a connection only when the browser
 * says it comes from the web app's own address (WEB_ORIGIN), and a browser sends that on a
 * websocket handshake but leaves it out of a same-origin plain request. The address is
 * NEXT_PUBLIC_SOCKET_URL, or this page's own origin when it is not set.
 */
export function LiveNotifications() {
  const queryClient = useQueryClient();
  const me = useMe();
  const signedIn = Boolean(me.data);

  useEffect(() => {
    if (!signedIn) return;
    const url = resolveSocketUrl(process.env.NEXT_PUBLIC_SOCKET_URL, window.location.origin);
    if (!url) return;

    active?.stop();
    const manager = createSocketManager({
      url,
      createSocket: (address) => {
        const socket = io(address, {
          transports: ['websocket'],
          withCredentials: true,
          reconnection: false, // the manager decides when to try again
        });
        return { on: (event, handler) => socket.on(event, handler), close: () => socket.close() };
      },
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (timer) => window.clearTimeout(timer as number),
      random: Math.random,
      onStatus: (state, previous) => {
        setSocketStatus(state.status);
        if (state.status === 'connected' && previous.status !== 'connected') {
          // Anything pushed while it was down was missed: ask for the current counts once.
          void queryClient.invalidateQueries({ queryKey: ['chat'] });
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
      onChat: ({ organizationId }) => {
        void queryClient.invalidateQueries({ queryKey: chatKey(organizationId) });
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
