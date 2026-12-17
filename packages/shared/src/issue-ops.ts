import { z } from 'zod';
import { ISSUE_PRIORITIES, type IssueRefDto } from './issues';
import { dateOnlySchema } from './people';
import { transitionReasonSchema } from './workflow';

/** Bulk actions, clone, move, merge and trash (Phase 6, parts 3 to 5). */

export const MAX_BULK_ISSUES = 200;
export const MAX_CLONE_SUBTREE = 100;
export const TRASH_RETENTION_DAYS = 30;

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);

// ---------- Bulk ----------

export const BULK_ACTIONS = [
  'status',
  'assignee',
  'priority',
  'labels',
  'due_date',
  'move',
  'delete',
] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export const BULK_ACTION_LABELS: Record<BulkAction, string> = {
  status: 'Change status',
  assignee: 'Change assignee',
  priority: 'Change priority',
  labels: 'Change labels',
  due_date: 'Change due date',
  move: 'Move to project',
  delete: 'Move to trash',
};

const issueIds = z
  .array(uuid('Unknown issue'))
  .min(1, 'Choose at least one issue')
  .max(MAX_BULK_ISSUES, `Choose ${MAX_BULK_ISSUES} issues or fewer`);

/** One request, one action for every chosen issue. The server checks each issue on its own. */
export const bulkIssuesSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('status'),
    issueIds,
    statusId: uuid('Choose a status'),
    /** One reason for the whole batch. Issues whose move needs none ignore it. */
    reason: transitionReasonSchema.optional(),
  }),
  z.object({
    action: z.literal('assignee'),
    issueIds,
    /** null unassigns. */
    assigneeId: z.string().uuid('Choose a person').nullable(),
  }),
  z.object({ action: z.literal('priority'), issueIds, priority: z.enum(ISSUE_PRIORITIES) }),
  z.object({
    action: z.literal('labels'),
    issueIds,
    mode: z.enum(['add', 'remove', 'set']),
    labelIds: z.array(uuid('Choose labels')).max(20, 'Use 20 labels or fewer'),
  }),
  z.object({ action: z.literal('due_date'), issueIds, dueDate: dateOnlySchema.nullable() }),
  z.object({ action: z.literal('move'), issueIds, projectId: uuid('Choose a project') }),
  z.object({ action: z.literal('delete'), issueIds }),
]);
export type BulkIssuesInput = z.infer<typeof bulkIssuesSchema>;

export type BulkOutcome = 'done' | 'refused' | 'failed';
export type BulkItemResult = {
  issueId: string;
  /** The issue key, or null when the issue is not visible to the caller. */
  key: string | null;
  outcome: BulkOutcome;
  /** Why it was refused or failed. */
  code?: string;
  message?: string;
};
export type BulkResultDto = {
  action: BulkAction;
  results: BulkItemResult[];
  summary: Record<BulkOutcome, number>;
};

// ---------- Clone, move, merge ----------

export const cloneIssueSchema = z.object({
  /** Defaults to the original title. */
  title: z
    .string()
    .trim()
    .min(1, 'Enter a title')
    .max(200, 'Use 200 characters or fewer')
    .optional(),
  /** Also clone the children (and theirs), up to MAX_CLONE_SUBTREE issues. */
  includeChildren: z.boolean().default(false),
});
export type CloneIssueInput = z.infer<typeof cloneIssueSchema>;

export const moveIssueSchema = z.object({ projectId: uuid('Choose a project') });
export type MoveIssueInput = z.infer<typeof moveIssueSchema>;

export const mergeIssueSchema = z.object({
  /** The issue that survives, by id or key. */
  into: z.string().trim().min(1, 'Enter the issue to merge into').max(60),
});
export type MergeIssueInput = z.infer<typeof mergeIssueSchema>;

// ---------- Trash ----------

export const trashListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  projectId: z.string().uuid().optional(),
});
export type TrashListQuery = z.infer<typeof trashListQuerySchema>;

export type TrashedIssueDto = {
  id: string;
  key: string;
  title: string;
  project: { id: string; key: string; name: string };
  type: { id: string; name: string; icon: string };
  deletedAt: string;
  deletedBy: { id: string; name: string } | null;
  /** The whole subtree went to the trash with it. */
  childCount: number;
  /** When the nightly job deletes it for good. */
  purgesAt: string;
  daysLeft: number;
  canRestore: boolean;
  /** Restoring is refused while the parent is still in the trash. */
  parent: IssueRefDto | null;
};
