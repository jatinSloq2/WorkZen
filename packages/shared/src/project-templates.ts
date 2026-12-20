import { z } from 'zod';
import { dateOnlySchema, nullableText } from './people';
import {
  PROJECT_PRIORITIES,
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
  projectKeySchema,
  type ProjectDetailDto,
  type ProjectVisibility,
} from './projects';

/**
 * Project templates (Phase 12A-2). A template holds the settings, the milestones (as day offsets
 * from the project start), the linked custom fields and the starter issue templates of a kind of
 * project. Everything the server and the web app both need lives here.
 */

// ---------- Limits ----------

export const MAX_PROJECT_TEMPLATES = 100;
export const MAX_PROJECT_TEMPLATE_MILESTONES = 100;
export const MAX_PROJECT_TEMPLATE_FIELDS = 50;
/** Starter issue templates one project template may attach. */
export const MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES = 20;
/** A milestone due date is at most this many days from the project start (about ten years). */
export const MAX_MILESTONE_OFFSET_DAYS = 3650;

// ---------- Fields ----------

const nameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(80, 'Use 80 characters or fewer');

const idSchema = z.string({ required_error: 'Choose an option' }).uuid('Choose an option');

const uniqueIds = (max: number, tooMany: string) =>
  z
    .array(idSchema)
    .max(max, tooMany)
    .refine((ids) => new Set(ids).size === ids.length, 'Choose each one only once');

const milestoneSchema = z.object({
  name: nameSchema,
  description: nullableText(280),
  /** Days after the project start. Null: no due date. */
  dueOffsetDays: z
    .number({ invalid_type_error: 'Enter a number of days' })
    .int('Use whole days')
    .min(-MAX_MILESTONE_OFFSET_DAYS, 'Use a smaller number of days')
    .max(MAX_MILESTONE_OFFSET_DAYS, 'Use a smaller number of days')
    .nullable()
    .default(null),
});

const issueTemplateIds = uniqueIds(
  MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES,
  `Attach at most ${MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES} issue templates`,
);

// ---------- Requests ----------

export const projectTemplateBodySchema = z.object({
  name: nameSchema,
  description: nullableText(500),
  /** What the projects made from it start with. */
  visibility: z.enum(PROJECT_VISIBILITIES).default('public'),
  reviewRequired: z.boolean().default(true),
  testingRequired: z.boolean().default(true),
  milestones: z
    .array(milestoneSchema)
    .max(MAX_PROJECT_TEMPLATE_MILESTONES, `Use at most ${MAX_PROJECT_TEMPLATE_MILESTONES} milestones`)
    .default([]),
  fieldIds: uniqueIds(MAX_PROJECT_TEMPLATE_FIELDS, 'Link fewer custom fields').default([]),
  issueTemplateIds: issueTemplateIds.default([]),
});
export type ProjectTemplateInput = z.infer<typeof projectTemplateBodySchema>;
export type ProjectTemplateForm = z.input<typeof projectTemplateBodySchema>;

export const createProjectTemplateSchema = projectTemplateBodySchema;
/** An edit replaces the whole template, like the issue template edit. */
export const updateProjectTemplateSchema = projectTemplateBodySchema;

/** "Save this project as a template". Copies settings, milestones and linked fields. */
export const createProjectTemplateFromProjectSchema = z.object({
  name: nameSchema,
  description: nullableText(500),
  projectId: idSchema,
  issueTemplateIds: issueTemplateIds.default([]),
});
export type CreateProjectTemplateFromProjectInput = z.infer<
  typeof createProjectTemplateFromProjectSchema
>;

/**
 * Creating a project from a template: the usual create fields plus a required start date, which the
 * milestone offsets count from. `visibility` is optional and defaults to the template's.
 */
export const createProjectFromTemplateSchema = z
  .object({
    key: projectKeySchema,
    name: z
      .string({ required_error: 'Enter a name' })
      .trim()
      .min(2, 'Use at least 2 characters')
      .max(80, 'Use 80 characters or fewer'),
    description: nullableText(2000),
    startDate: dateOnlySchema,
    targetDate: dateOnlySchema.nullable().optional(),
    visibility: z.enum(PROJECT_VISIBILITIES).optional(),
    priority: z.enum(PROJECT_PRIORITIES).default('medium'),
    status: z.enum(PROJECT_STATUSES).default('active'),
    ownerId: z.string().uuid('Choose an option').optional(),
    managerId: z.string().uuid('Choose an option').nullable().optional(),
  })
  .refine((v) => !v.targetDate || v.targetDate >= v.startDate, {
    message: 'The target date cannot be before the start date',
    path: ['targetDate'],
  });
export type CreateProjectFromTemplateInput = z.infer<typeof createProjectFromTemplateSchema>;
export type CreateProjectFromTemplateForm = z.input<typeof createProjectFromTemplateSchema>;

// ---------- DTOs ----------

/** Something a template points at that could not be used. Reported, never fatal. */
export type ProjectTemplateWarning = {
  kind: 'field' | 'issue_template';
  id: string;
  name: string | null;
  /**
   * `deleted`: it was deleted after the template was made.
   * `not_available`: an issue template that is now limited to certain projects.
   * `required_fields`: an issue template that needs custom fields the new project does not have.
   */
  reason: 'deleted' | 'not_available' | 'required_fields';
  /** For `required_fields`: the names of the required fields the template could not fill. */
  missingFields?: string[];
  message: string;
};

export type ProjectTemplateMilestoneDto = {
  name: string;
  description: string | null;
  dueOffsetDays: number | null;
};

export type ProjectTemplateFieldDto = { id: string; name: string; type: string; required: boolean };
export type ProjectTemplateIssueTemplateDto = { id: string; name: string; issueCount: number };

export type ProjectTemplateDto = {
  id: string;
  name: string;
  description: string | null;
  visibility: ProjectVisibility;
  reviewRequired: boolean;
  testingRequired: boolean;
  milestones: ProjectTemplateMilestoneDto[];
  /** Live custom fields only. */
  fields: ProjectTemplateFieldDto[];
  /** Live issue templates the viewer can see, in the order they are created. */
  issueTemplates: ProjectTemplateIssueTemplateDto[];
  /** Parts that were deleted since. They are skipped when a project is made. */
  warnings: ProjectTemplateWarning[];
  /** Whether the viewer may edit or delete it. */
  canManage: boolean;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatedFromProjectTemplateDto = {
  project: ProjectDetailDto;
  /** Keys of the starter issues, in creation order. */
  issueKeys: string[];
  warnings: ProjectTemplateWarning[];
};
