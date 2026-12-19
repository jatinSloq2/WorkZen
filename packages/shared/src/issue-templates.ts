import { z } from 'zod';
import { customFieldValuesInputSchema } from './custom-fields';
import { MAX_ESTIMATE_HOURS, MAX_ISSUE_LABELS, issueTitleSchema, ISSUE_PRIORITIES } from './issues';
import type { IssuePriority } from './issues';
import { dateOnlySchema, todayIn } from './people';
import {
  RichTextError,
  keepRefs,
  plainText,
  sanitizeRichText,
  type RichDoc,
  type RichNode,
} from './rich-text';

/**
 * Issue templates (Phase 12A-1). A template is data a team edits; using one creates real issues
 * through the normal rules. Everything the server and the web app both need lives here: limits,
 * the variable whitelist, the date and text helpers, the request schemas and the DTOs.
 */

// ---------- Limits ----------

/** The root issue and every subtask together. */
export const MAX_TEMPLATE_ISSUES = 30;
/** Epic or task, its children, their subtasks: the same three levels as every issue tree. */
export const MAX_TEMPLATE_LEVELS = 3;
export const MAX_TEMPLATES = 200;
export const MAX_TEMPLATE_PROJECTS = 50;
export const MAX_TEMPLATE_DUE_DAYS = 365;
/** The issue description column holds plain text of at most this many characters. */
export const MAX_TEMPLATE_TEXT = 10_000;

export const TEMPLATE_SCOPES = ['organization', 'projects'] as const;
export type TemplateScope = (typeof TEMPLATE_SCOPES)[number];

// ---------- Variables ----------

/** A fixed whitelist. A name that is not here is left exactly as typed; nothing is evaluated. */
export const TEMPLATE_VARIABLES = ['date', 'week', 'month', 'project', 'creator'] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateVariableValues = Record<TemplateVariable, string>;

export const TEMPLATE_VARIABLE_HELP: Record<TemplateVariable, string> = {
  date: 'Today’s date in the workspace time zone, such as 2026-12-14',
  week: 'The ISO week, such as 2026-W51',
  month: 'The month and year, such as December 2026',
  project: 'The name of the project the issues are created in',
  creator: 'The name of the person who uses the template',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DAY_MS = 86_400_000;
const utcMidnight = (date: string) => new Date(`${date}T00:00:00.000Z`);

/** A calendar date moved by whole days. Dates have no time zone, so this is plain calendar maths. */
export function shiftDate(date: string, days: number): string {
  return new Date(utcMidnight(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** "2026-W51": the ISO 8601 week (Monday to Sunday, week 1 holds the year's first Thursday). */
export function isoWeekLabel(date: string): string {
  const d = utcMidnight(date);
  const mondayBased = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(d.getTime() + (3 - mondayBased) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const firstMondayBased = (firstThursday.getUTCDay() + 6) % 7;
  const week1Thursday = new Date(firstThursday.getTime() + (3 - firstMondayBased) * DAY_MS);
  const week = 1 + Math.round((thursday.getTime() - week1Thursday.getTime()) / (7 * DAY_MS));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** "December 2026" for a calendar date. */
export function monthLabel(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/**
 * The value of every variable. Dates are today's date in the organization's time zone, so a Sunday
 * evening in UTC can already be Monday for a workspace in Asia/Kolkata.
 */
export function templateVariables(input: {
  timezone: string;
  now: Date;
  projectName: string;
  creatorName: string;
}): TemplateVariableValues {
  const date = todayIn(input.timezone, input.now);
  return {
    date,
    week: isoWeekLabel(date),
    month: monthLabel(date),
    project: input.projectName,
    creator: input.creatorName,
  };
}

const VARIABLE_PATTERN = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

/**
 * Fills in {{date}}, {{week}}, {{month}}, {{project}} and {{creator}}. One pass over the text,
 * a lookup in a fixed table and nothing else: values are inserted as typed, never read again, and
 * anything unknown (including names such as `constructor`) stays as it was.
 */
export function expandVariables(text: string, values: TemplateVariableValues): string {
  return text.replace(VARIABLE_PATTERN, (match, name: string) =>
    (TEMPLATE_VARIABLES as readonly string[]).includes(name)
      ? values[name as TemplateVariable]
      : match,
  );
}

/** The same, for every text node of a document. Marks and structure are untouched. */
export function expandDoc(doc: RichDoc, values: TemplateVariableValues): RichDoc {
  const visit = (node: RichNode): RichNode => {
    const next: RichNode = { ...node };
    if (typeof node.text === 'string') next.text = expandVariables(node.text, values);
    if (node.content) next.content = node.content.map(visit);
    return next;
  };
  return { type: 'doc', content: doc.content.map(visit) };
}

/** The plain text an issue description gets from a template document, or null when empty. */
export function descriptionText(doc: RichDoc | null, values: TemplateVariableValues): string | null {
  if (!doc) return null;
  const text = plainText(expandDoc(doc, values)).trim();
  return text.length > 0 ? text : null;
}

// ---------- Fields ----------

export const templateNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(80, 'Use 80 characters or fewer');

/** A title pattern is a title that may hold variables, so it follows the issue title rules. */
export const templateTitleSchema = issueTitleSchema;

/**
 * A description is optional. It goes through the same sanitizer as comments. Mentions become plain
 * text and images are removed, because a template has no issue to attach files to. A document with
 * no text at all is the same as no description.
 */
const templateDescriptionSchema = z
  .unknown()
  .transform((value, ctx): RichDoc | null => {
    if (value === null || value === undefined) return null;
    try {
      const clean = sanitizeRichText(value);
      const kept = keepRefs(clean.doc, { mentions: new Set(), images: new Set() });
      if (kept.text.trim().length === 0) return null;
      if (kept.text.length > MAX_TEMPLATE_TEXT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Use ${MAX_TEMPLATE_TEXT} characters or fewer`,
        });
        return z.NEVER;
      }
      return kept.doc;
    } catch (err) {
      // An empty document is "no description". Anything that is not a document at all is refused.
      const isDoc = typeof value === 'object' && (value as { type?: unknown }).type === 'doc';
      if (isDoc && err instanceof RichTextError && err.message === 'Write something') return null;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          err instanceof RichTextError && err.message !== 'Write something'
            ? err.message
            : 'The description is not valid',
      });
      return z.NEVER;
    }
  })
  .optional()
  .transform((v) => v ?? null);

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);

const priorityField = z.enum(ISSUE_PRIORITIES).default('medium');

const estimateField = z
  .number({ invalid_type_error: 'Enter the estimate as a number of hours' })
  .min(0, 'The estimate cannot be negative')
  .max(MAX_ESTIMATE_HOURS, `Use ${MAX_ESTIMATE_HOURS} hours or fewer`)
  .refine((v) => Math.round(v * 100) === v * 100, 'Use at most two decimals')
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const dueInDaysField = z
  .number({ invalid_type_error: 'Enter the number of days' })
  .int('Use whole days')
  .min(0, 'Use 0 or more days')
  .max(MAX_TEMPLATE_DUE_DAYS, `Use ${MAX_TEMPLATE_DUE_DAYS} days or fewer`)
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const labelIdsField = z
  .array(uuid(), { invalid_type_error: 'Send the labels as a list' })
  .max(MAX_ISSUE_LABELS, `Use at most ${MAX_ISSUE_LABELS} labels`)
  .optional()
  .transform((ids) => [...new Set(ids ?? [])]);

const customFieldsField = customFieldValuesInputSchema.transform((v) => v ?? {});

const nodeShape = {
  title: templateTitleSchema,
  description: templateDescriptionSchema,
  typeId: uuid().nullable().optional().transform((v) => v ?? null),
  priority: priorityField,
  estimateHours: estimateField,
  dueInDays: dueInDaysField,
  labelIds: labelIdsField,
  customFields: customFieldsField,
};

const tooDeep = `Templates can go ${MAX_TEMPLATE_LEVELS} levels deep: the issue, its subtasks and their subtasks`;

const levelThree = z.object({
  ...nodeShape,
  children: z.array(z.unknown()).max(0, tooDeep).optional().transform(() => [] as never[]),
});
const levelTwo = z.object({
  ...nodeShape,
  children: z
    .array(levelThree)
    .max(MAX_TEMPLATE_ISSUES - 1, `Use at most ${MAX_TEMPLATE_ISSUES} issues in a template`)
    .optional()
    .transform((v) => v ?? []),
});

export type TemplateNodeInput = {
  title: string;
  description: RichDoc | null;
  typeId: string | null;
  priority: IssuePriority;
  estimateHours: number | null;
  dueInDays: number | null;
  labelIds: string[];
  customFields: Record<string, unknown>;
  children: TemplateNodeInput[];
};

/** Counts every node in a list of subtrees. */
export const countNodes = (items: { children: unknown[] }[]): number =>
  items.reduce((n, item) => n + 1 + countNodes(item.children as { children: unknown[] }[]), 0);

export const issueTemplateBodySchema = z
  .object({
    name: templateNameSchema,
    scope: z.enum(TEMPLATE_SCOPES).default('organization'),
    projectIds: z
      .array(uuid(), { invalid_type_error: 'Send the projects as a list' })
      .max(MAX_TEMPLATE_PROJECTS, `Use at most ${MAX_TEMPLATE_PROJECTS} projects`)
      .optional()
      .transform((ids) => [...new Set(ids ?? [])]),
    ...nodeShape,
    /** Subtasks, up to two levels below the issue. Total with the issue: at most 30. */
    children: z
      .array(levelTwo)
      .optional()
      .transform((v) => v ?? []),
  })
  .superRefine((v, ctx) => {
    if (v.scope === 'projects' && v.projectIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectIds'],
        message: 'Choose at least one project',
      });
    }
    const total = 1 + countNodes(v.children as { children: unknown[] }[]);
    if (total > MAX_TEMPLATE_ISSUES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['children'],
        message: `A template creates at most ${MAX_TEMPLATE_ISSUES} issues in total, ${total} is too many`,
      });
    }
  })
  .transform((v) => (v.scope === 'organization' ? { ...v, projectIds: [] as string[] } : v));

export type IssueTemplateInput = z.infer<typeof issueTemplateBodySchema>;
export type IssueTemplateForm = z.input<typeof issueTemplateBodySchema>;

export const createIssueTemplateSchema = issueTemplateBodySchema;
/** An edit sends the whole template again; the stored subtree is replaced. */
export const updateIssueTemplateSchema = issueTemplateBodySchema;

export const issueTemplateListQuerySchema = z.object({
  /** Only the templates that can be used in this project. */
  projectId: uuid().optional(),
});
export type IssueTemplateListQuery = z.infer<typeof issueTemplateListQuerySchema>;

/** What "create from template" accepts. Everything else comes from the template. */
export const useIssueTemplateSchema = z.object({
  projectId: uuid('Choose a project'),
  /** Replaces the template's title pattern for the first issue. May hold variables too. */
  title: issueTitleSchema.optional(),
  assigneeId: z.string().uuid('Choose someone').nullable().optional(),
  /** Replaces the due date worked out from the template. */
  dueDate: dateOnlySchema.nullable().optional(),
  /** Values for custom fields, by field id. They win over the template's own. */
  customFields: customFieldValuesInputSchema,
});
export type UseIssueTemplateInput = z.infer<typeof useIssueTemplateSchema>;

// ---------- DTOs ----------

export type IssueTemplateNodeDto = {
  /** The title pattern, variables not filled in. */
  title: string;
  description: RichDoc | null;
  typeId: string | null;
  priority: IssuePriority;
  estimateHours: number | null;
  dueInDays: number | null;
  labelIds: string[];
  customFields: Record<string, unknown>;
  children: IssueTemplateNodeDto[];
};

export type IssueTemplateDto = IssueTemplateNodeDto & {
  id: string;
  name: string;
  scope: TemplateScope;
  /** Only projects the viewer can open. */
  projectIds: string[];
  /** Root plus subtasks. */
  issueCount: number;
  /** Whether the viewer may edit or delete it. */
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreatedIssueDto = {
  id: string;
  key: string;
  title: string;
  /** The key of the issue above it; null for the first issue. */
  parentKey: string | null;
  level: number;
};

export type CreatedFromTemplateDto = {
  rootKey: string;
  /** Every created key, parents before children, in template order. */
  keys: string[];
  issues: CreatedIssueDto[];
};
