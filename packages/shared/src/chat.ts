/**
 * Team chat and direct messages (Phase C1). A team chat belongs to an existing team: there is no
 * separate membership to manage.
 */
import { z } from 'zod';
import { RichTextError, keepRefs, sanitizeRichText, type RichDoc } from './rich-text';

export const CHAT_LIMITS = {
  maxChars: 4_000,
  editMinutes: 15,
  pageSize: 30,
  postsPerMinute: 30,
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

export const chatMessageSchema = z.object({ body: z.unknown() });
export const chatMessagesQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
});
export const startDirectChatSchema = z.object({ memberId: z.string().uuid() });
export const markChatReadSchema = z.object({ seq: z.number().int().min(0) });
export const muteChatSchema = z.object({ muted: z.boolean() });

export type ChatMessagesQuery = z.infer<typeof chatMessagesQuerySchema>;

export type ChatConversationDto = {
  id: string;
  kind: 'team' | 'direct';
  /** The team's name, or the other person's. "Former member" when they left the workspace. */
  title: string;
  teamId: string | null;
  lastSeq: number;
  lastMessageAt: string | null;
  unread: number;
  muted: boolean;
  canPost: boolean;
};

export type ChatMessageDto = {
  id: string;
  seq: number;
  /** Null when the author left the workspace. */
  authorName: string | null;
  mine: boolean;
  /** Null once deleted. */
  body: RichDoc | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  /** Until when the viewer may edit it, or null. */
  editableUntil: string | null;
};

export type ChatMessagePageDto = { items: ChatMessageDto[]; nextBefore: number | null };
