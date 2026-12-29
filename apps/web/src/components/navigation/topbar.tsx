'use client';

import {
  CircleHelp,
  FolderKanban,
  ListChecks,
  Menu,
  Monitor,
  Moon,
  Plus,
  Search,
  Sun,
  UserPlus,
  Building2,
  LogOut,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { can, type OrganizationSummaryDto } from '@work/shared';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Kbd } from '@/components/ui/kbd';
import { ChatButton } from '@/features/chat/chat-button';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { OrgProvider } from '@/features/organizations/org-context';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMe, useSignOut } from '@/features/auth/hooks';
import { workspacePath } from '@/features/navigation/nav';
import { useWorkspaceActions } from '@/features/workspace/actions';
import { TimerIndicator } from '@/features/accountability/timer-indicator';
import { Breadcrumbs } from './breadcrumbs';
import { PageHelpLink } from './page-help-link';
import { useCommandPalette } from './command-palette';

function CreateMenu({ org }: { org?: OrganizationSummaryDto }) {
  const router = useRouter();
  const { openCreate } = useWorkspaceActions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" aria-label="Create">
          <Plus className="size-4" aria-hidden />
          <span className="max-sm:sr-only">Create</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Create</DropdownMenuLabel>
        {org && can(org.role, 'members.manage') && (
          <DropdownMenuItem
            onSelect={() => router.push(`${workspacePath(org.slug, '/members')}?invite=1`)}
          >
            <UserPlus className="size-4" aria-hidden /> Invite a member
          </DropdownMenuItem>
        )}
        {org && can(org.role, 'issues.create') && (
          <DropdownMenuItem onSelect={() => openCreate()}>
            <ListChecks className="size-4" aria-hidden /> New issue
            <Kbd className="ml-auto">C</Kbd>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled>
          <FolderKanban className="size-4" aria-hidden /> New project (coming soon)
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/new-workspace')}>
          <Building2 className="size-4" aria-hidden /> New workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { data: user } = useMe();
  const { theme, setTheme } = useTheme();
  const signOut = useSignOut();
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account menu"
        className="rounded-full focus-visible:outline-offset-2"
      >
        <Avatar name={user.name} size="lg" className="size-9" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <div className="px-2.5 py-2">
          <p className="truncate text-[13px] font-semibold">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserRound className="size-4" aria-hidden /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme ?? 'dark'} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="dark">
            <Moon className="size-4" aria-hidden /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <Sun className="size-4" aria-hidden /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor className="size-4" aria-hidden /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut className="size-4" aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Topbar({
  org,
  onOpenMenu,
}: {
  org?: OrganizationSummaryDto;
  onOpenMenu: () => void;
}) {
  const { setOpen } = useCommandPalette();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/90 px-3 backdrop-blur sm:px-6">
      <Button
        variant="ghost"
        size="icon-sm"
        className="md:hidden"
        aria-label="Open navigation"
        onClick={onOpenMenu}
      >
        <Menu className="size-5" aria-hidden />
      </Button>

      <div className="min-w-0 flex-1">
        <Breadcrumbs workspace={org ? { name: org.name, slug: org.slug } : undefined} />
      </div>

      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search or run a command"
        className="hidden h-9 w-64 items-center gap-2 rounded-input border border-border bg-surface px-3 text-[13px] text-subtle transition-colors hover:border-border-strong sm:flex"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search or jump to</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="sm:hidden"
        aria-label="Search or run a command"
        onClick={() => setOpen(true)}
      >
        <Search className="size-5" aria-hidden />
      </Button>

      {org && can(org.role, 'worklogs.log') && <TimerIndicator organization={org} />}

      <CreateMenu org={org} />

      {org && (
        <OrgProvider organization={org}>
          <ChatButton />
          <NotificationBell />
        </OrgProvider>
      )}

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Help">
            <CircleHelp className="size-[18px]" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          {org && <PageHelpLink slug={org.slug} />}
          {org && (
            <Link
              href={workspacePath(org.slug, '/help')}
              className="mb-3 block text-[13px] font-semibold text-link hover:underline"
            >
              Help guides
            </Link>
          )}
          <p className="font-semibold">Keyboard shortcuts</p>
          <dl className="mt-3 space-y-2 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Open the command palette</dt>
              <dd>
                <Kbd>Ctrl K</Kbd> <span className="text-subtle">or</span> <Kbd>⌘ K</Kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Close any panel</dt>
              <dd>
                <Kbd>Esc</Kbd>
              </dd>
            </div>
          </dl>
        </PopoverContent>
      </Popover>

      <UserMenu />
    </header>
  );
}
