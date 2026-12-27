import { z } from 'zod';
import { timezoneSchema } from './organizations';
import { todayIn } from './people';
import { isoWeekday } from './workload';

/**
 * Phase 8B: notifications. Everything here is pure (no database, no clock of its own), so the
 * API, the worker and the web app share one definition of kinds, defaults, quiet hours, digests
 * and reminders, and each rule can be tested on its own.
 */

// ---------- Kinds and channels ----------

export const NOTIFICATION_KINDS = [
  'mention',
  'assignment',
  'status_change',
  'comment',
  'review',
  'blocker',
  'deadline_reminder',
  'time_off_requested',
  'time_off_decided',
  'timer_autostopped',
  'data_export',
  // Phase 12B-2b
  'import',
  'recurring',
  'chat',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  mention: 'Mentions',
  assignment: 'Assigned to you',
  status_change: 'Status changes',
  comment: 'Comments',
  review: 'Reviews',
  blocker: 'Blockers',
  deadline_reminder: 'Deadline reminders',
  time_off_requested: 'Time off requests',
  time_off_decided: 'Time off decisions',
  timer_autostopped: 'Timer stopped automatically',
  data_export: 'Data export',
  import: 'CSV import',
  recurring: 'Recurring tasks',
  chat: 'Chat',
};

export const NOTIFICATION_KIND_HINTS: Record<NotificationKind, string> = {
  mention: 'Someone names you in a comment.',
  assignment: 'An issue is assigned to you.',
  status_change: 'An issue you follow, or work on, changes status.',
  comment: 'A new comment on an issue you follow, or work on.',
  review: 'A review is requested from you, or decided on your work.',
  blocker: 'A blocker is raised or resolved on an issue you follow, or work on.',
  deadline_reminder: 'Your issue is due today or overdue. At most once a day.',
  time_off_requested: 'Someone asks you to approve their time off.',
  time_off_decided: 'Your time off request is approved or rejected.',
  timer_autostopped: 'A timer you left running was stopped for you.',
  data_export: 'A workspace data export you asked for could not be built.',
  import: 'A CSV import you started has finished, failed or was canceled.',
  recurring: 'A recurring task you set up was paused.',
  chat: 'A direct message to you, a mention in a chat, or a reply to your message.',
};

export const NOTIFICATION_CHANNELS = ['inApp', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  inApp: 'In app',
  email: 'Email',
};

export type ChannelPrefs = { inApp: boolean; email: boolean };

/**
 * Quiet by default: everything lands in the inbox, and only what needs a person to act soon
 * (a mention, an assignment, a review, a leave request or its answer) is also emailed.
 */
export const DEFAULT_CHANNELS: Record<NotificationKind, ChannelPrefs> = {
  mention: { inApp: true, email: true },
  assignment: { inApp: true, email: true },
  status_change: { inApp: true, email: false },
  comment: { inApp: true, email: false },
  review: { inApp: true, email: true },
  blocker: { inApp: true, email: false },
  deadline_reminder: { inApp: true, email: false },
  time_off_requested: { inApp: true, email: true },
  time_off_decided: { inApp: true, email: true },
  timer_autostopped: { inApp: true, email: false },
  data_export: { inApp: true, email: true },
  import: { inApp: true, email: false },
  recurring: { inApp: true, email: false },
  chat: { inApp: true, email: false },
};

export const DIGEST_CHOICES = ['off', 'daily', 'weekly'] as const;
export type DigestChoice = (typeof DIGEST_CHOICES)[number];
export const DIGEST_LABELS: Record<DigestChoice, string> = {
  off: 'Off: email each one as it happens',
  daily: 'Daily summary',
  weekly: 'Weekly summary (Mondays)',
};

/** Local hour from which a digest or a deadline reminder goes out. */
export const DIGEST_HOUR = 8;
export const REMINDER_HOUR = 8;
export const DIGEST_ITEMS_PER_KIND = 10;
export const DIGEST_MAX_ITEMS = 200;
export const UNSUBSCRIBE_TOKEN_TTL_DAYS = 30;
export const NOTIFICATION_EMAIL_ATTEMPTS = 5;

// ---------- Preferences ----------

export type QuietHours = { enabled: boolean; start: string; end: string; timezone: string };

export type NotificationPreferences = {
  kinds: Record<NotificationKind, ChannelPrefs>;
  quietHours: QuietHours;
  digest: DigestChoice;
};

/** What the preference row holds. `kinds` keeps only what the person changed. */
export type StoredPreferences = {
  kinds?: Partial<Record<NotificationKind, Partial<ChannelPrefs>>> | null;
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  timezone: string;
  digest: DigestChoice;
} | null;

export const DEFAULT_QUIET_START = '22:00';
export const DEFAULT_QUIET_END = '07:00';

/** Defaults, then the person's changes on top. A missing row means all defaults, quiet hours off. */
export function resolvePreferences(
  stored: StoredPreferences | undefined,
  organizationTimezone: string,
): NotificationPreferences {
  const kinds = {} as Record<NotificationKind, ChannelPrefs>;
  for (const kind of NOTIFICATION_KINDS) {
    const base = DEFAULT_CHANNELS[kind];
    const mine = stored?.kinds?.[kind];
    kinds[kind] = {
      inApp: typeof mine?.inApp === 'boolean' ? mine.inApp : base.inApp,
      email: typeof mine?.email === 'boolean' ? mine.email : base.email,
    };
  }
  return {
    kinds,
    quietHours: {
      enabled: stored?.quietEnabled ?? false,
      start: stored?.quietStart ?? DEFAULT_QUIET_START,
      end: stored?.quietEnd ?? DEFAULT_QUIET_END,
      timezone: stored?.timezone ?? organizationTimezone,
    },
    digest: stored?.digest ?? 'off',
  };
}

export const resolveChannels = (prefs: NotificationPreferences, kind: NotificationKind) =>
  prefs.kinds[kind];

/** Merges a partial update into the stored overrides, dropping values that equal the default. */
export function mergeKindOverrides(
  current: Partial<Record<NotificationKind, Partial<ChannelPrefs>>> | null | undefined,
  patch: Partial<Record<NotificationKind, Partial<ChannelPrefs>>>,
): Partial<Record<NotificationKind, Partial<ChannelPrefs>>> {
  const next: Partial<Record<NotificationKind, Partial<ChannelPrefs>>> = {};
  for (const kind of NOTIFICATION_KINDS) {
    const merged: Partial<ChannelPrefs> = { ...(current?.[kind] ?? {}), ...(patch[kind] ?? {}) };
    const kept: Partial<ChannelPrefs> = {};
    for (const channel of NOTIFICATION_CHANNELS) {
      const value = merged[channel];
      if (typeof value === 'boolean' && value !== DEFAULT_CHANNELS[kind][channel]) {
        kept[channel] = value;
      }
    }
    if (Object.keys(kept).length > 0) next[kind] = kept;
  }
  return next;
}

// ---------- Quiet hours ----------

const timeText = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const timeOfDaySchema = z
  .string()
  .trim()
  .regex(timeText, 'Use a time like 22:00');

export const minutesOf = (hhmm: string): number => {
  const m = timeText.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

/** Minutes since midnight on the wall clock of `timezone`. */
export function localMinutes(timezone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get('hour') % 24) * 60 + get('minute');
}

/**
 * Whether `now` falls inside the person's quiet hours. The window starts at `start` and ends
 * just before `end`, in the person's own time zone, and may cross midnight (22:00 to 07:00).
 * A window whose start equals its end, or one that is switched off, is never quiet.
 */
export function isQuietNow(quiet: QuietHours, now: Date): boolean {
  if (!quiet.enabled) return false;
  const start = minutesOf(quiet.start);
  const end = minutesOf(quiet.end);
  if (start === end) return false;
  const m = localMinutes(quiet.timezone, now);
  return start < end ? m >= start && m < end : m >= start || m < end;
}

/** When the current quiet window ends, or null when it is not quiet now. */
export function quietEndsAt(quiet: QuietHours, now: Date): Date | null {
  if (!isQuietNow(quiet, now)) return null;
  const m = localMinutes(quiet.timezone, now);
  const minutesLeft = (minutesOf(quiet.end) - m + 1440) % 1440;
  const minuteStart = Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(minuteStart + minutesLeft * 60_000);
}

// ---------- Digests ----------

/** The ISO week of a calendar date, as "2026-W51". */
export function isoWeekKey(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dayIndex = (d.getUTCDay() + 6) % 7; // Monday is 0
  d.setUTCDate(d.getUTCDate() - dayIndex + 3); // the Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const firstDayIndex = (firstThursday.getUTCDay() + 6) % 7;
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + firstDayIndex) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** One digest per person per period: the local date (daily) or the ISO week (weekly). */
export function digestPeriodKey(
  frequency: Exclude<DigestChoice, 'off'>,
  timezone: string,
  now: Date,
): string {
  const today = todayIn(timezone, now);
  return frequency === 'daily' ? today : isoWeekKey(today);
}

/**
 * Whether this period's digest may go out: from 08:00 local time on (daily), or from Monday
 * 08:00 on (weekly). "From" rather than "at", so a worker that was down, or quiet hours that
 * covered 08:00, still send it later in the same period.
 */
export function digestDue(
  frequency: Exclude<DigestChoice, 'off'>,
  timezone: string,
  now: Date,
): boolean {
  const afterHour = localMinutes(timezone, now) >= DIGEST_HOUR * 60;
  if (frequency === 'daily') return afterHour;
  return isoWeekday(todayIn(timezone, now)) > 1 || afterHour;
}

export type DigestItem = {
  kind: NotificationKind;
  summary: string;
  issueKey: string | null;
  issueTitle: string | null;
  href: string;
  createdAt: string;
};

export type DigestGroup = {
  kind: NotificationKind;
  label: string;
  total: number;
  items: DigestItem[];
  /** How many more of this kind are in the inbox than the digest lists. */
  more: number;
};

/** Groups unread items by kind, in the order of NOTIFICATION_KINDS, newest first inside a group. */
export function groupDigestItems(
  items: DigestItem[],
  perKind: number = DIGEST_ITEMS_PER_KIND,
): DigestGroup[] {
  const groups: DigestGroup[] = [];
  for (const kind of NOTIFICATION_KINDS) {
    const mine = items
      .filter((i) => i.kind === kind)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    if (mine.length === 0) continue;
    groups.push({
      kind,
      label: NOTIFICATION_KIND_LABELS[kind],
      total: mine.length,
      items: mine.slice(0, perKind),
      more: Math.max(0, mine.length - perKind),
    });
  }
  return groups;
}

// ---------- Deadline reminders ----------

export type ReminderState = 'due_today' | 'overdue';

/** `dueDate` and `today` are plain "YYYY-MM-DD" dates; `today` is the date in the organization's zone. */
export function reminderState(dueDate: string, today: string): ReminderState | null {
  if (dueDate === today) return 'due_today';
  return dueDate < today ? 'overdue' : null;
}

/** One reminder per issue per day, per person: the same key twice is the same reminder. */
export const reminderDedupeKey = (issueId: string, today: string) => `dl:${issueId}:${today}`;

/** Reminders go out once the organization's morning has started, so nobody is woken by one. */
export const reminderDue = (timezone: string, now: Date) =>
  localMinutes(timezone, now) >= REMINDER_HOUR * 60;

// ---------- Text ----------

export type NotificationData = {
  /** chat: where to open. */
  conversationId?: string;
  /** review: requested | approved | changes_requested. blocker: raised | resolved. */
  event?: string;
  from?: string | null;
  to?: string | null;
  /** time off */
  startDate?: string;
  endDate?: string;
  decision?: string;
  /** deadline_reminder */
  due?: ReminderState;
  dueDate?: string;
};

const who = (name: string | null) => name ?? 'Someone';

function dateRange(d: NotificationData) {
  if (!d.startDate) return '';
  return !d.endDate || d.endDate === d.startDate
    ? ` (${d.startDate})`
    : ` (${d.startDate} to ${d.endDate})`;
}

/** The one line shown in the inbox, in emails and in digests. No issue title: the caller adds it. */
export function summarizeNotification(
  kind: NotificationKind,
  data: NotificationData | null,
  actorName: string | null,
): string {
  const d = data ?? {};
  switch (kind) {
    case 'chat':
      if (d.event === 'mention') return `${who(actorName)} mentioned you in a chat`;
      if (d.event === 'reply') return `${who(actorName)} replied to your message`;
      return `${who(actorName)} sent you a message`;
    case 'mention':
      return `${who(actorName)} mentioned you in a comment`;
    case 'assignment':
      return `${who(actorName)} assigned this to you`;
    case 'status_change':
      return d.from && d.to
        ? `${who(actorName)} moved this from ${d.from} to ${d.to}`
        : `${who(actorName)} changed the status`;
    case 'comment':
      return `${who(actorName)} commented`;
    case 'review':
      if (d.event === 'approved') return `${who(actorName)} approved this`;
      if (d.event === 'changes_requested') return `${who(actorName)} asked for changes`;
      return `${who(actorName)} asked you to review this`;
    case 'blocker':
      return d.event === 'resolved'
        ? `${who(actorName)} resolved a blocker`
        : `${who(actorName)} raised a blocker`;
    case 'deadline_reminder':
      return d.due === 'overdue' ? `Overdue since ${d.dueDate ?? 'an earlier day'}` : 'Due today';
    case 'time_off_requested':
      return `${who(actorName)} asked for time off${dateRange(d)}`;
    case 'time_off_decided':
      return `${who(actorName)} ${d.decision === 'rejected' ? 'rejected' : 'approved'} your time off${dateRange(d)}`;
    case 'timer_autostopped':
      return 'Your timer was stopped automatically';
    case 'data_export':
      return 'Your data export failed. You can try again from Data export in settings';
    case 'import':
      return d.event === 'failed'
        ? 'Your CSV import stopped because of a problem'
        : d.event === 'canceled'
          ? 'Your CSV import was canceled'
          : d.event === 'completed_with_errors'
            ? 'Your CSV import finished, and some rows need a look'
            : 'Your CSV import finished';
    case 'recurring':
      return 'A recurring task you set up was paused';
  }
}

// ---------- API shapes ----------

export type NotificationDto = {
  id: string;
  kind: NotificationKind;
  summary: string;
  readAt: string | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
  issue: { key: string; title: string; projectName: string } | null;
  /** Path inside the web app, for example /w/acme/issues/WEB-12. */
  href: string;
};

export type NotificationPageDto = {
  items: NotificationDto[];
  page: number;
  pageSize: number;
  total: number;
  unread: number;
};

export type NotificationPreferencesDto = NotificationPreferences & {
  /** The person's time zone fallback, for the settings screen. */
  organizationTimezone: string;
};

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  filter: z.enum(['all', 'unread']).default('all'),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

const channelPatchSchema = z
  .object({ inApp: z.boolean().optional(), email: z.boolean().optional() })
  .strict();

export const updateNotificationPreferencesSchema = z
  .object({
    kinds: z.record(z.enum(NOTIFICATION_KINDS), channelPatchSchema).optional(),
    quietHours: z
      .object({
        enabled: z.boolean(),
        start: timeOfDaySchema,
        end: timeOfDaySchema,
        timezone: timezoneSchema,
      })
      .refine((q) => !q.enabled || q.start !== q.end, {
        path: ['end'],
        message: 'Quiet hours need different start and end times',
      })
      .optional(),
    digest: z.enum(DIGEST_CHOICES).optional(),
  })
  .refine((v) => v.kinds !== undefined || v.quietHours !== undefined || v.digest !== undefined, {
    message: 'Nothing to change',
  });
export type UpdateNotificationPreferencesInput = z.infer<typeof updateNotificationPreferencesSchema>;

/** The link in an email carries this. Possessing it is the credential, like an invitation. */
export const unsubscribeSchema = z.object({
  token: z.string().trim().min(20, 'This link is not valid').max(200, 'This link is not valid'),
});
export type UnsubscribeInput = z.infer<typeof unsubscribeSchema>;

/** What an unsubscribe changed: one kind, or the digest. */
export type UnsubscribeResultDto = { target: NotificationKind | 'digest'; label: string };

/** The socket events the server sends. */
export const SOCKET_EVENT_NEW_NOTIFICATION = 'notification:new';
export const SOCKET_EVENT_UNREAD_COUNT = 'notification:unread';
export type SocketNewNotification = { organizationId: string; notification: NotificationDto };
export type SocketUnreadCount = { organizationId: string; unread: number };

// ---------- Outbox event contract ----------
//
// Phase 9 writes the events marked "Phase 9"; Phase 8B writes the others. Names and fields are
// shared by both branches: do not rename them. Ids named `...Id` or `...Ids` are organization
// member ids (not user ids) unless the field says otherwise. The organization of an event is
// the `organizationId` column of its outbox row, and that column wins over the payload.

export const OUTBOX_COMMENT_CREATED = 'comment.created';
export const OUTBOX_MENTION_CREATED = 'mention.created';
export const OUTBOX_ISSUE_ASSIGNED = 'issue.assigned';
export const OUTBOX_TIME_OFF_REQUESTED = 'time_off.requested';
export const OUTBOX_TIME_OFF_DECIDED = 'time_off.decided';
// The Phase 9 event names (OUTBOX_REVIEW_*, OUTBOX_BLOCKER_*, OUTBOX_TIMER_AUTOSTOPPED) live in accountability.ts.

const id = z.string().min(1).max(36);
const idList = z.array(id).max(500);
/** Phase 7 wrote `actorUserId` (a user id); the contract says `actorId` (a member id). Both work. */
const actor = { actorId: id.nullish(), actorUserId: id.nullish() };

/** The Phase 7 payload. Only the fields a notification needs are read. */
export const issueStatusChangedEventSchema = z.object({
  issueId: id,
  ...actor,
  from: z.object({ name: z.string().max(200) }),
  to: z.object({ name: z.string().max(200) }),
});

export const commentCreatedEventSchema = z.object({
  organizationId: id,
  issueId: id,
  ...actor,
  commentId: id,
  mentionedIds: idList.default([]),
});
export const mentionCreatedEventSchema = z.object({
  organizationId: id,
  issueId: id,
  ...actor,
  commentId: id,
  mentionedIds: idList,
});
export const issueAssignedEventSchema = z.object({
  organizationId: id,
  issueId: id,
  ...actor,
  fromId: id.nullish(),
  toId: id.nullish(),
});
export const timeOffRequestedEventSchema = z.object({
  organizationId: id,
  ...actor,
  entryId: id,
  memberId: id,
  approverIds: idList,
  startDate: z.string().max(10),
  endDate: z.string().max(10),
});
export const timeOffDecidedEventSchema = z.object({
  organizationId: id,
  ...actor,
  entryId: id,
  memberId: id,
  decision: z.enum(['approved', 'rejected']),
  startDate: z.string().max(10),
  endDate: z.string().max(10),
});
const issueEvent = { organizationId: id, issueId: id, ...actor };
export const reviewRequestedEventSchema = z.object({ ...issueEvent, reviewerIds: idList });
export const reviewDecidedEventSchema = z.object({ ...issueEvent, reviewId: id.nullish() });
export const blockerEventSchema = z.object({ ...issueEvent, blockerId: id.nullish() });
export const timerAutostoppedEventSchema = z.object({
  ...issueEvent,
  memberId: id,
  workLogId: id.nullish(),
});

export type CommentCreatedEvent = z.infer<typeof commentCreatedEventSchema>;
export type MentionCreatedEvent = z.infer<typeof mentionCreatedEventSchema>;
export type IssueAssignedEvent = z.infer<typeof issueAssignedEventSchema>;
export type TimeOffRequestedEvent = z.infer<typeof timeOffRequestedEventSchema>;
export type TimeOffDecidedEvent = z.infer<typeof timeOffDecidedEventSchema>;