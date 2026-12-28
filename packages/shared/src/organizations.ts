import { z } from 'zod';
import { emailSchema } from './auth';
import { ROLES, type Role } from './permissions';

// ---------- Fields ----------

/** An IANA time zone such as Asia/Kolkata. Offsets like +05:30 are not accepted. */
export function isValidTimezone(value: string): boolean {
  if (value === 'UTC') return true;
  if (!/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const organizationNameSchema = z
  .string({ required_error: 'Enter a workspace name' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use 80 characters or fewer');

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(40, 'Use 40 characters or fewer')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

export const timezoneSchema = z
  .string({ required_error: 'Choose a time zone' })
  .trim()
  .refine(isValidTimezone, 'Choose a valid time zone, for example Asia/Kolkata');

const nonOwnerRoles = ROLES.filter((r) => r !== 'owner') as [Role, ...Role[]];
export const grantableRoleSchema = z.enum(nonOwnerRoles, {
  errorMap: () => ({ message: 'Choose a role' }),
});

// ---------- Requests ----------

export const createOrganizationSchema = z.object({
  name: organizationNameSchema,
  slug: slugSchema.optional(),
  timezone: timezoneSchema.default('UTC'),
});

export const updateOrganizationSchema = z
  .object({ name: organizationNameSchema.optional(), timezone: timezoneSchema.optional() })
  .refine((v) => v.name !== undefined || v.timezone !== undefined, {
    message: 'Change at least one setting',
  });

export const inviteMemberSchema = z.object({ email: emailSchema, role: grantableRoleSchema });
export const changeRoleSchema = z.object({ role: grantableRoleSchema });
export const invitationTokenSchema = z.object({
  token: z
    .string({ required_error: 'This link is missing its token' })
    .min(20, 'This link is invalid')
    .max(200, 'This link is invalid'),
});

const pageSchema = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(25);
const searchSchema = z.string().trim().max(100).optional();

export const MEMBER_SORTS = ['name', 'role', 'joined'] as const;
export const memberListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: searchSchema,
  role: z.enum(ROLES).optional(),
  sort: z.enum(MEMBER_SORTS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const invitationListQuerySchema = z.object({ page: pageSchema, pageSize: pageSizeSchema });

export const activityListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  action: z.string().trim().max(64).optional(),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
/** What a form holds before defaults are applied. */
export type CreateOrganizationForm = z.input<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;
export type InvitationTokenInput = z.infer<typeof invitationTokenSchema>;
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
export type InvitationListQuery = z.infer<typeof invitationListQuerySchema>;
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

// ---------- Responses ----------

export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };

export type OrganizationDto = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  createdAt: string;
  /** Platform admin: set while the service staff have suspended the workspace. */
  suspendedAt?: string | null;
  suspendedReason?: string | null;
};

/** An organization as it appears in the switcher: with the viewer's role in it. */
export type OrganizationSummaryDto = OrganizationDto & {
  /** The viewer's own membership id, for leaving the workspace. */
  memberId: string;
  role: Role;
  joinedAt: string;
};

export type MemberDto = {
  /** The membership id. Use this in /members/:id routes. */
  id: string;
  userId: string;
  name: string;
  /** Hidden from people who cannot manage members. */
  email: string | null;
  role: Role;
  joinedAt: string;
};

export type InvitationStatus = 'pending' | 'expired';

export type InvitationDto = {
  id: string;
  email: string;
  role: Role;
  status: InvitationStatus;
  invitedBy: { id: string; name: string } | null;
  expiresAt: string;
  createdAt: string;
};

export type InvitationPreviewDto = {
  organizationName: string;
  email: string;
  role: Role;
  inviterName: string | null;
  expiresAt: string;
};

// ---------- Activity log ----------

export const ACTIVITY_ACTIONS = {
  // Phase I2
  'webhook.settings_changed': 'Changed the webhook settings',
  'webhook.created': 'Created a webhook',
  'webhook.updated': 'Updated a webhook',
  'webhook.paused': 'Stopped a webhook',
  'webhook.resumed': 'Resumed a webhook',
  'webhook.deleted': 'Deleted a webhook',
  // Phase I3: calendar feeds
  'calendar.settings_changed': 'Changed the calendar feed setting',
  'calendar.feed_created': 'Created a calendar feed link',
  'calendar.feed_revoked': 'Revoked a calendar feed link',
  // Phase I4: GitHub
  'github.repository_linked': 'Linked a repository to a project',
  'github.repository_unlinked': 'Unlinked a repository from a project',
  'github.branch_linked': 'Linked a branch to an issue',
  'github.branch_unlinked': 'Unlinked a branch from an issue',
  // Phase I5: Slack
  'slack.channel_linked': 'Chose a Slack channel for a project',
  'slack.channel_unlinked': 'Stopped posting a project to Slack',
  'organization.created': 'Created the workspace',
  'organization.updated': 'Changed workspace settings',
  'member.invited': 'Invited a member',
  'invitation.resent': 'Resent an invitation',
  'invitation.revoked': 'Revoked an invitation',
  'invitation.accepted': 'Accepted an invitation',
  'member.role_changed': 'Changed a role',
  'member.removed': 'Removed a member',
  'member.left': 'Left the workspace',
  'ownership.transferred': 'Transferred ownership',
  'department.created': 'Created a department',
  'department.updated': 'Changed a department',
  'department.deleted': 'Deleted a department',
  'team.created': 'Created a team',
  'team.updated': 'Changed a team',
  'team.deleted': 'Deleted a team',
  'team.member_added': 'Added someone to a team',
  'team.member_removed': 'Removed someone from a team',
  'team.member_role_changed': 'Changed a team role',
  'profile.updated': 'Updated a profile',
  'capacity.set': 'Set weekly capacity',
  'capacity.removed': 'Removed a capacity entry',
  'project.created': 'Created a project',
  'project.updated': 'Changed a project',
  'project.archived': 'Archived a project',
  'project.unarchived': 'Restored a project',
  'project.member_added': 'Added someone to a project',
  'project.member_removed': 'Removed someone from a project',
  'project.team_added': 'Added a team to a project',
  'project.team_removed': 'Removed a team from a project',
  'milestone.created': 'Added a milestone',
  'milestone.updated': 'Changed a milestone',
  'milestone.completed': 'Completed a milestone',
  'milestone.reopened': 'Reopened a milestone',
  'milestone.deleted': 'Deleted a milestone',
  'issue.created': 'Created an issue',
  'issue.updated': 'Changed an issue',
  'issue.assigned': 'Assigned an issue',
  'issue.deleted': 'Deleted an issue',
  'issue.transitioned': 'Changed an issue’s status',
  'issue.link_added': 'Linked two issues',
  'issue.link_removed': 'Removed an issue link',
  'issue.cloned': 'Cloned an issue',
  'issue.moved': 'Moved an issue to another project',
  'issue.merged': 'Merged an issue into another',
  'issue.restored': 'Restored an issue from the trash',
  'issue.purged': 'Permanently deleted an issue from the trash',
  'custom_field.created': 'Created a custom field',
  'custom_field.updated': 'Changed a custom field',
  'custom_field.deleted': 'Deleted a custom field',
  'custom_field.purged': 'Purged a custom field and its values',
  'label.created': 'Created a label',
  'label.updated': 'Changed a label',
  'label.deleted': 'Deleted a label',
  'comment.created': 'Wrote a comment',
  'comment.edited': 'Edited a comment',
  'comment.deleted': 'Deleted a comment',
  'attachment.added': 'Attached a file',
  'attachment.deleted': 'Removed an attachment',
  'holiday_calendar.created': 'Created a holiday calendar',
  'holiday_calendar.updated': 'Renamed a holiday calendar',
  'holiday_calendar.deleted': 'Deleted a holiday calendar',
  'holiday.created': 'Added a holiday',
  'holiday.updated': 'Changed a holiday',
  'holiday.deleted': 'Removed a holiday',
  'holiday.imported': 'Imported holidays',
  'time_off.requested': 'Requested time off',
  'time_off.approved': 'Approved time off',
  'time_off.rejected': 'Rejected time off',
  'time_off.cancelled': 'Cancelled time off',
  // Phase 9
  'review.requested': 'Asked for a review',
  'review.approved': 'Approved work',
  'review.changes_requested': 'Asked for changes',
  'project.self_approval_changed': 'Changed whether people may approve their own work',
  'blocker.raised': 'Raised a blocker',
  'blocker.resolved': 'Resolved a blocker',
  'work_log.corrected': 'Corrected someone else’s time entry',
  'timer.autostopped': 'A forgotten timer was stopped',
  // Phase 13A: security and admin. Security entries are written for each workspace the person belongs to.
  'security.two_factor_enabled': 'Turned on two-factor authentication',
  'security.two_factor_disabled': 'Turned off two-factor authentication',
  'security.recovery_codes_regenerated': 'Made new recovery codes',
  'security.recovery_code_used': 'Signed in with a recovery code',
  'security.session_revoked': 'Signed out a device',
  'security.sessions_revoked': 'Signed out all other devices',
  'security.data_exported': 'Downloaded their personal data',
  'audit.exported': 'Exported the audit log',
  'audit.retention_changed': 'Changed how long the audit log is kept',
  'audit.purged': 'Deleted audit entries past the retention period',
  // Phase 13B
  'member.offboarded': 'Offboarded a member',
  'security.two_factor_reset_requested': 'Asked for a two-factor reset',
  'security.two_factor_reset_cancelled': 'Cancelled a two-factor reset',
  'security.two_factor_reset_applied': 'Two-factor authentication was reset',
  // Phase 12B-1
  'issues.exported': 'Exported issues to CSV',
  // Phase 12B-2a
  'import.uploaded': 'Uploaded a CSV file to import issues',
  'import.previewed': 'Checked a CSV file before importing issues',
  // Phase 12B-2b
  'import.started': 'Confirmed a CSV import',
  'import.completed': 'A CSV import finished',
  'import.canceled': 'Canceled a CSV import',
  'import.failed': 'A CSV import stopped because of a problem',
  'import.report_downloaded': 'Downloaded the failed-rows report of a CSV import',
  // Platform admin: written by the product owner's staff, shown to the workspace's owner.
  'organization.suspended': 'The workspace was suspended by the service staff',
  'organization.reactivated': 'The workspace was reactivated by the service staff',
  'report.exported': 'Exported a report to CSV',
  'data_export.requested': 'Asked for a workspace data export',
  'data_export.completed': 'A workspace data export was built',
  'data_export.failed': 'A workspace data export could not be built',
  'data_export.downloaded': 'Downloaded a workspace data export',
  'data_export.expired': 'A workspace data export expired',
  'template.created': 'Created an issue template',
  'template.updated': 'Changed an issue template',
  'template.deleted': 'Deleted an issue template',
  'project_template.created': 'Created a project template',
  'project_template.updated': 'Changed a project template',
  'project_template.deleted': 'Deleted a project template',
  'project_template.used': 'Created a project from a template',
  'recurring.created': 'Created a recurring task',
  'recurring.updated': 'Changed a recurring task',
  'recurring.paused': 'Paused a recurring task',
  'recurring.resumed': 'Resumed a recurring task',
  'recurring.deleted': 'Deleted a recurring task',
  'recurring.run_now': 'Ran a recurring task now',
  'recurring.auto_paused': 'A recurring task was paused after repeated problems',
  'recurring.assignee_skipped': 'A recurring task left out an assignee or reviewer',
  // Phase I0: integrations
  'integration.enabled': 'Turned an integration on',
  'integration.disabled': 'Turned an integration off',
  'integration.connected': 'Connected an integration',
  'integration.connection_disabled': 'An integration connection was disabled',
  'integration.disconnected': 'Disconnected an integration',
  // Phase I1: public API
  'api.settings_changed': 'Changed the public API settings',
  'api_key.created': 'Created an API key',
  'api_key.revoked': 'An API key was revoked',
} as const;
export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

export type ActivityDto = {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  actor: { id: string; name: string } | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type OverviewDto = {
  organization: OrganizationDto;
  role: Role;
  memberCount: number;
  roleCounts: Partial<Record<Role, number>>;
  /** Null unless the viewer can manage members. */
  pendingInvitations: number | null;
  /** Null unless the viewer can read the activity log. */
  recentActivity: ActivityDto[] | null;
  teamCount: number;
  /** How many teams the viewer belongs to. */
  myTeamCount: number;
  /** Live projects the viewer is allowed to see. Private ones they cannot see are not counted. */
  projectCount: number;
  /** The most recently changed visible projects, newest first. */
  recentProjects: { id: string; key: string; name: string; status: string }[];
  /** Open issues assigned to the viewer, in projects they can see. */
  myOpenIssueCount: number;
};
