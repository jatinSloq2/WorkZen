import {
  BarChart3,
  Bell,
  CreditCard,
  FolderKanban,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  Gauge,
  Home,
  Search,
  Inbox,
  ListChecks,
  ListTodo,
  MessagesSquare,
  Contact,
  FileArchive,
  MessageSquareText,
  OctagonAlert,
  Timer,
  Plug,
  ScrollText,
  Settings,
  Trash2,
  SlidersHorizontal,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@work/shared';

export type NavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Path under /w/<slug>. Empty for the overview. */
  path: string;
  /** False until the feature ships. Flip it when its phase lands. */
  enabled: boolean;
  /** Hidden from roles without this permission. */
  permission?: Permission;
};

export type NavSection = { id: string; label: string; items: NavItem[] };

/** Show the not-yet-built items greyed out, so the target structure is visible while building. */
export const SHOW_UPCOMING_NAV = true;

/** DESIGN.md section 7. */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: Home, path: '', enabled: true },
      { id: 'my-issues', label: 'My issues', icon: ListChecks, path: '/my-issues', enabled: true },
      { id: 'issues', label: 'Issues', icon: ListTodo, path: '/issues', enabled: true },
      { id: 'search', label: 'Search', icon: Search, path: '/search', enabled: true },
      { id: 'inbox', label: 'Inbox', icon: Inbox, path: '/inbox', enabled: true },
      { id: 'chat', label: 'Chat', icon: MessagesSquare, path: '/chat', enabled: true },
      {
        id: 'trash',
        label: 'Trash',
        icon: Trash2,
        path: '/trash',
        enabled: true,
        permission: 'issues.restore',
      },
      { id: 'projects', label: 'Projects', icon: FolderKanban, path: '/projects', enabled: true },
      { id: 'teams', label: 'Teams', icon: Users, path: '/teams', enabled: true },
      { id: 'people', label: 'People', icon: Contact, path: '/people', enabled: true },
      { id: 'calendar', label: 'Calendar', icon: CalendarRange, path: '/calendar', enabled: true },
      { id: 'time-off', label: 'Time off', icon: CalendarOff, path: '/time-off', enabled: true },
      {
        id: 'workload',
        label: 'Workload',
        icon: Gauge,
        path: '/workload',
        enabled: true,
        permission: 'workload.view',
      },
      { id: 'reports', label: 'Reports', icon: BarChart3, path: '/reports', enabled: true },
    ],
  },
  {
    id: 'management',
    label: 'Workspace management',
    items: [
      { id: 'members', label: 'Members', icon: UserPlus, path: '/members', enabled: true },
      {
        id: 'activity',
        label: 'Activity log',
        icon: ScrollText,
        path: '/activity',
        enabled: true,
        permission: 'audit.read',
      },
      {
        id: 'custom-fields',
        label: 'Custom fields',
        icon: SlidersHorizontal,
        path: '/settings/custom-fields',
        enabled: true,
        permission: 'custom_fields.manage',
      },
      { id: 'holidays', label: 'Holidays', icon: CalendarDays, path: '/settings/holidays', enabled: true },
      {
        id: 'notification-settings',
        label: 'Notifications',
        icon: Bell,
        path: '/settings/notifications',
        enabled: true,
      },
      {
        id: 'calendar-feeds',
        label: 'Calendar feeds',
        icon: CalendarDays,
        path: '/calendar-feeds',
        enabled: true,
      },
      { id: 'settings', label: 'Settings', icon: Settings, path: '/settings', enabled: true },
      {
        id: 'integrations',
        label: 'Integrations',
        icon: Plug,
        path: '/integrations',
        enabled: true,
        permission: 'integrations.manage',
      },
      {
        id: 'billing',
        label: 'Billing',
        icon: CreditCard,
        path: '/billing',
        enabled: true,
        permission: 'billing.manage',
      },
    ],
  },
  // Phase 9: accountability and time. Its own block, so merging with other nav changes is easy.
  {
    id: 'accountability',
    label: 'Accountability and time',
    items: [
      {
        id: 'timesheet',
        label: 'Timesheet',
        icon: Timer,
        path: '/timesheet',
        enabled: true,
        permission: 'timesheets.view',
      },
      {
        id: 'blockers',
        label: 'Blockers',
        icon: OctagonAlert,
        path: '/blockers',
        enabled: true,
        permission: 'blockers.view',
      },
      {
        id: 'daily-updates',
        label: 'Daily updates',
        icon: MessageSquareText,
        path: '/daily-updates',
        enabled: true,
        permission: 'daily_updates.view',
      },
    ],
  },
  // Phase 12B-3: owner data export. Its own block, shown only to roles with `data.export`.
  {
    id: 'owner-tools',
    label: 'Owner tools',
    items: [
      {
        id: 'data-export',
        label: 'Data export',
        icon: FileArchive,
        path: '/settings/data-export',
        enabled: true,
        permission: 'data.export',
      },
    ],
  },
];

export const workspacePath = (slug: string, path = '') => `/w/${slug}${path}`;
