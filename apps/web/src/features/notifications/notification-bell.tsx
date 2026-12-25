'use client';

import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useOrg } from '@/features/organizations/org-context';
import { workspacePath } from '@/features/navigation/nav';
import { notificationsApi, notificationsKey } from './api';
import { useMarkAllRead, useMarkRead, useUnreadCount } from './hooks';
import { NotificationRow } from './notification-row';

/** The bell in the top bar: a badge with the unread count and the latest few notifications. */
export function NotificationBell() {
  const { organization } = useOrg();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const count = unread.data ?? 0;
  const latest = useQuery({
    queryKey: [...notificationsKey(organization.id), 'latest'],
    queryFn: () => notificationsApi.list(organization.id, { page: 1, pageSize: 6 }),
    enabled: open,
  });
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const label = count > 0 ? `Notifications, ${count} unread` : 'Notifications';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} className="relative">
          <Bell className="size-[18px]" aria-hidden />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground"
            >
              {count > 99 ? '99+' : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-2rem)] p-0">
        <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
          <p className="font-semibold">Notifications</p>
          <Button
            variant="ghost"
            size="sm"
            disabled={count === 0 || markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            Mark all read
          </Button>
        </div>
        {latest.isPending ? (
          <p role="status" className="px-4 py-6 text-center text-[13px] text-muted-foreground">
            Loading
          </p>
        ) : latest.isError ? (
          <p role="alert" className="px-4 py-6 text-center text-[13px]">
            Could not load notifications.{' '}
            <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void latest.refetch()}>
              Try again
            </Button>
          </p>
        ) : latest.data.items.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">
            You are all caught up. Mentions, review requests and deadline reminders will show up
            here.
          </p>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-divider overflow-y-auto">
            {latest.data.items.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                compact
                timeZone={organization.timezone}
                onOpen={(n) => {
                  setOpen(false);
                  if (n.readAt === null) markRead.mutate(n.id);
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-divider px-4 py-2 text-[13px]">
          <Link
            href={workspacePath(organization.slug, '/inbox')}
            className="text-link underline-offset-2 hover:underline"
            onClick={() => setOpen(false)}
          >
            Open inbox
          </Link>
          <Link
            href={workspacePath(organization.slug, '/settings/notifications')}
            className="text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setOpen(false)}
          >
            Settings
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
