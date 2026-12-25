import { createHash, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import type { IssuePriority, OrganizationRole, StatusCategory, TimeOffType, PlatformStaffRole } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { generateTotpSecret, otpauthUri } from '../src/lib/totp';
import { generateRecoveryCodes, normalizeRecoveryCode } from '../src/lib/recovery-codes';
import { encryptSecret } from '../src/lib/secret-box';

const PASSWORD = 'qwerty@1234';

// Must match NOTIFICATION_KINDS in packages/shared/src/notifications.ts.
const NOTIFY = { assigned: 'assignment', comment: 'comment', mention: 'mention' } as const;

// Phase 13A: 2FA for platform staff is mandatory (see platform-admin.gate.ts)
const ENABLE_2FA_FOR_STAFF = true;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns the value, or fails with a readable message instead of a silent `undefined`. */
function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(`Seed: missing ${label}`);
  return value;
}

/** A date-only value, `offset` days from today (UTC). Keeps the demo data current. */
function day(offset: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

/** A timestamp on that day at the given UTC hour. */
function at(offset: number, hour: number): Date {
  const d = day(offset);
  d.setUTCHours(hour);
  return d;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** The seed wipes every table, so it must never run against a real database by accident. */
function assertSafeToSeed(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production.');
  }
  const url = process.env.DATABASE_URL;
  const host = url ? new URL(url).hostname : '';
  const local = ['localhost', '127.0.0.1', '::1', '[::1]', 'mysql', 'mariadb', 'db'];
  if (!local.includes(host) && process.env.SEED_ALLOW_REMOTE !== 'true') {
    throw new Error(`Refusing to wipe "${host}". Set SEED_ALLOW_REMOTE=true if you mean it.`);
  }
}

/** Children first, parents last. */
async function cleanDatabase(): Promise<void> {
  const steps = [
    () => prisma.recurringRun.deleteMany(),
    () => prisma.recurringRule.deleteMany(),
    () => prisma.projectTemplateIssueTemplate.deleteMany(),
    () => prisma.projectTemplateField.deleteMany(),
    () => prisma.projectTemplateMilestone.deleteMany(),
    () => prisma.projectTemplate.deleteMany(),
    () => prisma.dataExport.deleteMany(),
    () => prisma.issueTemplateItemLabel.deleteMany(),
    () => prisma.issueTemplateItem.deleteMany(),
    () => prisma.issueTemplateLabel.deleteMany(),
    () => prisma.issueTemplateProject.deleteMany(),
    () => prisma.issueTemplate.deleteMany(),
    () => prisma.platformAuditLog.deleteMany(),
    () => prisma.importRow.deleteMany(),
    () => prisma.importJob.deleteMany(),
    () => prisma.twoFactorReset.deleteMany(),
    () => prisma.twoFactorChallenge.deleteMany(),
    () => prisma.recoveryCode.deleteMany(),
    () => prisma.twoFactorSecret.deleteMany(),
    () => prisma.dailyUpdateIssue.deleteMany(),
    () => prisma.dailyUpdate.deleteMany(),
    () => prisma.timer.deleteMany(),
    () => prisma.workLogEdit.deleteMany(),
    () => prisma.workLog.deleteMany(),
    () => prisma.blocker.deleteMany(),
    () => prisma.notificationUnsubscribeToken.deleteMany(),
    () => prisma.notificationDelivery.deleteMany(),
    () => prisma.notification.deleteMany(),
    () => prisma.notificationDigestRun.deleteMany(),
    () => prisma.notificationPreference.deleteMany(),
    () => prisma.timeOffEntry.deleteMany(),
    () => prisma.holiday.deleteMany(),
    () => prisma.holidayCalendar.deleteMany(),
    () => prisma.attachment.deleteMany(),
    () => prisma.issueSubscription.deleteMany(),
    () => prisma.reaction.deleteMany(),
    () => prisma.mention.deleteMany(),
    () => prisma.commentEdit.deleteMany(),
    () => prisma.comment.deleteMany(),
    () => prisma.outboxEvent.deleteMany(),
    () => prisma.review.deleteMany(),
    () => prisma.issueStatusHistory.deleteMany(),
    () => prisma.workflowTransition.deleteMany(),
    () => prisma.customFieldValueOption.deleteMany(),
    () => prisma.customFieldValue.deleteMany(),
    () => prisma.customFieldProject.deleteMany(),
    () => prisma.customFieldOption.deleteMany(),
    () => prisma.customFieldDefinition.deleteMany(),
    () => prisma.issueRelationship.deleteMany(),
    () => prisma.issueLabel.deleteMany(),
    () => prisma.issueKeyAlias.deleteMany(),
    () => prisma.issue.deleteMany(),
    () => prisma.label.deleteMany(),
    () => prisma.issueStatus.deleteMany(),
    () => prisma.workflow.deleteMany(),
    () => prisma.issueType.deleteMany(),
    () => prisma.milestone.deleteMany(),
    () => prisma.projectTeam.deleteMany(),
    () => prisma.projectMember.deleteMany(),
    () => prisma.project.deleteMany(),
    () => prisma.employeeCapacity.deleteMany(),
    () => prisma.employeeSkill.deleteMany(),
    () => prisma.employeeProfile.deleteMany(),
    () => prisma.teamMember.deleteMany(),
    () => prisma.team.deleteMany(),
    () => prisma.department.deleteMany(),
    () => prisma.activityLog.deleteMany(),
    () => prisma.invitation.deleteMany(),
    () => prisma.organizationMember.deleteMany(),
    () => prisma.organization.deleteMany(),
    () => prisma.platformStaff.deleteMany(),
    () => prisma.passwordReset.deleteMany(),
    () => prisma.emailVerification.deleteMany(),
    () => prisma.session.deleteMany(),
    () => prisma.user.deleteMany(),
  ];
  for (const step of steps) await step();
}

// ---------------------------------------------------------------------------
// Static data
// ---------------------------------------------------------------------------

type Person = [local: string, name: string, role: OrganizationRole];
type OrgSeed = {
  slug: string;
  name: string;
  timezone: string;
  people: Person[];
  projects: [key: string, name: string, description: string][];
};

const ORGS: OrgSeed[] = [
  {
    slug: 'acme', name: 'Acme Corporation', timezone: 'Asia/Kolkata',
    people: [
      ['owner', 'Alice Owner', 'owner'], ['admin', 'Bob Admin', 'admin'],
      ['manager', 'Charlie Manager', 'manager'], ['pm', 'Mia PM', 'manager'],
      ['lead1', 'Diana Lead', 'team_lead'], ['lead2', 'Eve Lead', 'team_lead'],
      ['dev1', 'Frank Developer', 'employee'], ['dev2', 'Grace Developer', 'employee'],
      ['dev3', 'Henry Developer', 'employee'], ['dev4', 'Ivy Developer', 'employee'],
      ['qa1', 'Jack QA', 'employee'], ['qa2', 'Karen QA', 'employee'],
      ['designer', 'Leo Designer', 'employee'], ['viewer', 'Noah Viewer', 'viewer'],
    ],
    projects: [
      ['QNT', 'Quantum Core', 'Next-gen core backend engine'],
      ['NEX', 'Nexus UI', 'React design system and frontend app'],
      ['PLS', 'Pulse Analytics', 'Real-time analytics dashboard'],
      ['FRG', 'Forge CI/CD', 'Continuous integration platform'],
      ['VLT', 'Vault Secrets', 'Secrets management service'],
    ],
  },
  {
    slug: 'globex', name: 'Globex Inc', timezone: 'Europe/London',
    people: [
      ['owner', 'Oliver Owner', 'owner'], ['admin', 'Paula Admin', 'admin'],
      ['manager', 'Quinn Manager', 'manager'], ['pm', 'Yara PM', 'manager'],
      ['lead1', 'Rachel Lead', 'team_lead'], ['lead2', 'Sam Lead', 'team_lead'],
      ['dev1', 'Tina Developer', 'employee'], ['dev2', 'Uma Developer', 'employee'],
      ['dev3', 'Victor Developer', 'employee'], ['qa1', 'Wendy QA', 'employee'],
      ['designer', 'Xander Designer', 'employee'], ['viewer', 'Zoe Viewer', 'viewer'],
    ],
    projects: [
      ['HYP', 'HyperScale DB', 'Distributed database cluster'],
      ['VTX', 'Vortex API', 'High-performance API gateway'],
      ['NBL', 'Nebula Cache', 'Distributed caching layer'],
      ['ORB', 'Orbit Messaging', 'Event-driven message bus'],
    ],
  },
  {
    slug: 'initech', name: 'Initech LLC', timezone: 'America/Chicago',
    people: [
      ['owner', 'Aaron Owner', 'owner'], ['admin', 'Beth Admin', 'admin'],
      ['manager', 'Carl Manager', 'manager'], ['lead', 'Dana Lead', 'team_lead'],
      ['dev1', 'Eric Developer', 'employee'], ['dev2', 'Fiona Developer', 'employee'],
      ['dev3', 'George Developer', 'employee'], ['qa', 'Helen QA', 'employee'],
      ['designer', 'Ian Designer', 'employee'], ['viewer', 'Jane Viewer', 'viewer'],
    ],
    projects: [
      ['TPS', 'TPS Reports 2.0', 'Automated cover sheet generator'],
      ['LMB', 'Lumberjack AI', 'Logging and timber analytics'],
      ['FLR', 'Flair Builder', 'Custom flair designer'],
    ],
  },
  {
    slug: 'stellar', name: 'Stellar Systems', timezone: 'Europe/Berlin',
    people: [
      ['owner', 'Kevin Owner', 'owner'], ['admin', 'Laura Admin', 'admin'],
      ['manager', 'Mike Manager', 'manager'], ['lead', 'Nina Lead', 'team_lead'],
      ['dev1', 'Oscar Developer', 'employee'], ['dev2', 'Paula Developer', 'employee'],
      ['qa', 'Quinn QA', 'employee'],
    ],
    projects: [
      ['STL', 'Starlight API', 'Public REST API for partners'],
      ['COS', 'Cosmos Dashboard', 'Customer-facing analytics'],
    ],
  },
  {
    slug: 'nebula', name: 'Nebula Corp', timezone: 'UTC',
    people: [
      ['owner', 'Rachel Owner', 'owner'], ['admin', 'Steve Admin', 'admin'],
      ['dev1', 'Tara Developer', 'employee'], ['dev2', 'Uma Developer', 'employee'],
    ],
    projects: [['NBC', 'Nebula Core', 'Core platform services']],
  },
];

const STATUSES: [name: string, category: StatusCategory][] = [
  ['Backlog', 'backlog'], ['To Do', 'todo'], ['In Progress', 'in_progress'],
  ['In Review', 'in_review'], ['Testing', 'testing'], ['Done', 'done'],
];

// Compare with the application's default workflow. Backward moves need a reason.
const TRANSITIONS: [from: string, to: string, requiresReason?: boolean][] = [
  ['Backlog', 'To Do'], ['To Do', 'Backlog'], ['Backlog', 'In Progress'], ['To Do', 'In Progress'],
  ['In Progress', 'To Do', true], ['In Progress', 'In Review'], ['In Progress', 'Testing'],
  ['In Progress', 'Done'], ['In Review', 'In Progress', true], ['In Review', 'Testing'],
  ['In Review', 'Done'], ['Testing', 'In Progress', true], ['Testing', 'Done'],
  ['Done', 'In Progress', true],
];

const TYPES: [name: string, icon: string][] = [
  ['Epic', 'feature'], ['Story', 'feature'], ['Task', 'task'], ['Bug', 'bug'],
  ['Subtask', 'task'], ['Spike', 'improvement'], ['Chore', 'improvement'],
];

const LABELS: [name: string, color: string][] = [
  ['bug', '#dc2626'], ['frontend', '#3b82f6'], ['backend', '#10b981'], ['security', '#ef4444'],
  ['urgent', '#f59e0b'], ['documentation', '#6366f1'], ['performance', '#ec4899'],
  ['testing', '#14b8a6'], ['ui/ux', '#f97316'], ['api', '#06b6d4'], ['database', '#84cc16'],
  ['devops', '#64748b'],
];

type IssueSpec = {
  id: string; // local name, used for parent links
  type: string;
  status: string;
  title: string;
  priority: IssuePriority;
  parent?: string;
  dev?: number;
  labels: string[];
  points?: number;
  severity?: string;
  hours?: number;
  due?: number; // days from today
  milestone?: number;
};

// At most three levels: Epic > Story/Task/Bug > Subtask. Parents come before children.
const ISSUES: IssueSpec[] = [
  { id: 'epic', type: 'Epic', status: 'In Progress', title: 'Foundation and architecture', priority: 'urgent', dev: 0, labels: ['backend', 'devops'], points: 21, milestone: 0 },
  { id: 'auth', type: 'Story', status: 'In Progress', title: 'User authentication service', priority: 'high', parent: 'epic', dev: 0, labels: ['backend', 'security'], points: 8, due: 6, milestone: 0 },
  { id: 'schema', type: 'Subtask', status: 'Done', title: 'Design auth database schema', priority: 'high', parent: 'auth', dev: 0, labels: ['database'], hours: 6, due: -5 },
  { id: 'hashing', type: 'Subtask', status: 'In Review', title: 'Password hashing with Argon2', priority: 'urgent', parent: 'auth', dev: 0, labels: ['security'], hours: 8, due: 2 },
  { id: 'revoke', type: 'Subtask', status: 'To Do', title: 'Revoke sessions on logout', priority: 'medium', parent: 'auth', dev: 1, labels: ['security'], hours: 5, due: 5 },
  { id: 'invite', type: 'Story', status: 'Testing', title: 'Member invitations and roles', priority: 'high', parent: 'epic', dev: 2, labels: ['backend', 'api'], points: 13, hours: 16, due: 3 },
  { id: 'race', type: 'Bug', status: 'In Progress', title: 'Race condition in session creation', priority: 'urgent', parent: 'epic', dev: 1, labels: ['bug', 'security'], severity: 'Critical', hours: 10, due: -2 },
  { id: 'ui', type: 'Epic', status: 'To Do', title: 'Frontend application', priority: 'high', dev: 3, labels: ['frontend', 'ui/ux'], points: 34, milestone: 1 },
  { id: 'design', type: 'Story', status: 'In Progress', title: 'Core design system components', priority: 'high', parent: 'ui', dev: 3, labels: ['frontend', 'ui/ux'], points: 21, hours: 30, due: 9, milestone: 1 },
  { id: 'pages', type: 'Story', status: 'To Do', title: 'Authentication pages', priority: 'high', parent: 'ui', dev: 2, labels: ['frontend'], points: 13, hours: 20, due: 14, milestone: 1 },
  { id: 'spike', type: 'Spike', status: 'Done', title: 'Research GraphQL versus REST', priority: 'medium', dev: 2, labels: ['api'], hours: 8, due: -10 },
  { id: 'deps', type: 'Chore', status: 'Backlog', title: 'Update dependencies and fix advisories', priority: 'low', dev: 1, labels: ['devops'], hours: 4 },
  { id: 'gateway', type: 'Task', status: 'Backlog', title: 'API gateway rate limiting', priority: 'medium', labels: ['api', 'performance'], milestone: 2 },
];

/** The statuses an issue passed through to reach its current one. */
const PATHS: Record<string, string[]> = {
  Backlog: ['Backlog'],
  'To Do': ['To Do'],
  'In Progress': ['To Do', 'In Progress'],
  'In Review': ['To Do', 'In Progress', 'In Review'],
  Testing: ['To Do', 'In Progress', 'In Review', 'Testing'],
  Done: ['To Do', 'In Progress', 'In Review', 'Testing', 'Done'],
};

const HOLIDAYS: [month: number, date: number, name: string][] = [
  [1, 1, 'New Year Day'], [5, 1, 'Labour Day'], [12, 25, 'Christmas Day'],
];

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

type Member = { id: string; userId: string; name: string; role: OrganizationRole; local: string };

async function seedOrganization(org: OrgSeed, passwordHash: string): Promise<string> {
  const { id: organizationId } = await prisma.organization.create({
    data: { name: org.name, slug: org.slug, timezone: org.timezone },
  });

  const members: Member[] = [];
  for (const [local, name, role] of org.people) {
    const user = await prisma.user.create({
      data: { email: `${local}@${org.slug}.com`, name, passwordHash, emailVerifiedAt: new Date() },
    });
    const member = await prisma.organizationMember.create({
      data: { organizationId, userId: user.id, role },
    });
    members.push({ id: member.id, userId: user.id, name, role, local });
  }

  const owner = must(members.find((m) => m.role === 'owner'), 'owner');
  const manager = members.find((m) => m.role === 'manager') ?? must(members.find((m) => m.role === 'admin'), 'admin');
  const devs = members.filter((m) => m.local.startsWith('dev'));
  const viewers = members.filter((m) => m.role === 'viewer');
  const dev = (i: number) => must(devs[i % devs.length], 'developer');

  // Departments and teams
  const departments = new Map<string, string>();
  for (const name of ['Engineering', 'Product', 'Quality Assurance']) {
    const row = await prisma.department.create({ data: { organizationId, name } });
    departments.set(name, row.id);
  }
  const teams = new Map<string, string>();
  const teamDefs: [string, string][] = [
    ['Platform Team', 'Engineering'], ['Frontend Team', 'Engineering'], ['Backend Team', 'Engineering'],
    ['Product Team', 'Product'], ['Design Team', 'Product'], ['QA Team', 'Quality Assurance'],
  ];
  for (const [name, department] of teamDefs) {
    const row = await prisma.team.create({
      data: { organizationId, name, departmentId: must(departments.get(department), department) },
    });
    teams.set(name, row.id);
  }

  // People
  const engineering: [string, string][] = [
    ['Platform Team', 'Platform Engineer'], ['Frontend Team', 'Frontend Engineer'], ['Backend Team', 'Backend Engineer'],
  ];
  const skills = ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'GraphQL', 'Testing', 'CI/CD'];

  for (const [index, member] of members.entries()) {
    let team = 'Product Team';
    let department = 'Product';
    let designation = 'Product Manager';
    if (member.local.startsWith('qa')) {
      [team, department, designation] = ['QA Team', 'Quality Assurance', 'QA Engineer'];
    } else if (member.local === 'designer') {
      [team, designation] = ['Design Team', 'UX Designer'];
    } else if (member.local.startsWith('dev') || member.local.startsWith('lead')) {
      const slot = must(engineering[Number(member.local.replace(/\D/g, '') || 1) % 3], 'team slot');
      [team, designation] = slot;
      department = 'Engineering';
      if (member.role === 'team_lead') designation = 'Engineering Lead';
    }

    await prisma.teamMember.create({
      data: {
        organizationId,
        teamId: must(teams.get(team), team),
        memberId: member.id,
        // Only owners, admins and team leads may lead a team.
        role: ['owner', 'admin', 'team_lead'].includes(member.role) ? 'lead' : 'member',
      },
    });
    await prisma.employeeProfile.create({
      data: {
        organizationId,
        memberId: member.id,
        designation,
        departmentId: must(departments.get(department), department),
        reportingManagerId: member.id === owner.id ? null : member.id === manager.id ? owner.id : manager.id,
      },
    });
    if (member.role !== 'viewer') {
      await prisma.employeeSkill.createMany({
        data: [0, 1, 2].map((i) => ({
          organizationId,
          memberId: member.id,
          name: must(skills[(index + i) % skills.length], 'skill'),
        })),
      });
      await prisma.employeeCapacity.create({
        data: { organizationId, memberId: member.id, hoursPerWeek: 40, effectiveFrom: day(-180), workingDays: 31, createdById: owner.id },
      });
    }
    await prisma.notificationPreference.create({
      data: { organizationId, memberId: member.id, timezone: org.timezone, digest: member.role === 'viewer' ? 'weekly' : 'off' },
    });
  }

  // Workflow, types, labels
  const workflow = await prisma.workflow.create({
    data: { organizationId, name: 'Standard Workflow', isDefault: true },
  });
  const statuses = new Map<string, string>();
  for (const [position, [name, category]] of STATUSES.entries()) {
    const row = await prisma.issueStatus.create({
      data: { organizationId, workflowId: workflow.id, name, category, position },
    });
    statuses.set(name, row.id);
  }
  const statusId = (name: string) => must(statuses.get(name), `status ${name}`);
  await prisma.workflowTransition.createMany({
    data: TRANSITIONS.map(([from, to, requiresReason = false]) => ({
      organizationId,
      workflowId: workflow.id,
      fromStatusId: statusId(from),
      toStatusId: statusId(to),
      requiresReason,
    })),
  });

  const types = new Map<string, string>();
  for (const [position, [name, icon]] of TYPES.entries()) {
    const row = await prisma.issueType.create({ data: { organizationId, name, icon, position } });
    types.set(name, row.id);
  }
  const typeId = (name: string) => must(types.get(name), `type ${name}`);

  const labels = new Map<string, string>();
  for (const [name, color] of LABELS) {
    const row = await prisma.label.create({ data: { organizationId, name, color } });
    labels.set(name, row.id);
  }
  const labelId = (name: string) => must(labels.get(name), `label ${name}`);

  // Custom fields
  const points = await prisma.customFieldDefinition.create({
    data: { organizationId, name: 'Story Points', type: 'number', scope: 'organization', position: 0 },
  });
  const severity = await prisma.customFieldDefinition.create({
    data: { organizationId, name: 'Severity', type: 'single_select', scope: 'projects', position: 1 },
  });
  await prisma.customFieldDefinition.create({
    data: { organizationId, name: 'Target Release', type: 'text', scope: 'organization', position: 2 },
  });
  const severityOptions = new Map<string, string>();
  for (const [position, label] of ['Low', 'Medium', 'High', 'Critical'].entries()) {
    const row = await prisma.customFieldOption.create({
      data: { organizationId, fieldId: severity.id, label, position },
    });
    severityOptions.set(label, row.id);
  }

  // Projects and issues
  const projectIds: string[] = [];
  let firstIssue: { id: string; projectId: string } | undefined;

  for (const [projectIndex, [key, name, description]] of org.projects.entries()) {
    const project = await prisma.project.create({
      data: {
        organizationId, key, name, description,
        status: 'active',
        priority: projectIndex === 0 ? 'high' : 'medium',
        visibility: key === 'VLT' ? 'private' : 'public',
        ownerId: owner.id,
        managerId: manager.id,
        startDate: day(-90),
        targetDate: day(120),
        issueCounter: ISSUES.length, // otherwise the app would hand out number 1 again
      },
    });
    projectIds.push(project.id);

    await prisma.projectMember.createMany({
      data: members.map((m) => ({ organizationId, projectId: project.id, memberId: m.id })),
    });
    await prisma.projectTeam.createMany({
      data: ['Platform Team', 'Frontend Team', 'Backend Team'].map((t) => ({
        organizationId, projectId: project.id, teamId: must(teams.get(t), t),
      })),
    });
    await prisma.customFieldProject.create({
      data: { organizationId, projectId: project.id, fieldId: severity.id },
    });

    const milestoneIds: string[] = [];
    for (const [milestoneName, offset] of [['Alpha', -15], ['Beta', 45], ['v1.0', 120]] as const) {
      const row = await prisma.milestone.create({
        data: { organizationId, projectId: project.id, name: milestoneName, dueDate: day(offset) },
      });
      milestoneIds.push(row.id); // milestones are listed on the project; issues have no milestone column
    }

    const issues = new Map<string, { id: string; title: string; assigneeId: string | null }>();
    const issue = (local: string) => must(issues.get(local), `issue ${local}`);

    for (const [index, spec] of ISSUES.entries()) {
      const assignee = spec.dev === undefined ? null : dev(spec.dev);
      const path = must(PATHS[spec.status], `path ${spec.status}`);
      const created = await prisma.issue.create({
        data: {
          organizationId,
          projectId: project.id,
          number: index + 1,
          typeId: typeId(spec.type),
          statusId: statusId(spec.status),
          parentId: spec.parent ? issue(spec.parent).id : null,
          title: spec.title,
          description: `${spec.title} for ${name}.`,
          priority: spec.priority,
          assigneeId: assignee?.id ?? null,
          reviewerId: spec.status === 'In Review' ? manager.id : null,
          reporterId: manager.id,
          startDate: path.includes('In Progress') ? day(-14) : null,
          dueDate: spec.due === undefined ? null : day(spec.due),
          estimateHours: spec.hours ?? null,
          createdAt: at(-20, 9),
        },
      });
      issues.set(spec.id, { id: created.id, title: spec.title, assigneeId: assignee?.id ?? null });

      // One history row per step, oldest first. The first has no "from".
      await prisma.issueStatusHistory.createMany({
        data: path.map((step, i) => ({
          organizationId,
          issueId: created.id,
          fromStatusId: i === 0 ? null : statusId(must(path[i - 1], 'previous status')),
          toStatusId: statusId(step),
          actorId: i === 0 ? manager.userId : (assignee ?? manager).userId,
          createdAt: at(-20 + i * 3, 10),
        })),
      });
      await prisma.issueLabel.createMany({
        data: spec.labels.map((l) => ({ organizationId, issueId: created.id, labelId: labelId(l) })),
      });
      if (spec.points !== undefined) {
        await prisma.customFieldValue.create({
          data: { organizationId, issueId: created.id, fieldId: points.id, numberValue: spec.points },
        });
      }
      if (spec.severity) {
        const value = await prisma.customFieldValue.create({
          data: { organizationId, issueId: created.id, fieldId: severity.id },
        });
        await prisma.customFieldValueOption.create({
          data: { organizationId, valueId: value.id, optionId: must(severityOptions.get(spec.severity), 'severity') },
        });
      }
      await prisma.activityLog.create({
        data: {
          organizationId,
          actorId: manager.userId,
          action: 'issue.created',
          resourceType: 'issue',
          resourceId: created.id,
          metadata: { key: `${key}-${index + 1}`, title: spec.title, project: name },
          createdAt: at(-20, 9),
        },
      });

      // Reviews: Done and Testing were approved; In Review is waiting.
      if (spec.status === 'In Review') {
        await prisma.review.create({
          data: { organizationId, issueId: created.id, decision: 'requested', requestedById: (assignee ?? manager).userId, reviewerId: manager.id, createdAt: at(-14, 11) },
        });
      }
      if (spec.status === 'Done' || spec.status === 'Testing') {
        await prisma.review.create({
          data: { organizationId, issueId: created.id, decision: 'approved', decidedById: manager.userId, comment: 'Looks good.', createdAt: at(-11, 10) },
        });
      }
    }

    firstIssue ??= { id: issue('auth').id, projectId: project.id };

    // Links and blockers
    const [sourceId, targetId] = [issue('auth').id, issue('invite').id].sort();
    await prisma.issueRelationship.create({
      data: { organizationId, sourceId: must(sourceId, 'source'), targetId: must(targetId, 'target'), type: 'relates' },
    });
    await prisma.issueRelationship.create({
      data: { organizationId, sourceId: issue('design').id, targetId: issue('pages').id, type: 'blocks' },
    });
    await prisma.blocker.create({
      data: {
        organizationId,
        issueId: issue('pages').id,
        blockingIssueId: issue('design').id,
        reason: 'Needs the Button and Input components first.',
        raisedById: dev(2).id,
        raisedAt: at(-3, 9),
      },
    });

    // Comments, mentions, reactions, followers
    const comment = await prisma.comment.create({
      data: {
        organizationId,
        issueId: issue('auth').id,
        authorId: manager.id,
        body: doc('Please test invalid hashes and expired sessions.'),
        bodyText: 'Please test invalid hashes and expired sessions.',
      },
    });
    const reply = await prisma.comment.create({
      data: {
        organizationId,
        issueId: issue('auth').id,
        parentId: comment.id,
        authorId: dev(0).id,
        body: doc('Agreed, adding those cases now.'),
        bodyText: 'Agreed, adding those cases now.',
      },
    });
    await prisma.mention.create({
      data: { organizationId, issueId: issue('auth').id, commentId: comment.id, mentionedMemberId: dev(0).id },
    });
    await prisma.reaction.create({
      data: { organizationId, issueId: issue('auth').id, commentId: reply.id, targetId: reply.id, memberId: manager.id, emoji: '👍' },
    });
    await prisma.issueSubscription.createMany({
      data: [
        { organizationId, issueId: issue('auth').id, memberId: manager.id, reason: 'commenter' },
        { organizationId, issueId: issue('auth').id, memberId: dev(0).id, reason: 'mentioned' },
        ...viewers.map((v) => ({ organizationId, issueId: issue('auth').id, memberId: v.id, reason: 'manual' as const })),
      ],
    });

    // Attachment row only: no file is uploaded to object storage.
    await prisma.attachment.create({
      data: {
        organizationId,
        issueId: issue('auth').id,
        uploadedById: manager.id,
        filename: 'auth-design.pdf',
        contentType: 'application/pdf',
        size: 245_760,
        storageKey: `orgs/${organizationId}/issues/${issue('auth').id}/${randomUUID()}`,
      },
    });

    // Time tracking
    for (const [local, who, offset, minutes] of [
      ['schema', 0, -8, 180], ['hashing', 0, -4, 240], ['race', 1, -2, 150], ['design', 3, -1, 300],
    ] as const) {
      await prisma.workLog.create({
        data: {
          organizationId,
          issueId: issue(local).id,
          memberId: dev(who).id,
          // Each project uses its own day, so nobody logs more than 24 hours in a day.
          workDate: day(offset - projectIndex * 7),
          minutes,
          note: `Worked on ${issue(local).title.toLowerCase()}`,
          source: 'manual',
        },
      });
    }

    // Notifications
    for (const local of ['auth', 'race', 'design']) {
      const target = issue(local);
      const recipient = must(target.assigneeId, 'assignee');
      await prisma.notification.create({
        data: {
          organizationId,
          memberId: recipient,
          actorId: manager.id,
          kind: NOTIFY.assigned,
          issueId: target.id,
          projectId: project.id,
          dedupeKey: `seed:assigned:${target.id}`,
        },
      });
    }
    await prisma.notification.create({
      data: { organizationId, memberId: dev(0).id, actorId: manager.id, kind: NOTIFY.mention, issueId: issue('auth').id, projectId: project.id, dedupeKey: `seed:mention:${comment.id}` },
    });
    await prisma.notification.create({
      data: { organizationId, memberId: manager.id, actorId: dev(0).id, kind: NOTIFY.comment, issueId: issue('auth').id, projectId: project.id, dedupeKey: `seed:comment:${reply.id}` },
    });
  }

  const first = must(firstIssue, 'first issue');

  // Once per workspace: a person has one running timer and one daily update per day.
  await prisma.timer.create({
    data: { organizationId, memberId: dev(0).id, issueId: first.id, startedAt: new Date(Date.now() - 45 * 60_000) },
  });
  for (const offset of [-1, 0]) {
    const update = await prisma.dailyUpdate.create({
      data: {
        organizationId,
        memberId: dev(0).id,
        updateDate: day(offset),
        done: 'Finished the auth schema.',
        next: 'Password hashing and tests.',
        blocked: offset === 0 ? 'Waiting for the password policy review.' : null,
      },
    });
    await prisma.dailyUpdateIssue.create({
      data: { organizationId, dailyUpdateId: update.id, issueId: first.id },
    });
  }

  // Holidays and time off
  const calendar = await prisma.holidayCalendar.create({
    data: { organizationId, scopeKey: 'org', name: `${org.name} holidays` },
  });
  const year = new Date().getUTCFullYear();
  await prisma.holiday.createMany({
    data: [year, year + 1].flatMap((y) =>
      HOLIDAYS.map(([month, date, name]) => ({
        organizationId, calendarId: calendar.id, name, date: new Date(Date.UTC(y, month - 1, date)),
      })),
    ),
  });
  const timeOff: [TimeOffType, 'approved' | 'pending' | 'rejected', number, number][] = [
    ['vacation', 'approved', 10, 14], ['sick', 'approved', -12, -11], ['personal', 'pending', 25, 25],
  ];
  for (const [index, [type, status, from, to]] of timeOff.entries()) {
    const decided = status !== 'pending';
    await prisma.timeOffEntry.create({
      data: {
        organizationId,
        memberId: dev(index).id,
        type,
        status,
        startDate: day(from),
        endDate: day(to),
        approverId: decided ? owner.id : null,
        decidedAt: decided ? new Date() : null,
      },
    });
  }

  // Invitations (only the token hash is stored)
  for (const local of ['new-hire', 'contractor']) {
    await prisma.invitation.create({
      data: {
        organizationId,
        email: `${local}@${org.slug}.com`,
        role: 'employee',
        tokenHash: sha256(`seed-invite:${org.slug}:${local}`),
        invitedById: owner.userId,
        expiresAt: at(7, 0),
      },
    });
  }

  // Issue templates, recurring rules, project template
  const sprint = await prisma.issueTemplate.create({
    data: {
      organizationId, name: 'Sprint Planning', titlePattern: 'Sprint planning, week {{week}}',
      description: doc('Plan the upcoming sprint.'), typeId: typeId('Task'), priority: 'high', createdById: owner.id,
    },
  });
  const bugReport = await prisma.issueTemplate.create({
    data: {
      organizationId, name: 'Bug Report', titlePattern: 'Bug: {{project}} {{date}}',
      description: doc('Steps to reproduce, expected result, actual result, environment.'),
      typeId: typeId('Bug'), priority: 'medium', createdById: owner.id,
    },
  });
  await prisma.issueTemplateLabel.create({
    data: { organizationId, templateId: bugReport.id, labelId: labelId('bug') },
  });
  await prisma.issueTemplateItem.create({
    data: { organizationId, templateId: bugReport.id, position: 0, titlePattern: 'Add a regression test', typeId: typeId('Subtask') },
  });

  const nextMonday = ((8 - new Date().getUTCDay()) % 7) || 7;
  const now = new Date();
  const ruleBase = {
    organizationId,
    projectId: must(projectIds[0], 'project'),
    timeZone: 'UTC',
    startDate: day(0),
    createdById: owner.id,
  };
  await prisma.recurringRule.create({
    data: { ...ruleBase, templateId: sprint.id, name: 'Weekly sprint planning', kind: 'weekly', weekdays: 1, timeOfDay: '09:00', nextDueAt: at(nextMonday, 9) },
  });
  await prisma.recurringRule.create({
    data: {
      ...ruleBase, templateId: bugReport.id, name: 'Monthly bug triage', kind: 'monthly_day', dayOfMonth: 1, timeOfDay: '10:00',
      nextDueAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 10)),
    },
  });

  const projectTemplate = await prisma.projectTemplate.create({
    data: { organizationId, name: 'Standard Web App', description: 'Starting point for web applications', createdById: owner.id },
  });
  await prisma.projectTemplateMilestone.createMany({
    data: [['MVP', 30], ['v1.0 Release', 90]].map(([name, dueOffsetDays], position) => ({
      organizationId, templateId: projectTemplate.id, name: String(name), dueOffsetDays: Number(dueOffsetDays), position,
    })),
  });
  await prisma.projectTemplateField.create({
    data: { organizationId, templateId: projectTemplate.id, fieldId: points.id },
  });
  await prisma.projectTemplateIssueTemplate.create({
    data: { organizationId, templateId: projectTemplate.id, issueTemplateId: sprint.id, position: 0 },
  });

  // History of an export and an import. No files exist, so the export is already expired.
  await prisma.dataExport.create({
    data: { organizationId, requestedById: owner.id, status: 'expired', startedAt: at(-10, 9), finishedAt: at(-10, 9), expiresAt: at(-3, 9) },
  });
  const job = await prisma.importJob.create({
    data: {
      organizationId,
      projectId: first.projectId,
      createdById: owner.id,
      confirmedById: owner.id,
      status: 'done',
      originalFileName: `issues-${org.slug}.csv`,
      fileSize: 512,
      delimiter: ',',
      rowCount: 3,
      columnHeaders: ['title', 'type'],
      sampleRows: [['Imported issue', 'Task']],
      fileProblems: [],
      processedCount: 3,
      createdCount: 0,
      skippedCount: 2,
      failedCount: 1,
      finishedAt: at(-6, 12),
      expiresAt: at(1, 12),
    },
  });
  await prisma.importRow.createMany({
    data: [2, 3, 4].map((rowNumber) => ({
      organizationId,
      jobId: job.id,
      rowNumber,
      state: rowNumber === 4 ? 'failed' : 'skipped',
      errorText: rowNumber === 4 ? 'Invalid issue type' : null,
      processedAt: at(-6, 12),
    })),
  });

  return organizationId;
}

async function main(): Promise<void> {
  assertSafeToSeed();

  console.log('🧹 Cleaning existing data...');
  await cleanDatabase();

  // Cheap Argon2 settings: for seed accounts only.
  const passwordHash = await hash(PASSWORD, { memoryCost: 8192, timeCost: 1, parallelism: 1 });

  // ============================================================
  // Platform staff (Phase 13A/14)
  // ============================================================
  const staffAccounts = [
    { email: 'platform@workhuddle.test', name: 'Platform Admin', role: 'operator' as PlatformStaffRole, note: 'Primary platform administrator' },
    { email: 'auditor@workhuddle.test', name: 'Security Auditor', role: 'viewer' as PlatformStaffRole, note: 'Read-only access for audits' },
    { email: 'support@workhuddle.test', name: 'Support Engineer', role: 'operator' as PlatformStaffRole, note: 'Customer support with org management' },
  ];

  for (const s of staffAccounts) {
    const user = await prisma.user.create({
      data: { email: s.email, name: s.name, passwordHash, emailVerifiedAt: new Date() },
    });

    // 2FA mandatory for operators
    if (ENABLE_2FA_FOR_STAFF && s.role === 'operator') {
      const secret = generateTotpSecret();
      const otpauth = otpauthUri({ secret, issuer: 'Workhuddle', accountName: s.email });
      const secretEncrypted = encryptSecret(secret, user.id);
      await prisma.twoFactorSecret.create({
        data: { userId: user.id, secretEncrypted, confirmedAt: new Date() },
      });
      const codes = generateRecoveryCodes();
      const codeHashes = codes.map((c: string) => createHash('sha256').update(normalizeRecoveryCode(c)).digest('hex'));
      await prisma.recoveryCode.createMany({
        data: codeHashes.map((hash: string) => ({ userId: user.id, codeHash: hash })),
      });
      console.log(`   📱 2FA enabled for ${s.name} (${s.email}). OTPAuth: ${otpauth}`);
      console.log(`   🔐 Recovery codes: ${codes.join(', ')}`);
    }

    await prisma.platformStaff.create({
      data: { userId: user.id, role: s.role, note: s.note },
    });
  }

  const adminStaff = await prisma.user.findUnique({ where: { email: 'platform@workhuddle.test' } });
  const adminStaffId = must(adminStaff, 'admin staff').id;

  // ============================================================
  // Organizations
  // ============================================================
  for (const org of ORGS) {
    console.log(`🏢 Seeding ${org.name}...`);
    const organizationId = await seedOrganization(org, passwordHash);
    await prisma.platformAuditLog.create({
      data: { staffUserId: adminStaffId, staffEmail: 'platform@workhuddle.test', action: 'organization.created', organizationId, metadata: { slug: org.slug } },
    });
  }

  // ============================================================
  // Additional platform audit log entries (simulate staff actions)
  // ============================================================
  const acmeOrg = await prisma.organization.findUnique({ where: { slug: 'acme' } });
  if (acmeOrg) {
    const auditActions = [
      { action: 'organization.viewed', metadata: { slug: 'acme', by: 'support@workhuddle.test' } },
      { action: 'organization.suspended', metadata: { slug: 'nebula', reason: 'Payment overdue' } },
      { action: 'organization.reactivated', metadata: { slug: 'nebula', reason: 'Payment received' } },
      { action: 'platform_health.checked', metadata: { checks: ['db', 'redis', 'email'], status: 'healthy' } },
    ];
    for (const a of auditActions) {
      await prisma.platformAuditLog.create({
        data: { staffUserId: adminStaffId, staffEmail: 'platform@workhuddle.test', action: a.action, organizationId: acmeOrg.id, metadata: a.metadata, ip: '10.0.0.1' },
      });
    }
  }

  // ============================================================
  // Test data for password reset and email verification flows
  // ============================================================
  const testUser = await prisma.user.findUnique({ where: { email: 'owner@acme.com' } });
  if (testUser) {
    // Active password reset token (valid for 1 hour)
    await prisma.passwordReset.create({
      data: {
        userId: testUser.id,
        tokenHash: sha256('seed-password-reset-token'),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    // Expired password reset token (for testing expiry handling)
    await prisma.passwordReset.create({
      data: {
        userId: testUser.id,
        tokenHash: sha256('seed-expired-reset-token'),
        expiresAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    // Email verification token
    await prisma.emailVerification.create({
      data: {
        userId: testUser.id,
        tokenHash: sha256('seed-email-verification-token'),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  }

  // ============================================================
  // 2FA challenge test data (Phase 13A)
  // ============================================================
  const adminUser = await prisma.user.findUnique({ where: { email: 'admin@acme.com' } });
  if (adminUser) {
    await prisma.twoFactorChallenge.create({
      data: {
        userId: adminUser.id,
        tokenHash: sha256('seed-2fa-challenge'),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 min
        attempts: 0,
      },
    });
  }

  // ============================================================
  // Sessions for testing revocation (Phase 13A)
  // ============================================================
  if (testUser) {
    await prisma.session.createMany({
      data: [
        { userId: testUser.id, tokenHash: sha256('seed-session-current'), userAgent: 'Mozilla/5.0 (Current)', ipAddress: '192.168.1.100', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), lastSeenAt: new Date() },
        { userId: testUser.id, tokenHash: sha256('seed-session-old-1'), userAgent: 'Mozilla/5.0 (Old Chrome)', ipAddress: '192.168.1.100', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), lastSeenAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        { userId: testUser.id, tokenHash: sha256('seed-session-old-2'), userAgent: 'Mozilla/5.0 (Mobile Safari)', ipAddress: '10.0.0.50', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), lastSeenAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
        { userId: testUser.id, tokenHash: sha256('seed-session-revoked'), userAgent: 'Mozilla/5.0 (Revoked)', ipAddress: '192.168.1.100', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), revokedAt: new Date(Date.now() - 24 * 60 * 60 * 1000), lastSeenAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
      ],
    });
  }

  // ============================================================
  // Data export record for personal data export (Phase 13A)
  // ============================================================
  if (testUser && acmeOrg) {
    const member = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: acmeOrg.id, userId: testUser.id } },
    });
    if (member) {
      await prisma.dataExport.create({
        data: {
          organizationId: acmeOrg.id,
          requestedById: member.id,
          status: 'done',
          startedAt: new Date(Date.now() - 60 * 60 * 1000),
          finishedAt: new Date(Date.now() - 59 * 60 * 1000),
          expiresAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
        },
      });
    }
  }

  console.log(`✨ Done. Sign in with owner@acme.com / ${PASSWORD}`);
  console.log(`   Platform staff:`);
  console.log(`     platform@workhuddle.test / ${PASSWORD} (operator, 2FA enabled)`);
  console.log(`     auditor@workhuddle.test / ${PASSWORD} (viewer)`);
  console.log(`     support@workhuddle.test / ${PASSWORD} (operator, 2FA enabled)`);
}

main()
  .catch((error: unknown) => {
    console.error('❌ Seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });