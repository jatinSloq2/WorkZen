'use client';

import type { ChatMessageDto } from '@work/shared';
import { MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { CommentComposer } from '@/features/collaboration/comment-composer';
import { RichTextView } from '@/features/collaboration/rich-text-view';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi } from './api';
import { showDeleted, showMessage } from './cache';

/** Chat messages hold no images. */
export const noImage = () => '';

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** A scrolling run of messages: a conversation, or the replies of one thread. */
export function MessageList({
  conversationId,
  items,
  hasOlder,
  loadingOlder,
  onOlder,
  parentId,
  onThread,
  head,
  empty,
}: {
  conversationId: string;
  items: ChatMessageDto[];
  hasOlder: boolean;
  loadingOlder: boolean;
  onOlder: () => void;
  /** Set when these are the replies of one thread. */
  parentId?: string;
  /** Leave out inside a thread: replies go one level deep. */
  onThread?: (message: ChatMessageDto) => void;
  head?: ReactNode;
  empty: string;
}) {
  const { organization, can } = useOrg();
  const client = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const olderFrom = useRef<number | null>(null);
  const firstSeq = items[0]?.seq;
  const last = items.at(-1);

  // Keep the reader's place when older messages are added, and follow new ones at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (olderFrom.current !== null) {
      el.scrollTop += el.scrollHeight - olderFrom.current;
      olderFrom.current = null;
    } else if (atBottom.current || last?.mine) el.scrollTop = el.scrollHeight;
  }, [firstSeq, last?.seq, last?.mine]);

  const row = (m: ChatMessageDto) => {
    const author = m.authorName ?? 'Former member';
    const canChange = m.editableUntil !== null && Date.parse(m.editableUntil) > Date.now();
    // A deleted message takes no new replies, but its thread stays readable.
    const thread = onThread && (m.replyCount > 0 || (!m.deleted && can('chat.post')));
    return (
      <li key={m.id} className="group flex gap-3">
        <Avatar name={author} />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-8 flex-wrap items-center gap-x-2">
            <span className="truncate text-[13px] font-semibold">{m.mine ? 'You' : author}</span>
            {m.authorLeft && <Badge>Left</Badge>}
            <time dateTime={m.createdAt} className="text-xs text-subtle">
              {timeOf(m.createdAt)}
            </time>
            {m.editedAt && !m.deleted && <span className="text-xs text-subtle">edited</span>}
            {canChange && (
              <span className="ml-auto flex gap-1 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Edit message"
                  onClick={() => setEditing(m.id)}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete message"
                  onClick={() => setDeleting(m.id)}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </span>
            )}
          </div>
          {m.deleted ? (
            <p className="text-[13px] italic text-subtle">This message was deleted</p>
          ) : editing === m.id ? (
            <CommentComposer
              label="Edit message"
              initialContent={m.body}
              submitLabel="Save"
              autoFocus
              imageUrl={noImage}
              onCancel={() => setEditing(null)}
              onSubmit={async (doc) => {
                const { message } = await chatApi.edit(organization.id, conversationId, m.id, doc);
                showMessage(client, organization.id, conversationId, message, parentId);
                setEditing(null);
              }}
            />
          ) : (
            <RichTextView doc={m.body} imageUrl={noImage} />
          )}
          {thread && (
            <Button variant="ghost" size="sm" className="-ml-2 mt-1" onClick={() => onThread(m)}>
              <MessageSquare className="size-3.5" aria-hidden />
              {m.replyCount === 0
                ? 'Reply'
                : `${m.replyCount} ${m.replyCount === 1 ? 'reply' : 'replies'}`}
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
    >
      {head}
      {hasOlder && (
        <div className="mb-4 text-center">
          <Button
            variant="ghost"
            size="sm"
            loading={loadingOlder}
            onClick={() => {
              olderFrom.current = scroller.current?.scrollHeight ?? null;
              onOlder();
            }}
          >
            Show older messages
          </Button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-4">{items.map(row)}</ul>
      )}

      <ConfirmationDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this message?"
        description="It will show as “This message was deleted”."
        confirmLabel="Delete message"
        onConfirm={async () => {
          await chatApi.remove(organization.id, conversationId, deleting!);
          showDeleted(client, organization.id, conversationId, deleting!);
        }}
      />
    </div>
  );
}
