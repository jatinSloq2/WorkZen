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
