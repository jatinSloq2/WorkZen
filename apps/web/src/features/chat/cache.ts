/** Keeps what is on screen current with as few requests as possible. */
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { ChatConversationDto, ChatMessageDto, ChatMessagePageDto } from '@work/shared';
import { chatApi, chatKey } from './api';

type Pages = InfiniteData<ChatMessagePageDto, number | undefined>;

const messagesKey = (orgId: string, id: string, parentId?: string) =>
  [...chatKey(orgId), 'messages', id, ...(parentId ? [parentId] : [])] as const;

/** Replaces known messages and adds new ones to the newest page. */
function merge(data: Pages, incoming: ChatMessageDto[]): Pages {
  const next = new Map(incoming.map((m) => [m.id, m]));
  const pages = data.pages.map((p) => ({
    ...p,
    items: p.items.map((m) => {
      const fresh = next.get(m.id);
      next.delete(m.id);
      return fresh ?? m;
    }),
  }));
  const newest = pages[0]!;
  pages[0] = { ...newest, items: [...newest.items, ...next.values()].sort((a, b) => a.seq - b.seq) };
  return { ...data, pages };
}

/** Fetches only the newest page of a conversation that is already loaded. */
async function pullLatest(client: QueryClient, orgId: string, id: string) {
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
  } catch {
    await client.resetQueries({ queryKey: key, exact: true });
  }
}

/** Something changed elsewhere. Only queries that are on screen are fetched again. */
export function refreshChat(client: QueryClient, orgId: string, conversationId?: string) {
  const all = chatKey(orgId);
  return Promise.all([
    client.invalidateQueries({ queryKey: [...all, 'unread'] }),
    client.invalidateQueries({ queryKey: [...all, 'list'] }),
    client.invalidateQueries({
      queryKey: [...all, 'conversation', ...(conversationId ? [conversationId] : [])],
    }),
    // Open threads.
    client.invalidateQueries({
      queryKey: [...all, 'messages', ...(conversationId ? [conversationId] : [])],
      predicate: (q) => q.queryKey.length === 5,
    }),
    conversationId ? pullLatest(client, orgId, conversationId) : Promise.resolve(),
  ]);
}

/** Puts a message the person just sent or edited on screen without asking for it again. */
export function showMessage(
  client: QueryClient,
  orgId: string,
  id: string,
  message: ChatMessageDto,
  parentId?: string,
) {
  client.setQueryData<Pages>(
    messagesKey(orgId, id, parentId),
    (data) => data && merge(data, [message]),
  );
}

function change(
  client: QueryClient,
  orgId: string,
  id: string,
  messageId: string,
  update: (m: ChatMessageDto) => ChatMessageDto,
) {
  // The conversation and any of its threads.
  client.setQueriesData<Pages>(
    { queryKey: messagesKey(orgId, id) },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((p) => ({
          ...p,
          items: p.items.map((m) => (m.id === messageId ? update(m) : m)),
        })),
      },
  );
}

export const showDeleted = (client: QueryClient, orgId: string, id: string, messageId: string) =>
  change(client, orgId, id, messageId, (m) => ({
    ...m,
    body: null,
    deleted: true,
    editableUntil: null,
  }));

export const countReply = (client: QueryClient, orgId: string, id: string, parentId: string) =>
  change(client, orgId, id, parentId, (m) => ({ ...m, replyCount: m.replyCount + 1 }));

/** Clears a conversation's unread count locally once it has been marked read. */
export function showRead(client: QueryClient, orgId: string, conversation: ChatConversationDto) {
  const read = (c: ChatConversationDto) =>
    c.id === conversation.id ? { ...c, unread: 0 } : c;
  client.setQueryData<ChatConversationDto[]>([...chatKey(orgId), 'list'], (list) => list?.map(read));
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
