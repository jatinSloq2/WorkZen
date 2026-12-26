'use client';

import { BellOff, MessageSquarePlus, MessagesSquare, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { cn } from '@/lib/utils';
import { useConversations } from './hooks';
import { NewMessageDialog } from './new-message-dialog';
import { Thread } from './thread';

/** Two panes on a wide screen. On a phone, the list and the conversation take turns. */
export function ChatScreen() {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const { organization, can } = useOrg();
  const conversations = useConversations();
  const [starting, setStarting] = useState(false);

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] min-h-0">
      <aside
        className={cn(
          'w-full shrink-0 flex-col border-r border-divider md:flex md:w-72',
          conversationId ? 'hidden' : 'flex',
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2">
          <h1 className="text-lg font-bold">Chat</h1>
          {can('chat.post') && (
            <Button size="sm" variant="secondary" onClick={() => setStarting(true)}>
              <MessageSquarePlus className="size-4" aria-hidden /> New message
            </Button>
          )}
        </div>
        <nav aria-label="Conversations" className="min-h-0 flex-1 overflow-y-auto p-2">
          {conversations.isPending ? (
            <LoadingState label="Loading conversations" />
          ) : conversations.isError ? (
            <EmptyState
              title="We couldn’t load your conversations"
              action={<Button onClick={() => conversations.refetch()}>Try again</Button>}
            />
          ) : conversations.data.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">
              You have no conversations yet. Team chats appear when you join a team.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.data.map((c) => (
                <li key={c.id}>
                  <Link
                    href={workspacePath(organization.slug, `/chat/${c.id}`)}
                    aria-current={c.id === conversationId ? 'page' : undefined}
                    className={cn(
                      'flex h-11 items-center gap-2.5 rounded-button px-2.5 text-[13px] hover:bg-hover',
                      c.id === conversationId && 'bg-hover',
                      c.unread > 0 && !c.muted && 'font-semibold',
                    )}
                  >
                    {c.kind === 'team' ? (
                      <Users className="size-6 shrink-0 text-muted-foreground" aria-hidden />
                    ) : (
                      <Avatar name={c.title} size="sm" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    {c.muted && <BellOff className="size-3.5 text-subtle" aria-label="Muted" />}
                    {c.unread > 0 && (
                      <span
                        className={cn(
                          'min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5',
                          c.muted
                            ? 'bg-hover text-muted-foreground'
                            : 'bg-primary text-primary-foreground',
                        )}
                      >
                        {c.unread > 99 ? '99+' : c.unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
      </aside>

      <section className={cn('min-w-0 flex-1 flex-col md:flex', conversationId ? 'flex' : 'hidden')}>
        {conversationId ? (
          <Thread key={conversationId} id={conversationId} />
        ) : (
          <EmptyState
            icon={MessagesSquare}
            title="Choose a conversation"
            description="Pick a team or a person on the left."
            className="m-auto"
          />
        )}
      </section>

      <NewMessageDialog open={starting} onOpenChange={setStarting} />
    </div>
  );
}
