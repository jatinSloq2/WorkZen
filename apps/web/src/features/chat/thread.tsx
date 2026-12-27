'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ChatConversationDto, ChatMessageDto } from '@work/shared';
import { Archive, ArrowLeft, Bell, BellOff, LogOut, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { CommentComposer } from '@/features/collaboration/comment-composer';
import { RichTextView } from '@/features/collaboration/rich-text-view';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi, chatKey } from './api';
import { countReply, showMessage, showRead } from './cache';
import { useConversation, useMessages, useReplies } from './hooks';
import { MembersDialog } from './members-dialog';
import { MessageList, noImage } from './message-list';

/** Pages arrive newest first; each page is already in reading order. */
const inOrder = (pages: { items: ChatMessageDto[] }[] | undefined) =>
  [...(pages ?? [])].reverse().flatMap((p) => p.items);

function closedNote(c: ChatConversationDto) {
  if (c.status === 'left') return 'You left. You can read the messages up to then.';
  if (c.status === 'closed') return 'This conversation is closed. Its messages are kept.';
  return 'You can read this conversation but not write in it.';
}

function Composer({ c, parentId }: { c: ChatConversationDto; parentId?: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  return (
    <div className="border-t border-divider p-2 sm:px-5 sm:py-3">
      {c.canPost ? (
        <CommentComposer
          label={parentId ? 'Reply' : 'Message'}
          placeholder={parentId ? 'Reply in thread' : `Message ${c.title}`}
          submitLabel="Send"
          imageUrl={noImage}
          onSubmit={async (doc) => {
            const { message } = await chatApi.post(organization.id, c.id, doc, parentId);
            showMessage(queryClient, organization.id, c.id, message, parentId);
            if (parentId) countReply(queryClient, organization.id, c.id, parentId);
          }}
        />
      ) : (
        <p className="py-1 text-center text-[13px] text-muted-foreground">{closedNote(c)}</p>
      )}
    </div>
  );
}

function Replies({ c, parent }: { c: ChatConversationDto; parent: ChatMessageDto }) {
  const replies = useReplies(c.id, parent.id);
  if (replies.isPending) return <LoadingState label="Loading replies" className="m-auto" />;
  return (
    <>
      <MessageList
        conversationId={c.id}
        items={inOrder(replies.data?.pages)}
        hasOlder={replies.hasNextPage}
        loadingOlder={replies.isFetchingNextPage}
        onOlder={() => void replies.fetchNextPage()}
        parentId={parent.id}
        empty="No replies yet."
        head={
          <div className="mb-4 border-b border-divider pb-3">
            <p className="text-[13px] font-semibold">{parent.authorName ?? 'Former member'}</p>
            {parent.body ? (
              <RichTextView doc={parent.body} imageUrl={noImage} />
            ) : (
              <p className="text-[13px] italic text-subtle">This message was deleted</p>
            )}
          </div>
        }
      />
      {/* No new replies under a deleted message. */}
      {!parent.deleted && <Composer c={c} parentId={parent.id} />}
    </>
  );
}

export function Thread({ id }: { id: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const conversation = useConversation(id);
  const messages = useMessages(id);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [confirm, setConfirm] = useState<'leave' | 'archive' | null>(null);
  const marked = useRef(0);

  const current = conversation.data;
  // The newest message on screen can be ahead of the conversation's own counter.
  const lastSeq = Math.max(
    current?.lastSeq ?? 0,
    ...(messages.data?.pages[0]?.items.map((m) => m.seq) ?? []),
  );
  const unread = current?.unread ?? 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: chatKey(organization.id) });

  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      if (!current || lastSeq === 0 || unread === 0 || marked.current >= lastSeq) return;
      marked.current = lastSeq;
      chatApi
        .markRead(organization.id, id, lastSeq)
        .then(() => showRead(queryClient, organization.id, current))
        .catch(() => {
          marked.current = 0;
        });
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [organization.id, id, lastSeq, unread, current, queryClient]);

  const back = workspacePath(organization.slug, '/chat');

  if (conversation.isError || messages.isError) {
    return (
      <EmptyState
        title="This conversation is not available"
        description="You do not have access to it."
        action={
          <Button asChild variant="secondary">
            <Link href={back}>Back to chat</Link>
          </Button>
        }
        className="m-auto py-16"
      />
    );
  }
  if (!conversation.data || messages.isPending) {
    return <LoadingState label="Loading messages" className="m-auto" />;
  }
  const c = conversation.data;
  const items = inOrder(messages.data.pages);
  // Looked up each time, so edits and deletion of the parent show up in its thread.
  const parent = items.find((m) => m.id === threadId);
  const isChannel = c.kind === 'public' || c.kind === 'private';

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  return (
    <>
      <header className="flex items-center gap-1 border-b border-divider px-3 py-2 sm:px-5">
        {parent ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to the conversation"
            onClick={() => setThreadId(null)}
          >
            <ArrowLeft className="size-4" aria-hidden />
          </Button>
        ) : (
          <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
            <Link href={back} aria-label="Back to conversations">
              <ArrowLeft className="size-4" aria-hidden />
            </Link>
          </Button>
        )}
        <h2 className="min-w-0 flex-1 truncate font-semibold">
          {parent ? `Thread in ${c.title}` : c.title}
        </h2>
        {c.canJoin && (
          <Button size="sm" onClick={() => void run(() => chatApi.join(organization.id, id))}>
            Join
          </Button>
        )}
        {isChannel && c.status !== 'left' && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Channel members"
            onClick={() => setShowMembers(true)}
          >
            <Users className="size-4" aria-hidden />
          </Button>
        )}
        {c.canLeave && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Leave channel"
            onClick={() => setConfirm('leave')}
          >
            <LogOut className="size-4" aria-hidden />
          </Button>
        )}
        {c.canManage && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Archive channel"
            onClick={() => setConfirm('archive')}
          >
            <Archive className="size-4" aria-hidden />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={c.muted ? 'Unmute conversation' : 'Mute conversation'}
          aria-pressed={c.muted}
          onClick={() => void run(() => chatApi.mute(organization.id, id, !c.muted))}
        >
          {c.muted ? (
            <BellOff className="size-4" aria-hidden />
          ) : (
            <Bell className="size-4" aria-hidden />
          )}
        </Button>
      </header>

      {parent ? (
        <Replies key={parent.id} c={c} parent={parent} />
      ) : (
        <>
          <MessageList
            conversationId={id}
            items={items}
            hasOlder={messages.hasNextPage}
            loadingOlder={messages.isFetchingNextPage}
            onOlder={() => void messages.fetchNextPage()}
            onThread={(m) => setThreadId(m.id)}
            empty={c.canPost ? 'No messages yet. Write the first one.' : 'No messages yet.'}
          />
          <Composer c={c} />
        </>
      )}

      <MembersDialog conversation={c} open={showMembers} onOpenChange={setShowMembers} />
      <ConfirmationDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'archive' ? 'Archive this channel?' : 'Leave this channel?'}
        description={
          confirm === 'archive'
            ? 'Nobody can write in it any more. Its messages are kept.'
            : 'You keep the messages up to now and get no new ones.'
        }
        confirmLabel={confirm === 'archive' ? 'Archive channel' : 'Leave channel'}
        onConfirm={async () => {
          await (confirm === 'archive' ? chatApi.archive : chatApi.leave)(organization.id, id);
          await refresh();
        }}
      />
    </>
  );
}
