import { z } from 'zod';
import { dateOnlySchema, nullableText } from './people';
import { PROJECT_PRIORITIES, PROJECT_PRIORITY_LABELS, type ProjectPriority } from './projects';
import type { PersonRefDto } from './projects';

// ---------- Vocabulary ----------

/** Issues use the same four levels as projects. */
export const ISSUE_PRIORITIES = PROJECT_PRIORITIES;
export type IssuePriority = ProjectPriority;
export const ISSUE_PRIORITY_LABELS = PROJECT_PRIORITY_LABELS;

/**
 * What a status means, whatever a workflow calls it. Reports and "done" checks use the category,
 * so a team that renames "Testing" to "QA" keeps working. The default workflow has one status
 * per category, in this order.
 */
export const STATUS_CATEGORIES = [
  'backlog',
  'todo',
  'in_progress',
  'in_review',
  'testing',
  'done',
] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

/** Where a new issue may start. Moving between statuses is the Phase 6 workflow. */
export const STARTING_CATEGORIES: StatusCategory[] = ['backlog', 'todo'];

/** What a link between two issues says, from the point of view of the issue you are looking at. */
export const ISSUE_LINK_TYPES = ['blocks', 'blocked_by', 'relates'] as const;
export type IssueLinkType = (typeof ISSUE_LINK_TYPES)[number];
export const ISSUE_LINK_LABELS: Record<IssueLinkType, string> = {
  blocks: 'Blocks',
  blocked_by: 'Blocked by',
  relates: 'Related to',
};

export const MAX_SUBTASKS = 50;
export const MAX_ISSUE_LABELS = 10;
export const MAX_ISSUE_LINKS = 50;
export const MAX_LABELS = 200;
export const MAX_ESTIMATE_HOURS = 1000;

export const LABEL_COLORS = [
  '#B6FF3B',
  '#22D3EE',
  '#60A5FA',
  '#A78BFA',
  '#F472B6',
  '#FB7185',
  '#FB923C',
  '#FACC15',
  '#34D399',
  '#94A3B8',
] as const;

/** "WZ-12": the project key and the issue number. */
export const issueKey = (projectKey: string, number: number) => `${projectKey}-${number}`;

/** Reads "wz-12" as { projectKey: "WZ", number: 12 }, or null when it is not a key. */
export function parseIssueKey(text: string): { projectKey: string; number: number } | null {
  const match = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})$/.exec(text.trim());
  if (!match) return null;
  const number = Number(match[2]);
  return number > 0 ? { projectKey: match[1]!.toUpperCase(), number } : null;
}

// ---------- Fields ----------

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);
const nullableId = z.string().uuid('Choose an option').nullable().optional();
const nullableDate = dateOnlySchema.nullable().optional();

const issueTitleSchema = z
  .string({ required_error: 'Enter a title' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(200, 'Use 200 characters or fewer');

const estimateSchema = z
  .number({ invalid_type_error: 'Enter the estimate as a number of hours' })
  .min(0, 'The estimate cannot be negative')
  .max(MAX_ESTIMATE_HOURS, `Use ${MAX_ESTIMATE_HOURS} hours or fewer`)
  // Two decimals are stored; a quarter hour is the finest anyone plans in.
  .refine((v) => Math.round(v * 100) === v * 100, 'Use at most two decimals')
  .nullable()
  .optional();

const labelIdsSchema = z
  .array(uuid(), { invalid_type_error: 'Send the labels as a list' })
  .max(MAX_ISSUE_LABELS, `Use at most ${MAX_ISSUE_LABELS} labels`)
  .transform((ids) => [...new Set(ids)])
  .optional();

const datesInOrder = (v: { startDate?: string | null; dueDate?: string | null }) =>
  !v.startDate || !v.dueDate || v.dueDate >= v.startDate;
const datesMessage = { message: 'The due date cannot be before the start date', path: ['dueDate'] };

export const labelNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(40, 'Use 40 characters or fewer');
export const labelColorSchema = z
  .string({ required_error: 'Choose a colour' })
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a colour')
  .transform((v) => v.toUpperCase());

// ---------- Requests ----------

export const createIssueSchema = z
  .object({
    /** Required unless `parentId` is given: a subtask lives in its parent's project. */
    projectId: uuid().optional(),
    /** Makes this a subtask. A subtask cannot have subtasks of its own. */
    parentId: uuid().optional(),
    title: issueTitleSchema,
    description: nullableText(10_000),
    typeId: uuid().optional(),
    priority: z.enum(ISSUE_PRIORITIES).default('medium'),
    /** Only a starting status (Backlog or To Do) can be chosen. The default is the first. */
    statusId: uuid().optional(),
    assigneeId: nullableId,
    reviewerId: nullableId,
    startDate: nullableDate,
    dueDate: nullableDate,
    estimateHours: estimateSchema,
    labelIds: labelIdsSchema,
  })
  .refine((v) => v.projectId || v.parentId, {
    message: 'Choose a project',
    path: ['projectId'],
  })
  .refine(datesInOrder, datesMessage);

/** Assignment has its own route and rule, so it is not part of this. */
export const updateIssueSchema = z
  .object({
    title: issueTitleSchema.optional(),
    description: nullableText(10_000),
    typeId: uuid().optional(),
    priority: z.enum(ISSUE_PRIORITIES).optional(),
    reviewerId: nullableId,
    startDate: nullableDate,
    dueDate: nullableDate,
    estimateHours: estimateSchema,
    /** Replaces the whole set. */
    labelIds: labelIdsSchema,
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Change at least one field',
  })
  .refine(datesInOrder, datesMessage);

export const assignIssueSchema = z.object({
  /** null unassigns. */
  assigneeId: z.string({ required_error: 'Choose someone' }).uuid('Choose someone').nullable(),
});

export const createIssueLinkSchema = z.object({
  /** The other issue: its id or its key, such as "WZ-12". */
  issue: z
    .string({ required_error: 'Enter an issue key' })
    .trim()
    .min(1, 'Enter an issue key')
    .max(40),
  type: z.enum(ISSUE_LINK_TYPES),
});

export const createLabelSchema = z.object({
  name: labelNameSchema,
  color: labelColorSchema.default('#94A3B8'),
});
export const updateLabelSchema = z
  .object({ name: labelNameSchema.optional(), color: labelColorSchema.optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Change at least one field',
  });

const pageSchema = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(25);

export const ISSUE_SORTS = ['created', 'updated', 'due', 'priority', 'title', 'key'] as const;
export const issueListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  /** Matches the title, or a key such as "WZ-12". */
  q: z.string().trim().max(100).optional(),
  projectId: z.string().uuid().optional(),
  statusId: z.string().uuid().optional(),
  /** Every status of one category, whatever the workflow calls it. */
  category: z.enum(STATUS_CATEGORIES).optional(),
  typeId: z.string().uuid().optional(),
  priority: z.enum(ISSUE_PRIORITIES).optional(),
  /** A member id, "me" for the viewer, or "none" for unassigned. */
  assignee: z.union([z.literal('me'), z.literal('none'), z.string().uuid()]).optional(),
  reporter: z.union([z.literal('me'), z.string().uuid()]).optional(),
  labelId: z.string().uuid().optional(),
  /** "open" hides finished issues, "closed" shows only them. The default shows both. */
  state: z.enum(['open', 'closed']).optional(),
  /** "1" shows only issues past their due date that are not done. */
  overdue: z.enum(['1', '0']).optional(),
  /** "1" hides subtasks, so each piece of work shows once. */
  topLevel: z.enum(['1', '0']).optional(),
  sort: z.enum(ISSUE_SORTS).default('updated'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export type CreateIssueInput = z.infer<typeof createIssueSchema>;
export type CreateIssueForm = z.input<typeof createIssueSchema>;
export type UpdateIssueInput = z.infer<typeof updateIssueSchema>;
export type UpdateIssueForm = z.input<typeof updateIssueSchema>;
export type AssignIssueInput = z.infer<typeof assignIssueSchema>;
export type CreateIssueLinkInput = z.infer<typeof createIssueLinkSchema>;
export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;
export type IssueListQuery = z.infer<typeof issueListQuerySchema>;

// ---------- Responses ----------

export type IssueTypeDto = { id: string; name: string; icon: string };
export type IssueStatusDto = { id: string; name: string; category: StatusCategory };
export type LabelDto = { id: string; name: string; color: string };

export type IssueSummaryDto = {
  id: string;
  /** "WZ-12". */
  key: string;
  number: number;
  title: string;
  project: { id: string; key: string; name: string };
  type: IssueTypeDto;
  status: IssueStatusDto;
  priority: IssuePriority;
  assignee: PersonRefDto | null;
  reviewer: PersonRefDto | null;
  reporter: PersonRefDto | null;
  /** "YYYY-MM-DD" or null. */
  startDate: string | null;
  dueDate: string | null;
  estimateHours: number | null;
  labels: LabelDto[];
  parentId: string | null;
  subtaskCount: number;
  subtasksDone: number;
  /** Past its due date in the workspace time zone and not done. Never changes the status. */
  overdue: boolean;
  createdAt: string;
  updatedAt: string;
};

export type IssueRefDto = {
  id: string;
  key: string;
  title: string;
  status: IssueStatusDto;
};

export type IssueLinkDto = { id: string; type: IssueLinkType; issue: IssueRefDto };

export type IssueAccessDto = {
  /** Change the fields, labels, subtasks and links. False when the project is archived. */
  canEdit: boolean;
  canAssign: boolean;
  /** An employee assigns only themselves. */
  assignSelfOnly: boolean;
  canDelete: boolean;
};

export type IssueDetailDto = IssueSummaryDto & {
  description: string | null;
  parent: IssueRefDto | null;
  subtasks: IssueSummaryDto[];
  links: IssueLinkDto[];
  projectArchived: boolean;
  access: IssueAccessDto;
};

/** What the issue forms and filters need, in one request. */
export type IssueMetaDto = {
  types: IssueTypeDto[];
  statuses: IssueStatusDto[];
  labels: LabelDto[];
};
