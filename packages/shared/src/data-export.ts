import { z } from 'zod';

/**
 * Phase 12B-3: the owner's export of the whole workspace. Pure definitions shared by the API, the
 * worker job and the web app: limits, statuses, the event the failure notice rides on, the list of
 * files in the ZIP (with every column, so the README can never drift from the files), and the
 * shapes the API answers with.
 */

// ---------- Limits ----------

/** Requests per workspace in any rolling 24 hours (failed ones count). */
export const DATA_EXPORT_MAX_PER_DAY = 2;
/** A download link is valid this long (and never longer than the file itself). */
export const DATA_EXPORT_LINK_HOURS = 24;
/** A finished ZIP is deleted, and the export marked expired, this many days after it was built. */
export const DATA_EXPORT_KEEP_DAYS = 7;
/** A queued or running export older than this is marked failed by the purge job. */
export const DATA_EXPORT_STUCK_MINUTES = 60;
/** How many rows the job reads from the database at a time. */
export const DATA_EXPORT_BATCH_SIZE = 500;
/** How many exports the list shows. */
export const DATA_EXPORT_LIST_LIMIT = 20;

/** The worker's own queue. Defined here so the API's enqueue helper and the job file agree. */
export const DATA_EXPORT_QUEUE = 'data-export';

export const DATA_EXPORT_STATUSES = ['queued', 'running', 'done', 'failed', 'expired'] as const;
export type DataExportStatus = (typeof DATA_EXPORT_STATUSES)[number];

export const DATA_EXPORT_STATUS_LABELS: Record<DataExportStatus, string> = {
  queued: 'Waiting to start',
  running: 'Being prepared',
  done: 'Ready to download',
  failed: 'Failed',
  expired: 'Expired',
};

/** Statuses that hold the "one export at a time" slot. */
export const DATA_EXPORT_ACTIVE_STATUSES: readonly DataExportStatus[] = ['queued', 'running'];

// ---------- Failure notice (outbox) ----------

export const OUTBOX_DATA_EXPORT_FAILED = 'data_export.failed';

/**
 * Written to `outbox_events` in the same transaction that marks the export failed. `actorId` is
 * always null (the system did it); `requestedById` is the member who asked, or null if they have
 * since left (the owners are told instead).
 */
export const dataExportFailedEventSchema = z.object({
  organizationId: z.string().uuid(),
  exportId: z.string().uuid(),
  actorId: z.null(),
  requestedById: z.string().uuid().nullable(),
});
export type DataExportFailedEvent = z.infer<typeof dataExportFailedEventSchema>;

// ---------- What is in the ZIP ----------

export type ExportColumn = { name: string; description: string };
export type ExportFile = {
  /** Path inside the ZIP. */
  name: string;
  format: 'csv' | 'json' | 'text';
  description: string;
  /** CSV columns, or the top-level keys of a JSON file, in order. */
  columns: ExportColumn[];
};

const col = (name: string, description: string): ExportColumn => ({ name, description });

const ID = (what: string) => col(`${what}_id`, `Id of the ${what}. Other files point at it.`);
const MEMBER = (name: string, description: string) =>
  col(name, `${description} A member id: look it up in members.csv. Empty when the person has left.`);

/**
 * Every file the export writes, in the order it is written. The job builds each CSV from these
 * column names, and the README lists them, so what the README says is what the file holds.
 * `manifest.json` and `README.txt` are listed too so the README is complete.
 */
export const EXPORT_FILES: ExportFile[] = [
  {
    name: 'README.txt',
    format: 'text',
    description: 'This file: what the export holds and what it leaves out.',
    columns: [],
  },
  {
    name: 'manifest.json',
    format: 'json',
    description: 'Machine-readable summary: when the export was made and how many rows each file has.',
    columns: [
      col('format_version', 'Version of this export layout.'),
      col('exported_at', 'When the export was built (UTC, ISO 8601).'),
      col('organization_id', 'Id of your workspace.'),
      col('files', 'One entry per CSV file: its name and the number of data rows it holds.'),
    ],
  },
  {
    name: 'workspace.json',
    format: 'json',
    description: 'Your workspace and who made the export.',
    columns: [
      col('id', 'Id of your workspace.'),
      col('name', 'Workspace name.'),
      col('slug', 'Workspace address name.'),
      col('timezone', 'Workspace time zone. Dates and times without a zone are in it.'),
      col('audit_retention_days', 'How many days the audit log is kept; empty means forever.'),
      col('created_at', 'When the workspace was created.'),
      col('exported_by', 'The owner who asked for this export: member_id and name.'),
      col('includes_private_projects', 'Always true: the owner can see every project, private ones too.'),
      col('includes_attachments', 'Always false: uploaded files are not part of this export.'),
    ],
  },
  {
    name: 'members.csv',
    format: 'csv',
    description: 'Everyone who belongs to the workspace.',
    columns: [
      ID('member'),
      col('name', 'Full name.'),
      col('email', 'Email address.'),
      col('role', 'owner, admin, manager, team_lead, employee or viewer.'),
      col('joined_at', 'When they joined (UTC, ISO 8601).'),
      col('designation', 'Job title from their profile.'),
      col('department', 'Department name from their profile.'),
      MEMBER('reports_to_member_id', 'Their reporting manager.'),
    ],
  },
  {
    name: 'departments.csv',
    format: 'csv',
    description: 'Departments.',
    columns: [
      ID('department'),
      col('name', 'Department name.'),
      col('description', 'Description.'),
      col('created_at', 'When it was created.'),
    ],
  },
  {
    name: 'teams.csv',
    format: 'csv',
    description: 'Teams.',
    columns: [
      ID('team'),
      col('name', 'Team name.'),
      col('department', 'Department name, if the team has one.'),
      col('description', 'Description.'),
      col('created_at', 'When it was created.'),
    ],
  },
  {
    name: 'team-members.csv',
    format: 'csv',
    description: 'Who is in which team.',
    columns: [
      col('team_id', 'Team id (teams.csv).'),
      MEMBER('member_id', 'The person.'),
      col('role', 'lead or member.'),
      col('added_at', 'When they were added.'),
    ],
  },
  {
    name: 'projects.csv',
    format: 'csv',
    description: 'Every project, private ones included.',
    columns: [
      ID('project'),
      col('key', 'Short project key, the first part of an issue key (WEB in WEB-12).'),
      col('name', 'Project name.'),
      col('description', 'Description.'),
      col('status', 'Project status.'),
      col('priority', 'Project priority.'),
      col('visibility', 'public or private.'),
      MEMBER('owner_member_id', 'The project owner.'),
      MEMBER('manager_member_id', 'The project manager.'),
      col('start_date', 'Start date (YYYY-MM-DD).'),
      col('target_date', 'Target date (YYYY-MM-DD).'),
      col('review_required', 'true when work needs an approval before Done.'),
      col('testing_required', 'true when work goes through Testing.'),
      col('allow_self_approval', 'true when people may approve their own work.'),
      col('archived_at', 'When it was archived; empty when it is live.'),
      col('created_at', 'When it was created.'),
    ],
  },
  {
    name: 'project-members.csv',
    format: 'csv',
    description: 'People added to a project directly.',
    columns: [
      col('project_id', 'Project id (projects.csv).'),
      MEMBER('member_id', 'The person.'),
      col('added_at', 'When they were added.'),
    ],
  },
  {
    name: 'project-teams.csv',
    format: 'csv',
    description: 'Teams added to a project (their members are part of it).',
    columns: [
      col('project_id', 'Project id (projects.csv).'),
      col('team_id', 'Team id (teams.csv).'),
      col('added_at', 'When the team was added.'),
    ],
  },
  {
    name: 'milestones.csv',
    format: 'csv',
    description: 'Project milestones.',
    columns: [
      ID('milestone'),
      col('project_key', 'Key of the project.'),
      col('name', 'Milestone name.'),
      col('description', 'Description.'),
      col('due_date', 'Due date (YYYY-MM-DD).'),
      col('completed_at', 'When it was completed; empty when open.'),
      col('created_at', 'When it was created.'),
    ],
  },
  {
    name: 'issues.csv',
    format: 'csv',
    description: 'Every issue, including ones in the trash (deleted_at is set) and merged ones.',
    columns: [
      col('issue_key', 'Issue key, such as WEB-12.'),
      col('project_key', 'Key of the project.'),
      col('type', 'Issue type name.'),
      col('status', 'Status name.'),
      col('status_category', 'backlog, todo, in_progress, in_review, testing or done.'),
      col('title', 'Title.'),
      col('description', 'Description (plain text).'),
      col('priority', 'Priority.'),
      MEMBER('assignee_member_id', 'The assignee.'),
      MEMBER('reviewer_member_id', 'The named reviewer.'),
      MEMBER('reporter_member_id', 'Who reported it.'),
      col('parent_issue_key', 'Key of the parent issue, for a subtask.'),
      col('start_date', 'Start date (YYYY-MM-DD).'),
      col('due_date', 'Due date (YYYY-MM-DD).'),
      col('estimate_hours', 'Estimate in hours.'),
      col('created_at', 'When it was created.'),
      col('updated_at', 'When it last changed.'),
      col('deleted_at', 'When it was moved to the trash; empty when live.'),
      col('merged_into_key', 'Key of the issue it was merged into, if any.'),
    ],
  },
  {
    name: 'custom-fields.csv',
    format: 'csv',
    description: 'Custom field definitions.',
    columns: [
      ID('field'),
      col('name', 'Field name.'),
      col('type', 'Field type.'),
      col('scope', 'organization or project.'),
      col('required', 'true when the field is required.'),
      col('options', 'For a choice field: the options, separated by " | ".'),
      col('deleted_at', 'When the field was deleted; empty when live.'),
    ],
  },
  {
    name: 'issue-custom-field-values.csv',
    format: 'csv',
    description: 'The custom field values of issues, one row per issue and field.',
    columns: [
      col('issue_key', 'Issue key.'),
      col('field_name', 'Field name (custom-fields.csv).'),
      col('field_type', 'Field type.'),
      col('value', 'The value as text. A choice with several options is separated by " | "; a person is a member id.'),
    ],
  },
  {
    name: 'labels.csv',
    format: 'csv',
    description: 'Labels.',
    columns: [
      ID('label'),
      col('name', 'Label name.'),
      col('color', 'Colour as #RRGGBB.'),
      col('created_at', 'When it was created.'),
    ],
  },
  {
    name: 'issue-labels.csv',
    format: 'csv',
    description: 'Which labels are on which issues.',
    columns: [col('issue_key', 'Issue key.'), col('label_name', 'Label name (labels.csv).')],
  },
  {
    name: 'comments.csv',
    format: 'csv',
    description:
      'Comments as plain text (formatting and images are dropped). Deleted comments are not included.',
    columns: [
      ID('comment'),
      col('issue_key', 'Issue key.'),
      col('parent_comment_id', 'Comment id this one replies to; empty for a top-level comment.'),
      MEMBER('author_member_id', 'Who wrote it.'),
      col('body_text', 'The text.'),
      col('created_at', 'When it was written.'),
      col('edited_at', 'When it was last edited; empty if never.'),
    ],
  },
  {
    name: 'time-off.csv',
    format: 'csv',
    description: 'Time off requests and their decisions.',
    columns: [
      ID('entry'),
      MEMBER('member_id', 'Whose time off it is.'),
      col('start_date', 'First day (YYYY-MM-DD).'),
      col('end_date', 'Last day (YYYY-MM-DD).'),
      col('half_day', 'true for a half day.'),
      col('type', 'Kind of time off.'),
      col('status', 'pending, approved, rejected or cancelled.'),
      col('reason', 'Reason given.'),
      MEMBER('approver_member_id', 'Who decided it.'),
      col('decided_at', 'When it was decided.'),
      col('decision_note', 'Note with the decision.'),
      col('created_at', 'When it was requested.'),
    ],
  },
  {
    name: 'holiday-calendars.csv',
    format: 'csv',
    description: 'Holiday calendars: one for the workspace and at most one per team.',
    columns: [
      ID('calendar'),
      col('name', 'Calendar name.'),
      col('team_id', 'Team id (teams.csv); empty for the workspace calendar.'),
    ],
  },
  {
    name: 'holidays.csv',
    format: 'csv',
    description: 'Holidays.',
    columns: [
      col('calendar_id', 'Calendar id (holiday-calendars.csv).'),
      col('date', 'Date (YYYY-MM-DD).'),
      col('name', 'Holiday name.'),
      col('half_day', 'true for a half-day holiday.'),
    ],
  },
  {
    name: 'work-logs.csv',
    format: 'csv',
    description: 'Logged time. Entries that were deleted are not included.',
    columns: [
      ID('work_log'),
      col('issue_key', 'Issue key.'),
      MEMBER('member_id', 'Whose time it is.'),
      col('work_date', 'The day the work was done (YYYY-MM-DD, workspace time zone).'),
      col('minutes', 'Minutes worked.'),
      col('note', 'Note.'),
      col('source', 'manual or timer.'),
      col('needs_review', 'true when a stopped timer is waiting for the person to check it.'),
      col('created_at', 'When it was logged.'),
    ],
  },
  {
    name: 'reviews.csv',
    format: 'csv',
    description: 'Review requests and decisions, with who, when and why.',
    columns: [
      ID('review'),
      col('issue_key', 'Issue key.'),
      col('decision', 'requested, approved or changes_requested.'),
      MEMBER('decided_by_member_id', 'Who decided.'),
      MEMBER('reviewer_member_id', 'Who was asked to review.'),
      MEMBER('requested_by_member_id', 'Who asked for the review.'),
      col('self_approved', 'true when the person approved their own work.'),
      col('comment', 'The reason or comment.'),
      col('created_at', 'When it happened.'),
    ],
  },
  {
    name: 'blockers.csv',
    format: 'csv',
    description: 'Blockers raised on issues, open and resolved.',
    columns: [
      ID('blocker'),
      col('issue_key', 'Issue key.'),
      col('blocking_issue_key', 'Key of the issue that blocks it, if one was named.'),
      col('reason', 'Why it is blocked.'),
      MEMBER('raised_by_member_id', 'Who raised it.'),
      col('raised_at', 'When it was raised.'),
      MEMBER('resolved_by_member_id', 'Who resolved it.'),
      col('resolved_at', 'When it was resolved; empty while open.'),
      col('resolution_note', 'What resolved it.'),
    ],
  },
];

/** The CSV files, in write order (everything but the README and the two JSON summaries). */
export const EXPORT_CSV_FILES = EXPORT_FILES.filter(
  (f) => f.format === 'csv' && f.name !== 'README.txt',
);

/** What is never in the export, by design. Shown in the README and on the web page. */
export const EXPORT_LEFT_OUT = [
  'Uploaded files (attachments). Their names are not listed either; this version does not include them.',
  'Passwords, sessions, sign-in tokens, two-factor secrets and recovery codes.',
  'Notifications, notification settings and unsubscribe links.',
  'Billing and payment data.',
  'Other workspaces, and people’s data from outside this workspace.',
  'Deleted comments and deleted time entries.',
] as const;

/** The README.txt written first in the ZIP. */
export function buildExportReadme(info: { workspaceName: string; exportedAt: string }): string {
  const lines: string[] = [
    `Data export of "${info.workspaceName}"`,
    `Built ${info.exportedAt} (UTC)`,
    '',
    'This ZIP holds the data of your workspace as CSV and JSON files. Open the CSV files in a',
    'spreadsheet or any text editor. They are UTF-8. A cell that would start with = + - or @ has a',
    'leading apostrophe so a spreadsheet shows it as text instead of running it as a formula.',
    'Dates are YYYY-MM-DD; times are UTC in ISO 8601 unless the column says otherwise.',
    'People are referred to by member id. Look them up in members.csv.',
    '',
    'Private projects ARE included, because the owner can see every project.',
    '',
    'NOT included:',
    ...EXPORT_LEFT_OUT.map((x) => `  - ${x}`),
    '',
    'FILES',
    '',
  ];
  for (const file of EXPORT_FILES) {
    lines.push(`${file.name}`);
    lines.push(`  ${file.description}`);
    for (const c of file.columns) lines.push(`    ${c.name}: ${c.description}`);
    lines.push('');
  }
  return lines.join('\r\n');
}

/** Name of the downloaded file. */
export const dataExportFilename = (slug: string, date: Date) =>
  `workhuddle-export-${slug}-${date.toISOString().slice(0, 10)}.zip`;

/**
 * True when a queued or running export has been waiting too long. Queued ones are judged from when
 * they were requested, running ones from when they started.
 */
export function isExportStuck(
  row: { status: DataExportStatus; createdAt: Date; startedAt: Date | null },
  now: Date,
  minutes = DATA_EXPORT_STUCK_MINUTES,
): boolean {
  if (row.status !== 'queued' && row.status !== 'running') return false;
  const since = row.status === 'running' ? (row.startedAt ?? row.createdAt) : row.createdAt;
  return now.getTime() - since.getTime() > minutes * 60_000;
}

/** When the oldest request in the window stops counting, so the owner can try again. */
export function nextExportAllowedAt(requestTimes: Date[], now: Date, max = DATA_EXPORT_MAX_PER_DAY) {
  const windowStart = now.getTime() - 24 * 60 * 60_000;
  const inWindow = requestTimes
    .map((t) => t.getTime())
    .filter((t) => t > windowStart)
    .sort((a, b) => a - b);
  if (inWindow.length < max) return null;
  // The request that, once it leaves the window, drops the count below the limit.
  return new Date(inWindow[inWindow.length - max]! + 24 * 60 * 60_000);
}

/** The exact time a finished export expires. */
export const exportExpiry = (finishedAt: Date, days = DATA_EXPORT_KEEP_DAYS) =>
  new Date(finishedAt.getTime() + days * 24 * 60 * 60_000);

/** How long a new link may live: 24 hours, but never past the file's own expiry. */
export function linkLifetimeSeconds(now: Date, expiresAt: Date, hours = DATA_EXPORT_LINK_HOURS) {
  const untilExpiry = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  return Math.max(0, Math.min(hours * 3600, untilExpiry));
}

// ---------- API shapes ----------

export type DataExportDto = {
  id: string;
  status: DataExportStatus;
  /** The owner who asked; null once they have left. */
  requestedBy: { id: string; name: string } | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** When the ZIP is deleted. Null until it is built. */
  expiresAt: string | null;
  sizeBytes: number | null;
  /** A short reason, only for a failed export. */
  error: string | null;
  /** True when a download link can be made now. */
  canDownload: boolean;
};

export type DataExportListDto = {
  exports: DataExportDto[];
  /** Whether a new request is possible right now, and why not if it is not. */
  canRequest: boolean;
  blockedReason: 'in_progress' | 'daily_limit' | null;
  /** When the daily limit lifts, for the screen to say. */
  nextRequestAt: string | null;
};

export type DataExportDownloadDto = {
  url: string;
  expiresAt: string;
  filename: string;
};
