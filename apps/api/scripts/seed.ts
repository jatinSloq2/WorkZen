import { prisma } from '../src/lib/prisma';
import { hash } from '@node-rs/argon2';

async function main() {
  console.log('🌱 Starting database seeding...');

  // Use test password hashing options (faster for tests)
  const passwordHash = await hash('qwerty@1234', { memoryCost: 8192, timeCost: 1, parallelism: 1 });

  // 1. Clean existing data in correct dependency order
  console.log('🧹 Cleaning existing data...');
  await prisma.recurringRun.deleteMany();
  await prisma.recurringRule.deleteMany();
  await prisma.projectTemplateIssueTemplate.deleteMany();
  await prisma.projectTemplateField.deleteMany();
  await prisma.projectTemplateMilestone.deleteMany();
  await prisma.projectTemplate.deleteMany();
  await prisma.dataExport.deleteMany();
  await prisma.issueTemplateItemLabel.deleteMany();
  await prisma.issueTemplateItem.deleteMany();
  await prisma.issueTemplateLabel.deleteMany();
  await prisma.issueTemplateProject.deleteMany();
  await prisma.issueTemplate.deleteMany();
  await prisma.platformAuditLog.deleteMany();
  await prisma.platformStaff.deleteMany();
  await prisma.importRow.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.twoFactorReset.deleteMany();
  await prisma.dailyUpdateIssue.deleteMany();
  await prisma.dailyUpdate.deleteMany();
  await prisma.timer.deleteMany();
  await prisma.workLogEdit.deleteMany();
  await prisma.workLog.deleteMany();
  await prisma.blocker.deleteMany();
  await prisma.twoFactorChallenge.deleteMany();
  await prisma.recoveryCode.deleteMany();
  await prisma.twoFactorSecret.deleteMany();
  await prisma.notificationUnsubscribeToken.deleteMany();
  await prisma.notificationDigestRun.deleteMany();
  await prisma.notificationDelivery.deleteMany();
  await prisma.notificationPreference.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.timeOffEntry.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.holidayCalendar.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.issueSubscription.deleteMany();
  await prisma.reaction.deleteMany();
  await prisma.mention.deleteMany();
  await prisma.commentEdit.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.outboxEvent.deleteMany();
  await prisma.review.deleteMany();
  await prisma.issueStatusHistory.deleteMany();
  await prisma.workflowTransition.deleteMany();
  await prisma.customFieldValueOption.deleteMany();
  await prisma.customFieldValue.deleteMany();
  await prisma.customFieldProject.deleteMany();
  await prisma.customFieldOption.deleteMany();
  await prisma.customFieldDefinition.deleteMany();
  await prisma.issueRelationship.deleteMany();
  await prisma.issueLabel.deleteMany();
  await prisma.issueKeyAlias.deleteMany();
  await prisma.issue.deleteMany();
  await prisma.label.deleteMany();
  await prisma.issueStatus.deleteMany();
  await prisma.workflow.deleteMany();
  await prisma.issueType.deleteMany();
  await prisma.milestone.deleteMany();
  await prisma.projectTeam.deleteMany();
  await prisma.projectMember.deleteMany();
  await prisma.project.deleteMany();
  await prisma.employeeCapacity.deleteMany();
  await prisma.employeeSkill.deleteMany();
  await prisma.employeeProfile.deleteMany();
  await prisma.teamMember.deleteMany();
  await prisma.team.deleteMany();
  await prisma.department.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.organizationMember.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.passwordReset.deleteMany();
  await prisma.emailVerification.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();

  console.log('👥 Creating users...');
  const usersData = [
    { email: 'admin@acme.com', name: 'Alice Admin' },
    { email: 'manager@acme.com', name: 'Bob Manager' },
    { email: 'lead@acme.com', name: 'Charlie Lead' },
    { email: 'dev1@acme.com', name: 'David Dev' },
    { email: 'dev2@acme.com', name: 'Eva Dev' },
    { email: 'admin@globex.com', name: 'Frank Globex' },
    { email: 'manager@globex.com', name: 'Grace Globex' },
    { email: 'lead@globex.com', name: 'Hannah Globex' },
    { email: 'dev1@globex.com', name: 'Ian Globex' },
    { email: 'dev2@globex.com', name: 'Jane Globex' },
    { email: 'admin@initech.com', name: 'Kevin Initech' },
    { email: 'manager@initech.com', name: 'Laura Initech' },
    { email: 'lead@initech.com', name: 'Mike Initech' },
    { email: 'dev1@initech.com', name: 'Nina Initech' },
    { email: 'viewer@initech.com', name: 'Oscar Initech' },
  ];

  const users: Record<string, any> = {};
  for (const u of usersData) {
    users[u.email] = await prisma.user.create({
      data: {
        email: u.email,
        name: u.name,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });
  }

  console.log('🏢 Creating organizations & members...');
  const orgsData = [
    {
      name: 'Acme Corporation',
      slug: 'acme',
      members: [
        { email: 'admin@acme.com', role: 'owner' },
        { email: 'manager@acme.com', role: 'admin' },
        { email: 'lead@acme.com', role: 'manager' },
        { email: 'dev1@acme.com', role: 'employee' },
        { email: 'dev2@acme.com', role: 'employee' },
      ],
    },
    {
      name: 'Globex Inc',
      slug: 'globex',
      members: [
        { email: 'admin@globex.com', role: 'owner' },
        { email: 'manager@globex.com', role: 'admin' },
        { email: 'lead@globex.com', role: 'team_lead' },
        { email: 'dev1@globex.com', role: 'employee' },
        { email: 'dev2@globex.com', role: 'employee' },
      ],
    },
    {
      name: 'Initech LLC',
      slug: 'initech',
      members: [
        { email: 'admin@initech.com', role: 'owner' },
        { email: 'manager@initech.com', role: 'admin' },
        { email: 'lead@initech.com', role: 'manager' },
        { email: 'dev1@initech.com', role: 'employee' },
        { email: 'viewer@initech.com', role: 'viewer' },
      ],
    },
  ];

  const orgs: Record<string, any> = {};
  const orgMembers: Record<string, Record<string, any>> = {};

  for (const o of orgsData) {
    const org = await prisma.organization.create({
      data: {
        name: o.name,
        slug: o.slug,
      },
    });
    orgs[o.slug] = org;
    orgMembers[o.slug] = {};

    for (const m of o.members) {
      const user = users[m.email]!;
      const member = await prisma.organizationMember.create({
        data: {
          organizationId: org.id,
          userId: user.id,
          role: m.role as any,
        },
      });
      orgMembers[o.slug]![m.email] = member;
    }
  }

  console.log('🏛️ Creating departments, teams & employee profiles...');
  for (const o of orgsData) {
    const org = orgs[o.slug]!;
    const dept = await prisma.department.create({
      data: {
        organizationId: org.id,
        name: 'Engineering',
        description: 'Core Engineering Department',
      },
    });

    const team = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: dept.id,
        name: 'Platform Team',
        description: 'Core platform infrastructure and product',
      },
    });

    const members = Object.values(orgMembers[o.slug]!);
    for (const member of members) {
      await prisma.teamMember.create({
        data: {
          organizationId: org.id,
          teamId: team.id,
          memberId: member.id,
          role: (member.role === 'owner' || member.role === 'admin') ? 'lead' : 'member',
        },
      });

      await prisma.employeeProfile.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          departmentId: dept.id,
          designation: 'Software Engineer',
        },
      });
    }
  }

  console.log('📁 Creating projects, milestones & workflows...');
  const projectsData: Record<string, any[]> = {
    acme: [
      { name: 'Quantum Core', key: 'QNT', description: 'Next-gen core backend engine' },
      { name: 'Nexus UI', key: 'NEX', description: 'React design system and frontend app' },
    ],
    globex: [
      { name: 'HyperScale DB', key: 'HYP', description: 'Distributed database cluster' },
      { name: 'Vortex API', key: 'VTX', description: 'High-performance API gateway' },
    ],
    initech: [
      { name: 'TPS Reports 2.0', key: 'TPS', description: 'Automated cover sheet generator' },
      { name: 'Lumberjack AI', key: 'LMB', description: 'Logging and timber analytics' },
    ],
  };

  const createdProjects: Record<string, any[]> = {
  acme: [],
  globex: [],
  initech: [],
};
  const workflows: Record<string, any> = {};
  const issueTypes: Record<string, any> = {};
  const issueStatuses: Record<string, Record<string, any>> = {};

  for (const o of orgsData) {
    const org = orgs[o.slug]!;
    createdProjects[o.slug] = [];
    issueStatuses[o.slug] = {};

    // Create workflow
    const wf = await prisma.workflow.create({
      data: {
        organizationId: org.id,
        name: 'Standard Workflow',
        isDefault: true,
      },
    });
    workflows[o.slug] = wf;

    const statusNames = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'];
    const statusCategories: Record<string, 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'testing' | 'done'> = {
      'Backlog': 'backlog',
      'Todo': 'todo',
      'In Progress': 'in_progress',
      'In Review': 'in_review',
      'Done': 'done',
    };

    for (let i = 0; i < statusNames.length; i++) {
      const s = statusNames[i]!;
      const statusObj = await prisma.issueStatus.create({
        data: {
          organizationId: org.id,
          workflowId: wf.id,
          name: s,
          category: statusCategories[s]!,
          position: i * 10,
        },
      });
      issueStatuses[o.slug]![s] = statusObj;
    }

    // Issue types
    const typeNames = ['Epic', 'Story', 'Task', 'Bug'];
    issueTypes[o.slug] = {};
    for (const t of typeNames) {
      const it = await prisma.issueType.create({
        data: {
          organizationId: org.id,
          name: t,
        },
      });
      issueTypes[o.slug][t] = it;
    }

    // Labels
    const labelsData = ['frontend', 'backend', 'security', 'urgent', 'documentation'];
    const labels: Record<string, any> = {};
    for (const l of labelsData) {
      labels[l] = await prisma.label.create({
        data: {
          organizationId: org.id,
          name: l,
          color: '#10b981',
        },
      });
    }

    // Projects
    const members = Object.values(orgMembers[o.slug]!);
    const adminMember = members[0]!;
    const devMember = members[3]!;

    for (const p of projectsData[o.slug]!) {
      const project = await prisma.project.create({
        data: {
          organizationId: org.id,
          name: p.name,
          key: p.key,
          description: p.description,
          status: 'active',
          ownerId: adminMember.id,
        },
      });
      createdProjects[o.slug]!.push(project);

      // Milestone
      await prisma.milestone.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          name: 'v1.0 Release',
          description: 'Initial public release version',
          dueDate: new Date('2026-12-31'),
        },
      });

      // Create Issues
      const epic = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Epic'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: 1,
          title: `${p.name} Architecture & Foundation`,
          description: 'Establish core architecture, CI/CD, and foundational database schemas.',
          priority: 'urgent',
          reporterId: adminMember.id,
          assigneeId: adminMember.id,
        },
      });

      const story = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Story'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: 2,
          parentId: epic.id,
          title: 'Implement User Authentication Service',
          description: 'Secure authentication endpoints with Argon2 hashing and JWT/session cookies.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMember.id,
        },
      });

      const task = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Todo'].id,
          number: 3,
          parentId: story.id,
          title: 'Write Unit & Integration Tests',
          description: 'Ensure 90%+ test coverage across authentication and project modules.',
          priority: 'medium',
          reporterId: adminMember.id,
          assigneeId: devMember.id,
        },
      });

      // Comments & Reactions
      const comment = await prisma.comment.create({
        data: {
          organizationId: org.id,
          issueId: task.id,
          authorId: adminMember.id,
          body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Please make sure edge cases like invalid password hashes and expired tokens are thoroughly tested.' }] }] },
          bodyText: 'Please make sure edge cases like invalid password hashes and expired tokens are thoroughly tested.',
        },
      });

      await prisma.reaction.create({
        data: {
          organizationId: org.id,
          issueId: task.id,
          commentId: comment.id,
          targetId: comment.id,
          memberId: adminMember.id,
          emoji: '👍',
        },
      });

      // Notifications
      await prisma.notification.create({
        data: {
          organizationId: org.id,
          memberId: devMember.id,
          actorId: adminMember.id,
          kind: 'issue_assigned',
          issueId: task.id,
          projectId: project.id,
          data: { title: task.title },
          dedupeKey: `issue_assigned:${task.id}:${devMember.id}`,
          inApp: true,
          byEmail: false,
        },
      });
    }
  }

  console.log('🌿 Creating platform staff & holiday calendars...');
  await prisma.platformStaff.create({
    data: {
      userId: Object.values(users)[0]!.id,
      role: 'operator',
      note: 'Primary System Administrator',
    },
  });

  for (const o of orgsData) {
    const org = orgs[o.slug]!;
    const cal = await prisma.holidayCalendar.create({
      data: {
        organizationId: org.id,
        scopeKey: org.id,
        name: `${org.name} Holiday Calendar 2026`,
      },
    });

    await prisma.holiday.create({
      data: {
        organizationId: org.id,
        calendarId: cal.id,
        name: 'New Year Day',
        date: new Date('2026-01-01'),
      },
    });

    // Time off entry
    const members = Object.values(orgMembers[o.slug]!);
    const member = members[0]!;
    await prisma.timeOffEntry.create({
      data: {
        organizationId: org.id,
        memberId: member.id,
        type: 'vacation',
        startDate: new Date('2026-07-01'),
        endDate: new Date('2026-07-05'),
        status: 'approved',
        reason: 'Summer vacation',
      },
    });
  }

  console.log('✨ Seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });