import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLES,
  assignableRoles,
  can,
  canLeadTeam,
  canOwnProject,
  canManageRole,
  scopeFor,
  type Permission,
  type Role,
} from './permissions';
import {
  createOrganizationSchema,
  inviteMemberSchema,
  isValidTimezone,
  updateOrganizationSchema,
} from './organizations';

/** project.md section 3, row by row. "-" means no access. */
const table: Record<string, Record<Role, string>> = {
  'org.settings': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'members.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'teams.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: 'team',
    employee: '-',
    viewer: '-',
  },
  // Phase 3 splits "Manage teams" into what a team lead may and may not do.
  'integrations.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'teams.administer': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'departments.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'people.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'capacity.view': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'team',
    employee: 'self',
    viewer: '-',
  },
  'capacity.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: 'team',
    employee: '-',
    viewer: '-',
  },
  'projects.manage': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'projects.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'projects.archive': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'issues.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'labels.manage': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: '-',
    viewer: '-',
  },
  'issues.assign': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
    viewer: '-',
  },
  'work.approve': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'reviewer',
    viewer: '-',
  },
  'reports.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'own',
    viewer: 'shared',
  },
  'workflows.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'custom_fields.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'issues.bulk': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'own',
    viewer: '-',
  },
  'issues.restore': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: '-',
    employee: 'own',
    viewer: '-',
  },
  'comments.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'comments.moderate': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'reactions.create': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'attachments.upload': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'attachments.moderate': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  // Phase 10: holidays are seen by everyone through `members.view`; only these two change them.
  'holidays.manage': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'timeoff.request': {
    owner: 'all',
    admin: 'all',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
    viewer: '-',
  },
  'timeoff.approve': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: 'team',
    employee: 'own',
    viewer: '-',
  },
  'workload.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
    viewer: '-',
  },
  'billing.manage': {
    owner: 'all',
    admin: '-',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  // Phase 9
  'reviews.request': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'blockers.view': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: 'all',
  },
  'blockers.raise': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: '-',
  },
  'blockers.resolve': {
    owner: 'all',
    admin: 'all',
    manager: 'own',
    team_lead: 'own',
    employee: 'own',
    viewer: '-',
  },
  'worklogs.log': {
    owner: 'self',
    admin: 'self',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
    viewer: '-',
  },
  'worklogs.correct': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'timesheets.view': {
    owner: 'all',
    admin: 'all',
    manager: 'project',
    team_lead: 'team',
    employee: 'self',
    viewer: '-',
  },
  'daily_updates.write': {
    owner: 'self',
    admin: 'self',
    manager: 'self',
    team_lead: 'self',
    employee: 'self',
    viewer: '-',
  },
  'daily_updates.view': {
    owner: 'all',
    admin: 'all',
    manager: 'team',
    team_lead: 'team',
    employee: 'team',
    viewer: '-',
  },
  // Phase 8B
  'notifications.use': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'all',
    employee: 'all',
    viewer: 'all',
  },
  // Phase 13A: the audit log is exported and kept by owners and admins only.
  'audit.read': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'audit.export': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'audit.retention': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },  // Phase 13B
  'members.offboard': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'members.reset_2fa': {
    owner: 'all',
    admin: 'all',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  // Phase 12B-3
  'data.export': {
    owner: 'all',
    admin: '-',
    manager: '-',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  // Phase 11B
  'reports.organization': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: '-',
    employee: '-',
    viewer: '-',
  },
  'reports.team': {
    owner: 'all',
    admin: 'all',
    manager: 'all',
    team_lead: 'team',
    employee: '-',
    viewer: '-',
  },
};

describe('permission matrix', () => {
  for (const [permission, row] of Object.entries(table)) {
    it(`${permission} matches the plan`, () => {
      for (const role of ROLES) {
        expect(scopeFor(role, permission as Permission) ?? '-').toBe(row[role]);
      }
    });
  }

  it('lets every role see the member directory but only owner and admin manage it', () => {
    for (const role of ROLES) expect(can(role, 'members.view')).toBe(true);
    expect(ROLES.filter((r) => can(r, 'members.manage'))).toEqual(['owner', 'admin']);
  });

  it('keeps ownership transfer and billing with the owner alone', () => {
    expect(ROLES.filter((r) => can(r, 'ownership.transfer'))).toEqual(['owner']);
    expect(ROLES.filter((r) => can(r, 'billing.manage'))).toEqual(['owner']);
  });

  it('has an entry for every permission in the test table', () => {
    for (const key of Object.keys(table)) expect(key in PERMISSIONS).toBe(true);
  });
});

describe('Phase 9 permissions', () => {
  it('lets only owners and admins correct somebody else\'s time', () => {
    expect(ROLES.filter((r) => can(r, 'worklogs.correct'))).toEqual(['owner', 'admin']);
  });

  it('never lets a viewer log time, raise a blocker, ask for a review or write an update', () => {
    for (const p of [
      'worklogs.log',
      'blockers.raise',
      'blockers.resolve',
      'reviews.request',
      'daily_updates.write',
    ] as const) {
      expect(can('viewer', p)).toBe(false);
    }
  });

  it('keeps the timesheet reach in line with the workload reach', () => {
    for (const role of ROLES) {
      expect(scopeFor(role, 'timesheets.view')).toBe(scopeFor(role, 'workload.view'));
    }
  });

  it('keeps approval with owners, admins, managers, team leads and named reviewers', () => {
    expect(scopeFor('employee', 'work.approve')).toBe('reviewer');
    expect(can('viewer', 'work.approve')).toBe(false);
  });
});

describe('Phase 11B permissions', () => {
  it('lets every role open My report and the reports of projects they can see', () => {
    for (const role of ROLES) expect(can(role, 'reports.view')).toBe(true);
  });

  it('keeps the organization report with the people who run the work', () => {
    expect(ROLES.filter((r) => can(r, 'reports.organization'))).toEqual(['owner', 'admin', 'manager']);
  });

  it('gives a team lead the team report for their own teams only', () => {
    expect(scopeFor('team_lead', 'reports.team')).toBe('team');
    expect(can('employee', 'reports.team')).toBe(false);
    expect(can('viewer', 'reports.team')).toBe(false);
  });
});

describe('team leadership', () => {
  it('lets only roles that can run a team be appointed to lead one', () => {
    expect(ROLES.filter(canLeadTeam)).toEqual(['owner', 'admin', 'team_lead']);
  });
});

describe('project ownership', () => {
  it('lets only roles that can create projects own or manage one', () => {
    expect(ROLES.filter(canOwnProject)).toEqual(['owner', 'admin', 'manager']);
  });
});

describe('role management', () => {
  it('lets only the owner grant admin, and nobody grant owner', () => {
    expect(assignableRoles('owner')).toContain('admin');
    expect(assignableRoles('admin')).not.toContain('admin');
    for (const role of ROLES) expect(assignableRoles(role)).not.toContain('owner');
    for (const role of ['manager', 'team_lead', 'employee', 'viewer'] as const) {
      expect(assignableRoles(role)).toEqual([]);
    }
  });

  it('stops admins from managing admins or the owner', () => {
    expect(canManageRole('owner', 'admin')).toBe(true);
    expect(canManageRole('owner', 'owner')).toBe(false);
    expect(canManageRole('admin', 'manager')).toBe(true);
    expect(canManageRole('admin', 'admin')).toBe(false);
    expect(canManageRole('admin', 'owner')).toBe(false);
    expect(canManageRole('manager', 'employee')).toBe(false);
  });
});

describe('organization schemas', () => {
  it('accepts IANA time zones and rejects offsets and nonsense', () => {
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('America/Argentina/Buenos_Aires')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('+05:30')).toBe(false);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });

  it('defaults the time zone to UTC and validates the slug', () => {
    expect(createOrganizationSchema.parse({ name: 'Acme' }).timezone).toBe('UTC');
    expect(createOrganizationSchema.safeParse({ name: 'Acme', slug: 'Bad Slug' }).success).toBe(
      false,
    );
    expect(createOrganizationSchema.parse({ name: 'Acme', slug: ' Acme-Co ' }).slug).toBe(
      'acme-co',
    );
  });

  it('refuses an empty settings update and an owner invitation', () => {
    expect(updateOrganizationSchema.safeParse({}).success).toBe(false);
    expect(inviteMemberSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
    expect(inviteMemberSchema.safeParse({ email: 'a@b.co', role: 'viewer' }).success).toBe(true);
  });
});
