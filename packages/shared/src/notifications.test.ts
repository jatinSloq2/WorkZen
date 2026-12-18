import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHANNELS,
  NOTIFICATION_KINDS,
  digestDue,
  digestPeriodKey,
  groupDigestItems,
  isQuietNow,
  isoWeekKey,
  mergeKindOverrides,
  quietEndsAt,
  reminderDedupeKey,
  reminderDue,
  reminderState,
  resolveChannels,
  resolvePreferences,
  summarizeNotification,
  updateNotificationPreferencesSchema,
  type DigestItem,
  type QuietHours,
} from './notifications';

const quiet = (over: Partial<QuietHours> = {}): QuietHours => ({
  enabled: true,
  start: '22:00',
  end: '07:00',
  timezone: 'UTC',
  ...over,
});
const at = (iso: string) => new Date(iso);

describe('quiet hours', () => {
  it('crosses midnight: late evening and early morning are quiet, daytime is not', () => {
    const q = quiet();
    expect(isQuietNow(q, at('2026-12-17T22:00:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-17T23:59:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-18T00:30:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-18T06:59:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-18T07:00:00Z'))).toBe(false); // the end is not quiet
    expect(isQuietNow(q, at('2026-12-17T12:00:00Z'))).toBe(false);
    expect(isQuietNow(q, at('2026-12-17T21:59:00Z'))).toBe(false);
  });

  it('works inside one day', () => {
    const q = quiet({ start: '13:00', end: '15:00' });
    expect(isQuietNow(q, at('2026-12-17T12:59:00Z'))).toBe(false);
    expect(isQuietNow(q, at('2026-12-17T13:00:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-17T14:59:00Z'))).toBe(true);
    expect(isQuietNow(q, at('2026-12-17T15:00:00Z'))).toBe(false);
  });

  it('reads the window in the person\'s own time zone', () => {
    // 17:00 UTC is 22:30 in Kolkata (quiet) and 12:00 in New York (not quiet).
    const now = at('2026-12-17T17:00:00Z');
    expect(isQuietNow(quiet({ timezone: 'Asia/Kolkata' }), now)).toBe(true);
    expect(isQuietNow(quiet({ timezone: 'America/New_York' }), now)).toBe(false);
    // 07:00 in New York (winter, UTC-5) is 12:00 UTC: the window has just ended.
    const ny = quiet({ timezone: 'America/New_York' });
    expect(isQuietNow(ny, at('2026-12-17T11:59:00Z'))).toBe(true);
    expect(isQuietNow(ny, at('2026-12-17T12:00:00Z'))).toBe(false);
  });

  it('is never quiet when off, or when start equals end', () => {
    const now = at('2026-12-17T23:00:00Z');
    expect(isQuietNow(quiet({ enabled: false }), now)).toBe(false);
    expect(isQuietNow(quiet({ start: '09:00', end: '09:00' }), now)).toBe(false);
  });

  it('says when the quiet window ends, across midnight and in another zone', () => {
    expect(quietEndsAt(quiet(), at('2026-12-17T23:30:00Z'))).toEqual(at('2026-12-18T07:00:00Z'));
    expect(quietEndsAt(quiet(), at('2026-12-18T02:10:30Z'))).toEqual(at('2026-12-18T07:00:00Z'));
    // 22:30 in Kolkata ends at 07:00 Kolkata, which is 01:30 UTC the next day.
    expect(quietEndsAt(quiet({ timezone: 'Asia/Kolkata' }), at('2026-12-17T17:00:00Z'))).toEqual(
      at('2026-12-18T01:30:00Z'),
    );
    expect(quietEndsAt(quiet(), at('2026-12-17T12:00:00Z'))).toBeNull();
  });
});

describe('preference resolution', () => {
  it('gives the defaults, quiet hours off, no digest, when nothing is stored', () => {
    const p = resolvePreferences(null, 'Europe/Berlin');
    for (const kind of NOTIFICATION_KINDS) expect(p.kinds[kind]).toEqual(DEFAULT_CHANNELS[kind]);
    expect(p.quietHours).toMatchObject({ enabled: false, timezone: 'Europe/Berlin' });
    expect(p.digest).toBe('off');
  });

  it('is quiet by default: only action-needed kinds are emailed', () => {
    expect(DEFAULT_CHANNELS.mention.email).toBe(true);
    expect(DEFAULT_CHANNELS.status_change.email).toBe(false);
    expect(DEFAULT_CHANNELS.comment.email).toBe(false);
    for (const kind of NOTIFICATION_KINDS) expect(DEFAULT_CHANNELS[kind].inApp).toBe(true);
  });

  it('puts the person\'s changes on top of the defaults, one channel at a time', () => {
    const p = resolvePreferences(
      {
        kinds: { mention: { email: false }, comment: { inApp: false, email: true } },
        quietEnabled: true,
        quietStart: '21:00',
        quietEnd: '06:30',
        timezone: 'Asia/Kolkata',
        digest: 'weekly',
      },
      'UTC',
    );
    expect(resolveChannels(p, 'mention')).toEqual({ inApp: true, email: false });
    expect(resolveChannels(p, 'comment')).toEqual({ inApp: false, email: true });
    expect(resolveChannels(p, 'assignment')).toEqual(DEFAULT_CHANNELS.assignment);
    expect(p.quietHours).toEqual({ enabled: true, start: '21:00', end: '06:30', timezone: 'Asia/Kolkata' });
    expect(p.digest).toBe('weekly');
  });

  it('stores only what differs from the default', () => {
    const next = mergeKindOverrides({ mention: { email: false } }, { mention: { email: true }, comment: { email: true } });
    expect(next).toEqual({ comment: { email: true } });
  });

  it('validates an update', () => {
    expect(updateNotificationPreferencesSchema.safeParse({}).success).toBe(false);
    expect(updateNotificationPreferencesSchema.safeParse({ digest: 'hourly' }).success).toBe(false);
    expect(updateNotificationPreferencesSchema.safeParse({ kinds: { nope: { email: true } } }).success).toBe(false);
    expect(
      updateNotificationPreferencesSchema.safeParse({
        quietHours: { enabled: true, start: '22:00', end: '22:00', timezone: 'UTC' },
      }).success,
    ).toBe(false);
    expect(
      updateNotificationPreferencesSchema.safeParse({
        quietHours: { enabled: true, start: '25:00', end: '07:00', timezone: 'UTC' },
      }).success,
    ).toBe(false);
    expect(
      updateNotificationPreferencesSchema.safeParse({ kinds: { mention: { email: false } }, digest: 'daily' }).success,
    ).toBe(true);
  });
});

describe('digests', () => {
  const item = (kind: DigestItem['kind'], n: number): DigestItem => ({
    kind,
    summary: `${kind} ${n}`,
    issueKey: `WEB-${n}`,
    issueTitle: `Issue ${n}`,
    href: `/w/acme/issues/WEB-${n}`,
    createdAt: new Date(Date.UTC(2026, 11, 17, 8, n)).toISOString(),
  });

  it('groups by kind in the fixed order, newest first', () => {
    const groups = groupDigestItems([item('comment', 1), item('mention', 2), item('comment', 3), item('assignment', 4)]);
    expect(groups.map((g) => g.kind)).toEqual(['mention', 'assignment', 'comment']);
    expect(groups[2]!.items.map((i) => i.issueKey)).toEqual(['WEB-3', 'WEB-1']);
    expect(groups[2]!.total).toBe(2);
  });

  it('caps each group and counts the rest', () => {
    const many = Array.from({ length: 14 }, (_, i) => item('comment', i + 1));
    const [g] = groupDigestItems(many, 10);
    expect(g!.items).toHaveLength(10);
    expect(g!.more).toBe(4);
    expect(g!.total).toBe(14);
  });

  it('has no groups for no items, so an empty digest can be skipped', () => {
    expect(groupDigestItems([])).toEqual([]);
  });

  it('names ISO weeks, including the 53rd week of 2026', () => {
    expect(isoWeekKey('2026-12-17')).toBe('2026-W51');
    expect(isoWeekKey('2026-12-28')).toBe('2026-W53');
    expect(isoWeekKey('2027-01-03')).toBe('2026-W53');
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01');
  });

  it('keys a period by the person\'s local date', () => {
    // 20:00 UTC on the 17th is already the 18th in Kolkata.
    const now = at('2026-12-17T20:00:00Z');
    expect(digestPeriodKey('daily', 'UTC', now)).toBe('2026-12-17');
    expect(digestPeriodKey('daily', 'Asia/Kolkata', now)).toBe('2026-12-18');
    expect(digestPeriodKey('weekly', 'UTC', now)).toBe('2026-W51');
  });

  it('is due from 08:00 local (daily) and from Monday 08:00 (weekly)', () => {
    expect(digestDue('daily', 'UTC', at('2026-12-17T07:59:00Z'))).toBe(false);
    expect(digestDue('daily', 'UTC', at('2026-12-17T08:00:00Z'))).toBe(true);
    expect(digestDue('weekly', 'UTC', at('2026-12-14T07:00:00Z'))).toBe(false); // Monday early
    expect(digestDue('weekly', 'UTC', at('2026-12-14T08:00:00Z'))).toBe(true);
    expect(digestDue('weekly', 'UTC', at('2026-12-17T03:00:00Z'))).toBe(true); // later in the week
  });
});

describe('deadline reminders', () => {
  it('is due today, overdue, or not yet', () => {
    expect(reminderState('2026-12-17', '2026-12-17')).toBe('due_today');
    expect(reminderState('2026-12-10', '2026-12-17')).toBe('overdue');
    expect(reminderState('2026-12-18', '2026-12-17')).toBeNull();
  });

  it('has one key per issue per day, and a new key the next day', () => {
    expect(reminderDedupeKey('i1', '2026-12-17')).toBe(reminderDedupeKey('i1', '2026-12-17'));
    expect(reminderDedupeKey('i1', '2026-12-17')).not.toBe(reminderDedupeKey('i1', '2026-12-18'));
    expect(reminderDedupeKey('i1', '2026-12-17')).not.toBe(reminderDedupeKey('i2', '2026-12-17'));
  });

  it('waits for the organization\'s morning', () => {
    expect(reminderDue('Asia/Kolkata', at('2026-12-17T02:00:00Z'))).toBe(false); // 07:30 there
    expect(reminderDue('Asia/Kolkata', at('2026-12-17T02:30:00Z'))).toBe(true); // 08:00 there
  });
});

describe('summaries', () => {
  it('writes one plain line per kind', () => {
    expect(summarizeNotification('mention', null, 'Ada')).toBe('Ada mentioned you in a comment');
    expect(summarizeNotification('status_change', { from: 'To Do', to: 'Done' }, 'Ada')).toBe(
      'Ada moved this from To Do to Done',
    );
    expect(summarizeNotification('deadline_reminder', { due: 'due_today' }, null)).toBe('Due today');
    expect(
      summarizeNotification('time_off_decided', { decision: 'rejected', startDate: '2026-12-20', endDate: '2026-12-22' }, 'Mia'),
    ).toBe('Mia rejected your time off (2026-12-20 to 2026-12-22)');
    for (const kind of NOTIFICATION_KINDS) expect(summarizeNotification(kind, null, null).length).toBeGreaterThan(0);
  });
});
