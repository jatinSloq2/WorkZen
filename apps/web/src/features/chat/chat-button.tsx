'use client';

import { MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { useChatUnread } from './hooks';

/** The chat shortcut in the top bar, with the unread badge. */
export function ChatButton() {
  const { organization } = useOrg();
  const pathname = usePathname();
  const count = useChatUnread(pathname.startsWith(workspacePath(organization.slug, '/chat')));
  return (
    <Button asChild variant="ghost" size="icon-sm" className="relative">
      <Link
        href={workspacePath(organization.slug, '/chat')}
        aria-label={count > 0 ? `Chat, ${count} unread` : 'Chat'}
      >
        <MessagesSquare className="size-[18px]" aria-hidden />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground"
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </Link>
    </Button>
  );
}
