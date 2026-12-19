import { describe, expect, it } from 'vitest';
import {
  AUDIT_RETENTION_MIN_DAYS,
  auditExportQuerySchema,
  auditListQuerySchema,
  auditRetentionSchema,
  dayRangeInZone,
  retentionCutoff,
  startOfDayInZone,
  twoFactorLoginSchema,
} from './security';

describe('retentionCutoff', () => {
  const now = new Date('2027-06-01T12:00:00.000Z');

  it('keeps everything when the setting is forever', () => {
    expect(retentionCutoff(null, now)).toBeNull();
  });

  it('is exactly N days before now', () => {
    expect(retentionCutoff(365, now)?.toISOString()).toBe('2026-06-01T12:00:00.000Z');
    expect(retentionCutoff(730, now)?.toISOString()).toBe('2025-06-01T12:00:00.000Z');
  });

  it('refuses a value below the minimum rather than deleting too much', () => {
    expect(retentionCutoff(30, now)).toBeNull();
    expect(retentionCutoff(0, now)).toBeNull();
    expect(retentionCutoff(Number.NaN, now)).toBeNull();
  });
});

describe('auditRetentionSchema', () => {
  it('accepts forever and 365 days or more', () => {
    expect(auditRetentionSchema.safeParse({ days: null }).success).toBe(true);
    expect(auditRetentionSchema.safeParse({ days: AUDIT_RETENTION_MIN_DAYS }).success).toBe(true);
    expect(auditRetentionSchema.safeParse({ days: 1000 }).success).toBe(true);
  });

  it('rejects less than 365, fractions, text and a missing value', () => {
    expect(auditRetentionSchema.safeParse({ days: 364 }).success).toBe(false);
    expect(auditRetentionSchema.safeParse({ days: 400.5 }).success).toBe(false);
    expect(auditRetentionSchema.safeParse({ days: '400' }).success).toBe(false);
    expect(auditRetentionSchema.safeParse({}).success).toBe(false);
  });
});

describe('time zone days', () => {
  it('starts a day at UTC midnight in UTC', () => {
    expect(startOfDayInZone('2027-03-10', 'UTC').toISOString()).toBe('2027-03-10T00:00:00.000Z');
  });

  it('starts a day earlier in UTC for zones ahead of it', () => {
    expect(startOfDayInZone('2027-03-10', 'Asia/Kolkata').toISOString()).toBe(
      '2027-03-09T18:30:00.000Z',
    );
  });

  it('follows daylight saving', () => {
    // New York is UTC-5 before 14 March 2027 and UTC-4 after.
    expect(startOfDayInZone('2027-03-13', 'America/New_York').toISOString()).toBe(
      '2027-03-13T05:00:00.000Z',
    );
    expect(startOfDayInZone('2027-03-15', 'America/New_York').toISOString()).toBe(
      '2027-03-15T04:00:00.000Z',
    );
  });

  it('includes the whole last day and leaves open ends open', () => {
    const { start, end } = dayRangeInZone({ from: '2027-01-01', to: '2027-01-31' }, 'UTC');
    expect(start?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(end?.toISOString()).toBe('2027-02-01T00:00:00.000Z');
    expect(dayRangeInZone({}, 'UTC')).toEqual({ start: null, end: null });
  });
});

describe('audit query schemas', () => {
  it('rejects a backwards range and a made-up date', () => {
    expect(auditListQuerySchema.safeParse({ from: '2027-02-01', to: '2027-01-01' }).success).toBe(
      false,
    );
    expect(auditExportQuerySchema.safeParse({ from: '2027-02-30x' }).success).toBe(false);
    expect(auditExportQuerySchema.safeParse({ from: '2027-13-40' }).success).toBe(false);
  });

  it('defaults paging and accepts every filter', () => {
    const parsed = auditListQuerySchema.parse({ action: 'issue.created', resourceType: 'issue' });
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(25);
    expect(auditListQuerySchema.safeParse({ resourceType: 'nonsense' }).success).toBe(false);
  });
});

describe('twoFactorLoginSchema', () => {
  it('needs a challenge token and a code', () => {
    expect(twoFactorLoginSchema.safeParse({ code: '123456' }).success).toBe(false);
    expect(
      twoFactorLoginSchema.safeParse({ challengeToken: 'x'.repeat(40), code: '123456' }).success,
    ).toBe(true);
  });
});
