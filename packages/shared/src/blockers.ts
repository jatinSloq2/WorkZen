import { z } from 'zod';
import type { MemberRefDto } from './accountability';
import type { IssueStatusDto } from './issues';

/**
 * Blockers (Phase 9). A blocker is a row, not a status. An issue is "blocked" while it has at
 * least one open blocker, and a blocked issue cannot move FORWARD (it may move backward).
 */

export const BLOCKER_REASON_MAX = 1000;
export const BLOCKER_NOTE_MAX = 1000;
/** A sanity limit, so one issue cannot collect thousands of open blockers. */
export const MAX_OPEN_BLOCKERS_PER_ISSUE = 20;
/** The dashboard reads at most this many blockers in one go. */
export const MAX_BLOCKER_ROWS = 2000;

export const raiseBlockerSchema = z.object({
  reason: z
    .string({ required_error: 'Say what is blocking this' })
    .trim()
    .min(3, 'Say what is blocking this')
    .max(BLOCKER_REASON_MAX, `Use ${BLOCKER_REASON_MAX} characters or fewer`),
  /** Optional: the issue that is in the way. */
  blockingIssueId: z.string().uuid('Choose an issue').nullable().optional(),
});
export type RaiseBlockerInput = z.infer<typeof raiseBlockerSchema>;

export const resolveBlockerSchema = z.object({
  note: z
    .string({ required_error: 'Say how it was resolved' })
    .trim()
    .min(2, 'Say how it was resolved')
    .max(BLOCKER_NOTE_MAX, `Use ${BLOCKER_NOTE_MAX} characters or fewer`),
});
export type ResolveBlockerInput = z.infer<typeof resolveBlockerSchema>;

export const BLOCKER_GROUPS = ['project', 'person'] as const;
export type BlockerGroup = (typeof BLOCKER_GROUPS)[number];

export const BLOCKER_STATES = ['open', 'resolved', 'all'] as const;
export type BlockerState = (typeof BLOCKER_STATES)[number];

/**
 * Dashboard filters. `assigneeId` is the person whose issue is blocked ("none" for unassigned
 * issues). `minAgeDays` keeps blockers that have been open at least that long.
 */
export const blockerFilterSchema = z.object({
  state: z.enum(BLOCKER_STATES).default('open'),
  projectId: z.string().uuid().optional(),
  assigneeId: z.union([z.literal('none'), z.string().uuid()]).optional(),
  raisedById: z.string().uuid().optional(),
  minAgeDays: z.coerce.number().int().min(0).max(3650).optional(),
});
export type BlockerFilter = z.infer<typeof blockerFilterSchema>;

export const blockerSummaryQuerySchema = blockerFilterSchema.extend({
  groupBy: z.enum(BLOCKER_GROUPS).default('project'),
});
export type BlockerSummaryQuery = z.infer<typeof blockerSummaryQuerySchema>;

export const blockerListQuerySchema = blockerFilterSchema.extend({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type BlockerListQuery = z.infer<typeof blockerListQuerySchema>;

// ---------- Age ----------

export const HOUR_MS = 3_600_000;

/** Whole hours a blocker has been open (or was open, if it is resolved: pass the end). */
export function ageHours(raisedAt: Date | string, until: Date | string): number {
  const ms = new Date(until).getTime() - new Date(raisedAt).getTime();
  return ms <= 0 ? 0 : Math.floor(ms / HOUR_MS);
}

/** "3 days", "5 hours", "under an hour". Plain words, no colours, so it reads the same everywhere. */
export function formatAge(hours: number): string {
  if (hours < 1) return 'under an hour';
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

// ---------- Responses ----------

export type BlockerIssueDto = {
  id: string;
  key: string;
  title: string;
  project: { id: string; key: string; name: string };
  status: IssueStatusDto;
  assignee: MemberRefDto | null;
};

export type BlockerDto = {
  id: string;
  issue: BlockerIssueDto;
  reason: string;
  raisedBy: MemberRefDto | null;
  raisedAt: string;
  /** Hours open so far, or until it was resolved. */
  ageHours: number;
  /** The issue that is in the way, if one was named and the viewer may see it. */
  blockingIssue: { id: string; key: string; title: string; status: IssueStatusDto } | null;
  resolvedBy: MemberRefDto | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  canResolve: boolean;
};

export type IssueBlockersDto = {
  /** True while at least one blocker is open. Derived, never stored. */
  blocked: boolean;
  openCount: number;
  /** Open ones first (oldest first), then resolved ones (newest first). */
  blockers: BlockerDto[];
  canRaise: boolean;
};

export type BlockerGroupDto = {
  /** The project or person id, or "none" for unassigned work. */
  key: string;
  label: string;
  openCount: number;
  oldestAgeHours: number | null;
};

export type BlockerSummaryDto = {
  groupBy: BlockerGroup;
  /** Alphabetical by label. Never ordered by count: this view finds stuck work, it ranks nobody. */
  groups: BlockerGroupDto[];
  openTotal: number;
};

export type BlockerListDto = {
  items: BlockerDto[];
  page: number;
  pageSize: number;
  total: number;
};
