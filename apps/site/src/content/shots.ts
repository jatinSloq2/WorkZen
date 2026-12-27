/**
 * Screenshots used on the home page.
 * To replace a placeholder: put the image in apps/site/public/shots/ and set `src`, e.g. src: '/shots/board.png'.
 * Use 16:10 images (1600 x 1000). They are cropped from the bottom if taller.
 */
export const shots = {
  backlog: { title: 'Backlog', src: '' },
  board: { title: 'Kanban board', src: '' },
  issue: { title: 'Issue page', src: '' },
  reports: { title: 'Reports', src: '' },
  'my-issues': { title: 'My issues', src: '' },
  workload: { title: 'Workload', src: '' },
  'daily-updates': { title: 'Daily updates', src: '' },
  timesheet: { title: 'Timesheet', src: '' },
  inbox: { title: 'Inbox', src: '' },
  search: { title: 'Search', src: '' },
  blockers: { title: 'Blockers', src: '' },
  'time-off': { title: 'Time off', src: '' },
} satisfies Record<string, { title: string; src: string }>;

export type ShotId = keyof typeof shots;
