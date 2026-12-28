'use client';

import type { ChatConversationDto } from '@work/shared';
import { BellOff, Hash, MessageSquarePlus, MessagesSquare, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SearchInput } from '@/components/ui/search-input';
import { workspacePath } from '@/features/navigation/nav';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchResults } from './search-results';
import { chatApi } from './api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrg } from '@/features/organizations/org-context';
import { cn } from '@/lib/utils';
import { ChannelsDialog } from './channels-dialog';
import { ChatAvatar } from './chat-avatar';
import { useConversations, useMounted } from './hooks';
import { listTime } from './model';
import { NewMessageDialog } from './new-message-dialog';

/**
 * Stops the page itself from scrolling, and follows the visible area so that the phone keyboard
 * never pushes the header or the message box off the screen.
 */
function useFixedScreen() {
  useEffect(() => {
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    const view = window.visualViewport;
    const fit = () => {
      // Zoomed in, the visible area is only a part of the screen: leave the layout alone.
      if (!view || view.scale > 1.01) return;
      root.style.setProperty('--chat-height', `${view.height}px`);
      root.style.setProperty('--chat-top', `${view.offsetTop}px`);
    };
    fit();
    view?.addEventListener('resize', fit);
    view?.addEventListener('scroll', fit);
    return () => {
      view?.removeEventListener('resize', fit);
      view?.removeEventListener('scroll', fit);
      root.style.overflow = overflow;
      root.style.removeProperty('--chat-height');
      root.style.removeProperty('--chat-top');
    };
  }, []);
}

function previewOf(c: ChatConversationDto) {
  const last = c.lastMessage;
  if (!last) return 'No messages yet';
  const text = last.text ?? 'This message was deleted';
  if (last.mine) return `You: ${text}`;
  if (c.kind === 'direct') return text;
  return `${last.authorName ?? 'Former member'}: ${text}`;
}

function Row({ c, href, open }: { c: ChatConversationDto; href: string; open: boolean }) {
  const mounted = useMounted();
  const unread = c.unread > 0;
  return (
    <li>
      <Link
        href={href}
        aria-current={open ? 'page' : undefined}
        className={cn(
          'flex h-16 items-center gap-3 rounded-card border border-transparent px-2.5 hover:bg-hover',
          open && 'border-border bg-hover',
        )}
      >
        <ChatAvatar kind={c.kind} title={c.title} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.title}</span>
            {c.status !== 'active' && <Badge>{c.status === 'left' ? 'Left' : 'Closed'}</Badge>}
            {c.lastMessage && (
              <time dateTime={c.lastMessage.createdAt} className="shrink-0 text-[11px] text-subtle">
                {mounted ? listTime(c.lastMessage.createdAt) : ''}
              </time>
            )}
          </span>
          <span className="flex items-center gap-2">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-[13px]',
                unread && !c.muted ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {previewOf(c)}
            </span>
            {c.muted && <BellOff className="size-3.5 shrink-0 text-subtle" aria-label="Muted" />}
            {unread && (
              <span
                className={cn(
                  'min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5',
                  c.muted
                    ? 'bg-hover text-muted-foreground'
                    : 'bg-primary text-primary-foreground',
                )}
              >
                {c.unread > 99 ? '99+' : c.unread}
                <span className="sr-only"> unread</span>
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

const SECTIONS = [
  { label: 'Teams', kinds: ['team'] },
  { label: 'Projects and channels', kinds: ['project', 'public', 'private'] },
  { label: 'Direct messages', kinds: ['direct'] },
] as const;

/** The conversations under their headings, newest first inside each. */
function Sections({
  conversations,
  href,
  openId,
}: {
  conversations: ChatConversationDto[];
  href: (id: string) => string;
  openId?: string;
}) {
  return SECTIONS.map((section) => {
    const rows = conversations.filter((c) => (section.kinds as readonly string[]).includes(c.kind));
    if (rows.length === 0) return null;
    return (
      <section key={section.label} aria-label={section.label} className="pb-2">
        <h2 className="px-2.5 pb-1 pt-2 text-xs font-semibold text-subtle">{section.label}</h2>
        <ul className="space-y-0.5">
          {rows.map((c) => (
            <Row key={c.id} c={c} href={href(c.id)} open={c.id === openId} />
          ))}
        </ul>
      </section>
    );
  });
}

/** A once-a-day email listing chats with unread messages. Off until the person asks. */
function DigestSetting() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const key = ['chat-digest', organization.id];
  const query = useQuery({ queryKey: key, queryFn: () => chatApi.digest(organization.id) });
  const save = useMutation({
    mutationFn: (enabled: boolean) => chatApi.setDigest(organization.id, enabled),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
  return (
    <label className="flex items-center gap-2.5 text-[13px]">
      <Checkbox
        checked={query.data?.enabled ?? false}
        disabled={!query.data || save.isPending}
        onCheckedChange={(on) => save.mutate(on === true)}
      />
      Email me once a day about unread messages
    </label>
  );
}

/** What the right side shows before a conversation is chosen. */
function ChatHome({
  unread,
  href,
  onMessage,
  onChannels,
}: {
  unread: ChatConversationDto[];
  href: (id: string) => string;
  /** Absent for people who may only read. */
  onMessage?: () => void;
  onChannels: () => void;
}) {
  return (
    <div className="m-auto w-full max-w-xl space-y-4 overflow-y-auto p-6">
      <EmptyState
        icon={MessagesSquare}
        title="Your team conversations"
        description="Open a conversation on the left, or start something new."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {onMessage && (
              <Button onClick={onMessage}>
                <MessageSquarePlus className="size-4" aria-hidden /> New message
              </Button>
            )}
            <Button variant="secondary" onClick={onChannels}>
              <Hash className="size-4" aria-hidden /> Browse channels
            </Button>
          </div>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Waiting for you</CardTitle>
          <CardDescription>
            {unread.length === 0 ? 'You are all caught up.' : 'Conversations with new messages.'}
          </CardDescription>
        </CardHeader>
        {unread.length > 0 && (
          <CardContent className="p-2">
            <ul className="space-y-0.5">
              {unread.slice(0, 5).map((c) => (
                <Row key={c.id} c={c} href={href(c.id)} open={false} />
              ))}
            </ul>
          </CardContent>
        )}
      </Card>
      <DigestSetting />
      <p className="hidden text-xs text-subtle md:block">
        Shortcuts: Alt+↑ or Alt+↓ previous or next chat, Alt+S search, Alt+N new message, Esc
        cancels a reply or edit.
      </p>
    </div>
  );
}

/**
 * The list on the left and the open conversation on the right. On a phone they take turns, and an
 * open conversation covers the whole screen.
 */
export function ChatScreen({ children }: { children: ReactNode }) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const { organization, can } = useOrg();
  const conversations = useConversations();
  const [starting, setStarting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  useFixedScreen();

  const all = conversations.data ?? [];
  const words = search.trim().toLowerCase();
  const shown = all.filter(
    (c) => (!onlyUnread || c.unread > 0) && c.title.toLowerCase().includes(words),
  );
  const href = (id: string) => workspacePath(organization.slug, `/chat/${id}`);

  const router = useRouter();
  const mayPost = can('chat.post');
  const ids = shown.map((c) => c.id);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
        if (ids.length === 0) return;
        event.preventDefault();
        const step = event.code === 'ArrowDown' ? 1 : -1;
        const at = ids.indexOf(conversationId ?? '');
        const next = at < 0 ? 0 : (at + step + ids.length) % ids.length;
        router.push(workspacePath(organization.slug, `/chat/${ids[next]}`));
      } else if (event.code === 'KeyS') {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('[data-chat-search] input')?.focus();
      } else if (event.code === 'KeyN' && mayPost) {
        event.preventDefault();
        setStarting(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <div
        className={cn(
          // The top bar is 3.5rem high.
          'flex h-[calc(var(--chat-height,100dvh)-3.5rem)] min-h-0 md:p-4',
          conversationId &&
            'max-md:fixed max-md:inset-x-0 max-md:top-[var(--chat-top,0px)] max-md:z-40 max-md:h-[var(--chat-height,100dvh)]',
        )}
      >
        <div className="flex min-h-0 w-full min-w-0 overflow-hidden bg-surface md:rounded-card md:border md:border-border">
        <aside
          className={cn(
            'w-full min-w-0 shrink-0 flex-col border-r border-divider md:flex md:w-80',
            conversationId ? 'hidden' : 'flex',
          )}
        >
          <header className="flex h-14 shrink-0 items-center gap-1 border-b border-divider px-3">
            <h1 className="min-w-0 flex-1 truncate text-lg font-bold tracking-tight">Chat</h1>
            <Button variant="ghost" size="sm" onClick={() => setBrowsing(true)}>
              <Hash className="size-4" aria-hidden /> Channels
            </Button>
            {can('chat.post') && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="New message"
                onClick={() => setStarting(true)}
              >
                <MessageSquarePlus className="size-[18px]" aria-hidden />
              </Button>
            )}
          </header>
          <div data-chat-search className="shrink-0 space-y-2 border-b border-divider p-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              label="Search conversations"
              placeholder="Search conversations"
            />
            <div className="flex gap-2">
              {[false, true].map((unreadOnly) => (
                <Button
                  key={String(unreadOnly)}
                  size="sm"
                  variant={onlyUnread === unreadOnly ? 'secondary' : 'ghost'}
                  aria-pressed={onlyUnread === unreadOnly}
                  onClick={() => setOnlyUnread(unreadOnly)}
                >
                  {unreadOnly ? 'Unread' : 'All'}
                </Button>
              ))}
            </div>
          </div>
          <nav
            aria-label="Conversations"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2"
          >
            {conversations.isPending ? (
              <LoadingState label="Loading conversations" />
            ) : conversations.isError && !conversations.data ? (
              <EmptyState
                title="We couldn’t load your conversations"
                action={<Button onClick={() => conversations.refetch()}>Try again</Button>}
              />
            ) : all.length === 0 ? (
              <EmptyState
                icon={MessagesSquare}
                title="No conversations yet"
                description="Join a team or a channel to start talking."
              />
            ) : shown.length === 0 ? (
              <EmptyState icon={SearchX} title={words ? 'Nothing matches' : 'Nothing unread'} />
            ) : (
              <Sections conversations={shown} href={href} openId={conversationId} />
            )}
            {words.length >= 2 && <SearchResults q={search.trim()} href={href} />}
          </nav>
        </aside>

        <section
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col bg-background md:flex',
            conversationId ? 'flex' : 'hidden',
          )}
        >
          {conversationId ? (
            children
          ) : (
            <ChatHome
              unread={all.filter((c) => c.unread > 0 && !c.muted)}
              href={href}
              onMessage={can('chat.post') ? () => setStarting(true) : undefined}
              onChannels={() => setBrowsing(true)}
            />
          )}
        </section>
        </div>
      </div>

      <NewMessageDialog open={starting} onOpenChange={setStarting} />
      <ChannelsDialog open={browsing} onOpenChange={setBrowsing} />
    </>
  );
}
