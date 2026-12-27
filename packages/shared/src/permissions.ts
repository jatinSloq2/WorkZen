/**
 * The single source of truth for roles and permissions.
 * The API enforces it; the web app only uses it to decide what to show.
 */
export const ROLES = ['owner', 'admin', 'manager', 'team_lead', 'employee', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  team_lead: 'Team lead',
  employee: 'Employee',
  viewer: 'Viewer',
};

export const ROLE_SUMMARIES: Record<Role, string> = {
  owner: 'Full control, including billing and ownership.',
  admin: 'Manages members, settings and workflows.',
  manager: 'Creates projects and approves work in them.',
  team_lead: 'Leads a team and assigns its work.',
  employee: 'Creates issues and does the work.',
  viewer: 'Read-only access to shared reports.',
};

/**
 * How far a permission reaches for a role. Phase 2 only needs `all`;
 * the narrower scopes are applied by the project, team and issue modules.
 */
export type Scope = 'all' | 'project' | 'team' | 'own' | 'self' | 'reviewer' | 'shared';

type Grants = Partial<Record<Role, Scope>>;

const everyone: Grants = {
  owner: 'all',
  admin: 'all',
  manager: 'all',
  team_lead: 'all',
  employee: 'all',
  viewer: 'all',
};

/** Mirrors the permission table in project.md section 3. */
export const PERMISSIONS = {
  'org.settings': { owner: 'all', admin: 'all' },
  'members.view': everyone,
  'members.manage': { owner: 'all', admin: 'all' }, // invite, change roles, remove
  'ownership.transfer': { owner: 'all' },
  'audit.read': { owner: 'all', admin: 'all' },
  // Phase 3. `teams.manage` is the plan's "Manage teams" row: owner and admin everywhere,
  // a team lead only in teams they lead. The rows below it split out what a team lead may not do.
  'teams.manage': { owner: 'all', admin: 'all', team_lead: 'team' },
  'teams.administer': { owner: 'all', admin: 'all' }, // create, delete, rename, move, appoint leads
  'departments.manage': { owner: 'all', admin: 'all' },
  'people.manage': { owner: 'all', admin: 'all' }, // department and reporting manager of anyone
  'capacity.view': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'team',
    employee: 'self',
  },
  'capacity.manage': { owner: 'all', admin: 'all', team_lead: 'team' },
  'projects.create': { owner: 'all', admin: 'all', manager: 'all' },
  'projects.archive': { owner: 'all', admin: 'all', manager: 'own' },
  // Phase 4: edit a project, its people and its milestones. A manager's scope is "own":
  // projects they own or manage.
  'projects.manage': { owner: 'all', admin: 'all', manager: 'own' },
  // Phase 5. `issues.create` also covers editing an issue's fields, labels, subtasks and links:
  // anyone who can see the project and is not a viewer. Assigning has its own narrower scopes.
  'issues.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  'labels.manage': { owner: 'all', admin: 'all', manager: 'all', team_lead: 'all' },
  'issues.assign': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
  },
  'work.approve': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'reviewer',
  },
  'reports.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'own',
    viewer: 'shared',
  },
  'workflows.manage': { owner: 'all', admin: 'all' },
  // Phase 6 (v2 section 3). Bulk actions and restore are narrower than the route check: the
  // service tests every single issue against the scope, never the batch as a whole.
  'custom_fields.manage': { owner: 'all', admin: 'all' },
  'issues.bulk': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'own',
  },
  'issues.restore': { owner: 'all', admin: 'all', manager: 'project', employee: 'own' },
  // Phase 8A. Writing comments and reacting need the same standing as editing an issue: anyone
  // who can see the project and is not a viewer. Editing a comment is the author's alone, so it
  // has no permission of its own. Moderating (deleting someone else's comment) is narrower:
  // owners and admins everywhere, managers in projects they own or manage.
  'comments.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  // Phase C1. Writing in a team chat or a direct message. Reading needs no permission: it follows
  // from being in the team or the conversation, so owners and admins get no extra access.
  'chat.post': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  // Phase C2. Creating public and private channels.
  'chat.channels.create': { owner: 'all', admin: 'all', manager: 'all', team_lead: 'all' },
  'comments.moderate': { owner: 'all', admin: 'all', manager: 'own' },
  'reactions.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  // Attachments follow the same rules as comments: anyone who can write may add a file, the
  // uploader removes their own, and owners, admins and a project's own manager remove any.
  'attachments.upload': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  'attachments.moderate': { owner: 'all', admin: 'all', manager: 'own' },
  // Phase 10. Everyone who can see people can see holidays (`members.view`); only owners and
  // admins change the calendars.
  'holidays.manage': { owner: 'all', admin: 'all' },
  // Time off. Anyone who can be assigned work may ask for leave (for themselves). Approval:
  // owner and admin everywhere, a team lead for people in teams they lead, and the person's
  // reporting manager whatever their role (`own` = the people who report to them). The
  // service checks the reporting line and the team, and nobody but owner and admin decides
  // their own request.
  'timeoff.request': {
    owner: 'all',
    admin: 'all',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
  },
  'timeoff.approve': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: 'team',
    employee: 'own',
  },
  // Workload. Owner and admin see everyone, a manager the people in the projects they belong to,
  // a team lead their team, an employee only themselves. Viewers have no workload.
  'workload.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
  },
  'billing.manage': { owner: 'all' },

  // Phase I0. Connections to outside services. A project manager's narrower right (their own
  // project's GitHub repositories and email-in address) arrives with those phases.
  'integrations.manage': { owner: 'all', admin: 'all' },

  // Phase 9: accountability and time.
  // Asking for a review needs the same standing as editing the issue. Deciding is `work.approve`
  // (above); the service adds the self-approval rule and the named-reviewer rule for employees.
  'reviews.request': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  // Blockers. Everyone who can read an issue sees its blockers and the dashboard (which only ever
  // lists issues the viewer can open). Raising needs edit rights. Resolving: owners and admins
  // anywhere; everyone else only where they raised the blocker or are the assignee, and a
  // project's own manager in that project (`own`).
  'blockers.view': everyone,
  'blockers.raise': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
  },
  'blockers.resolve': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: 'own',
    employee: 'own',
  },
  // Work logs and timers. A person logs and edits their OWN time (`self`). Only owners and
  // admins correct somebody else's entry, with a reason, and every correction is audited.
  'worklogs.log': {
    owner: 'self',
    admin: 'self',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
  },
  'worklogs.correct': { owner: 'all', admin: 'all' },
  // Whose time a person may read (timesheets and other people's entries on an issue). Owner and
  // admin everyone, a manager the people in projects they belong to, a team lead their team, an
  // employee only themselves. Viewers none. Nothing here ranks or compares people.
  'timesheets.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
  },
  // Daily updates. Write your own; read your teammates' (people who share a team with you).
  // Owners and admins read any team's.
  'daily_updates.write': {
    owner: 'self',
    admin: 'self',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
  },
  'daily_updates.view': {
    owner: 'all',
    admin: 'all',
    manager: 'team',
    team_lead: 'team',
    employee: 'team',
  },
  // Phase 8B. Everyone, viewers included, has an inbox and preferences for their own
  // notifications. What reaches it is decided by project visibility, not by this permission.
  'notifications.use': everyone,
  // Phase 13A. Reading the audit log is `audit.read`. Exporting it and choosing how long it is
  // kept are their own permissions, so they can be split from reading later.
  'audit.export': { owner: 'all', admin: 'all' },
  'audit.retention': { owner: 'all', admin: 'all' },
  // Phase 13B. Whether the caller may act on THIS member (an admin never acts on an admin or the
  // owner) is decided by `canManageRole`, in the service.
  'members.offboard': { owner: 'all', admin: 'all' },
  'members.reset_2fa': { owner: 'all', admin: 'all' },

  // Phase 12B-3: the owner takes everything out. Admins cannot: the export holds every private
  // project and every member's email.
  'data.export': { owner: 'all' },

  // Phase 11B: reports. `reports.view` (above) is the baseline every member holds: My report and
  // the project reports of projects they can open. The organization report is for people who run
  // the work, the team report also for a team lead in teams they lead (`team`). Every report counts
  // only the issues the caller may open. No report is about another person (docs/decisions.md).
  'reports.organization': { owner: 'all', admin: 'all', manager: 'all' },
  'reports.team': { owner: 'all', admin: 'all', manager: 'all', team_lead: 'team' },

  // CSV import: `own` means projects the manager owns or manages.
  'import.manage': { owner: 'all', admin: 'all', manager: 'own' },
  // Issue templates and recurring rules: a manager is narrowed by the service to their projects.
  'templates.manage': { owner: 'all', admin: 'all', manager: 'project' },
  'recurring.manage': { owner: 'all', admin: 'all', manager: 'project' },
  'project_templates.manage': { owner: 'all', admin: 'all', manager: 'all' },
} as const satisfies Record<string, Grants>;

export type Permission = keyof typeof PERMISSIONS;

export function scopeFor(role: Role, permission: Permission): Scope | null {
  return (PERMISSIONS[permission] as Grants)[role] ?? null;
}

export function can(role: Role, permission: Permission): boolean {
  return scopeFor(role, permission) !== null;
}

/**
 * Roles the actor may hand out, by invitation or by changing a member's role.
 * Only the owner grants admin. Nobody becomes owner this way: ownership is transferred.
 */
export function assignableRoles(actor: Role): Role[] {
  if (actor === 'owner') return ['admin', 'manager', 'team_lead', 'employee', 'viewer'];
  if (actor === 'admin') return ['manager', 'team_lead', 'employee', 'viewer'];
  return [];
}

/**
 * Whether the actor may change or remove someone who currently holds `target`.
 * The owner manages everyone else. Admins manage everyone below admin.
 */
export function canManageRole(actor: Role, target: Role): boolean {
  if (actor === 'owner') return target !== 'owner';
  if (actor === 'admin') return target !== 'owner' && target !== 'admin';
  return false;
}

/** Only roles that can run a team may be appointed as its lead. */
export function canLeadTeam(role: Role): boolean {
  return can(role, 'teams.manage');
}

/** Only roles that can create projects may own or manage one. */
export function canOwnProject(role: Role): boolean {
  return can(role, 'projects.create');
}
