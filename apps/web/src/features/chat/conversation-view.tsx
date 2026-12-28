'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { ChatConversationDto, ChatMessageDto, ChatQuoteDto, RichDoc } from '@work/shared';
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  LogOut,
  MoreVertical,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { workspacePath } from '@/features/navigation/nav';
import { useSearchParams } from 'next/navigation';
import { ReadByDialog } from './read-by-dialog';
import { useTyping } from './typing';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi, chatKey } from './api';
import { showDeleted, showMessage, showRead } from './cache';
import { ChatAvatar } from './chat-avatar';
import { useConversation, useMembers, useMessages } from './hooks';
import { MembersDialog } from './members-dialog';
import { MessageBox } from './message-box';
import { MessageList } from './message-list';
import { newId, presenceText, quoteOf } from './model';
import {
  discardOutgoing,
  getDraft,
  retryOutgoing,
  saveDraft,
  sendOutgoing,
  storeKey,
  useOutbox,
} from './store';

/** Pages arrive newest first; each page is already in reading order. */
const inOrder = (pages: { items: ChatMessageDto[] }[] | undefined) =>
  [...(pages ?? [])].reverse().flatMap((p) => p.items);

function closedNote(c: ChatConversationDto) {
  if (c.status === 'left') return 'You left. You can read the messages up to then.';
  if (c.status === 'closed') return 'This conversation is closed. Its messages are kept.';
  return 'You can read this conversation but not write in it.';
}

export function ConversationView({ id }: { id: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const conversation = useConversation(id);
  const messages = useMessages(id);
  const c = conversation.data;
  const hasMembers = c !== undefined && c.kind !== 'direct' && c.status !== 'left';
  const members = useMembers(id, hasMembers);
  const key = storeKey(organization.memberId, id);
  const outbox = useOutbox(key);

  const [replyTo, setReplyTo] = useState<ChatQuoteDto | null>(() => getDraft(key).replyTo);
  const [editing, setEditing] = useState<ChatMessageDto | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [confirm, setConfirm] = useState<'leave' | 'archive' | null>(null);
  const marked = useRef(0);
  const [info, setInfo] = useState<string | null>(null);
  const jumpTo = useSearchParams().get('m');
  const writers = useTyping(id);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Open menus and dialogs use Escape themselves and mark it handled.
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (editing) setEditing(null);
      else if (replyTo) {
        setReplyTo(null);
        saveDraft(key, { replyTo: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, replyTo, key]);

  const items = useMemo(() => inOrder(messages.data?.pages), [messages.data]);
  // The newest message on screen can be ahead of the conversation's own counter.
  const lastSeq = Math.max(c?.lastSeq ?? 0, items.at(-1)?.seq ?? 0);
  const unread = c?.unread ?? 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: chatKey(organization.id) });

  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      if (!c || lastSeq === 0 || unread === 0 || marked.current >= lastSeq) return;
      marked.current = lastSeq;
      chatApi
        .markRead(organization.id, id, lastSeq)
        .then(({ cleared }) => {
          showRead(queryClient, organization.id, c);
          if (cleared > 0) {
            void queryClient.invalidateQueries({ queryKey: ['notifications', organization.id] });
          }
        })
        .catch(() => {
          marked.current = 0;
        });
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [organization.id, id, lastSeq, unread, c, queryClient]);

  const latest = useRef(messages);
  latest.current = messages;
  // `cancelRefetch: false` shares a request that is already on its way.
  const loadOlder = useCallback(
    () => void latest.current.fetchNextPage({ cancelRefetch: false }),
    [],
  );
  const loadUntil = useCallback(
    async (found: (list: ChatMessageDto[]) => boolean, pages: number) => {
      let list = inOrder(latest.current.data?.pages);
      let more = latest.current.hasNextPage;
      for (let i = 0; i < pages && more && !found(list); i++) {
        const next = await latest.current.fetchNextPage({ cancelRefetch: false });
        if (next.isError || !next.data) break;
        list = inOrder(next.data.pages);
        more = next.hasNextPage;
      }
      return found(list);
    },
    [],
  );

  const back = workspacePath(organization.slug, '/chat');

  // A failed load of older messages keeps what is here. Losing access empties the query first.
  if (conversation.isError || (messages.isError && !messages.data)) {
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
  if (!c || !messages.data) {
    return <LoadingState label="Loading messages" className="m-auto" />;
  }

  const { receipts, presence } = messages.data.pages[0] ?? {};
  const isChannel = c.kind === 'public' || c.kind === 'private';
  const people = (members.data ?? [])
    .map((m) => (m.memberId === organization.memberId ? 'You' : m.name))
    .join(', ');
  // Read from the list again, so an edit or deletion shows in the bar above the box.
  const quoted = replyTo && items.find((m) => m.id === replyTo.id);
  const replying = quoted ? quoteOf(quoted) : replyTo;

  function reply(quote: ChatQuoteDto | null) {
    setReplyTo(quote);
    saveDraft(key, { replyTo: quote });
  }

  function send(body: RichDoc) {
    const clientId = newId();
    // A message deleted in the meantime cannot be quoted any more.
    const quote = replying && !replying.deleted ? replying : null;
    sendOutgoing(
      key,
      { id: clientId, body, replyTo: quote, createdAt: new Date().toISOString(), error: null },
      async () => {
        const { message } = await chatApi.post(organization.id, id, {
          body,
          replyToId: quote?.id,
          clientId,
        });
        showMessage(queryClient, organization.id, id, message);
      },
    );
    reply(null);
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-divider bg-surface px-2 sm:px-4">
        <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
          <Link href={back} aria-label="Back to conversations">
            <ArrowLeft className="size-4" aria-hidden />
          </Link>
        </Button>
        <ChatAvatar kind={c.kind} title={c.title} className="size-9" />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 font-semibold leading-tight">
            <span className="truncate">{c.title}</span>
            {c.muted && <BellOff className="size-3.5 shrink-0 text-subtle" aria-label="Muted" />}
          </h2>
          {c.kind === 'direct' && presence && (
            <p className="truncate text-xs text-muted-foreground">{presenceText(presence)}</p>
          )}
          {hasMembers && people && (
            <button
              type="button"
              onClick={() => setShowMembers(true)}
              className="block max-w-full truncate text-xs text-muted-foreground hover:underline"
            >
              {people}
            </button>
          )}
        </div>
        {c.canJoin && (
          <Button size="sm" onClick={() => void run(() => chatApi.join(organization.id, id))}>
            Join
          </Button>
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Conversation actions">
              <MoreVertical className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {hasMembers && (
              <DropdownMenuItem onSelect={() => setShowMembers(true)}>
                <Users className="size-4" aria-hidden /> Members
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => void run(() => chatApi.mute(organization.id, id, !c.muted))}
            >
              {c.muted ? (
                <Bell className="size-4" aria-hidden />
              ) : (
                <BellOff className="size-4" aria-hidden />
              )}
              {c.muted ? 'Unmute' : 'Mute'}
            </DropdownMenuItem>
            {c.canLeave && (
              <DropdownMenuItem onSelect={() => setConfirm('leave')}>
                <LogOut className="size-4" aria-hidden /> Leave channel
              </DropdownMenuItem>
            )}
            {isChannel && c.canManage && (
              <DropdownMenuItem destructive onSelect={() => setConfirm('archive')}>
                <Archive className="size-4" aria-hidden /> Archive channel
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <MessageList
        conversation={c}
        items={items}
        outbox={outbox}
        receipts={receipts}
        hasOlder={messages.hasNextPage}
        loadingOlder={messages.isFetchingNextPage}
        olderFailed={messages.isFetchNextPageError}
        loadOlder={loadOlder}
        loadUntil={loadUntil}
        onReply={(m) => {
          setEditing(null);
          reply(quoteOf(m));
        }}
        onEdit={setEditing}
        onDelete={(m) => setDeleting(m.id)}
        onReact={(m, emoji, on) => {
          chatApi
            .react(organization.id, id, m.id, emoji, on)
            .then(({ message }) => showMessage(queryClient, organization.id, id, message))
            .catch((err: Error) => toast.error(err.message));
        }}
        onInfo={(m) => setInfo(m.id)}
        jumpTo={jumpTo}
        onRetry={(messageId) => retryOutgoing(key, messageId)}
        onDiscard={(messageId) => discardOutgoing(key, messageId)}
      />

      <p aria-live="polite" className="shrink-0 px-4 text-xs text-muted-foreground">
        {writers.length > 0 &&
          (writers.length > 2
            ? 'Several people are typing…'
            : `${writers.join(' and ')} ${writers.length === 1 ? 'is' : 'are'} typing…`)}
      </p>
      {info && <ReadByDialog conversationId={id} messageId={info} onClose={() => setInfo(null)} />}

      <div className="shrink-0 border-t border-divider bg-surface p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
        {c.canPost ? (
          <MessageBox
            draftKey={key}
            placeholder={`Message ${c.title}`}
            replyTo={replying}
            editing={editing}
            onCancelReply={() => reply(null)}
            onCancelEdit={() => setEditing(null)}
            onSend={send}
            onTyping={() => void chatApi.typing(organization.id, id).catch(() => undefined)}
            people={(members.data ?? [])
              .filter((m) => m.memberId !== organization.memberId)
              .map((m) => ({ memberId: m.memberId, name: m.name }))}
            onSendFile={async (file) => {
              const quote = replying && !replying.deleted ? replying.id : undefined;
              const message = await chatApi.upload(organization.id, id, file, quote);
              showMessage(queryClient, organization.id, id, message);
              reply(null);
            }}
            onSaveEdit={async (target, body) => {
              const { message } = await chatApi.edit(organization.id, id, target.id, body);
              showMessage(queryClient, organization.id, id, message);
              setEditing(null);
            }}
          />
        ) : (
          <p className="py-1 text-center text-[13px] text-muted-foreground">{closedNote(c)}</p>
        )}
      </div>

      </div>

      {hasMembers && members.data && (
        <aside
          aria-label="Members"
          className="hidden w-64 shrink-0 flex-col border-l border-divider xl:flex"
        >
          <header className="flex h-14 shrink-0 items-center justify-between border-b border-divider px-4">
            <h3 className="font-semibold">Members ({members.data.length})</h3>
            {c.canManage && (
              <Button variant="ghost" size="sm" onClick={() => setShowMembers(true)}>
                Manage
              </Button>
            )}
          </header>
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
            {members.data.map((m) => (
              <li key={m.memberId} className="flex items-center gap-2.5 px-1 py-1">
                <Avatar name={m.name} />
                <span className="min-w-0 truncate text-[13px]">
                  {m.memberId === organization.memberId ? `${m.name} (you)` : m.name}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      )}

      <MembersDialog conversation={c} open={showMembers} onOpenChange={setShowMembers} />
      <ConfirmationDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this message?"
        description="It will show as “This message was deleted”."
        confirmLabel="Delete message"
        onConfirm={async () => {
          await chatApi.remove(organization.id, id, deleting!);
          showDeleted(queryClient, organization.id, id, deleting!);
          if (editing?.id === deleting) setEditing(null);
        }}
      />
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
    </div>
  );
}
