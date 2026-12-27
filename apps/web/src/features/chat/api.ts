import type {
  ChatChannelDto,
  ChatChannelMemberDto,
  ChatConversationDto,
  ChatMessageDto,
  ChatMessagePageDto,
  CreateChannelInput,
  RichDoc,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/chat`;
const one = (orgId: string, id: string) => `${base(orgId)}/conversations/${id}`;

export const chatKey = (orgId: string) => ['chat', orgId] as const;

type One = { conversation: ChatConversationDto };
const conversation = (r: One) => r.conversation;

export const chatApi = {
  list: (orgId: string) =>
    api<{ conversations: ChatConversationDto[] }>(`${base(orgId)}/conversations`).then(
      (r) => r.conversations,
    ),
  unread: (orgId: string) => api<{ unread: number; changes: number }>(`${base(orgId)}/unread`),
  get: (orgId: string, id: string) => api<One>(one(orgId, id)).then(conversation),
  openTeam: (orgId: string, teamId: string) =>
    api<One>(`${base(orgId)}/teams/${teamId}`).then(conversation),
  openProject: (orgId: string, projectId: string) =>
    api<One>(`${base(orgId)}/projects/${projectId}`).then(conversation),
  startDirect: (orgId: string, memberId: string) =>
    api<One>(`${base(orgId)}/direct`, { method: 'POST', body: { memberId } }).then(conversation),
  messages: (orgId: string, id: string, before?: number) =>
    api<ChatMessagePageDto>(`${one(orgId, id)}/messages${queryString({ before })}`),
  replies: (orgId: string, id: string, messageId: string, before?: number) =>
    api<ChatMessagePageDto>(
      `${one(orgId, id)}/messages/${messageId}/replies${queryString({ before })}`,
    ),
  post: (orgId: string, id: string, body: RichDoc, parentId?: string) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages`, {
      method: 'POST',
      body: { body, parentId },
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

  channels: (orgId: string) =>
    api<{ channels: ChatChannelDto[] }>(`${base(orgId)}/channels`).then((r) => r.channels),
  createChannel: (orgId: string, input: CreateChannelInput) =>
    api<One>(`${base(orgId)}/channels`, { method: 'POST', body: input }).then(conversation),
  join: (orgId: string, id: string) =>
    api<One>(`${one(orgId, id)}/join`, { method: 'POST' }).then(conversation),
  leave: (orgId: string, id: string) => api(`${one(orgId, id)}/leave`, { method: 'POST' }),
  archive: (orgId: string, id: string) => api(`${one(orgId, id)}/archive`, { method: 'POST' }),
  members: (orgId: string, id: string) =>
    api<{ members: ChatChannelMemberDto[] }>(`${one(orgId, id)}/members`).then((r) => r.members),
  addMember: (orgId: string, id: string, memberId: string) =>
    api(`${one(orgId, id)}/members`, { method: 'POST', body: { memberId } }),
  removeMember: (orgId: string, id: string, memberId: string) =>
    api(`${one(orgId, id)}/members/${memberId}`, { method: 'DELETE' }),
};
