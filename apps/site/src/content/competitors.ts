/** Competitor facts come from the linked official pages, checked December 2026. Re-check before launch. */
type Rival = {
  name: string;
  source: string;
  summary: string;
  them: string;
  us: string;
  rows: [string, string, string][];
  faq: [string, string][];
};

export const rivals: Record<string, Rival> = {
  'workhuddle-vs-jira': {
    name: 'Jira',
    source: 'https://www.atlassian.com/software/jira/features',
    summary:
      'Jira is Atlassian’s tool for planning and tracking work. It offers boards, lists, timelines and calendars, sprints and backlogs, configurable workflows, automation, reports, a free plan and a large app marketplace.',
    them: 'you need sprint planning, thousands of integrations, single sign-on, data residency options or a mature ecosystem.',
    us: 'you want projects, owners, blockers, daily updates, workload and time off together, without building that from add-ons.',
    rows: [
      [
        'Boards and workflows',
        'Scrum and Kanban boards, configurable workflows',
        'Boards with your own stages and allowed transitions',
      ],
      [
        'Sprints and backlog',
        'Built in',
        'No dedicated sprint feature; uses projects and milestones',
      ],
      ['Integrations', 'Large marketplace', 'CSV import, data export and email'],
      ['Moving over', 'Exports to CSV', 'Imports a Jira CSV export with a check first'],
    ],
    faq: [
      [
        'Is Workhuddle a Jira alternative?',
        'It can be for teams that mainly need clear ownership, custom stages and workload visibility. Teams that rely on sprints or many integrations may be better served by Jira.',
      ],
      [
        'Can I import from Jira?',
        'Yes. Export your issues from Jira as CSV and import the file. Rows are checked before you confirm.',
      ],
    ],
  },
  'workhuddle-vs-linear': {
    name: 'Linear',
    source: 'https://linear.app/docs',
    summary:
      'Linear is an issue tracker and planning tool aimed at software product teams, with cycles, projects, roadmaps, analytics and GitHub automations.',
    them: 'you are a software team that wants cycles, roadmaps and tight links to pull requests.',
    us: 'your work spans departments and you need time off, capacity and daily updates alongside tasks.',
    rows: [
      ['Planning', 'Cycles and roadmaps', 'Projects and milestones'],
      ['Code links', 'GitHub automations', 'No code host integration listed'],
      [
        'People planning',
        'Focused on issues and projects',
        'Capacity, time off and holiday calendars',
      ],
    ],
    faq: [
      [
        'Is Workhuddle a Linear alternative?',
        'For cross-functional teams it can be. A software team centred on cycles and GitHub will likely prefer Linear.',
      ],
    ],
  },
  'workhuddle-vs-asana': {
    name: 'Asana',
    source: 'https://asana.com/features',
    summary:
      'Asana is a work management platform with list, board, timeline and calendar views, portfolios, goals, workload, forms, automation and many integrations.',
    them: 'you need portfolios, company goals, forms, timeline views or a wide range of integrations.',
    us: 'you want a smaller set of tools centred on who owns what, what is blocked and who has room.',
    rows: [
      ['Views', 'List, board, timeline, calendar', 'Boards and lists'],
      ['Goals and portfolios', 'Available on some plans', 'Not offered'],
      ['Workload', 'Workload and capacity planning', 'Workload with capacity and leave'],
    ],
    faq: [
      [
        'Is Workhuddle an Asana alternative?',
        'For teams focused on ownership and blockers, it can be. Organisations needing portfolios and goals should look at Asana.',
      ],
    ],
  },
  'workhuddle-vs-trello': {
    name: 'Trello',
    source: 'https://trello.com/guide/trello-101',
    summary:
      'Trello is a visual tool built on boards, lists and cards, which people drag between lists to show progress.',
    them: 'you want the simplest possible board for a small set of work.',
    us: 'your boards have outgrown cards and you need reports, workload, blockers, roles and time records.',
    rows: [
      ['Model', 'Boards, lists and cards', 'Projects, issues, milestones and teams'],
      ['Workload and leave', 'Not part of the basic board model', 'Built in'],
      ['Learning curve', 'Very small', 'A little more to set up'],
    ],
    faq: [
      [
        'Is Workhuddle a Trello alternative?',
        'Yes for teams that need more structure than cards. For a simple personal board, Trello is often enough.',
      ],
    ],
  },
};
