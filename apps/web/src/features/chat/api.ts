import type {
  ApiResponse,
  ChatChannelDto,
  ChatReadByDto,
  ChatSearchHitDto,
  ChatChannelMemberDto,
  ChatConversationDto,
  ChatMessageDto,
  ChatMessagePageDto,
  CreateChannelInput,
  ReactionEmoji,
  RichDoc,
} from '@work/shared';
import { uploadName } from '@/features/collaboration/api';
import { api, ApiError, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/chat`;
const one = (orgId: string, id: string) => `${base(orgId)}/conversations/${id}`;

/** Where a message's file is loaded from. The API checks access and redirects to the file. */
export const chatFileUrl = (orgId: string, id: string, messageId: string) =>
  `/api/v1${one(orgId, id)}/messages/${messageId}/file`;

/** The same envelope handling as `api`, for a request whose body is a file. */
async function upload(orgId: string, id: string, file: File, replyToId?: string) {
  let res: Response;
  try {
    res = await fetch(
      `/api/v1${one(orgId, id)}/files${queryString({ filename: uploadName(file), replyToId })}`,
      {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
        credentials: 'same-origin',
      },
    );
  } catch {
    throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection.');
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<{
    message: ChatMessageDto;
  }> | null;
  if (!res.ok || !json || !json.success) {
    const failure = json && !json.success ? json : undefined;
    throw new ApiError(
      res.status,
      failure?.code,
      failure?.message ?? 'Could not send the file.',
      failure?.errors,
    );
  }
  return json.data.message;
}

export const chatKey = (orgId: string) => ['chat', orgId] as const;

type One = { conversation: ChatConversationDto };
const conversation = (r: One) => r.conversation;

export const chatApi = {
  upload,
  search: (orgId: string, q: string) =>
    api<ChatSearchHitDto[]>(`/organizations/${orgId}/chat/search${queryString({ q })}`),
  typing: (orgId: string, id: string) => api(`${one(orgId, id)}/typing`, { method: 'POST' }),
  readBy: (orgId: string, id: string, messageId: string) =>
    api<ChatReadByDto>(`${one(orgId, id)}/messages/${messageId}/read-by`),
  digest: (orgId: string) => api<{ enabled: boolean }>(`/organizations/${orgId}/chat/digest`),
  setDigest: (orgId: string, enabled: boolean) =>
    api<{ enabled: boolean }>(`/organizations/${orgId}/chat/digest`, {
      method: 'PUT',
      body: { enabled },
    }),
  react: (orgId: string, id: string, messageId: string, emoji: ReactionEmoji, on: boolean) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages/${messageId}/reactions`, {
      method: 'PUT',
      body: { emoji, on },
    }),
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
  post: (
    orgId: string,
    id: string,
    message: { body: RichDoc; replyToId?: string; clientId: string },
  ) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages`, {
      method: 'POST',
      body: message,
    }),
  edit: (orgId: string, id: string, messageId: string, body: RichDoc) =>
    api<{ message: ChatMessageDto }>(`${one(orgId, id)}/messages/${messageId}`, {
      method: 'PATCH',
      body: { body },
    }),
  remove: (orgId: string, id: string, messageId: string) =>
    api(`${one(orgId, id)}/messages/${messageId}`, { method: 'DELETE' }),
  markRead: (orgId: string, id: string, seq: number) =>
    api<{ cleared: number }>(`${one(orgId, id)}/read`, { method: 'POST', body: { seq } }),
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
