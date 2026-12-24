export const moreQuestions: [string, string][] = [
  [
    'How do I set up my team?',
    'Create a workspace, invite people, group them into teams, then add your first project.',
  ],
  [
    'Can one person be in several teams?',
    'Yes. A person can belong to more than one team, and a team can have several leads.',
  ],
  [
    'Can projects be private?',
    'Yes. A private project is hidden from everyone who is not part of it.',
  ],
  [
    'What are milestones for?',
    'They mark the larger checkpoints in a project so progress is easier to judge.',
  ],
  [
    'How do I show that work is stuck?',
    'Record it as a blocker so it is visible alongside the rest of the work.',
  ],
  [
    'Can work repeat on a schedule?',
    'Yes. Recurring work covers routines you would otherwise recreate by hand.',
  ],
  [
    'How is workload measured?',
    'Each person has a weekly capacity, which you can compare with the work assigned to them.',
  ],
  [
    'Can capacity change over time?',
    'Yes. Capacity has an effective date, so a new schedule does not rewrite the past.',
  ],
  ['Is there time off and timesheets?', 'The product has areas for both.'],
  ['Who can read the activity log?', 'Workspace owners and admins.'],
  ['I deleted something by mistake. What now?', 'Check the trash in your workspace.'],
  ['Where do my notifications appear?', 'In your inbox inside the workspace.'],
  ['Can I find old work quickly?', 'Use search within your workspace.'],
  ['I forgot my password.', 'Choose forgot password on the sign-in page and follow the email.'],
  ['Is two-factor sign-in supported?', 'Yes. You can manage it in your profile security settings.'],
  ['How do I send feedback?', 'Use the contact form and choose Feedback as the topic.'],
];

export const helpTopics: [group: string, title: string, text: string][] = [
  [
    'Getting started',
    'Create your workspace',
    'Sign up, verify your email, then name your workspace.',
  ],
  [
    'Getting started',
    'Invite your team',
    'Send invitations from the members area. Each person accepts by email.',
  ],
  [
    'Getting started',
    'Create a first project',
    'Give it a clear name, an owner and a manager, then add milestones.',
  ],
  ['People and teams', 'Set up teams', 'Group people by how they work and pick one or more leads.'],
  [
    'People and teams',
    'Fill in profiles',
    'Add skills and a reporting manager so people are easy to find.',
  ],
  [
    'People and teams',
    'Set weekly capacity',
    'Enter realistic hours and the date they apply from.',
  ],
  [
    'Projects and issues',
    'Write a good issue',
    'State the outcome, one owner, a priority and a due date.',
  ],
  ['Projects and issues', 'Report a blocker', 'Say what is stuck, what you need and who can help.'],
  [
    'Projects and issues',
    'Post a daily update',
    'Note what moved, what is next and anything in the way.',
  ],
  ['Projects and issues', 'Reuse with templates', 'Use templates for work you set up often.'],
  [
    'Planning and reports',
    'Check workload',
    'Look for people over capacity before assigning more.',
  ],
  [
    'Planning and reports',
    'Read reports',
    'Compare delivery over several weeks, not a single day.',
  ],
  [
    'Account and security',
    'Reset your password',
    'Use forgot password and open the link in the email.',
  ],
  [
    'Account and security',
    'Turn on two-factor',
    'Open profile, then security, and follow the steps.',
  ],
  [
    'Account and security',
    'Verification email missing',
    'Check spam, confirm the address, then request it again.',
  ],
];

export const playbooks: [kind: string, title: string, ...steps: string[]][] = [
  [
    'Playbook',
    'Weekly planning in 30 minutes',
    'Review last week',
    'Agree three outcomes',
    'Assign one owner each',
  ],
  ['Playbook', 'A useful daily update', 'What moved', 'What is next', 'What is blocked'],
  ['Playbook', 'Clearing blockers', 'Name the dependency', 'Ask one person', 'Set a check-in date'],
  [
    'Checklist',
    'Project kickoff',
    'Goal in one sentence',
    'Owner and manager named',
    'Milestones dated',
  ],
  [
    'Checklist',
    'Onboarding a teammate',
    'Invite and add to teams',
    'Set capacity',
    'Pick a first small task',
  ],
  [
    'Checklist',
    'Closing a project',
    'Finish or move open issues',
    'Record lessons',
    'Archive the project',
  ],
];

export const glossary: [string, string][] = [
  ['Workspace', 'The home for your organization’s people and work.'],
  ['Milestone', 'A dated checkpoint inside a project.'],
  ['Issue', 'A single piece of work, such as a task or bug.'],
  ['Blocker', 'Something that stops work from moving.'],
  ['Capacity', 'The hours a person can give in a week.'],
  ['Owner', 'The one person answerable for a result.'],
];
