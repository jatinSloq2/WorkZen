import { can, type Permission, type Role } from '@work/shared';
import { NAV_SECTIONS, workspacePath } from '@/features/navigation/nav';
import type { ActiveIssueInfo } from './actions';

/**
 * What the command palette offers. Pure: the same inputs always give the same list, and nothing
 * is offered that the person's role may not do. Issues and projects that match a search come from
 * the server, which only returns what the person may see; they pass through here unchanged.
 */

export type PaletteGroup =
  | 'Change status'
  | 'Issues'
  | 'Projects'
  | 'Go to'
  | 'Actions'
  | 'Switch workspace';

export type PaletteItem = {
  id: string;
  group: PaletteGroup;
  label: string;
  /** Extra words that make the item easier to find. */
  keywords?: string;
  hint?: string;
  action:
    | { type: 'navigate'; href: string }
    | { type: 'create-issue' }
    | { type: 'set-status'; issueId: string; statusId: string }
    | { type: 'show-shortcuts' }
    | { type: 'theme'; value: 'light' | 'dark' | 'system' }
    | { type: 'new-workspace' }
    | { type: 'sign-out' };
  /** The nav icon id or a plain kind, for the screen to pick an icon. */
  icon: string;
};

export type PaletteInput = {
  role: Role | null;
  slug: string | null;
  organizations: { id: string; name: string; slug: string; role: Role }[];
  activeIssue: ActiveIssueInfo | null;
  /** The project's statuses and the moves it allows, when loaded. Without moves every status is offered. */
  statuses: { id: string; name: string }[];
  moves: { fromStatusId: string; toStatusId: string; requiresReason: boolean }[] | null;
  issueHits: { key: string; title: string; statusName: string }[];
  projectHits: { id: string; key: string; name: string }[];
  /** What is typed in the box (Phase 11A), so "Search everything" can carry it to the search page. */
  searchTerm?: string;
};

const allowed = (role: Role | null, permission?: Permission) =>
  !permission || (role !== null && can(role, permission));

export function buildPaletteItems(input: PaletteInput): PaletteItem[] {
  const { role, slug, activeIssue } = input;
  const items: PaletteItem[] = [];

  if (slug && activeIssue && activeIssue.canTransition && allowed(role, 'issues.create')) {
    for (const s of input.statuses) {
      if (s.id === activeIssue.statusId) continue;
      const move = input.moves?.find(
        (m) => m.fromStatusId === activeIssue.statusId && m.toStatusId === s.id,
      );
      if (input.moves && !move) continue; // not a move the project allows
      items.push({
        id: `status-${s.id}`,
        group: 'Change status',
        label: `${activeIssue.key} → ${s.name}`,
        keywords: `status move ${s.name} ${activeIssue.key}`,
        hint: move?.requiresReason ? 'asks for a reason' : undefined,
        action: { type: 'set-status', issueId: activeIssue.id, statusId: s.id },
        icon: 'status',
      });
    }
  }

  if (slug) {
    for (const hit of input.issueHits) {
      items.push({
        id: `issue-${hit.key}`,
        group: 'Issues',
        label: `${hit.key} ${hit.title}`,
        hint: hit.statusName,
        action: { type: 'navigate', href: workspacePath(slug, `/issues/${hit.key}`) },
        icon: 'issue',
      });
    }
    for (const hit of input.projectHits) {
      items.push({
        id: `project-${hit.id}`,
        group: 'Projects',
        label: `${hit.key} · ${hit.name}`,
        action: { type: 'navigate', href: workspacePath(slug, `/projects/${hit.id}`) },
        icon: 'project',
      });
    }
    for (const item of NAV_SECTIONS.flatMap((s) => s.items)) {
      if (!item.enabled || !allowed(role, item.permission)) continue;
      items.push({
        id: `go-${item.id}`,
        group: 'Go to',
        label: item.label,
        keywords: `go ${item.label}`,
        action: { type: 'navigate', href: workspacePath(slug, item.path) },
        icon: item.id,
      });
    }
    // Phase 11A: the full search page, with what was typed.
    const term = (input.searchTerm ?? '').trim();
    items.push({
      id: 'search-everything',
      group: 'Actions',
      label: 'Search everything',
      keywords: 'find search issues projects people comments',
      hint: term ? `“${term}”` : undefined,
      action: {
        type: 'navigate',
        href: term
          ? `${workspacePath(slug, '/search')}?q=${encodeURIComponent(term)}`
          : workspacePath(slug, '/search'),
      },
      icon: 'search',
    });
    if (allowed(role, 'issues.create')) {
      items.push({
        id: 'create-issue',
        group: 'Actions',
        label: 'Create an issue',
        keywords: 'new issue add task bug',
        hint: 'C',
        action: { type: 'create-issue' },
        icon: 'create',
      });
    }
    if (allowed(role, 'members.manage')) {
      items.push({
        id: 'invite',
        group: 'Actions',
        label: 'Invite a member',
        keywords: 'invite member people',
        action: { type: 'navigate', href: `${workspacePath(slug, '/members')}?invite=1` },
        icon: 'invite',
      });
    }
  }

  items.push(
    {
      id: 'shortcuts',
      group: 'Actions',
      label: 'Keyboard shortcuts',
      keywords: 'help keys shortcuts',
      hint: '?',
      action: { type: 'show-shortcuts' },
      icon: 'keyboard',
    },
    { id: 'theme-dark', group: 'Actions', label: 'Dark theme', keywords: 'theme dark mode', action: { type: 'theme', value: 'dark' }, icon: 'theme' },
    { id: 'theme-light', group: 'Actions', label: 'Light theme', keywords: 'theme light mode', action: { type: 'theme', value: 'light' }, icon: 'theme' },
    { id: 'theme-system', group: 'Actions', label: 'Use the system theme', keywords: 'theme system auto', action: { type: 'theme', value: 'system' }, icon: 'theme' },
    { id: 'new-workspace', group: 'Actions', label: 'Create a workspace', keywords: 'new workspace organization', action: { type: 'new-workspace' }, icon: 'create' },
    { id: 'sign-out', group: 'Actions', label: 'Sign out', keywords: 'log out', action: { type: 'sign-out' }, icon: 'sign-out' },
  );

  for (const o of input.organizations) {
    if (o.slug === slug) continue;
    items.push({
      id: `org-${o.id}`,
      group: 'Switch workspace',
      label: o.name,
      keywords: `switch workspace ${o.name}`,
      action: { type: 'navigate', href: workspacePath(o.slug, '') },
      icon: 'org',
    });
  }
  return items;
}
