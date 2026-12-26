/**
 * Screenshots used on the home page.
 * `file` is the image name, saved twice: public/shots/light/<file>.png and public/shots/dark/<file>.png.
 * The site shows the opposite theme so the screen stands out. Leave `file` empty for a titled frame.
 * Use 16:9 images (1920 x 1080).
 */
export const shots = {
  backlog: { title: 'Backlog', file: 'backlogs' },
  board: { title: 'Kanban board', file: 'kanban' },
  issue: { title: 'Issues', file: 'issues' },
  reports: { title: 'Reports', file: 'reports' },
  'my-issues': { title: 'My issues', file: 'my-issues' },
  workload: { title: 'Workload', file: 'workload' },
  'daily-updates': { title: 'Daily updates', file: 'daily-updates' },
  timesheet: { title: 'Timesheet', file: 'timesheet' },
  inbox: { title: 'Inbox', file: 'inbox' },
  search: { title: 'Search', file: 'search' },
  blockers: { title: 'Blockers', file: 'blockers' },
  'time-off': { title: 'Time off', file: 'time-off' },
} satisfies Record<string, { title: string; file: string }>;

export type ShotId = keyof typeof shots;