'use client';

import type { NotificationDto } from '@work/shared';
import Link from 'next/link';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';

/** One notification. The whole row is a link, so Enter and Tab work without extra handlers. */
export function NotificationRow({
  item,
  timeZone,
  onOpen,
  compact,
}: {
  item: NotificationDto;
  timeZone: string;
  onOpen: (item: NotificationDto) => void;
  compact?: boolean;
}) {
  const unread = item.readAt === null;
  return (
    <li>
      <Link
        href={item.href}
        onClick={() => onOpen(item)}
        className={cn(
          'flex items-start gap-3 px-4 py-3 outline-offset-[-2px] hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring',
          unread && 'bg-primary/5',
        )}
      >
        <span
          className={cn('mt-2 size-2 shrink-0 rounded-full', unread ? 'bg-primary' : 'bg-transparent')}
          aria-hidden
        />
        {item.actor && !compact && <Avatar name={item.actor.name} size="sm" />}
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm', unread && 'font-semibold')}>
            {unread && <span className="sr-only">Unread: </span>}
            {item.summary}
          </span>
          {item.issue && (
            <span className="block truncate text-[13px] text-muted-foreground">
              {item.issue.key} {item.issue.title} · {item.issue.projectName}
            </span>
          )}
          <span className="block text-xs text-subtle">{formatDateTime(item.createdAt, timeZone)}</span>
        </span>
      </Link>
    </li>
  );
}
