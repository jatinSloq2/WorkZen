'use client';

import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Pagination } from '@/components/ui/pagination';
import { useOrg } from '@/features/organizations/org-context';
import { workspacePath } from '@/features/navigation/nav';
import { notificationsApi, notificationsKey } from './api';
import { useMarkAllRead, useMarkRead } from './hooks';
import { NotificationRow } from './notification-row';

const PAGE_SIZE = 20;

export function InboxScreen() {
  const { organization } = useOrg();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...notificationsKey(organization.id), 'list', filter, page],
    queryFn: () =>
      notificationsApi.list(organization.id, { page, pageSize: PAGE_SIZE, filter }),
    refetchOnWindowFocus: true,
    placeholderData: (previous) => previous,
  });
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  const choose = (next: 'all' | 'unread') => {
    setFilter(next);
    setPage(1);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Inbox"
        description="What needs your attention, from work you can open."
        actions={
          <>
            <Button variant="secondary" size="sm" asChild>
              <Link href={workspacePath(organization.slug, '/settings/notifications')}>
                Notification settings
              </Link>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!query.data || query.data.unread === 0}
              loading={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all read
            </Button>
          </>
        }
      />
      <div role="group" aria-label="Filter" className="flex gap-2">
        {(['all', 'unread'] as const).map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? 'primary' : 'secondary'}
            aria-pressed={filter === f}
            onClick={() => choose(f)}
          >
            {f === 'all' ? 'All' : `Unread${query.data ? ` (${query.data.unread})` : ''}`}
          </Button>
        ))}
      </div>
      <Card className="overflow-hidden p-0">
        {query.isPending ? (
          <LoadingState label="Loading notifications" />
        ) : query.isError ? (
          <div className="p-4">
            <Alert variant="error">
              Could not load your notifications.{' '}
              <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void query.refetch()}>
                Try again
              </Button>
            </Alert>
          </div>
        ) : query.data.items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={filter === 'unread' ? 'Nothing unread' : 'You are all caught up'}
            description="Mentions, assignments, review requests and deadline reminders will show up here."
          />
        ) : (
          <>
            <ul className="divide-y divide-divider">
              {query.data.items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  timeZone={organization.timezone}
                  onOpen={(n) => {
                    if (n.readAt === null) markRead.mutate(n.id);
                  }}
                />
              ))}
            </ul>
            <Pagination
              page={query.data.page}
              pageSize={query.data.pageSize}
              total={query.data.total}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>
    </PageContainer>
  );
}
