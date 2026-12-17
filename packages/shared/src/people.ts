import { z } from 'zod';
import type { Role } from './permissions';
import { workingDaysSchema } from './working-days';

// ---------- Fields ----------

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);

/** Text that may be cleared: an empty string becomes null, so a form can blank a field. */
export const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

/** An id, or null to clear the link. A form sends null for "none"; it never sends an empty string. */
const nullableId = z.string().uuid('Choose an option').nullable().optional();

export const departmentNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use 80 characters or fewer');

export const teamNameSchema = departmentNameSchema;

export const MAX_DEPARTMENTS = 100;
export const MAX_LEADS_PER_TEAM = 5;
export const MAX_SKILLS = 20;
export const MAX_WEEKLY_HOURS = 168;

export const skillSchema = z
  .string()
  .trim()
  .min(1, 'A skill cannot be empty')
  .max(40, 'Use 40 characters or fewer for a skill')
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\u0000-\u001f\u007f]+$/, 'A skill cannot contain control characters');

/** Trims, drops empties and removes repeats that differ only in case. The first spelling wins. */
export const skillsSchema = z
  .array(skillSchema, { invalid_type_error: 'Send the skills as a list' })
  .max(MAX_SKILLS, `Add at most ${MAX_SKILLS} skills`)
  .transform((list) => {
    const seen = new Set<string>();
    return list.filter((s) => {
      const key = s.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

/** A calendar date, "2026-12-14". It has no time zone: it means that day wherever you are. */
export const dateOnlySchema = z
  .string({ required_error: 'Choose a date' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, 'Choose a real date');

/** Today's calendar date in an IANA time zone, as "YYYY-MM-DD". */
export function todayIn(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export const hoursPerWeekSchema = z
  .number({
    required_error: 'Enter the weekly hours',
    invalid_type_error: 'Enter the weekly hours as a number',
  })
  .min(0, 'Hours cannot be negative')
  .max(MAX_WEEKLY_HOURS, `A week has ${MAX_WEEKLY_HOURS} hours`)
  .refine((v) => Math.round(v * 100) / 100 === v, 'Use at most two decimal places');

// ---------- Requests ----------

export const createDepartmentSchema = z.object({
  name: departmentNameSchema,
  description: nullableText(280),
});
export const updateDepartmentSchema = z
  .object({ name: departmentNameSchema.optional(), description: nullableText(280) })
  .refine((v) => v.name !== undefined || v.description !== undefined, {
    message: 'Change at least one field',
  });

export const createTeamSchema = z.object({
  name: teamNameSchema,
  description: nullableText(280),
  departmentId: nullableId,
  leadMemberIds: z.array(uuid()).max(MAX_LEADS_PER_TEAM).optional(),
});
export const updateTeamSchema = z
  .object({
    name: teamNameSchema.optional(),
    description: nullableText(280),
    departmentId: nullableId,
  })
  .refine(
    (v) => v.name !== undefined || v.description !== undefined || v.departmentId !== undefined,
    { message: 'Change at least one field' },
  );

export const TEAM_ROLES = ['lead', 'member'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export const TEAM_ROLE_LABELS: Record<TeamRole, string> = { lead: 'Lead', member: 'Member' };

export const addTeamMemberSchema = z.object({
  memberId: uuid('Choose a member'),
  role: z.enum(TEAM_ROLES).default('member'),
});
export const changeTeamRoleSchema = z.object({ role: z.enum(TEAM_ROLES) });

export const updateEmployeeProfileSchema = z
  .object({
    designation: nullableText(80),
    skills: skillsSchema.optional(),
    departmentId: nullableId,
    reportingManagerId: nullableId,
  })
  .refine(
    (v) =>
      v.designation !== undefined ||
      v.skills !== undefined ||
      v.departmentId !== undefined ||
      v.reportingManagerId !== undefined,
    { message: 'Change at least one field' },
  );

export const setCapacitySchema = z.object({
  hoursPerWeek: hoursPerWeekSchema,
  effectiveFrom: dateOnlySchema,
  /** ISO weekdays, 1 is Monday. Omitted means Monday to Friday for a new entry, unchanged for an existing one. */
  workingDays: workingDaysSchema.optional(),
});

const pageSchema = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(25);
const searchSchema = z.string().trim().max(100).optional();

export const departmentListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: searchSchema,
});

export const TEAM_SORTS = ['name', 'members', 'created'] as const;
export const teamListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: searchSchema,
  departmentId: z.string().uuid().optional(),
  /** "1" shows only teams the viewer belongs to. */
  mine: z.enum(['1', '0']).optional(),
  sort: z.enum(TEAM_SORTS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const PEOPLE_SORTS = ['name', 'designation', 'role'] as const;
export const peopleListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: searchSchema,
  departmentId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  skill: z.string().trim().max(40).optional(),
  sort: z.enum(PEOPLE_SORTS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type CreateDepartmentForm = z.input<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type CreateTeamForm = z.input<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
export type UpdateTeamForm = z.input<typeof updateTeamSchema>;
export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;
export type ChangeTeamRoleInput = z.infer<typeof changeTeamRoleSchema>;
export type UpdateEmployeeProfileInput = z.infer<typeof updateEmployeeProfileSchema>;
export type UpdateEmployeeProfileForm = z.input<typeof updateEmployeeProfileSchema>;
export type SetCapacityInput = z.infer<typeof setCapacitySchema>;
export type DepartmentListQuery = z.infer<typeof departmentListQuerySchema>;
export type TeamListQuery = z.infer<typeof teamListQuerySchema>;
export type PeopleListQuery = z.infer<typeof peopleListQuerySchema>;

// ---------- Responses ----------

export type DepartmentDto = {
  id: string;
  name: string;
  description: string | null;
  teamCount: number;
  /** People whose profile names this department. */
  peopleCount: number;
  createdAt: string;
};

export type TeamLeadDto = { memberId: string; name: string };

export type TeamSummaryDto = {
  id: string;
  name: string;
  description: string | null;
  department: { id: string; name: string } | null;
  memberCount: number;
  leads: TeamLeadDto[];
  /** Whether the viewer belongs to this team. */
  isMember: boolean;
  /** Whether the viewer may add and remove its members and edit its description. */
  canManage: boolean;
  /** Whether the viewer may rename, move, delete the team and appoint its leads. */
  canAdminister: boolean;
  createdAt: string;
};

export type TeamMemberDto = {
  /** The membership id: the same id the Members and People screens use. */
  memberId: string;
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  teamRole: TeamRole;
  designation: string | null;
  addedAt: string;
};

export type TeamDetailDto = TeamSummaryDto & { members: TeamMemberDto[] };

export type PersonTeamDto = { id: string; name: string; role: TeamRole };

export type PersonDto = {
  /** The membership id. */
  id: string;
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  joinedAt: string;
  designation: string | null;
  department: { id: string; name: string } | null;
  reportingManager: { id: string; name: string } | null;
  skills: string[];
  teams: PersonTeamDto[];
};

export type PersonAccessDto = {
  /** "full" edits every field, "own" only designation and skills, null edits nothing. */
  editProfile: 'full' | 'own' | null;
  viewCapacity: boolean;
  manageCapacity: boolean;
};

export type PersonDetailDto = PersonDto & { access: PersonAccessDto };

export type CapacityEntryDto = {
  id: string;
  hoursPerWeek: number;
  /** "YYYY-MM-DD". */
  effectiveFrom: string;
  /** ISO weekdays, 1 is Monday. */
  workingDays: number[];
  createdAt: string;
};

export type CapacityDto = {
  /** The entry in force today in the organization's time zone, or null if none has started. */
  current: CapacityEntryDto | null;
  /** The next entry that has not started yet. */
  next: CapacityEntryDto | null;
  /** Newest first. */
  entries: CapacityEntryDto[];
  canManage: boolean;
};
