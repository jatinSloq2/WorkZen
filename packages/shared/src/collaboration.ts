import { z } from 'zod';
import {
  RichTextError,
  sanitizeRichText,
  type RichDoc,
  type SanitizedRichText,
} from './rich-text';

/** Comments, mentions, reactions and subscriptions (Phase 8, part A). */

/** One level of threading: a reply cannot be replied to. */
export const MAX_REPLIES_PER_COMMENT = 200;
export const COMMENT_EDIT_HISTORY_LIMIT = 100;
/** People one comment can name. Further mentions are kept as plain text. */
export const MAX_MENTIONS_PER_COMMENT = 20;

/**
 * Reactions use a fixed set so the picker is small, the column is bounded and nobody can use a
 * reaction to carry text. Adding one later is a one-line change here.
 */
export const REACTION_EMOJIS = ['👍', '👎', '❤️', '🎉', '😄', '😕', '🚀', '👀'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);

/**
 * A rich text body. The value that reaches the service is already sanitized, with its plain text
 * and the ids it mentions, so no route can forget to clean it.
 */
export const richBodySchema = z
  .unknown()
  .transform((value, ctx): SanitizedRichText => {
    try {
      return sanitizeRichText(value);
    } catch (err) {
      if (err instanceof RichTextError) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: err.message });
        return z.NEVER;
      }
      throw err;
    }
  });

export const createCommentSchema = z.object({
  body: richBodySchema,
  /** A top-level comment of the same issue. Omit for a new thread. */
  parentId: uuid('Unknown comment').optional(),
});
export type CreateCommentInput = z.output<typeof createCommentSchema>;

export const updateCommentSchema = z.object({ body: richBodySchema });
export type UpdateCommentInput = z.output<typeof updateCommentSchema>;

export const commentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type CommentListQuery = z.output<typeof commentListQuerySchema>;

// ---------- DTOs ----------

export type CommentAccessDto = {
  /** Only the author edits. Nobody edits someone else's words. */
  canEdit: boolean;
  /** The author, owners, admins and the project's owner or manager. */
  canDelete: boolean;
  /** False for a reply, a deleted comment, and a read-only issue. */
  canReply: boolean;
};

export type CommentDto = {
  id: string;
  issueId: string;
  parentId: string | null;
  /** Null once the person has been removed from the workspace. */
  author: { id: string; name: string } | null;
  /** Null when the comment was deleted: the thread keeps its shape, the words are gone. */
  body: RichDoc | null;
  deleted: boolean;
  edited: boolean;
  editedAt: string | null;
  createdAt: string;
  /** The key of the issue this comment was copied from when it was merged into this one. */
  copiedFrom: string | null;
  access: CommentAccessDto;
  reactions: ReactionSummaryDto[];
  /** Top-level comments only, filled by the list endpoint. Oldest first. */
  replies: CommentDto[];
};

export type CommentPageDto = {
  items: CommentDto[];
  page: number;
  pageSize: number;
  /** Top-level comments, not counting replies. */
  total: number;
};

export type CommentVersionDto = {
  /** 1 is the original. The last one is the current text. */
  version: number;
  body: RichDoc;
  editor: { id: string; name: string } | null;
  /** When this version was written. */
  at: string;
  current: boolean;
};

// ---------- Reactions, mentions, subscriptions ----------

export const reactionEmojiSchema = z.enum(REACTION_EMOJIS, {
  errorMap: () => ({ message: 'Choose one of the available reactions' }),
});

export type ReactionSummaryDto = {
  emoji: ReactionEmoji;
  count: number;
  /** Whether the caller reacted with it. */
  mine: boolean;
  /** Up to five names, for a tooltip. */
  people: string[];
};

export const mentionableQuerySchema = z.object({
  q: z.string().trim().max(60).default(''),
});
export type MentionableQuery = z.output<typeof mentionableQuerySchema>;

export type MentionableDto = { memberId: string; name: string };

export type SubscriptionDto = {
  /** Following by choice, by commenting or by being mentioned. */
  subscribed: boolean;
  /** Following because the caller is the assignee, reporter or reviewer. Cannot be turned off here. */
  implicit: boolean;
  /** People following, counting the explicit ones. */
  count: number;
};

// ---------- Timeline ----------

/**
 * `review` is a review request or decision (who, when, decision, comment). `blocker` is a blocker
 * raised or resolved. Both come from their own tables, not from the audit log.
 */
export const TIMELINE_KINDS = ['comment', 'status', 'field', 'activity', 'review', 'blocker'] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export const timelineQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(30),
  /** Newest first by default, as most people read activity. */
  order: z.enum(['asc', 'desc']).default('desc'),
  /** Show only some kinds. Repeat the parameter or comma separate. */
  kinds: z
    .preprocess(
      (v) => (typeof v === 'string' ? v.split(',') : v),
      z.array(z.enum(TIMELINE_KINDS)).max(TIMELINE_KINDS.length),
    )
    .optional(),
});
export type TimelineQuery = z.output<typeof timelineQuerySchema>;

export type TimelineChangeDto = { field: string; from: string | null; to: string | null };

export type TimelineEntryDto = {
  /**
   * Stable: "comment:<id>", "status:<id>" (a status history row), "activity:<id>", "review:<id>"
   * or "blocker:<id>:raised" / "blocker:<id>:resolved" (one blocker is two entries).
   */
  id: string;
  kind: TimelineKind;
  at: string;
  actor: { id: string | null; name: string } | null;
  /** For a comment, the comment itself (replies included). */
  comment: CommentDto | null;
  /** For everything else, a sentence such as "moved this from To Do to In Progress". */
  summary: string | null;
  /** Why the work moved, for a status change that was given a reason. Null for every other entry. */
  reason: string | null;
  changes: TimelineChangeDto[];
  /**
   * Review entries: `requested`, `approved` or `changes_requested`. Blocker entries: `raised` or
   * `resolved`. Absent for every other kind.
   */
  decision?: 'requested' | 'approved' | 'changes_requested' | 'raised' | 'resolved';
  /**
   * The review comment, the reason a blocker was raised, or the note it was resolved with. Absent
   * for every other kind.
   */
  note?: string | null;
  /** A blocker raised against another issue the viewer may open. Absent otherwise. */
  blockedBy?: { id: string; key: string; title: string } | null;
};

// ---------- Attachments ----------

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_ISSUE = 50;
/** What may be uploaded. The server also checks the file's first bytes, not just its name. */
export const ATTACHMENT_TYPES = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  'text/plain': ['txt', 'log'],
  'text/csv': ['csv'],
  'application/zip': ['zip'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
} as const satisfies Record<string, readonly string[]>;
export type AttachmentType = keyof typeof ATTACHMENT_TYPES;
export const ATTACHMENT_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const satisfies readonly AttachmentType[];

export const attachmentUploadQuerySchema = z.object({
  filename: z.string().trim().min(1, 'Name the file').max(200),
});

export type AttachmentDto = {
  id: string;
  issueId: string;
  filename: string;
  contentType: string;
  size: number;
  isImage: boolean;
  uploadedBy: { id: string; name: string } | null;
  createdAt: string;
  /** Opens through the permission-checked route, which redirects to a short-lived signed link. */
  canDelete: boolean;
};

export type AttachmentLinkDto = { url: string; expiresAt: string };
