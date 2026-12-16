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
