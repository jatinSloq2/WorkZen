'use client';

import {
  BellOff,
  FolderKanban,
  Hash,
  Lock,
  MessageSquarePlus,
  MessagesSquare,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { cn } from '@/lib/utils';
import { ChannelsDialog } from './channels-dialog';
import { useConversations } from './hooks';
import { NewMessageDialog } from './new-message-dialog';

const KIND_ICON = { team: Users, project: FolderKanban, public: Hash, private: Lock };

function KindIcon({ kind }: { kind: keyof typeof KIND_ICON }) {
  const Icon = KIND_ICON[kind];
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
}

/** Two panes on a wide screen. On a phone, the list and the conversation take turns. */
export function ChatScreen({ children }: { children: ReactNode }) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const { organization, can } = useOrg();
  const conversations = useConversations();
  const [starting, setStarting] = useState(false);
  const [browsing, setBrowsing] = useState(false);

  return (
    <PageContainer className={cn(conversationId && 'px-2 py-2 sm:px-8 sm:py-8')}>
      {/* On a phone an open conversation gets the whole screen. */}
      <div className={cn(conversationId && 'hidden md:block')}>
        <PageHeader
          title="Chat"
          description="Teams, projects, channels and direct messages."
          actions={
            <>
              <Button variant="secondary" onClick={() => setBrowsing(true)}>
                <Hash className="size-4" aria-hidden /> Channels
              </Button>
              {can('chat.post') && (
                <Button onClick={() => setStarting(true)}>
                  <MessageSquarePlus className="size-4" aria-hidden /> New message
                </Button>
              )}
            </>
          }
        />
      </div>

      <Card
        className={cn(
          'flex min-h-96 overflow-hidden md:h-[calc(100dvh-15rem)]',
          conversationId ? 'h-[calc(100dvh-5rem)]' : 'h-[calc(100dvh-16rem)]',
        )}
      >
        <aside
          className={cn(
            'w-full shrink-0 flex-col border-r border-divider md:flex md:w-72',
            conversationId ? 'hidden' : 'flex',
          )}
        >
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
              You have no conversations yet. Join a team or a channel.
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
                    {c.kind === 'direct' ? (
                      <Avatar name={c.title} size="sm" />
                    ) : (
                      <KindIcon kind={c.kind} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    {c.status !== 'active' && (
                      <Badge>{c.status === 'left' ? 'Left' : 'Closed'}</Badge>
                    )}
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
      </Card>

      <NewMessageDialog open={starting} onOpenChange={setStarting} />
      <ChannelsDialog open={browsing} onOpenChange={setBrowsing} />
    </PageContainer>
  );
}
