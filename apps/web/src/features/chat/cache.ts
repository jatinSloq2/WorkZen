/** Keeps what is on screen current with as few requests as possible. */
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type {
  ChatConversationDto,
  ChatMessageDto,
  ChatMessagePageDto,
  SocketChatPush,
} from '@work/shared';
import { chatApi, chatKey } from './api';
import { quoteOf } from './model';

type Pages = InfiniteData<ChatMessagePageDto, number | undefined>;

const messagesKey = (orgId: string, id: string) => [...chatKey(orgId), 'messages', id] as const;
const listKey = (orgId: string) => [...chatKey(orgId), 'list'] as const;

/** A quote follows its message: an edit changes it and a deletion empties it. */
function withQuote(m: ChatMessageDto, changed: Map<string, ChatMessageDto>): ChatMessageDto {
  const quoted = m.replyTo && changed.get(m.replyTo.id);
  return quoted ? { ...m, replyTo: quoteOf(quoted) } : m;
}

/** Replaces known messages and, unless told otherwise, adds new ones to the newest page. */
function merge(data: Pages, incoming: ChatMessageDto[], add = true): Pages {
  const changed = new Map(incoming.map((m) => [m.id, m]));
  const unseen = new Map(changed);
  const pages = data.pages.map((p) => ({
    ...p,
    items: p.items.map((m) => {
      const fresh = unseen.get(m.id);
      unseen.delete(m.id);
      return fresh ?? withQuote(m, changed);
    }),
  }));
  if (add && unseen.size > 0) {
    const newest = pages[0]!;
    pages[0] = {
      ...newest,
      items: [...newest.items, ...unseen.values()].sort((a, b) => a.seq - b.seq),
    };
  }
  return { ...data, pages };
}

/**
 * Fetches only the newest page of a conversation that is already loaded. `seq` names an older
 * message that was edited or deleted, which is read again as well.
 */
async function pullLatest(client: QueryClient, orgId: string, id: string, seq?: number) {
  const key = messagesKey(orgId, id);
  const current = client.getQueryData<Pages>(key);
  if (!current) return;
  try {
    const latest = await chatApi.messages(orgId, id);
    const known = new Set(current.pages.flatMap((p) => p.items.map((m) => m.id)));
    // So much was missed that there would be a hole: start again.
    if (latest.nextBefore !== null && !latest.items.some((m) => known.has(m.id))) {
      await client.resetQueries({ queryKey: key, exact: true });
      return;
    }
    client.setQueryData<Pages>(key, (data) => data && merge(data, latest.items));
    const oldest = latest.items[0]?.seq;
    if (seq && oldest && seq < oldest) {
      const older = await chatApi.messages(orgId, id, seq + 1);
      client.setQueryData<Pages>(key, (data) => data && merge(data, older.items, false));
    }
  } catch {
    await client.resetQueries({ queryKey: key, exact: true });
  }
}

/** Something changed elsewhere. Only queries that are on screen are fetched again. */
export function refreshChat(
  client: QueryClient,
  orgId: string,
  conversationId?: string,
  seq?: number,
) {
  const all = chatKey(orgId);
  const one = conversationId ? [conversationId] : [];
  return Promise.all([
    client.invalidateQueries({ queryKey: [...all, 'unread'] }),
    client.invalidateQueries({ queryKey: listKey(orgId) }),
    client.invalidateQueries({ queryKey: [...all, 'conversation', ...one] }),
    client.invalidateQueries({ queryKey: [...all, 'members', ...one] }),
    conversationId ? pullLatest(client, orgId, conversationId, seq) : Promise.resolve(),
  ]);
}

const byNewest = (a: ChatConversationDto, b: ChatConversationDto) =>
  (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '');

const lastOf = (m: ChatMessageDto) => ({
  authorName: m.authorName,
  mine: m.mine,
  text: m.deleted ? null : quoteOf(m).text,
  createdAt: m.createdAt,
});

/** Conversations a push named that the list did not have, so each is asked for only once. */
const unlisted = new Set<string>();

/**
 * A new, edited or deleted message that arrived over the live stream. Everything on screen is
 * updated from the push itself. A request is made only if messages were missed, or for a
 * conversation that is not in the list yet.
 */
export function applyMessage(
  client: QueryClient,
  push: SocketChatPush & { message: ChatMessageDto },
) {
  const { organizationId: orgId, conversationId: id, message, counts } = push;
  const created = Boolean(push.created);

  const pages = client.getQueryData<Pages>(messagesKey(orgId, id));
  if (pages) {
    const all = pages.pages.flatMap((p) => p.items);
    const existing = all.find((m) => m.id === message.id);
    const newest = all.reduce((max, m) => Math.max(max, m.seq), 0);
    if (created && !existing && newest > 0 && message.seq > newest + 1) {
      void pullLatest(client, orgId, id);
    } else {
      const next = existing ? { ...message, authorLeft: existing.authorLeft } : message;
      client.setQueryData<Pages>(
        messagesKey(orgId, id),
        (data) => data && merge(data, [next], created),
      );
    }
  }

  const list = client.getQueryData<ChatConversationDto[]>(listKey(orgId));
  const entry = list?.find((c) => c.id === id);
  if (list && !entry) {
    if (unlisted.has(id)) return;
    unlisted.add(id);
    void client.invalidateQueries({ queryKey: listKey(orgId) });
    void client.invalidateQueries({ queryKey: [...chatKey(orgId), 'unread'] });
    return;
  }

  const isNew = created && (!entry || message.seq > entry.lastSeq);
  const adds = isNew && !message.mine && Boolean(counts);
  const muted = entry?.muted ?? push.muted;
  const update = (c: ChatConversationDto): ChatConversationDto =>
    message.seq < c.lastSeq
      ? c
      : {
          ...c,
          lastSeq: message.seq,
          lastMessageAt: message.createdAt,
          lastMessage: lastOf(message),
          unread: c.unread + (adds && message.seq > c.lastSeq ? 1 : 0),
        };
  client.setQueryData<ChatConversationDto[]>(listKey(orgId), (rows) =>
    rows?.map((c) => (c.id === id ? update(c) : c)).sort(byNewest),
  );
  client.setQueryData<ChatConversationDto>(
    [...chatKey(orgId), 'conversation', id],
    (c) => c && update(c),
  );
  client.setQueryData<{ unread: number; changes: number }>(
    [...chatKey(orgId), 'unread'],
    (s) =>
      s && isNew
        ? { unread: s.unread + (adds && !muted ? 1 : 0), changes: s.changes + 1 }
        : s,
  );
}

/** Delivered, read and online changes go straight onto the newest page. No request is made. */
export function applyStatus(client: QueryClient, push: SocketChatPush) {
  const { organizationId, conversationId, receipts, presence } = push;
  client.setQueryData<Pages>(messagesKey(organizationId, conversationId), (data) => {
    const newest = data?.pages[0];
    if (!data || !newest) return data;
    const next = { ...newest, ...(receipts ? { receipts } : {}), ...(presence ? { presence } : {}) };
    return { ...data, pages: [next, ...data.pages.slice(1)] };
  });
}

/** Puts a message the person just sent or edited on screen without asking for it again. */
export function showMessage(
  client: QueryClient,
  orgId: string,
  id: string,
  message: ChatMessageDto,
) {
  client.setQueryData<Pages>(messagesKey(orgId, id), (data) => data && merge(data, [message]));
  client.setQueryData<ChatConversationDto[]>(listKey(orgId), (list) =>
    list
      ?.map((c) =>
        c.id === id && message.seq >= c.lastSeq
          ? {
              ...c,
              lastSeq: message.seq,
              lastMessageAt: message.createdAt,
              lastMessage: {
                authorName: message.authorName,
                mine: message.mine,
                text: quoteOf(message).text,
                createdAt: message.createdAt,
              },
            }
          : c,
      )
      .sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '')),
  );
}

export function showDeleted(client: QueryClient, orgId: string, id: string, messageId: string) {
  const found = client
    .getQueryData<Pages>(messagesKey(orgId, id))
    ?.pages.flatMap((p) => p.items)
    .find((m) => m.id === messageId);
  if (!found) return;
  showMessage(client, orgId, id, {
    ...found,
    body: null,
    replyTo: null,
    deleted: true,
    editableUntil: null,
  });
}

/** Clears a conversation's unread count locally once it has been marked read. */
export function showRead(client: QueryClient, orgId: string, conversation: ChatConversationDto) {
  const read = (c: ChatConversationDto) =>
    c.id === conversation.id ? { ...c, unread: 0 } : c;
  client.setQueryData<ChatConversationDto[]>(listKey(orgId), (list) => list?.map(read));
  client.setQueryData<ChatConversationDto>(
    [...chatKey(orgId), 'conversation', conversation.id],
    (c) => c && read(c),
  );
  if (conversation.muted) return;
  client.setQueryData<{ unread: number; changes: number }>(
    [...chatKey(orgId), 'unread'],
    (s) => s && { ...s, unread: Math.max(0, s.unread - conversation.unread) },
  );
}
