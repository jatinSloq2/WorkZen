/** Template name: group, when to use it, tip. */
export const templateInfo: Record<string, [string, string, string]> = {
  'Task brief': [
    'Planning',
    'Before handing a task to someone else.',
    'Write “Done when” as checks another person can verify.',
  ],
  'Weekly review': [
    'Meetings',
    'At the same time every week.',
    'Fill in “Finished” and “Slipped” before the meeting starts.',
  ],
  'Bug report': [
    'Delivery',
    'Whenever something behaves unexpectedly.',
    'Number the steps and say how often it happens.',
  ],
  'Project kickoff': [
    'Planning',
    'Before the first task of a new project.',
    '“Out of scope” prevents most later arguments.',
  ],
  'Daily update': [
    'Communication',
    'At the end of a working day.',
    'Name who can help with each blocker.',
  ],
  'Decision record': [
    'Communication',
    'When a choice will be questioned later.',
    'Record the options you rejected too.',
  ],
  'Meeting notes': [
    'Meetings',
    'During any meeting that should change something.',
    'Every action gets one name and one date.',
  ],
  'Blocker report': ['Delivery', 'As soon as work cannot continue.', 'Say what you already tried.'],
  Handover: [
    'Communication',
    'Before leave or a change of owner.',
    'Link the files instead of describing them.',
  ],
  'Release checklist': [
    'Delivery',
    'Before anything reaches customers.',
    'Decide how to undo it before you need to.',
  ],
  Retrospective: ['Meetings', 'After a project or a cycle.', 'Choose one change, not ten.'],
  'Feature request': [
    'Planning',
    'When someone asks for something new.',
    'Describe the problem before the solution.',
  ],
};

export const postInfo: Record<string, string> = {
  'jira-alternatives-for-small-teams': 'Choosing',
  'how-to-choose-project-management-software': 'Choosing',
  'kanban-vs-scrum': 'Planning',
  'ownership-without-micromanaging': 'Leadership',
  'a-weekly-review-that-works': 'Routines',
  'seeing-overload-early': 'Workload',
  'how-to-write-a-task-brief': 'Planning',
  'bug-triage-process': 'Delivery',
};

/** Search result descriptions for feature and solution pages. */
export const descriptions: Record<string, string> = {
  'project-management':
    'Organize projects, milestones and tasks in one workspace, and see how much of each project is finished.',
  'task-management':
    'Create, assign and prioritize tasks with one clear owner each, and follow every piece of work to completion.',
  'team-collaboration':
    'Comment on tasks and see what changed, so decisions stay with the work and new people catch up quickly.',
  'workflow-management':
    'Name the stages your work passes through, make each handoff clear and check work before you close it.',
  'team-workload':
    'Compare open work and deadlines by person, spot crowded weeks and move tasks before they slip.',
  accountability:
    'Give each responsibility one name, keep due dates in sight and raise blockers before deadlines pass.',
  analytics:
    'Compare finished work with the plan, follow delivery trends and find projects that need attention.',
  'issue-tracking':
    'Record bugs, requests and operational issues, give each one a priority and owner, and track it until closed.',
  'software-development':
    'Track features, bugs and releases in one place, from sprint planning and triage to release checklists.',
  startups:
    'Keep launch plans, founder priorities and weekly goals owned and visible while your startup changes fast.',
  marketing:
    'Plan campaigns, move drafts through approval and coordinate launches without losing deadlines in threads.',
  'product-teams':
    'Connect roadmap decisions to tasks, take in feedback and review each release in one workspace.',
  operations:
    'Make recurring work visible: internal requests, process checklists and vendor follow-ups with clear owners.',
  'remote-teams':
    'Keep async updates, handovers and shared priorities with the work, across places and time zones.',
  agencies:
    'Keep client projects separate, plan capacity across accounts and review delivery for each client.',
  'small-businesses':
    'Replace spreadsheet and chat tracking with one place for daily tasks, follow-ups and small projects.',
  enterprise:
    'Give departments a shared view of cross-team projects, ownership and reviews.',
};
