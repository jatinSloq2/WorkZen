'use client';

import * as React from 'react';
import { Command } from 'cmdk';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Building2,
  FolderKanban,
  Keyboard,
  ListTodo,
  LogOut,
  MoonStar,
  Plus,
  Search,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { ROLE_LABELS, parseIssueKey } from '@work/shared';
import { useSignOut } from '@/features/auth/hooks';
import { issuesApi } from '@/features/issues/api';
import { useStatusChange } from '@/features/issues/status-change';
import { NAV_SECTIONS } from '@/features/navigation/nav';
import { searchApi } from '@/features/search/api';
import { useOrganizations } from '@/features/organizations/hooks';
import { projectsApi } from '@/features/projects/api';
import { useProjectWorkflow } from '@/features/board/workflow';
import { useWorkspaceActions } from '@/features/workspace/actions';
import { buildPaletteItems, type PaletteGroup } from '@/features/workspace/palette-model';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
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

const NAV_ICONS: Record<string, LucideIcon> = Object.fromEntries(
  NAV_SECTIONS.flatMap((s) => s.items).map((i) => [i.id, i.icon]),
);
const ICONS: Record<string, LucideIcon> = {
  ...NAV_ICONS,
  status: ArrowRightLeft,
  issue: ListTodo,
  project: FolderKanban,
  create: Plus,
  invite: UserPlus,
  keyboard: Keyboard,
  theme: MoonStar,
  'sign-out': LogOut,
  org: Building2,
};
const GROUP_ORDER: PaletteGroup[] = [
  'Change status',
  'Issues',
  'Projects',
  'Go to',
  'Actions',
  'Switch workspace',
];

/**
 * Server results (issues and projects that match the search) must not be filtered again by the
 * palette; everything else is matched by its label and keywords.
 */
const filter = (value: string, search: string) =>
  value.startsWith('server:') || value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;

function CommandPalette() {
  const { open, setOpen } = useCommandPalette();
  const router = useRouter();
  const { slug } = useParams<{ slug?: string }>();
  const { data: orgs } = useOrganizations();
  const { setTheme } = useTheme();
  const signOut = useSignOut();
  const actions = useWorkspaceActions();
  const current = orgs?.find((o) => o.slug === slug);
  const orgId = current?.id ?? '';
  const [search, setSearch] = React.useState('');
  const term = useDebouncedValue(search.trim());
  const { change, dialog } = useStatusChange(orgId);

  React.useEffect(() => {
    if (!open) setSearch('');
  }, [open]);

  // The server only returns what this person may see, so nothing extra is filtered here.
  const searching = open && Boolean(current) && term.length >= 2;
  const issues = useQuery({
    queryKey: ['palette', 'issues', orgId, term],
    queryFn: () => issuesApi.list(orgId, { q: term, pageSize: 6 }),
    enabled: searching,
    staleTime: 15_000,
  });
  const projects = useQuery({
    queryKey: ['palette', 'projects', orgId, term],
    queryFn: () => projectsApi.list(orgId, { q: term, pageSize: 5 }),
    enabled: searching,
    staleTime: 15_000,
  });
  // Phase 11A: a typed key (WEB-12, or an old key after a move) jumps to its issue.
  const jump = useQuery({
    queryKey: ['palette', 'jump', orgId, term],
    queryFn: () => searchApi.search(orgId, { q: term, kind: 'issues', pageSize: 1 }),
    enabled: searching && parseIssueKey(term) !== null,
    staleTime: 15_000,
  });
  const jumpHit = jump.data?.jump ?? null;
  const active = actions.activeIssue;
  const workflow = useProjectWorkflow(orgId, active?.projectId, open && Boolean(active));

  const items = buildPaletteItems({
    role: current?.role ?? null,
    slug: current?.slug ?? null,
    organizations: orgs ?? [],
    activeIssue: current ? active : null,
    statuses: workflow.data?.statuses ?? [],
    moves: workflow.data?.moves ?? null,
    issueHits: [
      ...(jumpHit
        ? [
            {
              key: jumpHit.key,
              title: jumpHit.title,
              statusName: jumpHit.matchedKey !== jumpHit.key ? `was ${jumpHit.matchedKey}` : 'Go to issue',
            },
          ]
        : []),
      ...(issues.data?.items ?? [])
        .filter((i) => i.key !== jumpHit?.key)
        .map((i) => ({ key: i.key, title: i.title, statusName: i.status.name })),
    ],
    searchTerm: term,
    projectHits: (projects.data?.items ?? []).map((p) => ({ id: p.id, key: p.key, name: p.name })),
  });

  const run = (item: (typeof items)[number]) => () => {
    setOpen(false);
    const a = item.action;
    switch (a.type) {
      case 'navigate':
        return router.push(a.href);
      case 'create-issue':
        return actions.openCreate();
      case 'show-shortcuts':
        return actions.setHelpOpen(true);
      case 'theme':
        return setTheme(a.value);
      case 'new-workspace':
        return router.push('/new-workspace');
      case 'sign-out':
        return void signOut();
      case 'set-status':
        return void change(a.issueId, a.statusId);
    }
  };

  return (
    <>
      {dialog}
      <Command.Dialog
        open={open}
        onOpenChange={setOpen}
        label="Command palette"
        filter={filter}
        overlayClassName="fixed inset-0 z-50 bg-black/60 animate-fade-in"
        contentClassName="fixed left-1/2 top-[15vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-dialog border-2 border-border-strong bg-elevated shadow-neo animate-pop-in"
      >
        <div className="flex items-center gap-3 border-b border-divider px-4">
          <Search className="size-4 text-subtle" aria-hidden />
          <Command.Input
            value={search}
            onValueChange={setSearch}
            placeholder={
              active ? `Change status of ${active.key}, or search` : 'Search issues, projects and actions'
            }
            className="h-12 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ScrollArea viewportClassName="max-h-[min(24rem,60dvh)]">
          <Command.List className="p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-subtle">
            <Command.Empty className="px-3 py-8 text-center text-[13px] text-muted-foreground">
              {searching && (issues.isFetching || projects.isFetching)
                ? 'Searching'
                : 'Nothing matches that. Try an issue key like WEB-12, or a page name.'}
            </Command.Empty>
            {/* A typed key puts its issue first, so Enter goes straight there. */}
            {(jumpHit ? (['Issues', ...GROUP_ORDER.filter((g) => g !== 'Issues')] as PaletteGroup[]) : GROUP_ORDER).map((group) => {
              const inGroup = items.filter((i) => i.group === group);
              if (inGroup.length === 0) return null;
              return (
                <Command.Group key={group} heading={group}>
                  {inGroup.map((item) => {
                    const Icon = ICONS[item.icon] ?? ListTodo;
                    const fromServer =
                      group === 'Issues' || group === 'Projects' || item.id === 'search-everything';
                    return (
                      <Command.Item
                        key={item.id}
                        value={`${fromServer ? 'server:' : ''}${item.id} ${item.label} ${item.keywords ?? ''}`}
                        className={itemClasses}
                        onSelect={run(item)}
                      >
                        <Icon aria-hidden /> {item.label}
                        {item.hint && (
                          <span className="ml-auto text-xs text-subtle">
                            {item.group === 'Switch workspace' ? '' : item.hint}
                          </span>
                        )}
                        {item.group === 'Switch workspace' && current && (
                          <span className="ml-auto text-xs text-subtle">
                            {ROLE_LABELS[orgs?.find((o) => `org-${o.id}` === item.id)?.role ?? 'viewer']}
                          </span>
                        )}
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              );
            })}
          </Command.List>
        </ScrollArea>
      </Command.Dialog>
    </>
  );
}
