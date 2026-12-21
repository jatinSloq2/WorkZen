import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from './auth';

// Phase 13A: security and admin. Schemas, limits and pure helpers shared by the API and the web app.

// ---------- Two-factor authentication ----------

export const TWO_FACTOR_PERIOD_SECONDS = 30;
export const TWO_FACTOR_DIGITS = 6;
export const RECOVERY_CODE_COUNT = 10;
/** How long a sign-in challenge lives after a correct password. */
export const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 5 * 60;
/** Wrong or reused codes allowed per challenge, and per person before a lock. */
export const TWO_FACTOR_MAX_ATTEMPTS = 5;
export const TWO_FACTOR_LOCK_MINUTES = 15;

const passwordField = z
  .string({ required_error: 'Enter your password' })
  .min(1, 'Enter your password')
  .max(PASSWORD_MAX_LENGTH);

/** A 6-digit authenticator code or a recovery code. Spaces and dashes are allowed. */
export const twoFactorCodeSchema = z
  .string({ required_error: 'Enter a code' })
  .trim()
  .min(6, 'Enter the 6-digit code from your app')
  .max(24, 'That code is too long');

export const twoFactorEnrollSchema = z.object({ password: passwordField });
export const twoFactorConfirmSchema = z.object({ code: twoFactorCodeSchema });
export const twoFactorLoginSchema = z.object({
  challengeToken: z.string({ required_error: 'Sign in again' }).min(20).max(200),
  code: twoFactorCodeSchema,
});
export const twoFactorDisableSchema = z.object({ password: passwordField, code: twoFactorCodeSchema });
export const regenerateRecoveryCodesSchema = z.object({
  password: passwordField,
  code: twoFactorCodeSchema,
});

export type TwoFactorEnrollInput = z.infer<typeof twoFactorEnrollSchema>;
export type TwoFactorConfirmInput = z.infer<typeof twoFactorConfirmSchema>;
export type TwoFactorLoginInput = z.infer<typeof twoFactorLoginSchema>;
export type TwoFactorDisableInput = z.infer<typeof twoFactorDisableSchema>;
export type RegenerateRecoveryCodesInput = z.infer<typeof regenerateRecoveryCodesSchema>;

export type TwoFactorStatusDto = {
  enabled: boolean;
  /** An enrolment was started but not confirmed. */
  pending: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
};

export type TwoFactorEnrollmentDto = {
  /** The manual key, base32, shown once during enrolment. */
  secret: string;
  /** The otpauth:// link the QR code encodes. */
  otpauthUri: string;
  issuer: string;
  accountName: string;
};

export type RecoveryCodesDto = { recoveryCodes: string[] };

/** What login answers when a correct password still needs a second factor. */
export type TwoFactorChallengeDto = {
  twoFactorRequired: true;
  challengeToken: string;
  expiresAt: string;
};

// ---------- Sessions ----------

export type SessionDto = {
  id: string;
  /** For example "Chrome on Windows". */
  device: string;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
};

// ---------- Audit log: filters, export, retention ----------

export const AUDIT_EXPORT_MAX_ROWS = 100_000;
export const AUDIT_RETENTION_MIN_DAYS = 365;
export const AUDIT_RETENTION_MAX_DAYS = 36_500;

export const ACTIVITY_RESOURCE_TYPES = [
  'organization',
  'member',
  'invitation',
  'department',
  'team',
  'profile',
  'capacity',
  'project',
  'milestone',
  'issue',
  'label',
  'custom_field',
  'comment',
  'attachment',
  'holiday_calendar',
  'holiday',
  'time_off',
  'issue_template',
  'project_template',
  'recurring_rule',
] as const;
export type ActivityResourceType = (typeof ACTIVITY_RESOURCE_TYPES)[number];

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-05-31')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Enter a real date');

const pageSchema = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(25);

const auditFilters = {
  /** First day, in the workspace time zone. */
  from: calendarDate.optional(),
  /** Last day, in the workspace time zone, included. */
  to: calendarDate.optional(),
  actorId: z.string().uuid().optional(),
  action: z.string().trim().max(64).optional(),
  resourceType: z.enum(ACTIVITY_RESOURCE_TYPES).optional(),
};

const fromBeforeTo = (v: { from?: string; to?: string }) => !v.from || !v.to || v.from <= v.to;
const rangeMessage = { message: 'The first day must not be after the last day', path: ['to'] };

export const auditListQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, ...auditFilters })
  .refine(fromBeforeTo, rangeMessage);
export const auditExportQuerySchema = z.object(auditFilters).refine(fromBeforeTo, rangeMessage);

export type AuditListQuery = z.infer<typeof auditListQuerySchema>;
export type AuditExportQuery = z.infer<typeof auditExportQuerySchema>;

/** `days: null` keeps entries forever. */
export const auditRetentionSchema = z.object({
  days: z
    .number({ invalid_type_error: 'Enter a number of days' })
    .int('Enter a whole number of days')
    .min(AUDIT_RETENTION_MIN_DAYS, `Keep entries for at least ${AUDIT_RETENTION_MIN_DAYS} days`)
    .max(AUDIT_RETENTION_MAX_DAYS, `Use ${AUDIT_RETENTION_MAX_DAYS} days or fewer`)
    .nullable(),
});
export type AuditRetentionInput = z.infer<typeof auditRetentionSchema>;
export type AuditRetentionDto = { days: number | null; minDays: number };

/** Entries created before this moment are past retention. Null means keep forever. */
export function retentionCutoff(days: number | null, now: Date): Date | null {
  if (days === null || !Number.isFinite(days) || days < AUDIT_RETENTION_MIN_DAYS) return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

// ---------- Calendar days in a time zone ----------

function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - utcMs;
}

/** The instant a calendar day (YYYY-MM-DD) starts in the given IANA time zone. */
export function startOfDayInZone(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wallClockAsUtc = Date.UTC(y, m - 1, d);
  let guess = wallClockAsUtc - zoneOffsetMs(wallClockAsUtc, timeZone);
  // The offset can differ at the guessed instant (daylight saving), so settle it once more.
  guess = wallClockAsUtc - zoneOffsetMs(guess, timeZone);
  return new Date(guess);
}

/** [start, end) of a from/to range of calendar days, in the zone. Either side may be open. */
export function dayRangeInZone(
  range: { from?: string; to?: string },
  timeZone: string,
): { start: Date | null; end: Date | null } {
  const start = range.from ? startOfDayInZone(range.from, timeZone) : null;
  let end: Date | null = null;
  if (range.to) {
    const next = new Date(Date.parse(`${range.to}T00:00:00Z`) + 24 * 60 * 60 * 1000);
    end = startOfDayInZone(next.toISOString().slice(0, 10), timeZone);
  }
  return { start, end };
}
