'use client';

import * as React from 'react';
import { Command } from 'cmdk';
import { Building2, LogOut, MoonStar, Plus, Search, UserPlus, UserRound } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { can, ROLE_LABELS } from '@work/shared';
import { useSignOut } from '@/features/auth/hooks';
import { NAV_SECTIONS, workspacePath } from '@/features/navigation/nav';
import { useOrganizations } from '@/features/organizations/hooks';
import { Kbd } from '@/components/ui/kbd';
import { ScrollArea } from '@/components/ui/scroll-area';

type PaletteContextValue = { open: boolean; setOpen: (open: boolean) => void };
const PaletteContext = React.createContext<PaletteContextValue | null>(null);

export function useCommandPalette() {
  const ctx = React.useContext(PaletteContext);
  if (!ctx) throw new Error('useCommandPalette must be used inside CommandPaletteProvider');
  return ctx;
}

/** Owns the open state and the Ctrl/Cmd + K shortcut. */
export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const value = React.useMemo(() => ({ open, setOpen }), [open]);
  return (
    <PaletteContext.Provider value={value}>
      {children}
      <CommandPalette />
    </PaletteContext.Provider>
  );
}

const itemClasses =
  'flex cursor-pointer items-center gap-3 rounded-button px-3 py-2.5 text-[13px] text-foreground data-[selected=true]:bg-hover [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground';

function CommandPalette() {
  const { open, setOpen } = useCommandPalette();
  const router = useRouter();
  const { slug } = useParams<{ slug?: string }>();
  const { data: orgs } = useOrganizations();
  const { resolvedTheme, setTheme } = useTheme();
  const signOut = useSignOut();
  const current = orgs?.find((o) => o.slug === slug);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Command palette"
      overlayClassName="fixed inset-0 z-50 bg-black/60 animate-fade-in"
      contentClassName="fixed left-1/2 top-[15vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-dialog border-2 border-border-strong bg-elevated shadow-neo animate-pop-in"
    >
      <div className="flex items-center gap-3 border-b border-divider px-4">
        <Search className="size-4 text-subtle" aria-hidden />
        <Command.Input
          placeholder="Search pages and actions"
          className="h-12 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle"
        />
        <Kbd>Esc</Kbd>
      </div>
      <ScrollArea viewportClassName="max-h-[min(24rem,60dvh)]">
        <Command.List className="p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-subtle">
          <Command.Empty className="px-3 py-8 text-center text-[13px] text-muted-foreground">
            Nothing matches that. Try a page name like Members.
          </Command.Empty>

          {current && (
            <Command.Group heading="Go to">
              {NAV_SECTIONS.flatMap((s) => s.items)
                .filter((i) => i.enabled && (!i.permission || can(current.role, i.permission)))
                .map((item) => (
                  <Command.Item
                    key={item.id}
                    value={`go ${item.label}`}
                    className={itemClasses}
                    onSelect={run(() => router.push(workspacePath(current.slug, item.path)))}
                  >
                    <item.icon aria-hidden /> {item.label}
                  </Command.Item>
                ))}
            </Command.Group>
          )}

          <Command.Group heading="Actions">
            {current && can(current.role, 'members.manage') && (
              <Command.Item
                value="invite member"
                className={itemClasses}
                onSelect={run(() =>
                  router.push(`${workspacePath(current.slug, '/members')}?invite=1`),
                )}
              >
                <UserPlus aria-hidden /> Invite a member
              </Command.Item>
            )}
            <Command.Item
              value="create workspace"
              className={itemClasses}
              onSelect={run(() => router.push('/new-workspace'))}
            >
              <Plus aria-hidden /> Create a workspace
            </Command.Item>
            <Command.Item
              value="profile account"
              className={itemClasses}
              onSelect={run(() => router.push('/profile'))}
            >
              <UserRound aria-hidden /> Your profile
            </Command.Item>
            <Command.Item
              value="toggle theme dark light"
              className={itemClasses}
              onSelect={run(() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light'))}
            >
              <MoonStar aria-hidden /> Switch to {resolvedTheme === 'light' ? 'dark' : 'light'}{' '}
              theme
            </Command.Item>
            <Command.Item
              value="sign out log out"
              className={itemClasses}
              onSelect={run(() => void signOut())}
            >
              <LogOut aria-hidden /> Sign out
            </Command.Item>
          </Command.Group>

          {orgs && orgs.length > 1 && (
            <Command.Group heading="Switch workspace">
              {orgs
                .filter((o) => o.slug !== slug)
                .map((o) => (
                  <Command.Item
                    key={o.id}
                    value={`switch ${o.name}`}
                    className={itemClasses}
                    onSelect={run(() => router.push(workspacePath(o.slug)))}
                  >
                    <Building2 aria-hidden /> {o.name}
                    <span className="ml-auto text-xs text-subtle">{ROLE_LABELS[o.role]}</span>
                  </Command.Item>
                ))}
            </Command.Group>
          )}
        </Command.List>
      </ScrollArea>
    </Command.Dialog>
  );
}
