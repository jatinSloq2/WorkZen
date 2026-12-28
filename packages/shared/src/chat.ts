import { REACTION_EMOJIS, type ReactionSummaryDto } from './collaboration';
/**
 * Chat: team chats and direct messages (C1), project, public and private channels (C2), and quoted
 * replies in one message list (UI1).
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
  /** How much of a message a quote or a list row carries. */
  previewChars: 200,
} as const;

/**
 * "Something changed in a conversation". A new, edited or deleted message travels with the push,
 * built for the person who receives it, so their screen needs no request. Other changes (members,
 * mute, archive) carry ids only.
 */
export const SOCKET_EVENT_CHAT = 'chat:changed';
/** `seq` is set when an older message was edited or deleted, so that one can be read again. */
export type SocketChatPush = {
  organizationId: string;
  conversationId: string;
  /** Set when an older message was edited or deleted. */
  seq?: number;
  message?: ChatMessageDto;
  /** The message is new, not an edit or deletion. */
  created?: boolean;
  /** This person takes part, so it counts as unread for them. */
  counts?: boolean;
  muted?: boolean;
  typing?: ChatTypingDto;
  receipts?: ChatReceiptsDto;
  presence?: ChatPresenceDto;
};

/** Sanitized rich text for a chat message. Chat has no mentions or images yet. */
export function sanitizeChatBody(
  input: unknown,
  /** People who may be named here. Anyone else stays as plain "@name" text. */
  mentionable: ReadonlySet<string> = new Set(),
): { doc: RichDoc; text: string } {
  const raw = sanitizeRichText(input).doc;
  const clean = keepRefs(raw, { mentions: mentionable, images: new Set() });
  if (clean.text.trim().length === 0) throw new RichTextError('Write something');
  if (clean.text.length > CHAT_LIMITS.maxChars) {
    throw new RichTextError(`A message can be up to ${CHAT_LIMITS.maxChars} characters`);
  }
  return clean;
}

export const chatMessageSchema = z.object({
  body: z.unknown(),
  /** The message being quoted. It must be in the same conversation. */
  replyToId: z.string().uuid().optional(),
  /**
   * The id the sender chose for this message. Sending the same id again returns the first one, so
   * trying again after a lost answer never posts twice.
   */
  clientId: z.string().uuid().optional(),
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
export type ChatMessageInput = z.infer<typeof chatMessageSchema>;

export const chatReactionSchema = z.object({
  emoji: z.enum(REACTION_EMOJIS),
  on: z.boolean(),
});
export type ChatReactionInput = z.infer<typeof chatReactionSchema>;

export const chatFileQuerySchema = z.object({
  filename: z.string().trim().min(1).max(255),
  replyToId: z.string().uuid().optional(),
});
export type ChatFileQuery = z.infer<typeof chatFileQuerySchema>;

export const chatSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(100) });
export const chatDigestSchema = z.object({ enabled: z.boolean() });
export type ChatSearchHitDto = {
  conversationId: string;
  title: string;
  messageId: string;
  authorName: string | null;
  text: string;
  createdAt: string;
};
export type ChatReadByDto = { read: string[]; delivered: string[]; waiting: string[] };
export type ChatTypingDto = { memberId: string; name: string };

export type ChatFileDto = { name: string; type: string; size: number; isImage: boolean };
export type ChatCardDto = { key: string; title: string; status: string };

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
  /** The newest message the viewer may read, or null when there is none. */
  lastMessage: ChatLastMessageDto | null;
  unread: number;
  muted: boolean;
  canPost: boolean;
  /** Add and remove people and archive (public and private channels). */
  canManage: boolean;
  canJoin: boolean;
  canLeave: boolean;
};

export type ChatLastMessageDto = {
  authorName: string | null;
  mine: boolean;
  /** Null once deleted. */
  text: string | null;
  createdAt: string;
};

/** The quoted message shown above a reply. */
export type ChatQuoteDto = {
  id: string;
  seq: number;
  authorName: string | null;
  mine: boolean;
  /** A short plain-text copy. Null once deleted. */
  text: string | null;
  deleted: boolean;
};

export type ChatMessageDto = {
  id: string;
  seq: number;
  /** Null when the author left the workspace. */
  authorId: string | null;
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
  /** Null when this is not a reply, or when this message itself was deleted. */
  replyTo: ChatQuoteDto | null;
  reactions?: ReactionSummaryDto[];
  /** A message that is a file. Its link is `.../messages/:id/file`. */
  file?: ChatFileDto | null;
  /** Issues linked in the text that this reader may see. */
  cards?: ChatCardDto[];
};

/** The newest message number that all the others have received, and have read. */
export type ChatReceiptsDto = { deliveredSeq: number; readSeq: number };
export type ChatPresenceDto = { online: boolean; lastSeenAt: string | null };

export type ChatMessagePageDto = {
  items: ChatMessageDto[];
  nextBefore: number | null;
  /** On the newest page only. */
  receipts?: ChatReceiptsDto;
  /** On the newest page of a direct chat only. */
  presence?: ChatPresenceDto;
};
export type ChatChannelDto = { id: string; name: string; memberCount: number; joined: boolean };
export type ChatChannelMemberDto = { memberId: string; name: string };
