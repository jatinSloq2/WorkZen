import { z } from 'zod';
import { dateOnlySchema, nullableText } from './people';
import type { Role } from './permissions';

// ---------- Vocabulary ----------

export const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: 'Planning',
  active: 'Active',
  on_hold: 'On hold',
  completed: 'Completed',
};

export const PROJECT_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];
export const PROJECT_PRIORITY_LABELS: Record<ProjectPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const PROJECT_VISIBILITIES = ['public', 'private'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];
export const PROJECT_VISIBILITY_LABELS: Record<ProjectVisibility, string> = {
  public: 'Everyone in the workspace',
  private: 'Only its members',
};
export const PROJECT_VISIBILITY_HINTS: Record<ProjectVisibility, string> = {
  public: 'Anyone in the workspace can see the project and its work.',
  private:
    'Only its owner, manager, members, people in its teams, and workspace owners and admins can see it.',
};

// ---------- Fields ----------

/**
 * The key prefixes every issue number later (WZ-12), so it cannot change once the project exists.
 * Letters and digits, starting with a letter. Stored in capitals.
 */
export const projectKeySchema = z
  .string({ required_error: 'Enter a key' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Use 2 to 10 letters or digits, starting with a letter');

/** A key suggestion from a name: "Website redesign" gives "WR", "Billing" gives "BIL". */
export function suggestProjectKey(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  const base = words.length > 1 ? words.map((w) => w[0]).join('') : words[0]!.slice(0, 3);
  const key = base.slice(0, 10);
  return /^[A-Z]/.test(key) ? key : `P${key}`.slice(0, 10);
}

const projectNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use 80 characters or fewer');

const nullableId = z.string().uuid('Choose an option').nullable().optional();
const nullableDate = dateOnlySchema.nullable().optional();

export const MAX_PROJECT_MEMBERS = 500;
export const MAX_MILESTONES = 100;

const datesInOrder = (v: { startDate?: string | null; targetDate?: string | null }) =>
  !v.startDate || !v.targetDate || v.targetDate >= v.startDate;
const datesMessage = {
  message: 'The target date cannot be before the start date',
  path: ['targetDate'],
};

// ---------- Requests ----------

export const createProjectSchema = z
  .object({
    key: projectKeySchema,
    name: projectNameSchema,
    description: nullableText(2000),
    visibility: z.enum(PROJECT_VISIBILITIES).default('public'),
    priority: z.enum(PROJECT_PRIORITIES).default('medium'),
    status: z.enum(PROJECT_STATUSES).default('active'),
    startDate: nullableDate,
    targetDate: nullableDate,
    /** Defaults to the creator. Only owners and admins may name someone else. */
    ownerId: z.string().uuid('Choose an option').optional(),
    managerId: nullableId,
  })
  .refine(datesInOrder, datesMessage);

export const updateProjectSchema = z
  .object({
    name: projectNameSchema.optional(),
    description: nullableText(2000),
    visibility: z.enum(PROJECT_VISIBILITIES).optional(),
    priority: z.enum(PROJECT_PRIORITIES).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    startDate: nullableDate,
    targetDate: nullableDate,
    ownerId: z.string().uuid('Choose an option').optional(),
    managerId: nullableId,
    /** Only owners and admins may change it. See ProjectSummaryDto. */
    allowDoneWithOpenChildren: z.boolean().optional(),
    /** Phase 7. Turning review or testing off skips that stage. Only owners and admins may change them. */
    reviewRequired: z.boolean().optional(),
    testingRequired: z.boolean().optional(),
    /** Phase 9. Lets people approve their own work. Only owners and admins may change it. */
    allowSelfApproval: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Change at least one field',
  })
  .refine(datesInOrder, datesMessage);

export const addProjectMemberSchema = z.object({
  memberId: z.string({ required_error: 'Choose a member' }).uuid('Choose a member'),
});
export const addProjectTeamSchema = z.object({
  teamId: z.string({ required_error: 'Choose a team' }).uuid('Choose a team'),
});

export const createMilestoneSchema = z.object({
  name: projectNameSchema,
  description: nullableText(280),
  dueDate: nullableDate,
});
export const updateMilestoneSchema = z
  .object({
    name: projectNameSchema.optional(),
    description: nullableText(280),
    dueDate: nullableDate,
    completed: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Change at least one field',
  });

const pageSchema = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(25);

export const PROJECT_SORTS = ['name', 'key', 'target', 'updated', 'created'] as const;
export const projectListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: z.string().trim().max(100).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(PROJECT_PRIORITIES).optional(),
  visibility: z.enum(PROJECT_VISIBILITIES).optional(),
  /** "1" shows only projects the viewer owns, manages or belongs to. */
  mine: z.enum(['1', '0']).optional(),
  /** "1" shows only archived projects. The default shows only live ones. */
  archived: z.enum(['1', '0']).default('0'),
  sort: z.enum(PROJECT_SORTS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type CreateProjectForm = z.input<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type UpdateProjectForm = z.input<typeof updateProjectSchema>;
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type CreateMilestoneForm = z.input<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;
export type AddProjectTeamInput = z.infer<typeof addProjectTeamSchema>;
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>;

// ---------- Responses ----------

export type PersonRefDto = { id: string; name: string };

export type ProjectSummaryDto = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  priority: ProjectPriority;
  visibility: ProjectVisibility;
  owner: PersonRefDto | null;
  manager: PersonRefDto | null;
  /** "YYYY-MM-DD" or null. */
  startDate: string | null;
  targetDate: string | null;
  /** People added to the project directly. People who arrive through a team are not counted. */
  memberCount: number;
  teamCount: number;
  milestoneCount: number;
  milestonesDone: number;
  /** Issues in the project that are not deleted, and how many of them are in a done status. */
  issueCount: number;
  issuesDone: number;
  /** When false (the default) a parent issue cannot be Done while it has open children. */
  allowDoneWithOpenChildren: boolean;
  /** Phase 7. When false the project skips In Review and the approval check. */
  reviewRequired: boolean;
  /** Phase 7. When false the project skips Testing. */
  testingRequired: boolean;
  /** Phase 9. When false (the default) nobody approves their own work. */
  allowSelfApproval: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** The viewer owns, manages or belongs to the project, directly or through a team. */
  isMember: boolean;
};

export type ProjectAccessDto = {
  /** Edit the project, its people and its milestones. */
  canManage: boolean;
  canArchive: boolean;
  /** Only owners and admins may hand a project to a different owner. */
  canChangeOwner: boolean;
};

export type ProjectMemberDto = {
  memberId: string;
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  designation: string | null;
  addedAt: string;
};

export type ProjectTeamDto = { id: string; name: string; memberCount: number };

export type MilestoneDto = {
  id: string;
  name: string;
  description: string | null;
  dueDate: string | null;
  completedAt: string | null;
  /** Past its due date in the workspace time zone and not completed. Never changes a status. */
  overdue: boolean;
  createdAt: string;
};

export type ProjectDetailDto = ProjectSummaryDto & {
  members: ProjectMemberDto[];
  teams: ProjectTeamDto[];
  milestones: MilestoneDto[];
  access: ProjectAccessDto;
};
