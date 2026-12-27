import { SOCKET_EVENT_CHAT, SOCKET_EVENT_NEW_NOTIFICATION, SOCKET_EVENT_UNREAD_COUNT } from '@work/shared';
import {
  INITIAL_STATE,
  nextState,
  parseChatPush,
  parseNewPush,
  parseUnreadPush,
  reconnectDelay,
  shouldCheckSession,
  type SocketEvent,
  type SocketState,
} from './socket-logic';

/** The part of a socket this code uses, so a test can stand in for the real one. */
export type LiveSocket = {
  on: (event: string, handler: (...args: unknown[]) => void) => unknown;
  close: () => unknown;
};

export type ManagerDeps = {
  url: string;
  /** Opens a connection and returns it at once. It must not reconnect by itself. */
  createSocket: (url: string) => LiveSocket;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  random: () => number;
  /** Called on every change of state. */
  onStatus: (state: SocketState, previous: SocketState) => void;
  onUnread: (push: { organizationId: string; unread: number }) => void;
  onNew: (push: { organizationId: string }) => void;
  onChat?: (push: { organizationId: string; conversationId: string; seq?: number }) => void;
  /** Called after repeated failures: a good moment to check that the session still exists. */
  onTrouble: (attempt: number) => void;
};

export type SocketManager = {
  start: () => void;
  stop: () => void;
  /** Reconnect now if it is waiting to (for example the browser came back online). */
  nudge: () => void;
  getState: () => SocketState;
};

/**
 * Keeps one connection alive: connects, and when it fails or drops waits (with growing, jittered
 * delays) and connects again, until it is stopped. One manager is one connection; a manager never
 * has two sockets at once, and events from a socket that was replaced or closed are ignored.
 */
export function createSocketManager(deps: ManagerDeps): SocketManager {
  let state = INITIAL_STATE;
  let socket: LiveSocket | null = null;
  let timer: unknown = null;
  let generation = 0;

  const dispatch = (event: SocketEvent) => {
    const previous = state;
    state = nextState(state, event);
    if (state !== previous) deps.onStatus(state, previous);
  };

  const closeSocket = () => {
    generation += 1; // everything the old socket says from now on is ignored
    const old = socket;
    socket = null;
    try {
      old?.close();
    } catch {
      // Closing a socket that is already closed is not a problem.
    }
  };

  const cancelTimer = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };

  const connect = () => {
    closeSocket();
    const mine = generation;
    const current = deps.createSocket(deps.url);
    socket = current;
    const live = () => mine === generation;

    current.on('connect', () => {
      if (live()) dispatch('open');
    });
    // A refused attempt and a lost connection are handled the same way: wait, then try again.
    const failed = () => {
      if (!live()) return;
      closeSocket();
      dispatch('drop');
      if (shouldCheckSession(state.attempt)) deps.onTrouble(state.attempt);
      cancelTimer();
      timer = deps.setTimer(() => {
        timer = null;
        dispatch('retry');
        connect();
      }, reconnectDelay(state.attempt, deps.random));
    };
    current.on('connect_error', failed);
    current.on('disconnect', failed);
    current.on(SOCKET_EVENT_UNREAD_COUNT, (payload) => {
      if (!live()) return;
      const push = parseUnreadPush(payload);
      if (push) deps.onUnread(push);
    });
    current.on(SOCKET_EVENT_CHAT, (payload) => {
      if (!live()) return;
      const push = parseChatPush(payload);
      if (push) deps.onChat?.(push);
    });
    current.on(SOCKET_EVENT_NEW_NOTIFICATION, (payload) => {
      if (!live()) return;
      const push = parseNewPush(payload);
      if (push) deps.onNew(push);
    });
  };

  return {
    start() {
      if (state.status !== 'idle' && state.status !== 'stopped') return;
      dispatch('start');
      connect();
    },
    stop() {
      cancelTimer();
      closeSocket();
      dispatch('stop');
    },
    nudge() {
      if (state.status !== 'waiting') return;
      cancelTimer();
      dispatch('retry');
      connect();
    },
    getState: () => state,
  };
}
