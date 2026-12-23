# Database

MySQL 8.4 (tested on MariaDB 10.11), Prisma migrations. Schema: `apps/api/prisma/schema.prisma`.

## Conventions

- snake_case tables and columns (`@map`). UUIDs as `CHAR(36)`.
- All timestamps are UTC. Dates are shown in the workspace time zone.
- `organization_id` on every company-owned table. Queries always filter on it.
- Soft delete for issues (`deleted_at`). Projects are archived, not deleted.
- Emailed tokens are random; only the SHA-256 hash is stored.

## Tables so far

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ email_verifications : has
  users ||--o{ password_resets : has
  organizations ||--o{ organization_members : has
  users ||--o{ organization_members : "belongs via"
  organizations ||--o{ invitations : has
  organizations ||--o{ activity_logs : has
  users ||--o{ invitations : "invites / accepts"
  users ||--o{ activity_logs : "acts"
  organizations ||--o{ departments : has
  organizations ||--o{ teams : has
  departments ||--o{ teams : groups
  teams ||--o{ team_members : has
  organization_members ||--o{ team_members : "joins via"
  organization_members ||--o| employee_profiles : has
  organization_members ||--o{ employee_skills : has
  organization_members ||--o{ employee_capacity : has
  departments ||--o{ employee_profiles : groups
  organization_members ||--o{ employee_profiles : "manages"
```

| Table                  | Phase | Notes                                                                                     |
| ---------------------- | ----- | ----------------------------------------------------------------------------------------- |
| `users`                | 1     | Unique email                                                                              |
| `sessions`             | 1     | Hashed token, revocable, 30 days                                                          |
| `email_verifications`  | 1     | Single use                                                                                |
| `password_resets`      | 1     | Single use                                                                                |
| `organizations`        | 2     | Unique `slug`, IANA `timezone`                                                            |
| `organization_members` | 2     | `role` enum. Unique `(organization_id, user_id)`                                          |
| `invitations`          | 2     | Unique `token_hash`. `accepted_at`, `revoked_at`, `expires_at`                            |
| `activity_logs`        | 2     | Append-only. `metadata` JSON                                                              |
| `departments`          | 3     | Unique `(organization_id, name)`                                                          |
| `teams`                | 3     | Optional department. Unique `(organization_id, name)`                                     |
| `team_members`         | 3     | `role` `lead` or `member`. Unique `(team_id, member_id)`                                  |
| `employee_profiles`    | 3     | One per member: designation, department, reporting manager                                |
| `employee_skills`      | 3     | One row per skill. Unique `(member_id, name)`, case-insensitive                           |
| `employee_capacity`    | 3     | Weekly hours with `effective_from`. Unique `(member_id, effective_from)`                  |
| `projects`             | 4     | Unique `(organization_id, project_key)`. Visibility, owner, manager, dates, `archived_at` |
| `project_members`      | 4     | People added directly. Unique `(project_id, member_id)`                                   |
| `project_teams`        | 4     | Teams assigned. Unique `(project_id, team_id)`                                            |
| `milestones`           | 4     | Name, optional `due_date`, `completed_at`                                                 |

## Phase 5 tables

| Table                    | Notes                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `issue_types`            | Task, Bug, Feature, Improvement per workspace. Unique `(organization_id, name)`                                         |
| `workflows`              | One default workflow per workspace for now                                                                              |
| `issue_statuses`         | Backlog, To Do, In Progress, In Review, Testing, Done, each with a `category` that reports use                          |
| `labels`                 | Name unique ignoring case, a colour                                                                                     |
| `issues`                 | `issue_number` unique per project; `parent_id` for subtasks; assignee, reviewer, reporter; `deleted_at` for soft delete |
| `issue_labels`           | Composite primary key `(issue_id, label_id)`                                                                            |
| `issue_relationships`    | `blocks` (source blocks target) or `relates` (stored once, smaller id first). Unique `(source, target, type)`           |
| `projects.issue_counter` | The last number handed out in the project                                                                               |

**Numbering.** `nextIssueNumber` raises `projects.issue_counter` inside the transaction that inserts the issue. The UPDATE holds the project row's lock until commit, so issues created at the same moment queue up and never share a number. A test creates twelve in parallel.

**Tenant integrity.** Same rules as before: every required link (project, type, status, parent, label, link ends) is a composite key including `organization_id`. Assignee, reviewer and reporter are single-column and `ON DELETE SET NULL`, so removing a person leaves their issues unassigned (the activity log keeps the history).

**Protected rows.** An issue's type and status are `ON DELETE RESTRICT`, so a status or type in use cannot be deleted by accident. The cost: deleting a whole workspace must delete its issues first (`prisma.issue.deleteMany({ where: { organizationId } })`, then the organization). The tests' `resetDatabase` does this, and Phase 11's data deletion must too.

**Defaults.** New workspaces get their types and workflow in the creating transaction (`issues.defaults.ts`). The migration backfills the same rows for workspaces that already exist.

## Phase 2 details

**organization_members.role:** `owner`, `admin`, `manager`, `team_lead`, `employee`, `viewer`. One owner per organization is enforced in the service layer with compare-and-set updates (MySQL has no partial unique index).

**invitations:** an invitation is "open" while `accepted_at` and `revoked_at` are null. Open and past `expires_at` shows as expired. A new invitation to the same address revokes the open one. The worker deletes invitations a week after they expire or are revoked.

**activity_logs:** `actor_id` is set to null if the user is deleted, so history survives. Resource types: `organization`, `member`, `invitation`.

Indexes worth knowing:

- `organization_members (organization_id, user_id)` unique, `(user_id)`, `(organization_id, role)`
- `invitations (token_hash)` unique, `(organization_id, email)`, `(organization_id, accepted_at, revoked_at)`, `(expires_at)`
- `activity_logs (organization_id, resource_type, resource_id, created_at)` named `activity_logs_org_resource_idx`, and `(organization_id, created_at)`

## Phase 3 details

**Tenant integrity in the database.** `organization_members` and `teams` have a unique `(organization_id, id)`. `team_members`, `employee_profiles`, `employee_skills` and `employee_capacity` reference them with a composite foreign key that includes `organization_id`, so a row naming one workspace's team and another's member is refused by MySQL itself. A test proves it.

**Optional references are single-column, ON DELETE SET NULL**: `teams.department_id`, `employee_profiles.department_id` and `employee_profiles.reporting_manager_id`. MySQL cannot null half of a composite key that includes the NOT NULL `organization_id`. Deleting a department or a manager therefore detaches things automatically, and the services check the tenant when these are set.

**Capacity.** `hours_per_week` is `DECIMAL(5,2)`. `effective_from` is a `DATE` with no time zone. The hours in force on a day are those of the row with the latest `effective_from` on or before that day, and "today" is computed in the workspace time zone. Rows are history: only a row with the same date is overwritten.

**Skills** are a table, not a JSON column, so the directory can filter and search on them with an index. The column collation (`utf8mb4_unicode_ci`) makes "React" and "react" the same skill.

**Profiles** are created lazily on the first edit; a member without a row has an empty profile.

## Phase 4 details

**Same integrity rules as Phase 3.** `project_members`, `project_teams` and `milestones` use composite foreign keys that include `organization_id`, so a row can never join one workspace's project to another's person or team. `projects` has a unique `(organization_id, id)` for this. `owner_id` and `manager_id` are single-column, `ON DELETE SET NULL`, with the service checking the tenant.

**The key is immutable.** `project_key` is stored in capitals, unique per workspace, and never updated. It will prefix issue numbers (`WEB-12`) in Phase 5.

**Archive, not delete.** `archived_at` marks a project archived. The plan also lists soft delete for projects; nothing needs it yet, so there is no `deleted_at` column. Add it with the first feature that deletes a project.

**Dates** (`start_date`, `target_date`, `due_date`) are `DATE` columns with no time zone, like capacity. "Overdue" for a milestone is computed against today in the workspace time zone and never changes any status.

**Visibility is a query, not a column of its own.** See `visibleProjects` in `docs/permissions.md`.

## Phase 5 details

Tables: `issue_types`, `workflows`, `issue_statuses`, `labels`, `issues`, `issue_labels`, `issue_relationships`, and `projects.issue_counter`.

- **Numbering.** `issues.issue_number` is unique per project. It comes from `projects.issue_counter`: the create transaction raises the counter with an UPDATE, which locks the project row until commit, so two issues created at the same moment queue and get different numbers. A test creates 12 in parallel. Deleted issues keep their number.
- **Types and statuses are data.** Each workspace gets four issue types and one default workflow (Backlog, To Do, In Progress, In Review, Testing, Done) when it is created; the migration backfills existing workspaces. A status has a `category`; reports and "done" checks use the category, not the name.
- **Protected references.** An issue's type and status use `ON DELETE RESTRICT` with a composite key including `organization_id`. This is the first RESTRICT, so deleting a workspace must delete its issues first (`DELETE FROM issues WHERE organization_id = ...`); the test reset does. Phase 11's data deletion must do the same.
- **Assignee, reporter, reviewer** are single-column, `ON DELETE SET NULL`. Removing a person leaves their issues unassigned. The current assignee is `issues.assignee_id`; earlier ones are in the activity log (`issue.assigned`, with `from` and `to`).
- **Subtasks** use `parent_id` (one level, enforced by the service). Deleting a parent soft-deletes its subtasks.
- **Links.** `issue_relationships` stores `blocks` (source blocks target) and `relates` (stored once, smaller id first). The service refuses self-links, duplicates, the same pair in reverse and blocking loops.
- **Soft delete** is `issues.deleted_at`; every read filters it through `visibleIssues`.

## Phase 6 custom fields

Migration `20261218000000_custom_fields`. Every table has `organization_id` and composite foreign keys, so a row can never point at another workspace's field, issue or option.

- `custom_field_definitions`: name, description, type, scope, `required`, `position`, `deleted_at` (soft delete). Name uniqueness among live fields is checked by the service, because a unique index cannot ignore deleted rows in MySQL.
- `custom_field_options`: the options of a select field.
- `custom_field_projects`: the projects of a field whose scope is `projects`.
- `custom_field_values`: one row per issue and field, **unique on (issue_id, field_id)**. Typed columns `text_value`, `number_value` (DECIMAL 18,4), `date_value`, `bool_value`, `member_value_id` (single-column FK, `SET NULL`).
- `custom_field_value_options`: the chosen options of a select value (one row for a single select, several for a multi select).
- Deleting a field sets `deleted_at` and keeps the values; the purge endpoint deletes the definition and the values cascade.

## Phase 6 bulk, move, merge and trash

Migration `20261219000000_issue_bulk_move_merge_trash`.

- `issues.deleted_by_id` (single-column FK, `SET NULL`) next to `deleted_at`. Deleting stamps the whole subtree with one timestamp, so a restore brings back exactly that set.
- `issues.merged_into_id` and `merged_at`. The FK is composite `(organization_id, merged_into_id)` with `ON DELETE CASCADE`: a merged source follows its target if the target is ever purged. Merged issues are left out of lists, counts and progress.
- `issue_key_aliases`: `(organization_id, project_key, issue_number)` is **unique**, composite FK to the issue (`CASCADE`). Written when an issue moves. Old numbers are never reused, so an alias can never clash with a live key.
- The purge job deletes issues whose `deleted_at` is older than 30 days. Children, links, labels, custom values and aliases go with them through the foreign keys.

## Phase 7 workflow

- `workflow_transitions` (organization_id, workflow_id, from_status_id, to_status_id, requires_reason): the allowed moves, unique per (workflow, from, to). Composite keys to `workflows` and `issue_statuses`.
- `issue_status_history`: append-only; `from_status_id` is null on the first row of an issue; `actor_id` is a user (set null if the user goes); `reason` up to 500 characters. Cascades with the issue; statuses are protected.
- `reviews`: the review record (`decision` requested, approved or changes_requested; Phase 9 added `reviewer_id`, `requested_by_id`, `self_approved`). Phase 7 reads it, Phase 9 writes it.
- `outbox_events`: transactional outbox for notifications (`type`, `payload`, `processed_at`).
- `projects.review_required` and `projects.testing_required` (default true).

## Phase 7 workflow

- `workflow_transitions` (organization_id, workflow_id, from_status_id, to_status_id, requires_reason): the allowed moves, unique per (workflow, from, to). Composite keys to `workflows` and `issue_statuses`.
- `issue_status_history`: append-only; `from_status_id` is null on the first row of an issue; `actor_id` is a user (set null if the user goes); `reason` up to 500 characters. Cascades with the issue; statuses are protected.
- `reviews`: the review record (`decision` requested, approved or changes_requested; Phase 9 added `reviewer_id`, `requested_by_id`, `self_approved`). Phase 7 reads it, Phase 9 writes it.
- `outbox_events`: transactional outbox for notifications (`type`, `payload`, `processed_at`).
- `projects.review_required` and `projects.testing_required` (default true).

## Phase 8A: collaboration tables

- `comments` (one level of replies; the key `(organization_id, issue_id, parent_id)` keeps a reply on its parent's issue; `body` JSON, `body_text` plain copy; soft delete; `copied_from_key` for merges), `comment_edits` (the text each edit replaced), `mentions` (only people who can see the project), `reactions` (unique `(target_id, member_id, emoji)`, where `target_id` is the comment or issue id), `issue_subscriptions` (unique `(issue_id, member_id)`), `attachments` (bytes in private object storage under `storage_key`; a merge copies rows and shares the key). Every table has `organization_id` and composite keys to its issue. An author, uploader or editor link is `SET NULL` when a member is removed; mentions, reactions and subscriptions are deleted with the member.

## Phase 8B notifications

Migrations `20270301000000_notifications`, `20270302000000_notification_email`, `20270303000000_notification_digests`.

- `notifications`: one row per person and event. Holds ids, `kind`, `data` (small JSON, no issue or comment text), `in_app`, `by_email`, `read_at`, `dedupe_key`, `digest_run_id`. Unique `(member_id, dedupe_key)` makes a replayed event harmless. Index `(member_id, read_at, created_at)` serves the inbox and the badge. Composite FKs `(organization_id, member_id)`, `(organization_id, issue_id)`; actor and subject links are single-column `ON DELETE SET NULL`.
- `notification_preferences`: one row per member: per-kind overrides (JSON), quiet hours with time zone, digest choice.
- `notification_deliveries`: one email per notification. Status `pending`, `sending`, `sent`, `dead`, `skipped`, with `attempts`, `last_error` and `sent_at`.
- `notification_unsubscribe_tokens`: `token_hash` unique, target (a kind or `digest`), `expires_at`, `used_at`.
- `notification_digest_runs`: one per (member, frequency, period key), unique. Status like a delivery; an empty period is recorded as `skipped`.
- The queue is the existing `outbox_events`. There is no second queue table.

## Phase 9: accountability and time

All tables carry `organization_id` and composite keys to their issue; optional person links are single-column `SET NULL`.

- `reviews` (extended): see above. `projects` gained `allow_self_approval` (default false); `review_required` and `testing_required` now default true for new projects only.
- `blockers`: `issue_id`, optional `blocking_issue_id`, `reason`, raised by/at, resolved by/at and `resolution_note`. Open means `resolved_at IS NULL`; the blocked flag is derived.
- `work_logs`: `member_id` (SET NULL), `issue_id`, `work_date` (workspace day), `minutes`, `note`, `source` (manual or timer), `needs_review`, `deleted_at`. `work_log_edits`: append-only previous values with `action` (edited, confirmed, deleted) and `correction`.
- `timers`: only running timers; `UNIQUE(member_id)` allows one per person.
- `daily_updates`: unique per member and day; `daily_update_issues` links the issues.

## Phase 10 holidays

- `holiday_calendars`: one workspace calendar (`team_id` NULL, `scope_key = 'org'`) and at most one per team (`scope_key = team id`). `scope_key` exists because MySQL unique indexes allow many NULLs; with it the database itself enforces "one of each". Foreign keys: `(organization_id, team_id) -> teams`, cascade, so a team calendar goes with its team.
- `holidays`: `date` is a calendar date with no time zone, `half_day` takes off half of that day. Unique `(calendar_id, date)`. Foreign key `(organization_id, calendar_id) -> holiday_calendars`, cascade.
- A person's holidays are the workspace calendar plus the calendars of every team they belong to. When both list the same date the day is off once (the larger reduction wins; see the calculation).
- Migration `20270201000000_holidays`.

## Phase 10 time off

- `time_off_entries`: one row per request. `start_date` and `end_date` are calendar dates (both included), `half_day` only for a single day, `type` is vacation, sick, personal or other, `status` is pending, approved or rejected. Foreign key `(organization_id, member_id) -> organization_members`, cascade. `approver_id` is a plain optional link that becomes NULL if the approver leaves; the activity log keeps who decided.
- Only `approved` rows reduce available hours. `listApprovedForMembers` in `modules/time-off/time-off.repository.ts` is the read the workload calculation uses.
- Overlap rule: a person cannot have two pending or approved entries that share a day. A rejected entry does not block a new request.
- Migration `20270202000000_time_off`.

## Phase 10 working days

- `employee_capacity.working_days` is a bit mask of ISO weekdays: Monday 1, Tuesday 2, Wednesday 4, Thursday 8, Friday 16, Saturday 32, Sunday 64. The migration `20270203000000_capacity_working_days` adds it with default 31, so every existing row becomes Monday to Friday. The API speaks arrays (`[1,2,3,4,5]`); `workingDaysToMask` and `maskToWorkingDays` in `packages/shared` convert.
- Available hours spread the weekly hours evenly over the working days. Holidays and leave on a day that is not a working day take nothing off.

## Phase 11: search

No new tables (uses existing tables + Meilisearch or PostgreSQL FTS index). Search reads `issues`, `projects`, `organization_members`, `comments` with filters.

## Phase 12A: reports

No new tables (uses existing tables). Reports read `issues`, `issue_status_history`, `work_logs`, `projects` for burndown, velocity, cumulative flow, cycle time, lead time.

## Phase 12B-1: issue export

No tables, columns or migrations. The export reads `issues` (and their type, status, people, labels, parent and custom field values) in keyset batches ordered by `(created_at, id)`, which the primary key and the existing `organization_id` indexes serve. `issues.exported` entries go into `activity_logs`.

## Phase 12B-2a: CSV import drafts

Migration `20271301000000_import_jobs` adds `import_jobs` (created with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`): `id`, `organization_id`, `project_id`, `created_by_id` (FK organization_members, SET NULL; the tenant is checked in code), `status` (`VARCHAR(24)`, plain string, default `uploaded`; values this phase uses: `uploaded`, `mapped`, `previewed`, `expired`), `revision` (int, starts at 1, rises with every saved mapping), `original_file_name`, `storage_key` (null once purged), `file_size`, `delimiter`, `row_count`, `column_headers`, `sample_rows`, `file_problems` (Json), `mapping`, `options`, `preview_summary`, `preview_problems` (Json, null until used), `previewed_at`, `created_at`, `updated_at`, `expires_at`. Composite FK `(organization_id, project_id)` to `projects` with CASCADE; `UNIQUE(organization_id, id)`; indexes on `(organization_id, project_id, status)`, `(status, expires_at)`, `created_by_id` and `storage_key`. The file itself is in private object storage under `orgs/<organization_id>/imports/<id>`. Nothing in this phase writes to `issues`, `labels`, `organization_members` or the custom-field tables.

## Phase 12B-2b: CSV import run

Migration `20271901000000_import_run`. `import_jobs` gains: `confirmed_at`, `confirmed_revision`, `confirmed_by_id` (FK organization_members, SET NULL; the run acts as this person), `started_at`, `finished_at`, `heartbeat_at`, `claim_token` (which worker owns the job), `cancel_requested_at`, `failure_reason`, `processed_count`, `created_count`, `skipped_count`, `failed_count`, `warned_count`, `report_storage_key`, `report_row_count`, `purged_at`, with indexes on `(status, heartbeat_at)`, `(status, finished_at)` and `confirmed_by_id`. `status` stays a plain string.

New table `import_rows` (`DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`): `id`, `organization_id`, `job_id`, `row_number` (header is 1), `state` (`pending`, `created`, `skipped`, `failed`, `empty`), `issue_id`, `warned`, `warnings` (Json), `error_text`, `walk_remaining` (Json, status ids still to walk to), `processed_at`, `created_at`. `UNIQUE(job_id, row_number)`; composite FK `(organization_id, job_id)` to `import_jobs` with CASCADE. `issue_id` is deliberately not a foreign key, so purging a trashed issue is never blocked. The report is stored at `orgs/<organization_id>/import-reports/<job id>`.

## Phase 13A: security and admin

- `two_factor_secrets`: one row per user (`user_id` unique, `ON DELETE CASCADE`). `secret_encrypted` is AES-256-GCM (`v1.iv.tag.ciphertext`). `confirmed_at` is null while enrolment is pending. `last_used_step` is the newest accepted TOTP step (replay guard). `failed_attempts` and `locked_until` are the per-person lock.
- `recovery_codes`: `user_id` (cascade), `code_hash` (CHAR 64, HMAC-SHA-256 keyed with the encryption key), `used_at`. Unique `(user_id, code_hash)`. A code is spent by a conditional update on `used_at IS NULL`.
- `two_factor_challenges`: `user_id` (cascade), `token_hash` (unique SHA-256), `attempts`, `expires_at`, `used_at`. Dead rows for a user are removed when they start a new sign-in.
- `organizations.audit_retention_days`: nullable integer. Null keeps entries forever.

These three tables belong to a person, not a workspace, so they carry no `organization_id`. Both migrations end every `CREATE TABLE` with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`: `20270501000000_two_factor`, `20270502000000_audit_retention`.

## Phase 13B: two-factor resets

Migration `20270801000000_two_factor_resets` adds `two_factor_resets`: `id`, `user_id` (FK users, CASCADE), `organization_id` (FK organizations, CASCADE; where the request came from), `requested_by_id` (FK organization_members, SET NULL; the tenant match is checked in code), `token_hash` (unique, SHA-256 hex), `effective_at`, `status` (`pending`, `cancelled`, `applied`), `pending_user_id` (unique; equals `user_id` while pending, NULL afterwards, so one pending reset per person), `cancelled_at`, `applied_at`, `created_at`, `updated_at`. Offboarding adds no tables.

## Phase 14: Platform admin tables (migration `20272201000000_platform_admin`)

`schema.prisma` changes:

- `enum PlatformStaffRole { viewer operator }`
- `model PlatformStaff` (`platform_staff`): `id`, `userId` (unique, relation to `User`, cascade), `role`, `note`, `createdAt`, `disabledAt`.
- `model PlatformAuditLog` (`platform_audit_log`): `id`, `staffUserId` (nullable, relation to `User`, set null), `staffEmail` (snapshot), `action`, `organizationId` (no foreign key, so entries outlive the organization), `reason`, `metadata` (JSON), `ip`, `createdAt`. Indexes on `createdAt`, `(organizationId, createdAt)` and `staffUserId`.
- `Organization`: new `suspendedAt`, `suspendedReason`, `suspendedByStaffId` (relation `OrganizationSuspendedBy` to `PlatformStaff`, set null) with indexes on `suspendedAt` and `suspendedByStaffId`.
- `User`: back-relations `platformStaff` and `platformAuditLogs`.

Both new tables end with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`.

## Deleting

Deleting an organization cascades to projects and everything in them, but **issues must be deleted first**: an issue's type and status are `RESTRICT`, so the database refuses otherwise (see Phase 5 details). Deleting an organization otherwise cascades to and to members, invitations, the activity log, departments, teams and everything people-related. Removing a member deletes their team memberships, profile, skills and capacity, and clears the reporting manager of anyone who reported to them. Deleting a user cascades to sessions, tokens and memberships, and nulls out their `actor_id` and invitation references. There is no delete endpoint yet; data deletion arrives with Phase 11.

## Phase 8A: collaboration tables

`comments` (one level of replies; the key `(organization_id, issue_id, parent_id)` keeps a reply on its parent's issue; `body` JSON, `body_text` plain copy; soft delete; `copied_from_key` for merges), `comment_edits` (the text each edit replaced), `mentions` (only people who can see the project), `reactions` (unique `(target_id, member_id, emoji)`, where `target_id` is the comment or issue id), `issue_subscriptions` (unique `(issue_id, member_id)`), `attachments` (bytes in private object storage under `storage_key`; a merge copies rows and shares the key). Every table has `organization_id` and composite keys to its issue. An author, uploader or editor link is `SET NULL` when a member is removed; mentions, reactions and subscriptions are deleted with the member.

## Planned (from project.md)

Workflow transitions and status history (6), collaboration (7), accountability (8), billing (12).

## Phase 8B notifications

Migrations `20270301000000_notifications`, `20270302000000_notification_email`, `20270303000000_notification_digests`.

- `notifications`: one row per person and event. Holds ids, `kind`, `data` (small JSON, no issue or comment text), `in_app`, `by_email`, `read_at`, `dedupe_key`, `digest_run_id`. Unique `(member_id, dedupe_key)` makes a replayed event harmless. Index `(member_id, read_at, created_at)` serves the inbox and the badge. Composite FKs `(organization_id, member_id)`, `(organization_id, issue_id)`; actor and subject links are single-column `ON DELETE SET NULL`.
- `notification_preferences`: one row per member: per-kind overrides (JSON), quiet hours with time zone, digest choice.
- `notification_deliveries`: one email per notification. Status `pending`, `sending`, `sent`, `dead`, `skipped`, with `attempts`, `last_error` and `sent_at`.
- `notification_unsubscribe_tokens`: `token_hash` unique, target (a kind or `digest`), `expires_at`, `used_at`.
- `notification_digest_runs`: one per (member, frequency, period key), unique. Status like a delivery; an empty period is recorded as `skipped`.

The queue is the existing `outbox_events`. There is no second queue table.

## Phase 13A: security and admin

- `two_factor_secrets`: one row per user (`user_id` unique, `ON DELETE CASCADE`). `secret_encrypted` is AES-256-GCM (`v1.iv.tag.ciphertext`). `confirmed_at` is null while enrolment is pending. `last_used_step` is the newest accepted TOTP step (replay guard). `failed_attempts` and `locked_until` are the per-person lock.
- `recovery_codes`: `user_id` (cascade), `code_hash` (CHAR 64, HMAC-SHA-256 keyed with the encryption key), `used_at`. Unique `(user_id, code_hash)`. A code is spent by a conditional update on `used_at IS NULL`.
- `two_factor_challenges`: `user_id` (cascade), `token_hash` (unique SHA-256), `attempts`, `expires_at`, `used_at`. Dead rows for a user are removed when they start a new sign-in.
- `organizations.audit_retention_days`: nullable integer. Null keeps entries forever.

These three tables belong to a person, not a workspace, so they carry no `organization_id`. Both migrations end every `CREATE TABLE` with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`: `20270501000000_two_factor`, `20270502000000_audit_retention`.

## Phase 9: accountability and time

All tables carry `organization_id` and composite keys to their issue; optional person links are single-column `SET NULL`.

- `reviews` (extended): see above. `projects` gained `allow_self_approval` (default false); `review_required` and `testing_required` now default true for new projects only.
- `blockers`: `issue_id`, optional `blocking_issue_id`, `reason`, raised by/at, resolved by/at and `resolution_note`. Open means `resolved_at IS NULL`; the blocked flag is derived.
- `work_logs`: `member_id` (SET NULL), `issue_id`, `work_date` (workspace day), `minutes`, `note`, `source` (manual or timer), `needs_review`, `deleted_at`. `work_log_edits`: append-only previous values with `action` (edited, confirmed, deleted) and `correction`.
- `timers`: only running timers; `UNIQUE(member_id)` allows one per person.
- `daily_updates`: unique per member and day; `daily_update_issues` links the issues.

## Phase 13B: two-factor resets

Migration `20270801000000_two_factor_resets` adds `two_factor_resets`: `id`, `user_id` (FK users, CASCADE), `organization_id` (FK organizations, CASCADE; where the request came from), `requested_by_id` (FK organization_members, SET NULL; the tenant match is checked in code), `token_hash` (unique, SHA-256 hex), `effective_at`, `status` (`pending`, `cancelled`, `applied`), `pending_user_id` (unique; equals `user_id` while pending, NULL afterwards, so one pending reset per person), `cancelled_at`, `applied_at`, `created_at`, `updated_at`. Offboarding adds no tables.

## Phase 12B-1: issue export

No tables, columns or migrations. The export reads `issues` (and their type, status, people, labels, parent and custom field values) in keyset batches ordered by `(created_at, id)`, which the primary key and the existing `organization_id` indexes serve. `issues.exported` entries go into `activity_logs`.

## Phase 12B-2a: CSV import drafts

Migration `20271301000000_import_jobs` adds `import_jobs` (created with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`): `id`, `organization_id`, `project_id`, `created_by_id` (FK organization_members, SET NULL; the tenant is checked in code), `status` (`VARCHAR(24)`, plain string, default `uploaded`; values this phase uses: `uploaded`, `mapped`, `previewed`, `expired`), `revision` (int, starts at 1, rises with every saved mapping), `original_file_name`, `storage_key` (null once purged), `file_size`, `delimiter`, `row_count`, `column_headers`, `sample_rows`, `file_problems` (Json), `mapping`, `options`, `preview_summary`, `preview_problems` (Json, null until used), `previewed_at`, `created_at`, `updated_at`, `expires_at`. Composite FK `(organization_id, project_id)` to `projects` with CASCADE; `UNIQUE(organization_id, id)`; indexes on `(organization_id, project_id, status)`, `(status, expires_at)`, `created_by_id` and `storage_key`. The file itself is in private object storage under `orgs/<organization_id>/imports/<id>`. Nothing in this phase writes to `issues`, `labels`, `organization_members` or the custom-field tables.

## Phase 12B-2b: CSV import run

Migration `20271901000000_import_run`. `import_jobs` gains: `confirmed_at`, `confirmed_revision`, `confirmed_by_id` (FK organization_members, SET NULL; the run acts as this person), `started_at`, `finished_at`, `heartbeat_at`, `claim_token` (which worker owns the job), `cancel_requested_at`, `failure_reason`, `processed_count`, `created_count`, `skipped_count`, `failed_count`, `warned_count`, `report_storage_key`, `report_row_count`, `purged_at`, with indexes on `(status, heartbeat_at)`, `(status, finished_at)` and `confirmed_by_id`. `status` stays a plain string.

New table `import_rows` (`DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`): `id`, `organization_id`, `job_id`, `row_number` (header is 1), `state` (`pending`, `created`, `skipped`, `failed`, `empty`), `issue_id`, `warned`, `warnings` (Json), `error_text`, `walk_remaining` (Json, status ids still to walk to), `processed_at`, `created_at`. `UNIQUE(job_id, row_number)`; composite FK `(organization_id, job_id)` to `import_jobs` with CASCADE. `issue_id` is deliberately not a foreign key, so purging a trashed issue is never blocked. The report is stored at `orgs/<organization_id>/import-reports/<job id>`.


## Platform admin tables (migration `20272201000000_platform_admin`)

`schema.prisma` changes:

- `enum PlatformStaffRole { viewer operator }`
- `model PlatformStaff` (`platform_staff`): `id`, `userId` (unique, relation to `User`, cascade), `role`, `note`, `createdAt`, `disabledAt`.
- `model PlatformAuditLog` (`platform_audit_log`): `id`, `staffUserId` (nullable, relation to `User`, set null), `staffEmail` (snapshot), `action`, `organizationId` (no foreign key, so entries outlive the organization), `reason`, `metadata` (JSON), `ip`, `createdAt`. Indexes on `createdAt`, `(organizationId, createdAt)` and `staffUserId`.
- `Organization`: new `suspendedAt`, `suspendedReason`, `suspendedByStaffId` (relation `OrganizationSuspendedBy` to `PlatformStaff`, set null) with indexes on `suspendedAt` and `suspendedByStaffId`.
- `User`: back-relations `platformStaff` and `platformAuditLogs`.

Both new tables end with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`.
