import type { ChatConversationDto, ChatMessageDto, ChatMessagePageDto, RichDoc } from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/chat`;
const one = (orgId: string, id: string) => `${base(orgId)}/conversations/${id}`;

export const chatKey = (orgId: string) => ['chat', orgId] as const;

type One = { conversation: ChatConversationDto };

export const chatApi = {
  list: (orgId: string) =>
    api<{ conversations: ChatConversationDto[] }>(`${base(orgId)}/conversations`).then(
      (r) => r.conversations,
    ),
  unread: (orgId: string) => api<{ unread: number }>(`${base(orgId)}/unread`).then((r) => r.unread),
  get: (orgId: string, id: string) => api<One>(one(orgId, id)).then((r) => r.conversation),
  openTeam: (orgId: string, teamId: string) =>
    api<One>(`${base(orgId)}/teams/${teamId}`).then((r) => r.conversation),
  startDirect: (orgId: string, memberId: string) =>
    api<One>(`${base(orgId)}/direct`, { method: 'POST', body: { memberId } }).then(
      (r) => r.conversation,
    ),
  messages: (orgId: string, id: string, before?: number) =>
    api<ChatMessagePageDto>(`${one(orgId, id)}/messages${queryString({ before })}`),
  post: (orgId: string, id: string, body: RichDoc) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages`, {
      method: 'POST',
      body: { body },
    }),
  edit: (orgId: string, id: string, messageId: string, body: RichDoc) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages/${messageId}`, {
      method: 'PATCH',
      body: { body },
    }),
  remove: (orgId: string, id: string, messageId: string) =>
    api(`${one(orgId, id)}/messages/${messageId}`, { method: 'DELETE' }),
  markRead: (orgId: string, id: string, seq: number) =>
    api(`${one(orgId, id)}/read`, { method: 'POST', body: { seq } }),
  mute: (orgId: string, id: string, muted: boolean) =>
    api(`${one(orgId, id)}/mute`, { method: 'PUT', body: { muted } }),
};
