import { describe, expect, it } from 'vitest';
import { buildPaletteItems, type PaletteInput } from './palette-model';

const issue = {
  id: 'i1',
  key: 'WEB-1',
  title: 'Fix login',
  projectId: 'p1',
  statusId: 's-doing',
  canTransition: true,
};
const statuses = [
  { id: 's-todo', name: 'To Do' },
  { id: 's-doing', name: 'In Progress' },
  { id: 's-review', name: 'In Review' },
];
const base: PaletteInput = {
  role: 'employee',
  slug: 'acme',
  organizations: [
    { id: 'o1', name: 'Acme', slug: 'acme', role: 'employee' },
    { id: 'o2', name: 'Beta Co', slug: 'beta', role: 'viewer' },
  ],
  activeIssue: null,
  statuses,
  moves: null,
  issueHits: [],
  projectHits: [],
};
const labels = (input: PaletteInput, group?: string) =>
  buildPaletteItems(input)
    .filter((i) => !group || i.group === group)
    .map((i) => i.label);

describe('what the palette offers each role', () => {
  it('offers creating an issue to people who may, not to viewers', () => {
    expect(labels(base, 'Actions')).toContain('Create an issue');
    expect(labels({ ...base, role: 'viewer' }, 'Actions')).not.toContain('Create an issue');
  });

  it('offers inviting members only to people who manage members', () => {
    expect(labels(base, 'Actions')).not.toContain('Invite a member');
    expect(labels({ ...base, role: 'admin' }, 'Actions')).toContain('Invite a member');
    expect(labels({ ...base, role: 'manager' }, 'Actions')).not.toContain('Invite a member');
  });

  it('hides pages a role may not open', () => {
    const viewer = labels({ ...base, role: 'viewer' }, 'Go to');
    const employee = labels(base, 'Go to');
    expect(viewer).not.toContain('Trash');
    expect(employee).toContain('Trash');
    expect(viewer).toContain('Projects');
    // Every role holds `reports.view`.
    expect(employee).toContain('Reports');
    expect(viewer).toContain('Reports');
    // Pages that are not built yet never appear, even for a role that may open them.
    expect(labels({ ...base, role: 'owner' }, 'Go to')).not.toContain('Billing');
  });

  it('offers other workspaces to switch to, never the current one', () => {
    expect(labels(base, 'Switch workspace')).toEqual(['Beta Co']);
  });

  it('offers nothing workspace-specific outside a workspace', () => {
    const items = buildPaletteItems({ ...base, role: null, slug: null, organizations: [] });
    expect(items.map((i) => i.group)).toEqual(['Actions', 'Actions', 'Actions', 'Actions', 'Actions', 'Actions']);
    expect(items.map((i) => i.label)).not.toContain('Create an issue');
  });

  it('passes server search results through, as the server already limited them', () => {
    const items = buildPaletteItems({
      ...base,
      issueHits: [{ key: 'WEB-9', title: 'Visible one', statusName: 'To Do' }],
      projectHits: [{ id: 'p9', key: 'WEB', name: 'Website' }],
    });
    expect(items.find((i) => i.group === 'Issues')).toMatchObject({
      label: 'WEB-9 Visible one',
      action: { type: 'navigate', href: '/w/acme/issues/WEB-9' },
    });
    expect(items.find((i) => i.group === 'Projects')?.label).toBe('WEB · Website');
  });
});

describe('change status of the open issue', () => {
  it('lists every other status when the project moves are not known', () => {
    expect(labels({ ...base, activeIssue: issue }, 'Change status')).toEqual([
      'WEB-1 → To Do',
      'WEB-1 → In Review',
    ]);
  });

  it('lists only the moves the project allows, and says which need a reason', () => {
    const items = buildPaletteItems({
      ...base,
      activeIssue: issue,
      moves: [
        { fromStatusId: 's-doing', toStatusId: 's-review', requiresReason: false },
        { fromStatusId: 's-doing', toStatusId: 's-todo', requiresReason: true },
        { fromStatusId: 's-review', toStatusId: 's-todo', requiresReason: false },
      ],
    }).filter((i) => i.group === 'Change status');
    expect(items.map((i) => i.label)).toEqual(['WEB-1 → To Do', 'WEB-1 → In Review']);
    expect(items[0]!.hint).toBe('asks for a reason');
    expect(items[1]!.hint).toBeUndefined();
    expect(items[1]!.action).toEqual({ type: 'set-status', issueId: 'i1', statusId: 's-review' });
  });

  it('is not offered to viewers, to issues the person cannot change, or with no open issue', () => {
    expect(labels({ ...base, role: 'viewer', activeIssue: issue }, 'Change status')).toEqual([]);
    expect(
      labels({ ...base, activeIssue: { ...issue, canTransition: false } }, 'Change status'),
    ).toEqual([]);
    expect(labels(base, 'Change status')).toEqual([]);
  });
});

describe('Search everything (Phase 11A)', () => {
  const search = (input: PaletteInput) => buildPaletteItems(input).find((i) => i.id === 'search-everything');

  it('is offered inside a workspace and opens the search page', () => {
    const item = search(base);
    expect(item).toBeDefined();
    expect(item!.label).toBe('Search everything');
    expect(item!.group).toBe('Actions');
    expect(item!.action).toEqual({ type: 'navigate', href: expect.stringMatching(/\/search$/) });
  });

  it('carries what was typed to the search page, encoded', () => {
    const item = search({ ...base, searchTerm: '  login & bug? ' });
    expect(item!.hint).toBe('“login & bug?”');
    expect(item!.action).toEqual({ type: 'navigate', href: expect.stringMatching(/\/search\?q=login%20%26%20bug%3F$/) });
  });

  it('is not offered outside a workspace', () => {
    expect(search({ ...base, role: null, slug: null, organizations: [] })).toBeUndefined();
  });

  it('is offered to every role, since search only shows what the person may see', () => {
    for (const role of ['viewer', 'employee', 'manager', 'admin', 'owner'] as const) {
      expect(search({ ...base, role })).toBeDefined();
    }
  });
});
