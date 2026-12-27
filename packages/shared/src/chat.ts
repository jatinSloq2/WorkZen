/**
 * Chat: team chats and direct messages (C1), project, public and private channels and threads (C2).
 * A team chat belongs to an existing team and a project channel to a project: neither has a member
 * list of its own.
 */
import { z } from 'zod';
import { RichTextError, keepRefs, sanitizeRichText, type RichDoc } from './rich-text';

export const CHAT_LIMITS = {
  maxChars: 4_000,
  /** Both editing and deleting. */
  editMinutes: 15,
  pageSize: 30,
  postsPerMinute: 30,
  channelName: 80,
} as const;

/** "Something changed in a conversation". Ids only: the client asks the API for the content. */
export const SOCKET_EVENT_CHAT = 'chat:changed';
export type SocketChatPush = { organizationId: string; conversationId: string };

/** Sanitized rich text for a chat message. Chat has no mentions or images yet. */
export function sanitizeChatBody(input: unknown): { doc: RichDoc; text: string } {
  const clean = keepRefs(sanitizeRichText(input).doc, { mentions: new Set(), images: new Set() });
  if (clean.text.trim().length === 0) throw new RichTextError('Write something');
  if (clean.text.length > CHAT_LIMITS.maxChars) {
    throw new RichTextError(`A message can be up to ${CHAT_LIMITS.maxChars} characters`);
  }
  return clean;
}

export const chatMessageSchema = z.object({
  body: z.unknown(),
  /** A reply in the thread of this message. */
  parentId: z.string().uuid().optional(),
});
export const chatMessagesQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
});
export const startDirectChatSchema = z.object({ memberId: z.string().uuid() });
export const createChannelSchema = z.object({
  name: z.string().trim().min(1, 'Give the channel a name').max(CHAT_LIMITS.channelName),
  visibility: z.enum(['public', 'private']),
});
export const channelMemberSchema = z.object({ memberId: z.string().uuid() });
export const markChatReadSchema = z.object({ seq: z.number().int().min(0) });
export const muteChatSchema = z.object({ muted: z.boolean() });

export type ChatMessagesQuery = z.infer<typeof chatMessagesQuerySchema>;
export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export type ChatKind = 'team' | 'direct' | 'project' | 'public' | 'private';
/** `left`: the viewer left and reads up to then. `closed`: nobody can write any more. */
export type ChatStatus = 'active' | 'left' | 'closed';

export type ChatConversationDto = {
  id: string;
  kind: ChatKind;
  title: string;
  status: ChatStatus;
  lastSeq: number;
  lastMessageAt: string | null;
  unread: number;
  muted: boolean;
  canPost: boolean;
  /** Add and remove people and archive (public and private channels). */
  canManage: boolean;
  canJoin: boolean;
  canLeave: boolean;
};

export type ChatMessageDto = {
  id: string;
  seq: number;
  /** Null when the author left the workspace. */
  authorName: string | null;
  /** The author is no longer in this team or channel. */
  authorLeft: boolean;
  mine: boolean;
  /** Null once deleted. */
  body: RichDoc | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  /** Until when the viewer may edit or delete it, or null. */
  editableUntil: string | null;
  replyCount: number;
};

export type ChatMessagePageDto = { items: ChatMessageDto[]; nextBefore: number | null };
export type ChatChannelDto = { id: string; name: string; memberCount: number; joined: boolean };
export type ChatChannelMemberDto = { memberId: string; name: string };
