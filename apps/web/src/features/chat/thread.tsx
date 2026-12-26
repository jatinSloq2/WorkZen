'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ChatMessageDto } from '@work/shared';
import { ArrowLeft, Bell, BellOff, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { CommentComposer } from '@/features/collaboration/comment-composer';
import { RichTextView } from '@/features/collaboration/rich-text-view';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi, chatKey } from './api';
import { useConversation, useMessages } from './hooks';

/** Chat messages hold no images. */
const noImage = () => '';

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Thread({ id }: { id: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const conversation = useConversation(id);
  const messages = useMessages(id);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const olderFrom = useRef<number | null>(null);
  const marked = useRef(0);

  // Pages arrive newest first; each page is already in reading order.
  const items = [...(messages.data?.pages ?? [])].reverse().flatMap((p) => p.items);
  const firstSeq = items[0]?.seq;
  const lastSeq = items.at(-1)?.seq ?? 0;
  const unread = conversation.data?.unread ?? 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: chatKey(organization.id) });

  // Keep the reader's place when older messages are added, and follow new ones at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (olderFrom.current !== null) {
      el.scrollTop += el.scrollHeight - olderFrom.current;
      olderFrom.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [firstSeq, lastSeq]);

  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      if (lastSeq === 0 || unread === 0 || marked.current >= lastSeq) return;
      marked.current = lastSeq;
      chatApi
        .markRead(organization.id, id, lastSeq)
        .then(() => queryClient.invalidateQueries({ queryKey: chatKey(organization.id) }))
        .catch(() => {
          marked.current = 0;
        });
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [organization.id, id, lastSeq, unread, queryClient]);

  const back = workspacePath(organization.slug, '/chat');

  if (conversation.isError || messages.isError) {
    return (
      <EmptyState
        title="This conversation is not available"
        description="It may have been closed, or you are no longer part of it."
        action={
          <Button asChild variant="secondary">
            <Link href={back}>Back to chat</Link>
          </Button>
        }
        className="m-auto py-16"
      />
    );
  }
  if (conversation.isPending || messages.isPending) {
    return <LoadingState label="Loading messages" className="m-auto" />;
  }
  const c = conversation.data;

  async function toggleMute() {
    try {
      await chatApi.mute(organization.id, id, !c.muted);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  function loadOlder() {
    olderFrom.current = scroller.current?.scrollHeight ?? null;
    void messages.fetchNextPage();
  }

  const row = (m: ChatMessageDto) => {
    const name = m.mine ? 'You' : (m.authorName ?? 'Former member');
    const canEdit = m.editableUntil !== null && Date.parse(m.editableUntil) > Date.now();
    return (
      <li key={m.id} className="group flex gap-3">
        <Avatar name={m.authorName ?? 'Former member'} />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-8 flex-wrap items-center gap-x-2">
            <span className="truncate text-[13px] font-semibold">{name}</span>
            <time dateTime={m.createdAt} className="text-xs text-subtle">
              {timeOf(m.createdAt)}
            </time>
            {m.editedAt && !m.deleted && <span className="text-xs text-subtle">edited</span>}
            {m.mine && !m.deleted && c.canPost && (
              <span className="ml-auto flex gap-1 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Edit message"
                    onClick={() => setEditing(m.id)}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </Button>
                )}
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
                await chatApi.edit(organization.id, id, m.id, doc);
                setEditing(null);
                await refresh();
              }}
            />
          ) : (
            <RichTextView doc={m.body} imageUrl={noImage} />
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-divider px-3 py-2 sm:px-5">
        <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
          <Link href={back} aria-label="Back to conversations">
            <ArrowLeft className="size-4" aria-hidden />
          </Link>
        </Button>
        <h2 className="min-w-0 flex-1 truncate font-semibold">{c.title}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={c.muted ? 'Unmute conversation' : 'Mute conversation'}
          aria-pressed={c.muted}
          onClick={() => void toggleMute()}
        >
          {c.muted ? (
            <BellOff className="size-4" aria-hidden />
          ) : (
            <Bell className="size-4" aria-hidden />
          )}
        </Button>
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
      >
        {messages.hasNextPage && (
          <div className="mb-4 text-center">
            <Button
              variant="ghost"
              size="sm"
              loading={messages.isFetchingNextPage}
              onClick={loadOlder}
            >
              Show older messages
            </Button>
          </div>
        )}
        {items.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-muted-foreground">
            No messages yet.{c.canPost ? ' Write the first one.' : ''}
          </p>
        ) : (
          <ul className="space-y-4">{items.map(row)}</ul>
        )}
      </div>

      <div className="border-t border-divider p-3 sm:px-5">
        {c.canPost ? (
          <CommentComposer
            label="Message"
            placeholder={`Message ${c.title}`}
            submitLabel="Send"
            imageUrl={noImage}
            onSubmit={async (doc) => {
              await chatApi.post(organization.id, id, doc);
              atBottom.current = true;
              await refresh();
            }}
          />
        ) : (
          <p className="text-center text-[13px] text-muted-foreground">
            You can read this conversation but not write in it.
          </p>
        )}
      </div>

      <ConfirmationDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this message?"
        description="The text is removed for everyone. A note that it was deleted stays."
        confirmLabel="Delete message"
        onConfirm={async () => {
          await chatApi.remove(organization.id, id, deleting!);
          await refresh();
        }}
      />
    </>
  );
}
