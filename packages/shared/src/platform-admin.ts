import { z } from 'zod';

// Platform admin (first version). Everything here is counts and metadata. Nothing in these types
// can carry a customer's content: no issue, comment, description, attachment, file name or custom
// field value, and no member name beyond the owner's name and email.

export const PLATFORM_REASON_MIN = 10;
export const PLATFORM_REASON_MAX = 300;
export const PLATFORM_PAGE_SIZE = 25;
export const PLATFORM_MAX_PAGE_SIZE = 100;
export const PLATFORM_SEARCH_MAX = 100;
/** Failed jobs listed per queue, and characters of an error message shown. */
export const PLATFORM_FAILED_JOBS = 20;
export const PLATFORM_ERROR_CHARS = 200;
/** Last audit entries on an organization's detail page. */
export const PLATFORM_DETAIL_AUDIT = 20;
/** A staff member's idle limit. Past it the session is revoked and they sign in again. */
export const PLATFORM_STAFF_IDLE_MINUTES = 120;
/** `org.viewed` is written once per staff, organization and hour. */
export const PLATFORM_VIEW_AUDIT_MINUTES = 60;
/** Requests a staff member may make per minute, across all platform endpoints. */
export const PLATFORM_RATE_PER_MINUTE = 120;
export const PLATFORM_USAGE_DAYS = 90;

export const PLATFORM_AUDIT_ACTIONS = {
  'mail.connected': 'Connected the email account',
  'mail.disconnected': 'Disconnected the email account',
  'org.viewed': 'Opened an organization',
  'org.suspended': 'Suspended an organization',
  'org.reactivated': 'Reactivated an organization',
  // Written by the staff command (scripts/platform-staff.ts), never by an endpoint.
  'staff.created': 'Staff member created',
  'staff.disabled': 'Staff member disabled',
  'staff.enabled': 'Staff member re-enabled',
} as const;
export type PlatformAuditAction = keyof typeof PLATFORM_AUDIT_ACTIONS;

/** Outbox events written by suspension. Their handler is in the platform-admin module. */
export const OUTBOX_PLATFORM_ORG_SUSPENDED = 'platform.org_suspended';
export const OUTBOX_PLATFORM_ORG_REACTIVATED = 'platform.org_reactivated';

export const ORG_SUSPENDED_CODE = 'ORG_SUSPENDED';

/** Plain text, trimmed. Never rendered as HTML. */
const reason = z
  .string({ required_error: 'Give a reason', invalid_type_error: 'Give a reason' })
  .trim()
  .min(PLATFORM_REASON_MIN, `The reason needs at least ${PLATFORM_REASON_MIN} characters`)
  .max(PLATFORM_REASON_MAX, `The reason can have at most ${PLATFORM_REASON_MAX} characters`);

/** Body of both suspend and reactivate: both are recorded with the reason. */
export const platformReasonBodySchema = z.object({ reason }).strict();
export type PlatformReasonBody = z.infer<typeof platformReasonBodySchema>;

const page = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSize = z.coerce.number().int().min(1).max(PLATFORM_MAX_PAGE_SIZE).default(PLATFORM_PAGE_SIZE);

export const platformOrgListQuerySchema = z
  .object({
    q: z.string().trim().max(PLATFORM_SEARCH_MAX).optional(),
    status: z.enum(['active', 'suspended']).optional(),
    page,
    pageSize,
  })
  .strict();
export type PlatformOrgListQuery = z.infer<typeof platformOrgListQuerySchema>;

export const platformAuditQuerySchema = z.object({ page, pageSize }).strict();
export type PlatformAuditQuery = z.infer<typeof platformAuditQuerySchema>;

// ---------- Responses ----------

export type PlatformMeDto = { email: string; name: string; role: 'viewer' | 'operator'; canSuspend: boolean };

export type PlatformOrgStatus = 'active' | 'suspended';

export type PlatformOrgRowDto = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  owner: { name: string; email: string } | null;
  memberCount: number;
  projectCount: number;
  issueCount: number;
  /** The latest of the newest session of any member and the newest entry in the workspace's audit log. */
  lastActivityAt: string | null;
  status: PlatformOrgStatus;
};

export type PlatformAuditEntryDto = {
  id: string;
  staffEmail: string;
  action: string;
  organizationId: string | null;
  organizationName: string | null;
  reason: string | null;
  createdAt: string;
};

export type PlatformOrgDetailDto = PlatformOrgRowDto & {
  storageBytes: number;
  suspendedAt: string | null;
  suspendedReason: string | null;
  recentAudit: PlatformAuditEntryDto[];
};

export type PlatformPageDto<T> = { items: T[]; total: number; page: number; pageSize: number };

export type PlatformQueueDto = {
  name: string;
  counts: { waiting: number; active: number; delayed: number; failed: number };
  /** Newest first. The error is cut to PLATFORM_ERROR_CHARS; job data is never read. */
  failed: { name: string; at: string | null; attempts: number; error: string }[];
};

export type PlatformHealthDto = {
  checkedAt: string;
  queues: PlatformQueueDto[];
  /** There is no worker heartbeat. The age of the newest completed job (any queue) stands in for it. */
  worker: { heartbeat: 'none'; lastCompletedAt: string | null; lastCompletedAgeSeconds: number | null };
  /** `outbox_events` has no failed state: pending is rows not yet processed. */
  outbox: { pending: number; pendingOlderThanFiveMinutes: number };
  emailDeliveries: { pending: number; failed: number };
  database: { ok: boolean };
  redis: { ok: boolean };
};

export type PlatformUsageDto = {
  generatedAt: string;
  signupsPerDay: { date: string; count: number }[];
  /** Weeks start on Monday. */
  signupsPerWeek: { weekStart: string; count: number }[];
  /** Organizations with a session or a workspace audit entry in the last 7 / 30 days. */
  activeOrganizations: { last7Days: number; last30Days: number };
  totals: { organizations: number; users: number; projects: number; issues: number; storageBytes: number };
};

/** What a workspace member sees instead of the workspace while it is suspended. */
export const ORG_SUSPENDED_MESSAGE =
  'This workspace is suspended. Contact the workspace owner or support. Owners can still export their data.';
