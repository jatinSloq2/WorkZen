import type { Permission } from '@work/shared';

/** Help for the people who use Workhuddle: one guide for each item in the menu. */
export type Guide = {
  id: string;
  group: string;
  title: string;
  summary: string;
  /** The page it explains, from the workspace address. Empty for the overview. */
  path?: string;
  /** The same permission the menu uses, so people see only what they have. */
  permission?: Permission;
  sections: { title: string; steps: string[] }[];
};

export const GUIDES: Guide[] = [
  {
    id: 'overview',
    group: 'Everyday work',
    title: 'Overview',
    summary: 'Your starting page: what needs you and what is coming.',
    path: '',
    sections: [
      {
        title: 'What you see',
        steps: [
          'My work lists the open issues assigned to you.',
          'Upcoming deadlines shows due dates, with who has each one and in which project.',
          'What you can do shows what your role allows.',
          'Recent activity is shown to owners and admins.',
        ],
      },
    ],
  },
  {
    id: 'my-issues',
    group: 'Everyday work',
    title: 'My issues',
    summary: 'Everything assigned to you, across all projects.',
    path: '/my-issues',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Open an issue to read it, comment on it or move it forward.',
          'To create new work, use the Create button at the top of any page.',
        ],
      },
    ],
  },
  {
    id: 'issues',
    group: 'Everyday work',
    title: 'Issues',
    summary: 'Every piece of work you can see.',
    path: '/issues',
    sections: [
      {
        title: 'Find the ones you want',
        steps: [
          'Choose Filter, add conditions, and match all of them or any of them.',
          'Clear all removes the filters.',
        ],
      },
      {
        title: 'Work on an issue',
        steps: [
          'Open it to read the description and change its details.',
          'Comment in the discussion, and use @ to mention someone.',
          'Attach files, link related issues or add subtasks.',
          'Submit it for review when it is ready. The reviewer approves or asks for changes.',
          'Use Clone, Move or Merge to copy it, send it to another project or join duplicates.',
        ],
      },
      {
        title: 'Use the board',
        steps: [
          'Open a project and choose Board.',
          'Each column is a step of the work. Move a card as the work moves.',
          'Search, filter or group by assignee or epic to focus the board.',
        ],
      },
    ],
  },
  {
    id: 'search',
    group: 'Everyday work',
    title: 'Search',
    summary: 'Find issues, projects, people and comments.',
    path: '/search',
    sections: [
      {
        title: 'Searching',
        steps: [
          'Type a word, a name or an issue key such as WEB-12.',
          'Press Ctrl K (⌘ K on a Mac) anywhere to jump to a page or search.',
          'You only get results you already have access to.',
        ],
      },
    ],
  },
  {
    id: 'inbox',
    group: 'Everyday work',
    title: 'Inbox',
    summary: 'Your notifications in one place.',
    path: '/inbox',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Mentions, assignments, review requests and deadline reminders appear here.',
          'Open one to go to the work, or choose Mark all read.',
          'Choose what reaches you under Notifications in the menu.',
        ],
      },
    ],
  },
  {
    id: 'chat',
    group: 'Everyday work',
    title: 'Chat',
    summary: 'Team, project, channel and direct messages.',
    path: '/chat',
    sections: [
      {
        title: 'Writing',
        steps: [
          'Ctrl or ⌘ with Enter sends a message.',
          'Type @ to mention someone in the conversation.',
          'The paperclip sends a file.',
          'You can edit or delete your own message for 15 minutes.',
        ],
      },
      {
        title: 'Reading',
        steps: [
          'One tick means sent, two mean delivered, two coloured ticks mean read.',
          'In a group, open your message’s menu and choose Read by.',
          'Use the message menu to reply or react.',
          'Search finds conversations and the words inside them.',
          'On the Chat screen you can ask for a daily email about unread messages.',
        ],
      },
      {
        title: 'Shortcuts',
        steps: [
          'Alt+↑ and Alt+↓ move between conversations.',
          'Alt+S searches, Alt+N starts a message, Esc cancels a reply or edit.',
        ],
      },
    ],
  },
  {
    id: 'trash',
    group: 'Everyday work',
    title: 'Trash',
    summary: 'Issues that were deleted.',
    path: '/trash',
    permission: 'issues.restore',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Find the deleted issue and restore it to bring it back.',
          'Deleted issues are kept for a limited time, so restore soon.',
        ],
      },
    ],
  },
  {
    id: 'projects',
    group: 'Everyday work',
    title: 'Projects',
    summary: 'Groups of work with people and deadlines.',
    path: '/projects',
    sections: [
      {
        title: 'Find a project',
        steps: [
          'Search by name or key, or filter by status and priority.',
        ],
      },
      {
        title: 'Inside a project',
        steps: [
          'Overview shows progress, milestones and people.',
          'Board and Issues show the work.',
          'Members lists who is on it, including whole teams.',
          'Settings holds the project’s details and rules, for the people who run it.',
        ],
      },
      {
        title: 'Start a project',
        steps: [
          'Choose New project, give it a name and a short key, and add people.',
          'You can start from a template or import issues from a CSV file, if your role allows.',
        ],
      },
    ],
  },
  {
    id: 'teams',
    group: 'Everyday work',
    title: 'Teams',
    summary: 'The groups people work in.',
    path: '/teams',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Search for a team or filter by department.',
          'Open a team to see its members.',
          'Each team has its own chat.',
          'Adding people to a team also adds them to the team’s projects and chat.',
        ],
      },
    ],
  },
  {
    id: 'people',
    group: 'Everyday work',
    title: 'People',
    summary: 'Who is in the workspace and what they do.',
    path: '/people',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Search by name, job title or skill, or filter by team or department.',
          'Open a person to see their role, skills and teams.',
          'Weekly capacity is the hours someone can work. Workload compares planned work with it.',
        ],
      },
    ],
  },
  {
    id: 'calendar',
    group: 'Everyday work',
    title: 'Calendar',
    summary: 'Due dates, holidays and time off by month.',
    path: '/calendar',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Use the arrows to change month, or Today to come back.',
          'My work shows your dates. Everyone shows all you are allowed to see.',
          'Choose a project to see only its due dates.',
          'Select an issue to open it.',
          'On a computer, drag an issue to another day to change its due date, if your role allows.',
          'Choose Timeline to see one project’s work and milestones week by week.',
        ],
      },
    ],
  },
  {
    id: 'time-off',
    group: 'Everyday work',
    title: 'Time off',
    summary: 'Ask for days off and see your requests.',
    path: '/time-off',
    sections: [
      {
        title: 'Ask for time off',
        steps: [
          'Choose Request time off.',
          'Pick the dates, or half a day, and the type. A reason is optional.',
          'Withdraw a waiting request, or cancel an approved one, from your list.',
        ],
      },
      {
        title: 'If you approve requests',
        steps: [
          'Requests from your people appear under To review.',
          'Approve or reject them, with a note if you like.',
        ],
      },
    ],
  },
  {
    id: 'workload',
    group: 'Everyday work',
    title: 'Workload',
    summary: 'Who has too much or too little planned.',
    path: '/workload',
    permission: 'workload.view',
    sections: [
      {
        title: 'Reading it',
        steps: [
          'Planned hours are compared with the hours each person has.',
          'Holidays and approved time off lower the available hours.',
          'Issues without an estimate or a due date are listed separately.',
          'Change the range or grouping to look closer.',
        ],
      },
    ],
  },
  {
    id: 'reports',
    group: 'Everyday work',
    title: 'Reports',
    summary: 'Charts about how the work is flowing.',
    path: '/reports',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Choose Mine, Team, Project or Organization.',
          'Pick the dates, and group by week or month.',
          'You see work created and completed, review time, blockers, overdue work and logged time.',
        ],
      },
    ],
  },
  {
    id: 'members',
    group: 'Workspace management',
    title: 'Members',
    summary: 'The people who have access to this workspace.',
    path: '/members',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Search or filter by role.',
          'Owners and admins can invite someone by email, and resend or revoke an invitation.',
          'When removing someone, you choose who takes over their open work.',
        ],
      },
    ],
  },
  {
    id: 'activity',
    group: 'Workspace management',
    title: 'Activity log',
    summary: 'A record of who changed what.',
    path: '/activity',
    permission: 'audit.read',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Filter by day, person, action or type.',
          'Use it to check when something changed and who did it.',
        ],
      },
    ],
  },
  {
    id: 'custom-fields',
    group: 'Workspace management',
    title: 'Custom fields',
    summary: 'Extra details on issues, such as Customer or Story points.',
    path: '/settings/custom-fields',
    permission: 'custom_fields.manage',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Add a field, choose its type and which projects use it.',
          'Deleting a field hides it and keeps its values until you purge it.',
          'Purging removes the values for good.',
        ],
      },
    ],
  },
  {
    id: 'holidays',
    group: 'Workspace management',
    title: 'Holidays',
    summary: 'Days off for everyone or for a team.',
    path: '/settings/holidays',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Owners and admins create holiday calendars and add or import days.',
          'Holidays lower the available hours in Workload and appear on the Calendar.',
        ],
      },
    ],
  },
  {
    id: 'notification-settings',
    group: 'Workspace management',
    title: 'Notifications',
    summary: 'Choose what reaches you, and where.',
    path: '/settings/notifications',
    sections: [
      {
        title: 'Using it',
        steps: [
          'For each kind of event, choose in the app, by email, or neither.',
          'Set quiet hours so emails wait.',
          'Choose a summary email instead of one for every event.',
        ],
      },
    ],
  },
  {
    id: 'calendar-feeds',
    group: 'Workspace management',
    title: 'Calendar feeds',
    summary: 'See your dates in Google Calendar, Outlook or Apple Calendar.',
    path: '/calendar-feeds',
    sections: [
      {
        title: 'Add a feed',
        steps: [
          'Choose Get link next to the feed you want, and copy it. It is shown once.',
          'Google Calendar: Other calendars, then From URL.',
          'Outlook: Add calendar, then Subscribe from web.',
          'Apple Calendar: File, then New Calendar Subscription.',
        ],
      },
      {
        title: 'Good to know',
        steps: [
          'Keep your link private. Anyone with it can read the feed.',
          'A calendar app can take many hours to show a change.',
          'Feeds work only when an owner or admin has turned them on.',
        ],
      },
    ],
  },
  {
    id: 'settings',
    group: 'Workspace management',
    title: 'Settings',
    summary: 'The workspace’s name, time zone and roles.',
    path: '/settings',
    sections: [
      {
        title: 'Using it',
        steps: [
          'General holds the name and time zone. The time zone decides which day a deadline falls on.',
          'Roles explains what each role can do.',
          'Leave this workspace removes your access until someone invites you again.',
        ],
      },
    ],
  },
  {
    id: 'integrations',
    group: 'Workspace management',
    title: 'Integrations',
    summary: 'Connect Workhuddle with other tools.',
    path: '/integrations',
    permission: 'integrations.manage',
    sections: [
      {
        title: 'Turn one on',
        steps: [
          'Open its card, turn it on and follow the steps there.',
          'Disconnect it on the same page to stop it.',
        ],
      },
      {
        title: 'What each one does',
        steps: [
          'GitHub shows branches and pull requests on issues. Put the issue key, such as WEB-12, in the branch or title.',
          'Slack posts blockers, reviews and finished work to a channel chosen on the project’s Members tab.',
          'Webhooks send events to other tools.',
          'API keys let your own scripts read and change issues.',
          'Calendar feeds put dates into calendar apps.',
        ],
      },
    ],
  },
  {
    id: 'billing',
    group: 'Workspace management',
    title: 'Billing',
    summary: 'Your plan, usage and payments.',
    path: '/billing',
    permission: 'billing.manage',
    sections: [
      {
        title: 'Using it',
        steps: [
          'See your current plan and how much of it you use.',
          'Past payments are listed on the same page.',
        ],
      },
    ],
  },
  {
    id: 'timesheet',
    group: 'Time and accountability',
    title: 'Timesheet',
    summary: 'The time logged, week by week.',
    path: '/timesheet',
    permission: 'timesheets.view',
    sections: [
      {
        title: 'Log time',
        steps: [
          'Open an issue and choose Start timer, then Stop when you finish.',
          'Or choose Log time and type the time spent.',
        ],
      },
      {
        title: 'Check your week',
        steps: [
          'Move between weeks with the arrows.',
          'To correct an entry, change it and give a reason.',
        ],
      },
    ],
  },
  {
    id: 'blockers',
    group: 'Time and accountability',
    title: 'Blockers',
    summary: 'Work that is stuck.',
    path: '/blockers',
    permission: 'blockers.view',
    sections: [
      {
        title: 'Raise and resolve',
        steps: [
          'On an issue, choose Raise blocker and say what is blocking it.',
          'You can name the issue you are waiting for.',
          'A blocked issue cannot move forward until the blocker is resolved.',
          'When it is solved, resolve it and say how.',
        ],
      },
    ],
  },
  {
    id: 'daily-updates',
    group: 'Time and accountability',
    title: 'Daily updates',
    summary: 'A short note from each person each day.',
    path: '/daily-updates',
    permission: 'daily_updates.view',
    sections: [
      {
        title: 'Post yours',
        steps: [
          'Write what you did, what is next and what is in your way.',
          'You can link the issues you mean.',
          'There is one update per person per day, shared with your teams.',
        ],
      },
    ],
  },
  {
    id: 'profile',
    group: 'You',
    title: 'Profile and security',
    summary: 'Your name, sign-in and account safety.',
    sections: [
      {
        title: 'Your details',
        steps: [
          'Open the menu with your initials and choose Profile.',
          'Change your name or password. A new password signs you out elsewhere.',
        ],
      },
      {
        title: 'Stay safe',
        steps: [
          'Turn on two-step verification and keep the recovery codes somewhere safe.',
          'Check where you are signed in and sign out devices you do not recognise.',
          'You can download your personal data.',
        ],
      },
      {
        title: 'Google sign-in',
        steps: [
          'If your workspace’s site offers it, choose Sign in with Google.',
          'If you already have an account, confirm the link sent to your email once.',
        ],
      },
    ],
  },
  {
    id: 'data-export',
    group: 'You',
    title: 'Data export',
    summary: 'A copy of everything in the workspace.',
    path: '/settings/data-export',
    permission: 'data.export',
    sections: [
      {
        title: 'Using it',
        steps: [
          'Request an export. It is built in the background as a ZIP of CSV and JSON files.',
          'Download it from the same page when it is ready.',
          'Chat messages are not included.',
        ],
      },
    ],
  },
];
