'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const SEGMENTS: Record<string, string> = {
  members: 'Members',
  chat: 'Chat',
  projects: 'Projects',
  teams: 'Teams',
  people: 'People',
  settings: 'Settings',
  activity: 'Activity log',
  integrations: 'Integrations',
  'calendar-feeds': 'Calendar feeds',
  calendar: 'Calendar',
  'calendar/timeline': 'Timeline',
  'api-keys': 'API keys',
};

/** Names for pages one level down. Anything else reads "Details". */
const NESTED: Record<string, string> = {
  'api-keys/help': 'Help',
  help: 'Help',
  'help/overview': 'Overview',
  'help/my-issues': 'My issues',
  'help/issues': 'Issues',
  'help/search': 'Search',
  'help/inbox': 'Inbox',
  'help/chat': 'Chat',
  'help/trash': 'Trash',
  'help/projects': 'Projects',
  'help/teams': 'Teams',
  'help/people': 'People',
  'help/calendar': 'Calendar',
  'help/time-off': 'Time off',
  'help/workload': 'Workload',
  'help/reports': 'Reports',
  'help/members': 'Members',
  'help/activity': 'Activity log',
  'help/custom-fields': 'Custom fields',
  'help/holidays': 'Holidays',
  'help/notification-settings': 'Notifications',
  'help/calendar-feeds': 'Calendar feeds',
  'help/settings': 'Settings',
  'help/integrations': 'Integrations',
  'help/billing': 'Billing',
  'help/timesheet': 'Timesheet',
  'help/blockers': 'Blockers',
  'help/daily-updates': 'Daily updates',
  'help/profile': 'Profile and security',
  'help/data-export': 'Data export',
  'integrations/webhooks': 'Webhooks',
  'integrations/apps/github': 'GitHub',
  'integrations/apps/webhooks': 'Webhooks',
  'integrations/apps/api': 'API keys',
  'integrations/apps/calendar': 'Calendar feeds',
  'integrations/apps/slack': 'Slack',
  'api-keys/reference': 'Reference',
};

type Crumb = { label: string; href?: string };

export function Breadcrumbs({ workspace }: { workspace?: { name: string; slug: string } }) {
  const pathname = usePathname();
  const crumbs: Crumb[] = [];

  if (workspace) {
    const base = `/w/${workspace.slug}`;
    const rest = pathname.slice(base.length).split('/').filter(Boolean);
    const label = rest[0] ? SEGMENTS[rest[0]] : undefined;
    const nested = rest.length > 1;
    crumbs.push({ label: workspace.name, href: label ? base : undefined });
    if (label) crumbs.push({ label, href: nested ? `${base}/${rest[0]}` : undefined });
    if (label && nested) crumbs.push({ label: NESTED[rest.join('/')] ?? 'Details' });
    else if (rest.length === 0) crumbs.push({ label: 'Overview' });
  } else if (pathname === '/profile') crumbs.push({ label: 'Profile' });
  else if (pathname === '/new-workspace') crumbs.push({ label: 'New workspace' });

  if (crumbs.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1.5 text-[13px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.label} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-subtle" aria-hidden />}
              {c.href && !last ? (
                <Link
                  href={c.href}
                  className="truncate text-muted-foreground hover:text-foreground"
                >
                  {c.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? 'page' : undefined}
                  className={last ? 'truncate font-semibold' : 'truncate text-muted-foreground'}
                >
                  {c.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
