import { prisma } from '../src/lib/prisma';
import { hash } from '@node-rs/argon2';

async function main() {
  console.log('🌱 Starting comprehensive database seeding...');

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

  console.log('👥 Creating users (including platform admin)...');
  const usersData = [
    // Platform admin
    { email: 'platform@workzen.io', name: 'Platform Admin' },
    // Acme Corporation
    { email: 'owner@acme.com', name: 'Alice Owner' },
    { email: 'admin@acme.com', name: 'Bob Admin' },
    { email: 'manager@acme.com', name: 'Charlie Manager' },
    { email: 'lead1@acme.com', name: 'Diana Lead' },
    { email: 'lead2@acme.com', name: 'Eve Lead' },
    { email: 'dev1@acme.com', name: 'Frank Developer' },
    { email: 'dev2@acme.com', name: 'Grace Developer' },
    { email: 'dev3@acme.com', name: 'Henry Developer' },
    { email: 'dev4@acme.com', name: 'Ivy Developer' },
    { email: 'qa1@acme.com', name: 'Jack QA' },
    { email: 'qa2@acme.com', name: 'Karen QA' },
    { email: 'designer@acme.com', name: 'Leo Designer' },
    { email: 'pm@acme.com', name: 'Mia PM' },
    { email: 'viewer@acme.com', name: 'Noah Viewer' },
    // Globex Inc
    { email: 'owner@globex.com', name: 'Oliver Owner' },
    { email: 'admin@globex.com', name: 'Paula Admin' },
    { email: 'manager@globex.com', name: 'Quinn Manager' },
    { email: 'lead1@globex.com', name: 'Rachel Lead' },
    { email: 'lead2@globex.com', name: 'Sam Lead' },
    { email: 'dev1@globex.com', name: 'Tina Developer' },
    { email: 'dev2@globex.com', name: 'Uma Developer' },
    { email: 'dev3@globex.com', name: 'Victor Developer' },
    { email: 'qa1@globex.com', name: 'Wendy QA' },
    { email: 'designer@globex.com', name: 'Xander Designer' },
    { email: 'pm@globex.com', name: 'Yara PM' },
    { email: 'viewer@globex.com', name: 'Zoe Viewer' },
    // Initech LLC
    { email: 'owner@initech.com', name: 'Aaron Owner' },
    { email: 'admin@initech.com', name: 'Beth Admin' },
    { email: 'manager@initech.com', name: 'Carl Manager' },
    { email: 'lead@initech.com', name: 'Dana Lead' },
    { email: 'dev1@initech.com', name: 'Eric Developer' },
    { email: 'dev2@initech.com', name: 'Fiona Developer' },
    { email: 'dev3@initech.com', name: 'George Developer' },
    { email: 'qa@initech.com', name: 'Helen QA' },
    { email: 'designer@initech.com', name: 'Ian Designer' },
    { email: 'viewer@initech.com', name: 'Jane Viewer' },
    // Stellar Systems
    { email: 'owner@stellar.com', name: 'Kevin Owner' },
    { email: 'admin@stellar.com', name: 'Laura Admin' },
    { email: 'manager@stellar.com', name: 'Mike Manager' },
    { email: 'lead@stellar.com', name: 'Nina Lead' },
    { email: 'dev1@stellar.com', name: 'Oscar Developer' },
    { email: 'dev2@stellar.com', name: 'Paula Developer' },
    { email: 'qa@stellar.com', name: 'Quinn QA' },
    // Nebula Corp
    { email: 'owner@nebula.com', name: 'Rachel Owner' },
    { email: 'admin@nebula.com', name: 'Steve Admin' },
    { email: 'dev1@nebula.com', name: 'Tara Developer' },
    { email: 'dev2@nebula.com', name: 'Uma Developer' },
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
      domain: 'acme.com',
      members: [
        { email: 'owner@acme.com', role: 'owner' },
        { email: 'admin@acme.com', role: 'admin' },
        { email: 'manager@acme.com', role: 'manager' },
        { email: 'lead1@acme.com', role: 'team_lead' },
        { email: 'lead2@acme.com', role: 'team_lead' },
        { email: 'dev1@acme.com', role: 'employee' },
        { email: 'dev2@acme.com', role: 'employee' },
        { email: 'dev3@acme.com', role: 'employee' },
        { email: 'dev4@acme.com', role: 'employee' },
        { email: 'qa1@acme.com', role: 'employee' },
        { email: 'qa2@acme.com', role: 'employee' },
        { email: 'designer@acme.com', role: 'employee' },
        { email: 'pm@acme.com', role: 'manager' },
        { email: 'viewer@acme.com', role: 'viewer' },
      ],
    },
    {
      name: 'Globex Inc',
      slug: 'globex',
      domain: 'globex.io',
      members: [
        { email: 'owner@globex.com', role: 'owner' },
        { email: 'admin@globex.com', role: 'admin' },
        { email: 'manager@globex.com', role: 'manager' },
        { email: 'lead1@globex.com', role: 'team_lead' },
        { email: 'lead2@globex.com', role: 'team_lead' },
        { email: 'dev1@globex.com', role: 'employee' },
        { email: 'dev2@globex.com', role: 'employee' },
        { email: 'dev3@globex.com', role: 'employee' },
        { email: 'qa1@globex.com', role: 'employee' },
        { email: 'designer@globex.com', role: 'employee' },
        { email: 'pm@globex.com', role: 'manager' },
        { email: 'viewer@globex.com', role: 'viewer' },
      ],
    },
    {
      name: 'Initech LLC',
      slug: 'initech',
      domain: 'initech.biz',
      members: [
        { email: 'owner@initech.com', role: 'owner' },
        { email: 'admin@initech.com', role: 'admin' },
        { email: 'manager@initech.com', role: 'manager' },
        { email: 'lead@initech.com', role: 'team_lead' },
        { email: 'dev1@initech.com', role: 'employee' },
        { email: 'dev2@initech.com', role: 'employee' },
        { email: 'dev3@initech.com', role: 'employee' },
        { email: 'qa@initech.com', role: 'employee' },
        { email: 'designer@initech.com', role: 'employee' },
        { email: 'viewer@initech.com', role: 'viewer' },
      ],
    },
    {
      name: 'Stellar Systems',
      slug: 'stellar',
      domain: 'stellar.tech',
      members: [
        { email: 'owner@stellar.com', role: 'owner' },
        { email: 'admin@stellar.com', role: 'admin' },
        { email: 'manager@stellar.com', role: 'manager' },
        { email: 'lead@stellar.com', role: 'team_lead' },
        { email: 'dev1@stellar.com', role: 'employee' },
        { email: 'dev2@stellar.com', role: 'employee' },
        { email: 'qa@stellar.com', role: 'employee' },
      ],
    },
    {
      name: 'Nebula Corp',
      slug: 'nebula',
      domain: 'nebula.co',
      members: [
        { email: 'owner@nebula.com', role: 'owner' },
        { email: 'admin@nebula.com', role: 'admin' },
        { email: 'dev1@nebula.com', role: 'employee' },
        { email: 'dev2@nebula.com', role: 'employee' },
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
        domain: o.domain,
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

    // Engineering department
    const engDept = await prisma.department.create({
      data: {
        organizationId: org.id,
        name: 'Engineering',
        description: 'Core Engineering Department',
      },
    });

    // Product department
    const prodDept = await prisma.department.create({
      data: {
        organizationId: org.id,
        name: 'Product',
        description: 'Product Management & Design',
      },
    });

    // QA department
    const qaDept = await prisma.department.create({
      data: {
        organizationId: org.id,
        name: 'Quality Assurance',
        description: 'Testing & Quality Engineering',
      },
    });

    // Platform team
    const platformTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: engDept.id,
        name: 'Platform Team',
        description: 'Core platform infrastructure and developer experience',
      },
    });

    // Frontend team
    const frontendTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: engDept.id,
        name: 'Frontend Team',
        description: 'User interface and experience engineering',
      },
    });

    // Backend team
    const backendTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: engDept.id,
        name: 'Backend Team',
        description: 'API, services, and data engineering',
      },
    });

    // Product team
    const productTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: prodDept.id,
        name: 'Product Team',
        description: 'Product management and strategy',
      },
    });

    // Design team
    const designTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: prodDept.id,
        name: 'Design Team',
        description: 'UX/UI design and research',
      },
    });

    // QA team
    const qaTeam = await prisma.team.create({
      data: {
        organizationId: org.id,
        departmentId: qaDept.id,
        name: 'QA Team',
        description: 'Quality assurance and test automation',
      },
    });

    const members = Object.values(orgMembers[o.slug]!);
    for (const member of members) {
      let teamId = platformTeam.id;
      let deptId = engDept.id;
      let teamRole: 'lead' | 'member' = 'member';
      let designation = 'Software Engineer';

      if (member.role === 'owner' || member.role === 'admin') {
        teamRole = 'lead';
      } else if (member.role === 'manager' || member.role === 'team_lead') {
        teamRole = 'lead';
      }

      // Assign to appropriate team based on email
      const email = Object.entries(users).find(([_, u]) => u.id === member.userId)?.[0] || '';
      if (email.includes('qa')) {
        teamId = qaTeam.id;
        deptId = qaDept.id;
        designation = 'QA Engineer';
      } else if (email.includes('designer')) {
        teamId = designTeam.id;
        deptId = prodDept.id;
        designation = 'UX Designer';
      } else if (email.includes('pm') || email.includes('manager') || email.includes('lead')) {
        teamId = productTeam.id;
        deptId = prodDept.id;
        designation = 'Product Manager';
      } else if (email.includes('dev') || email.includes('engineer')) {
        // Distribute devs across platform, frontend, backend
        const hash = email.split('@')[0].length;
        if (hash % 3 === 0) { teamId = platformTeam.id; deptId = engDept.id; designation = 'Platform Engineer'; }
        else if (hash % 3 === 1) { teamId = frontendTeam.id; deptId = engDept.id; designation = 'Frontend Engineer'; }
        else { teamId = backendTeam.id; deptId = engDept.id; designation = 'Backend Engineer'; }
      }

      await prisma.teamMember.create({
        data: {
          organizationId: org.id,
          teamId,
          memberId: member.id,
          role: teamRole,
        },
      });

      await prisma.employeeProfile.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          departmentId: deptId,
          designation,
        },
      });

      // Add some skills
      const skills = ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'Kubernetes', 'GraphQL', 'REST APIs', 'Testing', 'CI/CD'];
      const memberSkills = skills.slice(0, 3 + (Math.random() * 4));
      for (const skill of memberSkills) {
        await prisma.employeeSkill.create({
          data: {
            organizationId: org.id,
            memberId: member.id,
            name: skill,
            proficiency: Math.floor(Math.random() * 4) + 1,
          },
        });
      }

      // Add capacity
      await prisma.employeeCapacity.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          weekStart: new Date('2026-01-05'),
          hours: 40,
        },
      });
    }
  }

  console.log('📁 Creating projects, milestones, workflows, issue types, labels...');
  const projectsData: Record<string, any[]> = {
    acme: [
      { name: 'Quantum Core', key: 'QNT', description: 'Next-gen core backend engine' },
      { name: 'Nexus UI', key: 'NEX', description: 'React design system and frontend app' },
      { name: 'Pulse Analytics', key: 'PLS', description: 'Real-time analytics dashboard' },
      { name: 'Forge CI/CD', key: 'FRG', description: 'Continuous integration platform' },
      { name: 'Vault Secrets', key: 'VLT', description: 'Secrets management service' },
    ],
    globex: [
      { name: 'HyperScale DB', key: 'HYP', description: 'Distributed database cluster' },
      { name: 'Vortex API', key: 'VTX', description: 'High-performance API gateway' },
      { name: 'Nebula Cache', key: 'NBL', description: 'Distributed caching layer' },
      { name: 'Orbit Messaging', key: 'ORB', description: 'Event-driven message bus' },
    ],
    initech: [
      { name: 'TPS Reports 2.0', key: 'TPS', description: 'Automated cover sheet generator' },
      { name: 'Lumberjack AI', key: 'LMB', description: 'Logging and timber analytics' },
      { name: 'Flair Builder', key: 'FLR', description: 'Custom flair designer' },
    ],
    stellar: [
      { name: 'Starlight API', key: 'STL', description: 'Public REST API for partners' },
      { name: 'Cosmos Dashboard', key: 'COS', description: 'Customer-facing analytics' },
    ],
    nebula: [
      { name: 'Nebula Core', key: 'NBC', description: 'Core platform services' },
    ],
  };

  const createdProjects: Record<string, any[]> = {
    acme: [], globex: [], initech: [], stellar: [], nebula: [],
  };
  const workflows: Record<string, any> = {};
  const issueTypes: Record<string, any> = {};
  const issueStatuses: Record<string, Record<string, any>> = {};
  const labels: Record<string, Record<string, any>> = {};
  const milestones: Record<string, any[]> = {};

  for (const o of orgsData) {
    const org = orgs[o.slug]!;
    createdProjects[o.slug] = [];
    issueStatuses[o.slug] = {};
    labels[o.slug] = {};
    milestones[o.slug] = [];

    // Create workflow
    const wf = await prisma.workflow.create({
      data: {
        organizationId: org.id,
        name: 'Standard Workflow',
        isDefault: true,
      },
    });
    workflows[o.slug] = wf;

    // Extended statuses
    const statusNames = ['Backlog', 'Ready', 'In Progress', 'In Review', 'Testing', 'Done', 'Closed'];
    const statusCategories: Record<string, 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'testing' | 'done'> = {
      'Backlog': 'backlog',
      'Ready': 'todo',
      'In Progress': 'in_progress',
      'In Review': 'in_review',
      'Testing': 'testing',
      'Done': 'done',
      'Closed': 'done',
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
    const typeNames = ['Epic', 'Story', 'Task', 'Bug', 'Subtask', 'Spike', 'Chore'];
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
    const labelsData = [
      { name: 'frontend', color: '#3b82f6' },
      { name: 'backend', color: '#10b981' },
      { name: 'security', color: '#ef4444' },
      { name: 'urgent', color: '#f59e0b' },
      { name: 'documentation', color: '#6366f1' },
      { name: 'performance', color: '#ec4899' },
      { name: 'refactor', color: '#8b5cf6' },
      { name: 'testing', color: '#14b8a6' },
      { name: 'ui/ux', color: '#f97316' },
      { name: 'api', color: '#06b6d4' },
      { name: 'database', color: '#84cc16' },
      { name: 'devops', color: '#64748b' },
    ];
    for (const l of labelsData) {
      labels[o.slug][l.name] = await prisma.label.create({
        data: {
          organizationId: org.id,
          name: l.name,
          color: l.color,
        },
      });
    }

    // Custom fields
    const cfStoryPoints = await prisma.customFieldDefinition.create({
      data: {
        organizationId: org.id,
        name: 'Story Points',
        type: 'number',
        isRequired: false,
      },
    });
    const cfSeverity = await prisma.customFieldDefinition.create({
      data: {
        organizationId: org.id,
        name: 'Severity',
        type: 'select',
        isRequired: false,
        options: {
          create: [
            { value: 'Low', color: '#10b981' },
            { value: 'Medium', color: '#f59e0b' },
            { value: 'High', color: '#ef4444' },
            { value: 'Critical', color: '#7f1d1d' },
          ],
        },
      },
    });
    const cfRelease = await prisma.customFieldDefinition.create({
      data: {
        organizationId: org.id,
        name: 'Target Release',
        type: 'text',
        isRequired: false,
      },
    });
    const cfCustomerImpact = await prisma.customFieldDefinition.create({
      data: {
        organizationId: org.id,
        name: 'Customer Impact',
        type: 'select',
        isRequired: false,
        options: {
          create: [
            { value: 'None', color: '#6b7280' },
            { value: 'Low', color: '#10b981' },
            { value: 'Medium', color: '#f59e0b' },
            { value: 'High', color: '#ef4444' },
          ],
        },
      },
    });

    // Projects
    const members = Object.values(orgMembers[o.slug]!);
    const adminMember = members[0]!;
    const devMembers = members.filter(m => m.role === 'employee' || m.role === 'team_lead');

    for (let pi = 0; pi < projectsData[o.slug]!.length; pi++) {
      const p = projectsData[o.slug]![pi];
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
      createdProjects[o.slug].push(project);

      // Add project members
      for (const member of members) {
        await prisma.projectMember.create({
          data: {
            organizationId: org.id,
            projectId: project.id,
            memberId: member.id,
            role: member.role === 'owner' || member.role === 'admin' ? 'admin' :
                  member.role === 'manager' || member.role === 'team_lead' ? 'manager' :
                  member.role === 'viewer' ? 'viewer' : 'member',
          },
        });
      }

      // Add project teams
      const teams = await prisma.team.findMany({ where: { organizationId: org.id } });
      for (const team of teams.slice(0, 3)) {
        await prisma.projectTeam.create({
          data: {
            organizationId: org.id,
            projectId: project.id,
            teamId: team.id,
          },
        });
      }

      // Milestones
      const ms1 = await prisma.milestone.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          name: 'Alpha Release',
          description: 'Internal alpha release',
          dueDate: new Date('2026-06-30'),
        },
      });
      const ms2 = await prisma.milestone.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          name: 'Beta Release',
          description: 'Public beta release',
          dueDate: new Date('2026-09-30'),
        },
      });
      const ms3 = await prisma.milestone.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          name: 'v1.0 Release',
          description: 'Initial public release version',
          dueDate: new Date('2026-12-31'),
        },
      });
      milestones[o.slug].push(ms1, ms2, ms3);

      // Link custom fields to project
      await prisma.customFieldProject.create({ data: { organizationId: org.id, projectId: project.id, definitionId: cfStoryPoints.id } });
      await prisma.customFieldProject.create({ data: { organizationId: org.id, projectId: project.id, definitionId: cfSeverity.id } });
      await prisma.customFieldProject.create({ data: { organizationId: org.id, projectId: project.id, definitionId: cfRelease.id } });
      await prisma.customFieldProject.create({ data: { organizationId: org.id, projectId: project.id, definitionId: cfCustomerImpact.id } });

      // Create many issues with hierarchy
      let issueNumber = 1;

      // Epic 1: Foundation
      const epic1 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Epic'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          title: `${p.name} Foundation & Architecture`,
          description: 'Establish core architecture, CI/CD, and foundational database schemas.',
          priority: 'urgent',
          reporterId: adminMember.id,
          assigneeId: adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.customFieldValue.create({
        data: { organizationId: org.id, issueId: epic1.id, definitionId: cfStoryPoints.id, numberValue: 21 },
      });
      await prisma.customFieldValue.create({
        data: { organizationId: org.id, issueId: epic1.id, definitionId: cfSeverity.id, textValue: 'Critical' },
      });
      await prisma.customFieldValue.create({
        data: { organizationId: org.id, issueId: epic1.id, definitionId: cfRelease.id, textValue: 'v1.0' },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic1.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic1.id, labelId: labels[o.slug]!['devops'].id } });

      // Story 1.1: Auth Service
      const story11 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Story'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          parentId: epic1.id,
          title: 'Implement User Authentication Service',
          description: 'Secure authentication endpoints with Argon2 hashing and JWT/session cookies.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[0]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.customFieldValue.create({ data: { organizationId: org.id, issueId: story11.id, definitionId: cfStoryPoints.id, numberValue: 8 } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story11.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story11.id, labelId: labels[o.slug]!['security'].id } });

      // Task 1.1.1
      const task111 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Done'].id,
          number: issueNumber++,
          parentId: story11.id,
          title: 'Design Auth Database Schema',
          description: 'Create tables for users, sessions, email verification, password reset.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[0]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task111.id, labelId: labels[o.slug]!['database'].id } });

      // Task 1.1.2
      const task112 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          parentId: story11.id,
          title: 'Implement Password Hashing with Argon2',
          description: 'Use @node-rs/argon2 with production and test configurations.',
          priority: 'urgent',
          reporterId: adminMember.id,
          assigneeId: devMembers[0]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task112.id, labelId: labels[o.slug]!['security'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task112.id, labelId: labels[o.slug]!['backend'].id } });

      // Task 1.1.3
      const task113 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Todo'].id,
          number: issueNumber++,
          parentId: story11.id,
          title: 'Implement JWT Token Generation & Validation',
          description: 'Access tokens (15min) and refresh tokens (30 days) with rotation.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[1]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task113.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task113.id, labelId: labels[o.slug]!['security'].id } });

      // Subtask
      const subtask1131 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Subtask'].id,
          statusId: issueStatuses[o.slug]!['Todo'].id,
          number: issueNumber++,
          parentId: task113.id,
          title: 'Add Token Revocation on Logout',
          description: 'Maintain revocation list for immediate logout across devices.',
          priority: 'medium',
          reporterId: devMembers[1]?.id || adminMember.id,
          assigneeId: devMembers[1]?.id || adminMember.id,
        },
      });

      // Story 1.2: Organization Management
      const story12 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Story'].id,
          statusId: issueStatuses[o.slug]!['In Review'].id,
          number: issueNumber++,
          parentId: epic1.id,
          title: 'Organization CRUD & Member Management',
          description: 'Create, read, update, delete organizations and manage member roles.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[1]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.customFieldValue.create({ data: { organizationId: org.id, issueId: story12.id, definitionId: cfStoryPoints.id, numberValue: 13 } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story12.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story12.id, labelId: labels[o.slug]!['api'].id } });

      // Task 1.2.1
      const task121 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Done'].id,
          number: issueNumber++,
          parentId: story12.id,
          title: 'Organization API Endpoints',
          description: 'REST endpoints for org CRUD operations.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[1]?.id || adminMember.id,
        },
      });

      // Task 1.2.2
      const task122 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Testing'].id,
          number: issueNumber++,
          parentId: story12.id,
          title: 'Member Invitation & Role Management',
          description: 'Invite members via email, assign roles, handle acceptance flow.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[2]?.id || adminMember.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: task122.id, labelId: labels[o.slug]!['backend'].id } });

      // Bug 1.1: Fix race condition
      const bug11 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Bug'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          parentId: epic1.id,
          title: 'Race Condition in Session Creation',
          description: 'Concurrent login requests can create duplicate sessions.',
          priority: 'urgent',
          reporterId: devMembers[0]?.id || adminMember.id,
          assigneeId: devMembers[0]?.id || adminMember.id,
          milestoneId: ms1.id,
        },
      });
      await prisma.customFieldValue.create({ data: { organizationId: org.id, issueId: bug11.id, definitionId: cfSeverity.id, textValue: 'Critical' } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: bug11.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: bug11.id, labelId: labels[o.slug]!['security'].id } });

      // Epic 2: Frontend
      const epic2 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Epic'].id,
          statusId: issueStatuses[o.slug]!['Ready'].id,
          number: issueNumber++,
          title: `${p.name} Frontend Application`,
          description: 'Build the React frontend with design system components.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[3]?.id || adminMember.id,
          milestoneId: ms2.id,
        },
      });
      await prisma.customFieldValue.create({ data: { organizationId: org.id, issueId: epic2.id, definitionId: cfStoryPoints.id, numberValue: 34 } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic2.id, labelId: labels[o.slug]!['frontend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic2.id, labelId: labels[o.slug]!['ui/ux'].id } });

      // Story 2.1: Design System
      const story21 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Story'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          parentId: epic2.id,
          title: 'Build Core Design System Components',
          description: 'Button, Input, Select, Modal, Table, Tooltip, Dropdown components.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[3]?.id || adminMember.id,
          milestoneId: ms2.id,
        },
      });
      await prisma.customFieldValue.create({ data: { organizationId: org.id, issueId: story21.id, definitionId: cfStoryPoints.id, numberValue: 21 } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story21.id, labelId: labels[o.slug]!['frontend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story21.id, labelId: labels[o.slug]!['ui/ux'].id } });

      // Task 2.1.1
      await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['Done'].id,
          number: issueNumber++,
          parentId: story21.id,
          title: 'Setup Storybook & Component Library',
          description: 'Configure Storybook with Vite, add docs and controls.',
          priority: 'medium',
          reporterId: devMembers[3]?.id || adminMember.id,
          assigneeId: devMembers[3]?.id || adminMember.id,
        },
      });

      // Task 2.1.2
      await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Task'].id,
          statusId: issueStatuses[o.slug]!['In Progress'].id,
          number: issueNumber++,
          parentId: story21.id,
          title: 'Implement Button Variants & States',
          description: 'Primary, secondary, ghost, danger, loading, disabled states.',
          priority: 'high',
          reporterId: devMembers[3]?.id || adminMember.id,
          assigneeId: devMembers[3]?.id || adminMember.id,
        },
      });

      // Story 2.2: Auth Pages
      const story22 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Story'].id,
          statusId: issueStatuses[o.slug]!['Ready'].id,
          number: issueNumber++,
          parentId: epic2.id,
          title: 'Build Authentication Pages',
          description: 'Login, Register, Forgot Password, Reset Password, Email Verification pages.',
          priority: 'high',
          reporterId: adminMember.id,
          assigneeId: devMembers[4]?.id || adminMember.id,
          milestoneId: ms2.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story22.id, labelId: labels[o.slug]!['frontend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: story22.id, labelId: labels[o.slug]!['security'].id } });

      // Epic 3: API Gateway
      const epic3 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Epic'].id,
          statusId: issueStatuses[o.slug]!['Backlog'].id,
          number: issueNumber++,
          title: `${p.name} API Gateway & Rate Limiting`,
          description: 'Implement Kong/Express gateway with rate limiting, auth validation, request routing.',
          priority: 'medium',
          reporterId: adminMember.id,
          assigneeId: devMembers[1]?.id || adminMember.id,
          milestoneId: ms3.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic3.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic3.id, labelId: labels[o.slug]!['devops'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic3.id, labelId: labels[o.slug]!['api'].id } });

      // Spike: Research
      const spike1 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Spike'].id,
          statusId: issueStatuses[o.slug]!['Done'].id,
          number: issueNumber++,
          title: 'Research: GraphQL vs REST for Public API',
          description: 'Evaluate tradeoffs for partner API: GraphQL federation vs REST with OpenAPI.',
          priority: 'medium',
          reporterId: adminMember.id,
          assigneeId: devMembers[2]?.id || adminMember.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: spike1.id, labelId: labels[o.slug]!['api'].id } });

      // Chore: Dependency updates
      const chore1 = await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          typeId: issueTypes[o.slug]!['Chore'].id,
          statusId: issueStatuses[o.slug]!['Done'].id,
          number: issueNumber++,
          title: 'Update Dependencies & Fix Vulnerabilities',
          description: 'Run npm audit, update all packages, fix breaking changes.',
          priority: 'low',
          reporterId: devMembers[0]?.id || adminMember.id,
          assigneeId: devMembers[0]?.id || adminMember.id,
        },
      });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: chore1.id, labelId: labels[o.slug]!['devops'].id } });

      // Add comments on some issues
      const comment1 = await prisma.comment.create({
        data: {
          organizationId: org.id,
          issueId: story11.id,
          authorId: adminMember.id,
          body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Please make sure edge cases like invalid password hashes and expired tokens are thoroughly tested.' }] }] },
          bodyText: 'Please make sure edge cases like invalid password hashes and expired tokens are thoroughly tested.',
        },
      });

      await prisma.reaction.create({
        data: {
          organizationId: org.id,
          issueId: story11.id,
          commentId: comment1.id,
          targetId: comment1.id,
          memberId: devMembers[0]?.id || adminMember.id,
          emoji: '👍',
        },
      });

      const comment2 = await prisma.comment.create({
        data: {
          organizationId: org.id,
          issueId: task112.id,
          authorId: devMembers[0]?.id || adminMember.id,
          body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Using memoryCost: 19456 (19 MiB), timeCost: 2, parallelism: 1 for production. Test config is much faster.' }] }] },
          bodyText: 'Using memoryCost: 19456 (19 MiB), timeCost: 2, parallelism: 1 for production. Test config is much faster.',
        },
      });

      await prisma.reaction.create({
        data: {
          organizationId: org.id,
          issueId: task112.id,
          commentId: comment2.id,
          targetId: comment2.id,
          memberId: adminMember.id,
          emoji: '✅',
        },
      });

      await prisma.reaction.create({
        data: {
          organizationId: org.id,
          issueId: task112.id,
          commentId: comment2.id,
          targetId: comment2.id,
          memberId: devMembers[1]?.id || adminMember.id,
          emoji: '🔒',
        },
      });

      // Add issue labels to epic
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic1.id, labelId: labels[o.slug]!['backend'].id } });
      await prisma.issueLabel.create({ data: { organizationId: org.id, issueId: epic1.id, labelId: labels[o.slug]!['devops'].id } });

      // Add custom field values to more issues
      await prisma.customFieldValue.create({
        data: { organizationId: org.id, issueId: story21.id, definitionId: cfStoryPoints.id, numberValue: 21 },
      });
      await prisma.customFieldValue.create({
        data: { organizationId: org.id, issueId: story22.id, definitionId: cfStoryPoints.id, numberValue: 13 },
      });

      // Notifications
      await prisma.notification.create({
        data: {
          organizationId: org.id,
          memberId: devMembers[0]?.id || adminMember.id,
          actorId: adminMember.id,
          kind: 'issue_assigned',
          issueId: story11.id,
          projectId: project.id,
          data: { title: story11.title },
          dedupeKey: `issue_assigned:${story11.id}:${devMembers[0]?.id || adminMember.id}`,
          inApp: true,
          byEmail: false,
        },
      });

      await prisma.notification.create({
        data: {
          organizationId: org.id,
          memberId: devMembers[1]?.id || adminMember.id,
          actorId: adminMember.id,
          kind: 'issue_assigned',
          issueId: task113.id,
          projectId: project.id,
          data: { title: task113.title },
          dedupeKey: `issue_assigned:${task113.id}:${devMembers[1]?.id || adminMember.id}`,
          inApp: true,
          byEmail: false,
        },
      });

      await prisma.notification.create({
        data: {
          organizationId: org.id,
          memberId: adminMember.id,
          actorId: devMembers[0]?.id || adminMember.id,
          kind: 'comment_created',
          issueId: task112.id,
          projectId: project.id,
          commentId: comment2.id,
          data: { title: task112.title, commentPreview: 'Using memoryCost: 19456...' },
          dedupeKey: `comment:${comment2.id}:${adminMember.id}`,
          inApp: true,
          byEmail: false,
        },
      });

      await prisma.notification.create({
        data: {
          organizationId: org.id,
          memberId: adminMember.id,
          actorId: devMembers[0]?.id || adminMember.id,
          kind: 'issue_status_changed',
          issueId: story11.id,
          projectId: project.id,
          data: { title: story11.title, from: 'Ready', to: 'In Progress' },
          dedupeKey: `status:${story11.id}:in_progress:${adminMember.id}`,
          inApp: true,
          byEmail: true,
        },
      });

      // Issue relationships
      await prisma.issueRelationship.create({
        data: {
          organizationId: org.id,
          sourceIssueId: story11.id,
          targetIssueId: story12.id,
          type: 'relates_to',
        },
      });

      // Issue subscriptions
      for (const member of devMembers.slice(0, 3)) {
        await prisma.issueSubscription.create({
          data: {
            organizationId: org.id,
            issueId: epic1.id,
            memberId: member.id,
          },
        });
      }

      // Attachments (mock)
      await prisma.attachment.create({
        data: {
          organizationId: org.id,
          issueId: story11.id,
          uploadedById: adminMember.id,
          filename: 'auth-design-doc.pdf',
          mimeType: 'application/pdf',
          size: 245760,
          url: 'https://storage.example.com/attachments/auth-design-doc.pdf',
        },
      });

      await prisma.attachment.create({
        data: {
          organizationId: org.id,
          issueId: task111.id,
          uploadedById: devMembers[0]?.id || adminMember.id,
          filename: 'schema-diagram.png',
          mimeType: 'image/png',
          size: 102400,
          url: 'https://storage.example.com/attachments/schema-diagram.png',
        },
      });

      // Work logs
      await prisma.workLog.create({
        data: {
          organizationId: org.id,
          issueId: task111.id,
          memberId: devMembers[0]?.id || adminMember.id,
          startedAt: new Date('2026-01-15T09:00:00Z'),
          endedAt: new Date('2026-01-15T12:00:00Z'),
          durationMinutes: 180,
          description: 'Designed user, session, email_verification, password_reset tables',
        },
      });

      await prisma.workLog.create({
        data: {
          organizationId: org.id,
          issueId: task112.id,
          memberId: devMembers[0]?.id || adminMember.id,
          startedAt: new Date('2026-01-16T09:00:00Z'),
          endedAt: new Date('2026-01-16T13:00:00Z'),
          durationMinutes: 240,
          description: 'Implemented Argon2 hashing with test/production configs',
        },
      });

      await prisma.workLog.create({
        data: {
          organizationId: org.id,
          issueId: task113.id,
          memberId: devMembers[1]?.id || adminMember.id,
          startedAt: new Date('2026-01-17T10:00:00Z'),
          endedAt: new Date('2026-01-17T14:00:00Z'),
          durationMinutes: 240,
          description: 'JWT access/refresh token implementation with rotation',
        },
      });

      // Timers
      await prisma.timer.create({
        data: {
          organizationId: org.id,
          issueId: story21.id,
          memberId: devMembers[3]?.id || adminMember.id,
          startedAt: new Date('2026-01-20T09:00:00Z'),
          isRunning: false,
        },
      });

      // Daily updates
      const dailyUpdate = await prisma.dailyUpdate.create({
        data: {
          organizationId: org.id,
          memberId: devMembers[0]?.id || adminMember.id,
          date: new Date('2026-01-15'),
          yesterday: 'Designed auth database schema, created migration files',
          today: 'Implementing Argon2 password hashing',
          blockers: 'Waiting for security review on password policy',
        },
      });
      await prisma.dailyUpdateIssue.create({
        data: {
          organizationId: org.id,
          dailyUpdateId: dailyUpdate.id,
          issueId: task111.id,
        },
      });
      await prisma.dailyUpdateIssue.create({
        data: {
          organizationId: org.id,
          dailyUpdateId: dailyUpdate.id,
          issueId: task112.id,
        },
      });

      // Reviews
      await prisma.review.create({
        data: {
          organizationId: org.id,
          issueId: task111.id,
          reviewerId: devMembers[1]?.id || adminMember.id,
          status: 'approved',
          comment: 'Schema looks good. Added indexes for email lookups.',
        },
      });

      await prisma.review.create({
        data: {
          organizationId: org.id,
          issueId: task112.id,
          reviewerId: adminMember.id,
          status: 'changes_requested',
          comment: 'Need to add timing attack protection for token comparison',
        },
      });

      // Blockers
      await prisma.blocker.create({
        data: {
          organizationId: org.id,
          issueId: story22.id,
          blockedById: story21.id,
          reason: 'Auth pages depend on design system Button and Input components',
        },
      });

      // Activity logs
      await prisma.activityLog.create({
        data: {
          organizationId: org.id,
          actorId: adminMember.id,
          action: 'issue_created',
          entityType: 'Issue',
          entityId: epic1.id,
          metadata: { title: epic1.title, projectId: project.id },
        },
      });

      await prisma.activityLog.create({
        data: {
          organizationId: org.id,
          actorId: devMembers[0]?.id || adminMember.id,
          action: 'issue_status_changed',
          entityType: 'Issue',
          entityId: task111.id,
          metadata: { title: task111.title, from: 'In Progress', to: 'Done' },
        },
      });

      // Invitations
      await prisma.invitation.create({
        data: {
          organizationId: org.id,
          email: `new-hire-${pi}@${o.slug}.com`,
          role: 'employee',
          invitedById: adminMember.id,
          token: `invite-token-${o.slug}-${pi}-${Date.now()}`,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      await prisma.invitation.create({
        data: {
          organizationId: org.id,
          email: `contractor-${pi}@${o.slug}.com`,
          role: 'employee',
          invitedById: adminMember.id,
          token: `invite-token-${o.slug}-contractor-${pi}-${Date.now()}`,
          expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        },
      });

      // 2FA for some members
      for (const member of members.slice(0, 3)) {
        await prisma.twoFactorSecret.create({
          data: {
            organizationId: org.id,
            memberId: member.id,
            secret: 'JBSWY3DPEHPK3PXP', // base32 encoded
            isEnabled: true,
            backupCodes: ['12345678', '87654321', '11223344', '44332211', '55667788', '88776655', '99001122', '22110099', '33445566', '66554433'],
          },
        });

        for (let i = 0; i < 3; i++) {
          await prisma.recoveryCode.create({
            data: {
              organizationId: org.id,
              memberId: member.id,
              code: `${100000 + i * 11111}`,
              used: i === 0,
            },
          });
        }
      }
    }
  }

  console.log('🌿 Creating platform staff & holiday calendars...');
  // Platform admin staff
  const platformAdminUser = users['platform@workzen.io']!;
  await prisma.platformStaff.create({
    data: {
      userId: platformAdminUser.id,
      role: 'operator',
      note: 'Primary Platform Administrator',
    },
  });

  // Another platform staff
  await prisma.platformStaff.create({
    data: {
      userId: users['owner@acme.com']!.id,
      role: 'viewer',
      note: 'Platform Viewer - Acme Owner',
    },
  });

  for (const o of orgsData) {
    const org = orgs[o.slug]!;

    // Holiday calendar
    const cal = await prisma.holidayCalendar.create({
      data: {
        organizationId: org.id,
        scopeKey: org.id,
        name: `${org.name} Holiday Calendar 2026`,
      },
    });

    // Holidays
    const holidays = [
      { name: 'New Year Day', date: new Date('2026-01-01') },
      { name: 'Martin Luther King Jr. Day', date: new Date('2026-01-19') },
      { name: 'Presidents Day', date: new Date('2026-02-16') },
      { name: 'Memorial Day', date: new Date('2026-05-25') },
      { name: 'Juneteenth', date: new Date('2026-06-19') },
      { name: 'Independence Day', date: new Date('2026-07-03') },
      { name: 'Labor Day', date: new Date('2026-09-07') },
      { name: 'Thanksgiving', date: new Date('2026-11-26') },
      { name: 'Day After Thanksgiving', date: new Date('2026-11-27') },
      { name: 'Christmas Day', date: new Date('2026-12-25') },
    ];

    for (const h of holidays) {
      await prisma.holiday.create({
        data: {
          organizationId: org.id,
          calendarId: cal.id,
          name: h.name,
          date: h.date,
        },
      });
    }

    // Time off entries for various members
    const members = Object.values(orgMembers[o.slug]!);
    for (let i = 0; i < Math.min(5, members.length); i++) {
      const member = members[i]!;
      await prisma.timeOffEntry.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          type: i % 3 === 0 ? 'vacation' : i % 3 === 1 ? 'sick' : 'personal',
          startDate: new Date(`2026-${String((i % 12) + 1).padStart(2, '0')}-01`),
          endDate: new Date(`2026-${String((i % 12) + 1).padStart(2, '0')}-05`),
          status: i < 3 ? 'approved' : 'pending',
          reason: i % 3 === 0 ? 'Summer vacation' : i % 3 === 1 ? 'Medical appointment' : 'Personal day',
        },
      });
    }

    // Data exports
    await prisma.dataExport.create({
      data: {
        organizationId: org.id,
        requestedById: members[0]!.id,
        type: 'full',
        format: 'json',
        status: 'completed',
        url: `https://storage.example.com/exports/${org.slug}-full-export.json`,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // Import jobs
    await prisma.importJob.create({
      data: {
        organizationId: org.id,
        createdById: members[0]!.id,
        type: 'issues',
        format: 'csv',
        status: 'completed',
        filename: `issues-import-${org.slug}.csv`,
        totalRows: 150,
        processedRows: 150,
        successfulRows: 148,
        failedRows: 2,
      },
    });

    // Import rows
    for (let i = 0; i < 5; i++) {
      await prisma.importRow.create({
        data: {
          organizationId: org.id,
          importJobId: (await prisma.importJob.findFirst({ where: { organizationId: org.id } }))!.id,
          rowNumber: i + 1,
          status: i < 3 ? 'success' : 'failed',
          error: i >= 3 ? 'Invalid issue type' : null,
          data: { title: `Imported Issue ${i + 1}`, type: 'Task' },
        },
      });
    }

    // Create issue template for recurring rules
    const recurringTemplate = await prisma.issueTemplate.create({
      data: {
        organizationId: org.id,
        name: 'Recurring Sprint Planning',
        scope: 'organization',
        titlePattern: 'Sprint Planning - Week {{week}}',
        description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plan the upcoming sprint' }] }] },
        typeId: issueTypes[o.slug]!['Task'].id,
        priority: 'high',
        createdById: members[0]!.id,
      },
    });

    const recurringTemplate2 = await prisma.issueTemplate.create({
      data: {
        organizationId: org.id,
        name: 'Recurring Security Review',
        scope: 'organization',
        titlePattern: 'Monthly Security Review - {{month}}',
        description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Review security patches and vulnerabilities' }] }] },
        typeId: issueTypes[o.slug]!['Chore'].id,
        priority: 'medium',
        createdById: members[0]!.id,
      },
    });

    // Recurring rules
    await prisma.recurringRule.create({
      data: {
        organizationId: org.id,
        projectId: createdProjects[o.slug]![0]!.id,
        templateId: recurringTemplate.id,
        name: 'Weekly Sprint Planning',
        kind: 'weekly',
        weekdays: 2, // Monday
        timeOfDay: '09:00',
        timeZone: 'UTC',
        startDate: new Date('2026-01-01'),
        createdById: members[0]!.id,
        paused: false,
      },
    });

    await prisma.recurringRule.create({
      data: {
        organizationId: org.id,
        projectId: createdProjects[o.slug]![0]!.id,
        templateId: recurringTemplate2.id,
        name: 'Monthly Security Review',
        kind: 'monthly_day',
        dayOfMonth: 1,
        timeOfDay: '10:00',
        timeZone: 'UTC',
        startDate: new Date('2026-01-01'),
        createdById: members[0]!.id,
        paused: false,
      },
    });

// Project templates
    const template = await prisma.projectTemplate.create({
      data: {
        organizationId: org.id,
        name: 'Standard Web App',
        description: 'Template for standard web application projects',
        createdById: members[0]!.id,
      },
    });

    await prisma.projectTemplateMilestone.create({
      data: {
        organizationId: org.id,
        templateId: template.id,
        name: 'MVP',
        description: 'Minimum Viable Product',
        offsetDays: 30,
      },
    });

    await prisma.projectTemplateMilestone.create({
      data: {
        organizationId: org.id,
        templateId: template.id,
        name: 'v1.0 Release',
        description: 'First stable release',
        offsetDays: 90,
      },
    });

    await prisma.projectTemplateField.create({
      data: {
        organizationId: org.id,
        templateId: template.id,
        definitionId: (await prisma.customFieldDefinition.findFirst({ where: { organizationId: org.id, name: 'Story Points' } }))!.id,
      },
    });

    // Issue templates
    const issueTemplate = await prisma.issueTemplate.create({
      data: {
        organizationId: org.id,
        name: 'Bug Report',
        description: 'Standard bug report template',
        createdById: members[0]!.id,
      },
    });

    await prisma.issueTemplateItem.create({
      data: {
        organizationId: org.id,
        templateId: issueTemplate.id,
        title: 'Bug Report',
        description: '## Steps to Reproduce\n1. \n2. \n3. \n\n## Expected Behavior\n\n## Actual Behavior\n\n## Environment\n- OS: \n- Browser: \n- Version: ',
        typeId: issueTypes[o.slug]!['Bug'].id,
        priority: 'medium',
        position: 0,
      },
    });

    await prisma.issueTemplateLabel.create({
      data: {
        organizationId: org.id,
        templateId: issueTemplate.id,
        labelId: labels[o.slug]!['bug'].id,
      },
    });

    // Notification preferences for members
    for (const member of members) {
      await prisma.notificationPreference.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          kind: 'issue_assigned',
          inApp: true,
          byEmail: member.role === 'owner' || member.role === 'admin',
        },
      });
      await prisma.notificationPreference.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          kind: 'comment_created',
          inApp: true,
          byEmail: false,
        },
      });
      await prisma.notificationPreference.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          kind: 'issue_status_changed',
          inApp: true,
          byEmail: member.role !== 'viewer',
        },
      });
      await prisma.notificationPreference.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          kind: 'mention',
          inApp: true,
          byEmail: true,
        },
      });
      await prisma.notificationPreference.create({
        data: {
          organizationId: org.id,
          memberId: member.id,
          kind: 'review_requested',
          inApp: true,
          byEmail: true,
        },
      });
    }

    // Platform audit logs
    await prisma.platformAuditLog.create({
      data: {
        actorId: platformAdminUser.id,
        action: 'organization_created',
        targetType: 'Organization',
        targetId: org.id,
        metadata: { name: org.name, slug: org.slug },
      },
    });
  }

  console.log('✨ Comprehensive seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });