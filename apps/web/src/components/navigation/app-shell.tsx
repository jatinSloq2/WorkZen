'use client';

import { useParams } from 'next/navigation';
import * as React from 'react';
import { SearchX } from 'lucide-react';
import { Logo } from '@/components/logo';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle } from '@/components/ui/dialog';
import { SheetContent } from '@/components/ui/sheet';
import { useSignOut } from '@/features/auth/hooks';
import { OrgProvider } from '@/features/organizations/org-context';
import { SuspendedNotice } from '@/features/platform/suspended-notice';
import { WorkspaceActionsProvider, WorkspaceDialogs } from '@/features/workspace/actions';
import { rememberWorkspace, useOrganizations } from '@/features/organizations/hooks';
import { cn } from '@/lib/utils';
import { SidebarContent } from './app-sidebar';
import { CommandPaletteProvider } from './command-palette';
import { Topbar } from './topbar';
import Link from 'next/link';

const COLLAPSE_KEY = 'wz-sidebar-collapsed';

function useCollapsed() {
  const [collapsed, setCollapsed] = React.useState(false);
  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* ignore */
    }
  }, []);
  const toggle = React.useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });
  }, []);
  return [collapsed, toggle] as const;
}

/** For people who belong to no workspace yet: just enough chrome to create one or sign out. */
function MinimalFrame({ children }: { children: React.ReactNode }) {
  const signOut = useSignOut();
  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center justify-between border-b border-border px-4 sm:px-8">
        <Logo />
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/profile">Profile</Link>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </header>
      <main id="main">{children}</main>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { slug } = useParams<{ slug?: string }>();
  const orgs = useOrganizations();
  const [collapsed, toggle] = useCollapsed();
  const [menuOpen, setMenuOpen] = React.useState(false);

  const current = slug ? orgs.data?.find((o) => o.slug === slug) : undefined;
  React.useEffect(() => {
    if (current) rememberWorkspace(current.slug);
  }, [current]);

  if (orgs.isPending) return <LoadingState className="min-h-dvh" label="Loading your workspaces" />;
  if (orgs.isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <EmptyState
          title="We couldn’t load your workspaces"
          description="Check your connection and try again."
          action={<Button onClick={() => orgs.refetch()}>Try again</Button>}
        />
      </div>
    );
  }
  if (orgs.data.length === 0) return <MinimalFrame>{children}</MinimalFrame>;

  let content = children;
  if (slug) {
    content = current ? (
      <OrgProvider organization={current}>
        {current.suspendedAt ? (
          <SuspendedNotice organization={current}>{children}</SuspendedNotice>
        ) : (
          children
        )}
        <WorkspaceDialogs />
      </OrgProvider>
    ) : (
      <EmptyState
        icon={SearchX}
        title="Workspace not found"
        description="It may not exist, or you may not be a member of it."
        action={
          <Button asChild variant="secondary">
            <Link href="/">Go to your workspaces</Link>
          </Button>
        }
        className="py-24"
      />
    );
  }

  return (
    <WorkspaceActionsProvider>
    <CommandPaletteProvider>
      <a
        href="#main"
        className="sr-only z-[60] rounded-button border-2 border-border-strong bg-primary px-3 py-2 font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside
          className={cn(
            'sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-surface transition-[width] duration-150 md:block',
            collapsed ? 'w-[4.5rem]' : 'w-64',
          )}
        >
          <SidebarContent
            organizations={orgs.data}
            current={current}
            collapsed={collapsed}
            onToggle={toggle}
          />
        </aside>

        <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72">
            <DialogTitle className="sr-only">Navigation</DialogTitle>
            <SidebarContent
              organizations={orgs.data}
              current={current}
              onNavigate={() => setMenuOpen(false)}
            />
          </SheetContent>
        </Dialog>

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar org={current} onOpenMenu={() => setMenuOpen(true)} />
          <main id="main" className="flex-1">
            {content}
          </main>
        </div>
      </div>
    </CommandPaletteProvider>
    </WorkspaceActionsProvider>
  );
}
