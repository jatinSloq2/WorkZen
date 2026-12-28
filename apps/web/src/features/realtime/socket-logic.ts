/**
 * The rules of the live connection, without a network and without React, so they can be tested:
 * how long to wait before reconnecting, which state a connection is in, when polling is still
 * needed, and what a push may contain.
 *
 * Nothing here keeps what a push says. The server's push carries an organization id and an unread
 * count (and, for a new notification, the notification itself); the client uses the count and throws
 * the rest away, then asks the API for the inbox again. So no issue title or other private text ever
 * sits in client state because of a push.
 *
 * Chat is the exception: a new or changed message travels with its push and is shown from it.
 */
import type { SocketChatPush } from '@work/shared';

// ---------- Reconnecting ----------

export const RECONNECT = { baseMs: 1_000, maxMs: 30_000, factor: 2 } as const;

/**
 * Milliseconds to wait before reconnecting after the `attempt`th failure in a row (1 is the first).
 * Doubles each time up to a cap, with "equal jitter": half of the wait is fixed and half random, so
 * many tabs that lost the same server do not all come back in the same instant.
 */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const exponent = Math.max(0, Math.floor(attempt) - 1);
  const ceiling = Math.min(RECONNECT.maxMs, RECONNECT.baseMs * RECONNECT.factor ** exponent);
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

/**
 * After this many failures in a row it is worth asking the API whether the session still exists: a
 * socket that is refused over and over is most often a signed-out browser, and the answer ends the
 * retrying. Asked at the 3rd failure and every 3rd after, never on every try.
 */
export const shouldCheckSession = (attempt: number) => attempt >= 3 && attempt % 3 === 0;

// ---------- State ----------

export type SocketStatus = 'idle' | 'connecting' | 'connected' | 'waiting' | 'stopped';
export type SocketState = { status: SocketStatus; attempt: number };
/**
 * start: begin. open: the server accepted the connection. drop: a failed attempt or a lost
 * connection. retry: the wait is over. stop: closed on purpose (signed out, page closed).
 */
export type SocketEvent = 'start' | 'open' | 'drop' | 'retry' | 'stop';

export const INITIAL_STATE: SocketState = { status: 'idle', attempt: 0 };

/** The next state. Returns the same object when nothing changes, so callers can tell. */
export function nextState(state: SocketState, event: SocketEvent): SocketState {
  const { status } = state;
  switch (event) {
    case 'start':
      return status === 'idle' || status === 'stopped' ? { status: 'connecting', attempt: 0 } : state;
    case 'open':
      return status === 'connecting' ? { status: 'connected', attempt: 0 } : state;
    case 'drop':
      return status === 'connecting' || status === 'connected'
        ? { status: 'waiting', attempt: state.attempt + 1 }
        : state;
    case 'retry':
      return status === 'waiting' ? { status: 'connecting', attempt: state.attempt } : state;
    case 'stop':
      return status === 'stopped' ? state : { status: 'stopped', attempt: 0 };
  }
}

/**
 * How the unread count should refresh by itself. While the socket is connected, pushes keep it
 * current, so the one-minute poll and the refresh on refocus would only repeat that work. When
 * the socket is not connected they are the fallback and run as they always did.
 */
export function pollingPlan(status: SocketStatus): { refetchInterval: number | false; refetchOnWindowFocus: boolean } {
  return status === 'connected'
    ? { refetchInterval: false, refetchOnWindowFocus: false }
    : { refetchInterval: 60_000, refetchOnWindowFocus: true };
}

// ---------- What a push may say ----------

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** "The unread count changed": an organization and a count. Anything else is ignored. */
export function parseUnreadPush(payload: unknown): { organizationId: string; unread: number } | null {
  if (!isRecord(payload) || !isId(payload.organizationId)) return null;
  const unread = payload.unread;
  if (typeof unread !== 'number' || !Number.isInteger(unread) || unread < 0 || unread > 1_000_000) return null;
  return { organizationId: payload.organizationId, unread };
}

/**
 * "A chat changed": two ids, and the number of an older message when one was edited or deleted.
 * Nothing else is read.
 */
export function parseChatPush(payload: unknown): SocketChatPush | null {
  if (!isRecord(payload) || !isId(payload.organizationId) || !isId(payload.conversationId)) {
    return null;
  }
  const push: SocketChatPush = {
    organizationId: payload.organizationId,
    conversationId: payload.conversationId,
  };
  const { seq, message } = payload;
  if (typeof seq === 'number' && Number.isInteger(seq) && seq > 0) push.seq = seq;
  // Comes from our own server over the same origin; checked only for the parts that place it.
  if (isRecord(message) && isId(message.id) && typeof message.seq === 'number') {
    push.message = message as SocketChatPush['message'];
    push.created = payload.created === true;
    push.counts = payload.counts === true;
    push.muted = payload.muted === true;
  }
  const { receipts, presence, typing } = payload;
  if (isRecord(typing) && isId(typing.memberId) && typeof typing.name === 'string') {
    push.typing = typing as SocketChatPush['typing'];
  }
  if (isRecord(receipts) && typeof receipts.readSeq === 'number') {
    push.receipts = receipts as SocketChatPush['receipts'];
  }
  if (isRecord(presence) && typeof presence.online === 'boolean') {
    push.presence = presence as SocketChatPush['presence'];
  }
  return push;
}

/**
 * "There is a new notification": only the organization is taken. The notification inside the push
 * is deliberately not read, so its text is never kept; the inbox is fetched from the API instead.
 */
export function parseNewPush(payload: unknown): { organizationId: string } | null {
  return isRecord(payload) && isId(payload.organizationId) ? { organizationId: payload.organizationId } : null;
}
