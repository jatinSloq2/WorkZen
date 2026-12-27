'use client';

import type { ChatConversationDto } from '@work/shared';
import { BellOff, Hash, MessageSquarePlus, MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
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
          'flex h-16 items-center gap-3 rounded-card px-2.5 hover:bg-hover',
          open && 'bg-hover',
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
  useFixedScreen();

  return (
    <>
      <div
        className={cn(
          // The top bar is 3.5rem high.
          'flex h-[calc(var(--chat-height,100dvh)-3.5rem)] min-h-0 overflow-hidden bg-surface',
          conversationId &&
            'max-md:fixed max-md:inset-x-0 max-md:top-[var(--chat-top,0px)] max-md:z-40 max-md:h-[var(--chat-height,100dvh)]',
        )}
      >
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
            ) : conversations.data.length === 0 ? (
              <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">
                You have no conversations yet. Join a team or a channel.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {conversations.data.map((c) => (
                  <Row
                    key={c.id}
                    c={c}
                    href={workspacePath(organization.slug, `/chat/${c.id}`)}
                    open={c.id === conversationId}
                  />
                ))}
              </ul>
            )}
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
            <EmptyState
              icon={MessagesSquare}
              title="Choose a conversation"
              description="Pick a team or a person on the left."
              className="m-auto"
            />
          )}
        </section>
      </div>

      <NewMessageDialog open={starting} onOpenChange={setStarting} />
      <ChannelsDialog open={browsing} onOpenChange={setBrowsing} />
    </>
  );
}
