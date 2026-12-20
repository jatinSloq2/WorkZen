# API reference

Base path `/api/v1`. All state-changing requests need an `Origin` header equal to `WEB_ORIGIN` (browsers send it).

## Response format

```json
{ "success": true, "data": {} }
{ "success": false, "code": "FORBIDDEN", "message": "...", "errors": { "field": ["..."] } }
```

`errors` appears on validation failures (422) and on conflicts tied to one field.

### Lists

List endpoints return `data: { items, page, pageSize, total }` and accept `page` (from 1) and `pageSize` (1 to 100, default 25).

### Error codes

| Status | Code                                       | Meaning                                                 |
| ------ | ------------------------------------------ | ------------------------------------------------------- |
| 400    | `INVALID_TOKEN`                            | Link or invitation is invalid, used, revoked or expired |
| 401    | `UNAUTHENTICATED`                          | No valid session                                        |
| 403    | `FORBIDDEN`                                | Role lacks the permission, or cannot act on this target |
| 403    | `ROLE_NOT_ASSIGNABLE`                      | You cannot grant that role                              |
| 403    | `SELF_ROLE_CHANGE`                         | You cannot change your own role                         |
| 403    | `INVITATION_EMAIL_MISMATCH`                | Signed in with a different address than the invitation  |
| 403    | `CSRF_ORIGIN`                              | Missing or foreign Origin                               |
| 404    | `ORGANIZATION_NOT_FOUND`                   | Unknown id, or you are not a member                     |
| 404    | `MEMBER_NOT_FOUND`, `INVITATION_NOT_FOUND` | Not in this organization                                |
| 409    | `SLUG_TAKEN`                               | Workspace address in use                                |
| 409    | `ALREADY_MEMBER`                           | Person is already in the workspace                      |
| 409    | `OWNER_MUST_TRANSFER`                      | The owner cannot leave without transferring ownership   |
| 409    | `CONFLICT`                                 | Someone changed it first; refresh and retry             |
| 422    | `VALIDATION_FAILED`                        | See `errors`                                            |
| 429    | `RATE_LIMITED`                             | Too many attempts                                       |

## Auth (Phase 1)

| Method and path                                 | Notes                                            |
| ----------------------------------------------- | ------------------------------------------------ |
| `POST /auth/register`                           | Same answer whether or not the email exists      |
| `POST /auth/verify-email`                       | Single use, 24 hours                             |
| `POST /auth/resend-verification`                | Replaces the previous link                       |
| `POST /auth/login`                              | Needs a confirmed email. Sets the session cookie |
| `POST /auth/logout`                             | Revokes the session                              |
| `GET`, `PATCH /auth/me`                         | Current user, update name                        |
| `POST /auth/forgot-password`, `/reset-password` | Single use, 1 hour. Signs out every device       |
| `POST /auth/change-password`                    | Signs out the other devices                      |

## Organizations (Phase 2)

All routes need a session. `:orgId` is the organization id.

| Method and path                      | Permission     | Notes                                                           |
| ------------------------------------ | -------------- | --------------------------------------------------------------- |
| `GET /organizations`                 | signed in      | Your workspaces, each with your `role` and `memberId`           |
| `POST /organizations`                | signed in      | `{ name, slug?, timezone? }`. You become the owner. 10 per hour |
| `GET /organizations/:orgId`          | member         | The workspace and your role                                     |
| `PATCH /organizations/:orgId`        | `org.settings` | `{ name?, timezone? }` (IANA zone). Logs what changed           |
| `GET /organizations/:orgId/overview` | member         | Counts. Invitations and activity only if you may see them       |

## Members

| Method and path                                                   | Permission                | Notes                                                                                                      |
| ----------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:orgId/members`                               | `members.view`            | `q`, `role`, `sort` (`name`, `role`, `joined`), `order`. Emails and email search only for `members.manage` |
| `PATCH /organizations/:orgId/members/:memberId`                   | `members.manage`          | `{ role }`. See [permissions.md](permissions.md)                                                           |
| `DELETE /organizations/:orgId/members/:memberId`                  | self, or `members.manage` | Remove someone, or leave. Not the owner                                                                    |
| `POST /organizations/:orgId/members/:memberId/transfer-ownership` | `ownership.transfer`      | Owner becomes admin, target becomes owner                                                                  |

`:memberId` is the membership id (`MemberDto.id`), not the user id.

## Invitations

| Method and path                                     | Permission       | Notes                                                                                   |
| --------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| `GET /organizations/:orgId/invitations`             | `members.manage` | Open invitations, each `pending` or `expired`                                           |
| `POST /organizations/:orgId/invitations`            | `members.manage` | `{ email, role }`. Replaces an open one for the same address. 60 per hour per workspace |
| `POST /organizations/:orgId/invitations/:id/resend` | `members.manage` | New link and expiry. The old link stops working                                         |
| `DELETE /organizations/:orgId/invitations/:id`      | `members.manage` | Revoke                                                                                  |
| `POST /invitations/preview`                         | none             | `{ token }`. What the invitee is joining. 30 per hour per IP                            |
| `POST /invitations/accept`                          | signed in        | `{ token }`. Must be signed in as the invited address                                   |

Invitations are random, single use and expire after 7 days. Only a SHA-256 hash is stored.

## Activity log

| Method and path                      | Permission   | Notes                         |
| ------------------------------------ | ------------ | ----------------------------- |
| `GET /organizations/:orgId/activity` | `audit.read` | `action` filter. Newest first |

Actions: `organization.created`, `organization.updated`, `member.invited`, `invitation.resent`, `invitation.revoked`, `invitation.accepted`, `member.role_changed`, `member.removed`, `member.left`, `ownership.transferred`.

## Departments (Phase 3)

Mounted under `/organizations/:orgId/departments`. A workspace has at most 100.

| Method and path                     | Permission           | Notes                                                                   |
| ----------------------------------- | -------------------- | ----------------------------------------------------------------------- |
| `GET /departments`                  | `members.view`       | `q`, paging. Each has `teamCount` and `peopleCount`                     |
| `POST /departments`                 | `departments.manage` | `{ name, description? }`. Names are unique per workspace, any case      |
| `PATCH /departments/:departmentId`  | `departments.manage` | `{ name?, description? }`. Send `null` or `""` to clear the description |
| `DELETE /departments/:departmentId` | `departments.manage` | Teams and people keep existing; they just lose the department           |

## Teams (Phase 3)

`:memberId` below is the membership id, as in the Members API.

| Method and path                           | Permission         | Notes                                                                                      |
| ----------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `GET /teams`                              | `members.view`     | `q`, `departmentId`, `mine=1`, `sort` (`name`, `members`, `created`), `order`, paging      |
| `POST /teams`                             | `teams.administer` | `{ name, description?, departmentId?, leadMemberIds? }`. Leads must be able to lead        |
| `GET /teams/:teamId`                      | `members.view`     | Team plus its members. `canManage` and `canAdminister` say what the caller may do          |
| `PATCH /teams/:teamId`                    | `teams.manage`     | `{ name?, description?, departmentId? }`. A team lead may only change `description`        |
| `DELETE /teams/:teamId`                   | `teams.administer` | Members stay in the workspace                                                              |
| `POST /teams/:teamId/members`             | `teams.manage`     | `{ memberId, role? }`. A team lead may add ordinary members to a team they lead, not leads |
| `PATCH /teams/:teamId/members/:memberId`  | `teams.administer` | `{ role: "lead" \| "member" }`. Leads must be owner, admin or team lead; at most 5 leads   |
| `DELETE /teams/:teamId/members/:memberId` | `teams.manage`     | A team lead may remove ordinary members, not leads                                         |

`teams.manage` at route level only means "may be a team lead". The service then checks the caller leads **this** team. Extra error codes: `TEAM_EXISTS` (409), `LEAD_NOT_ELIGIBLE` (422), `LEAD_LIMIT` (409), `ALREADY_IN_TEAM` (409), `TEAM_LEAD_LIMIT` (403), `TEAM_NOT_FOUND`, `TEAM_MEMBER_NOT_FOUND`, `DEPARTMENT_EXISTS`, `DEPARTMENT_LIMIT`, `DEPARTMENT_NOT_FOUND`.

## People (Phase 3)

| Method and path                                 | Permission                 | Notes                                                                                                   |
| ----------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /people`                                   | `members.view`             | `q` (name, designation, skill, and email for admins), `departmentId`, `teamId`, `skill`, `sort`, paging |
| `GET /people/:memberId`                         | `members.view`             | Person plus `access`: `editProfile` (`full`, `own`, null), `viewCapacity`, `manageCapacity`             |
| `PATCH /people/:memberId`                       | see below                  | `{ designation?, skills?, departmentId?, reportingManagerId? }`                                         |
| `GET /people/:memberId/capacity`                | `capacity.view` in scope   | `{ current, next, entries, canManage }`                                                                 |
| `PUT /people/:memberId/capacity`                | `capacity.manage` in scope | `{ hoursPerWeek, effectiveFrom, workingDays? }`. Same date replaces that entry. `workingDays` are ISO weekdays, 1 is Monday; left out, a new entry is Monday to Friday and an existing one keeps its days |
| `DELETE /people/:memberId/capacity/:capacityId` | `capacity.manage` in scope | Returns the new capacity                                                                                |

Profile edits: owners and admins change everything for anyone. A person changes their own `designation` and `skills` only (viewers cannot edit). Sending `departmentId` or `reportingManagerId` for yourself without `people.manage` is `FIELD_NOT_ALLOWED` (403). A reporting manager must be in the workspace, cannot be the person, and cannot create a loop (`REPORTING_CYCLE`, 422). Skills are trimmed, de-duplicated ignoring case, at most 20, 40 characters each.

Capacity: `hoursPerWeek` is 0 to 168 with at most two decimals; `effectiveFrom` is a calendar date `YYYY-MM-DD`. `current` is the latest entry on or before today **in the workspace time zone**; `next` is the soonest later one.

Activity actions added: `department.created|updated|deleted`, `team.created|updated|deleted`, `team.member_added|member_removed|member_role_changed`, `profile.updated`, `capacity.set|removed`.

## Projects (Phase 4)

Mounted under `/organizations/:orgId/projects`. A project the caller cannot see answers **404** (`PROJECT_NOT_FOUND`) on every route below, exactly like one that does not exist. Mutations return the whole fresh project.

| Method and path                                 | Permission         | Notes                                                                                                                                                                |
| ----------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /projects`                                 | `members.view`     | `q` (name or key), `status`, `priority`, `visibility`, `mine=1`, `archived=1`, `sort` (`name`, `key`, `target`, `updated`, `created`), paging. Only visible projects |
| `POST /projects`                                | `projects.create`  | `{ key, name, description?, visibility?, priority?, status?, startDate?, targetDate?, ownerId?, managerId? }`                                                        |
| `GET /projects/:projectId`                      | `members.view`     | Summary plus `members`, `teams`, `milestones` and `access` (`canManage`, `canArchive`, `canChangeOwner`)                                                             |
| `PATCH /projects/:projectId`                    | `projects.manage`  | Any of the fields above except `key`. Only owners and admins may change `ownerId`                                                                                    |
| `POST /projects/:projectId/archive`             | `projects.archive` | 409 if already archived                                                                                                                                              |
| `POST /projects/:projectId/unarchive`           | `projects.archive` | 409 if not archived                                                                                                                                                  |
| `POST /projects/:projectId/members`             | `projects.manage`  | `{ memberId }`                                                                                                                                                       |
| `DELETE /projects/:projectId/members/:memberId` | `projects.manage`  |                                                                                                                                                                      |
| `POST /projects/:projectId/teams`               | `projects.manage`  | `{ teamId }`                                                                                                                                                         |
| `DELETE /projects/:projectId/teams/:teamId`     | `projects.manage`  |                                                                                                                                                                      |
| `POST /projects/:projectId/milestones`          | `projects.manage`  | `{ name, description?, dueDate? }`. At most 100 per project                                                                                                          |
| `PATCH /projects/:projectId/milestones/:id`     | `projects.manage`  | `{ name?, description?, dueDate?, completed? }`                                                                                                                      |
| `DELETE /projects/:projectId/milestones/:id`    | `projects.manage`  |                                                                                                                                                                      |

Keys are 2 to 10 letters or digits starting with a letter, stored in capitals, unique per workspace and never changed. Writes on an archived project are 409 `PROJECT_ARCHIVED`. Other codes: `PROJECT_KEY_TAKEN` (409), `PROJECT_RUNNER_NOT_ELIGIBLE` (422), `ALREADY_MEMBER`, `ALREADY_ASSIGNED` (409), `MILESTONE_LIMIT` (409), `MILESTONE_NOT_FOUND`, `PROJECT_MEMBER_NOT_FOUND`, `PROJECT_TEAM_NOT_FOUND`. Removing or demoting a person who owns or manages a live project is 409 `MEMBER_RUNS_PROJECTS`.

The workspace overview now also returns `projectCount` and `recentProjects`, both counted through the same visibility rule.

Activity actions added: `project.created|updated|archived|unarchived`, `project.member_added|member_removed|team_added|team_removed`, `milestone.created|updated|completed|reopened|deleted`.

## Issues (Phase 5)

Mounted under `/organizations/:orgId/issues`. `:issueRef` is an issue id or a key such as `WEB-12`. An issue in a project the caller cannot see answers **404** (`ISSUE_NOT_FOUND`) on every route, like one that does not exist. Mutations return the whole fresh issue as `{ issue }`.

| Method and path                               | Permission      | Notes                                                                                                                                                                                                                                                                             |
| --------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /issues/meta`                            | `members.view`  | `{ types, statuses, labels }` for forms and filters                                                                                                                                                                                                                               |
| `GET /issues`                                 | `members.view`  | `q` (title or key), `projectId`, `statusId`, `category`, `typeId`, `priority`, `assignee` (`me`, `none` or id), `reporter`, `labelId`, `state` (`open`, `closed`), `overdue=1`, `topLevel=1`, `sort`, `order`, paging. Archived projects are left out unless `projectId` is given |
| `POST /issues`                                | `issues.create` | `{ projectId or parentId, title, description?, typeId?, statusId? (Backlog or To Do), priority?, assigneeId?, reviewerId?, startDate?, dueDate?, estimateHours?, labelIds? }`                                                                                                     |
| `GET /issues/:issueRef`                       | `members.view`  | Summary plus `description`, `parent`, `subtasks`, `links`, `projectArchived`, `access`                                                                                                                                                                                            |
| `PATCH /issues/:issueRef`                     | `issues.create` | Any of title, description, typeId, priority, reviewerId, startDate, dueDate, estimateHours, labelIds (replaces the set). No status or assignee                                                                                                                                    |
| `POST /issues/:issueRef/assign`               | `issues.create` | `{ assigneeId }`, null unassigns. The scope rules in `permissions.md` apply                                                                                                                                                                                                       |
| `DELETE /issues/:issueRef`                    | `issues.create` | Soft delete of the issue and its subtasks. Owner, admin, the project's owner or manager, or the reporter                                                                                                                                                                          |
| `POST /issues/:issueRef/links`                | `issues.create` | `{ issue (id or key), type: blocks, blocked_by, relates }`                                                                                                                                                                                                                        |
| `DELETE /issues/:issueRef/links/:id`          | `issues.create` |                                                                                                                                                                                                                                                                                   |
| `GET /labels`                                 | `members.view`  | With `issueCount`                                                                                                                                                                                                                                                                 |
| `POST /labels`, `PATCH`, `DELETE /labels/:id` | `labels.manage` | `{ name, color (#RRGGBB) }`. Names are unique ignoring case. Deleting removes the label from every issue                                                                                                                                                                          |

Phase 6 part 1 (epics and hierarchy):

| Method and path                     | Permission      | Notes                                                                                                                                                                                                                |
| ----------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /issues/:issueRef/transition` | `issues.create` | `{ statusId, reason? }`. The workflow rules decide (Phase 7). 409 `TRANSITION_NOT_ALLOWED`, `STAGE_SKIPPED`, `ISSUE_BLOCKED`, `APPROVAL_REQUIRED`, `OPEN_CHILDREN`, `ISSUE_CHANGED`; 422 `REASON_REQUIRED` (field `reason`). Writes `issue.transitioned`, a history row and an outbox event in one transaction |
| `GET /issues/:issueRef/history` | `members.view` | Status history, newest first: from, to, actor, reason, time |
| `PATCH /issues/:issueRef`           | `issues.create` | Now also `parentId` (id, or null to detach). `GET /issues` now also takes `parentId`                                                                                                                                 |

The hierarchy is epic (type `Epic`, icon `epic`) > story or task > subtask: at most 3 levels (`HIERARCHY_TOO_DEEP`, 422), an epic is always top level (`EPIC_CANNOT_HAVE_PARENT`, 422), a child lives in its parent's project, and an issue cannot go under itself or its own descendants (`HIERARCHY_LOOP`, 422). Issues carry `progress` (`{ total, done, percent }` of direct children in a Done status, null without children), calculated on read. The detail also has `level` and `canAddChildren`. `PATCH /projects/:id` accepts `allowDoneWithOpenChildren`, for owners and admins only.

Codes: `ISSUE_NOT_FOUND` (404), `PROJECT_ARCHIVED` (409), `SUBTASK_LIMIT` (409), `ASSIGNEE_NOT_ELIGIBLE`, `ASSIGNEE_CANNOT_SEE_PROJECT`, `REVIEWER_NOT_ELIGIBLE`, `REVIEWER_CANNOT_SEE_PROJECT` (422), `LINK_TO_SELF` (422), `LINK_EXISTS`, `LINK_CYCLE`, `LINK_LIMIT` (409), `LINK_NOT_FOUND` (404), `LABEL_NAME_TAKEN`, `LABEL_LIMIT` (409), `LABEL_NOT_FOUND` (404). Projects and the overview now also report issue counts (`issueCount`, `issuesDone`, `myOpenIssueCount`).

Activity actions added: `issue.created|updated|assigned|deleted`, `issue.link_added|link_removed`, `label.created|updated|deleted`. `issue.assigned` records `from` and `to`, so earlier assignees stay in the log.

## Workflow (Phase 7)

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /projects/:projectId/workflow` | `members.view` | `{ workflow: { statuses, moves, reviewRequired, testingRequired } }`. `moves` are the moves this project allows after the review and testing switches. The board uses it to refuse impossible drops early; the server still checks every move. 404 for a project the caller cannot see |
| `PATCH /projects/:projectId` | `projects.manage` | Now also `reviewRequired` and `testingRequired`. Owners and admins only (403 otherwise) |

`GET /issues` also takes `epicId` (everything under one epic, at any depth) and every issue summary has `epic: { id, key, title } | null`.

Bulk status (`POST /issues/bulk`, `action: "status"`) takes an optional `reason`, used for every issue whose move needs one. Each issue answers `done` or `refused` with the code above.

## Custom fields (Phase 6, part 2)

Mounted under `/organizations/:orgId/custom-fields`. Only owners and admins write; everyone with `members.view` reads the fields that apply to projects they can see (project ids they cannot see are left out, `valueCount` is `null`).

| Method and path                          | Permission             | Notes                                                                                                                                                                                                                              |
| ---------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /custom-fields`                     | `members.view`         | `projectId` (only fields that apply to it), `state` (`active` default, or `deleted`, admins only see content). Returns `{ fields }`                                                                                                |
| `POST /custom-fields`                    | `custom_fields.manage` | `{ name, description?, type, required?, scope (organization or projects), projectIds?, options? }`. Types: `text`, `number`, `date`, `single_select`, `multi_select`, `checkbox`, `person`, `link`. Max 50 live fields, 50 options |
| `PATCH /custom-fields/:fieldId`          | `custom_fields.manage` | Name, description, required, scope, projectIds, options (`{ id?, label }[]` replaces the set; a missing option is removed with the values that chose it). The type never changes                                                   |
| `DELETE /custom-fields/:fieldId`         | `custom_fields.manage` | Hides the field everywhere. Values are kept                                                                                                                                                                                        |
| `POST /custom-fields/:fieldId/purge`     | `custom_fields.manage` | Only for a deleted field. Removes the field and all its values                                                                                                                                                                     |
| `GET /projects/:projectId/custom-fields` | `members.view`         | Live fields for one project                                                                                                                                                                                                        |

Issues: `POST` and `PATCH /issues` take `customFields: { <fieldId>: value }`. `null` (or an empty text or list) clears a value. A value shows only while its field is live and applies to the issue's project. Issue summaries carry `customValues: { <fieldId>: { value, label } }`. `GET /issues` takes `cf=<fieldId>:<value>`, repeatable, at most 5, all must match: text is "contains", number and date take `eq:`, `gte:` or `lte:` before the value, a checkbox is `true` or `false`, a person is an id or `none`, selects take option ids joined by commas (any of them).

Required fields are enforced on create, when a PATCH would empty one, and on every status change (`POST /issues/:ref/transition`). A checkbox cannot be required.

Codes: `CUSTOM_FIELD_NOT_FOUND` (404), `CUSTOM_FIELD_NAME_TAKEN` (409, compared ignoring case among live fields), `CUSTOM_FIELD_LIMIT` (409), `CUSTOM_FIELD_OPTION_TAKEN` (409), `CUSTOM_FIELD_NOT_DELETED` (409, purge of a live field), `CUSTOM_FIELD_NOT_AVAILABLE` (422, the field does not apply to the issue's project), `CUSTOM_FIELD_REQUIRED` (422, errors keyed `customFields.<fieldId>`).

Activity actions added: `custom_field.created|updated|deleted|purged`.

## Bulk, clone, move, merge and trash (Phase 6, parts 3 to 5)

All under `/organizations/:orgId/issues`. Registered before `/:issueRef`, so `bulk` and `trash` are never read as issue keys.

| Method and path                       | Permission       | Notes                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /issues/bulk`                   | `issues.bulk`    | `{ action, issueIds (1 to 200), ...value }`. Actions: `status` (`statusId`), `assignee` (`assigneeId` or null), `priority`, `labels` (`mode` add, remove or set, `labelIds`), `due_date` (`dueDate` or null), `move` (`projectId`), `delete` (to the trash)                             |
| `POST /issues/:ref/clone`             | `issues.create`  | `{ title?, includeChildren? }`. New number, same project. Copies fields, labels and custom values, not assignee, links or comments. Starts in Backlog or To Do. Up to 100 issues with children                                                                                          |
| `POST /issues/:ref/move`              | `issues.create`  | `{ projectId }`. Only a top-level issue; its children move with it. Everything gets a new key in the target; old keys stay in `issue_key_aliases`, so `GET /issues/OLD-5` still returns the issue (under its new key). The owner, admin, project owner or manager, or reporter may move |
| `POST /issues/:ref/merge`             | `issues.create`  | `{ into }` (key or id). Same project only. The target survives and receives the links the caller can see. The source gets `mergedInto`, becomes read-only (`ISSUE_MERGED`, 409) and leaves lists, counts and progress. A source with children is refused                                |
| `GET /issues/trash`                   | `issues.restore` | Deleted issues (roots only), newest first, with `deletedBy`, `childCount`, `daysLeft`. Owners and admins see all, managers their projects', employees their own (reported or deleted by them). Private projects stay hidden                                                             |
| `POST /issues/trash/:issueId/restore` | `issues.restore` | Restores the issue and the children deleted with it. Keeps the number, comments and links. `PARENT_IN_TRASH` (409) while the parent is still in the trash                                                                                                                               |
| `DELETE /issues/:ref`                 | `issues.create`  | Now moves the issue and its whole subtree to the trash (`deleted_at`, `deleted_by_id`)                                                                                                                                                                                                  |

**Bulk answer.** Always HTTP 200 once the request itself is valid. `{ action, results: [{ issueId, key, outcome, code?, message? }], summary: { done, refused, failed } }`. Each issue is loaded with the caller's visibility (an unknown or hidden issue is `refused` with `ISSUE_NOT_FOUND` and `key: null`), then checked against the scope of `issues.bulk`, then goes through the same rules as a single change. `refused` is a rule or permission, `failed` an unexpected error that is logged and leaves that issue untouched. Items run one after another and are independent.

Codes added: `ISSUE_MERGED` (409), `MOVE_CHILD`, `SAME_PROJECT`, `MOVE_PEOPLE_CANNOT_SEE_TARGET`, `MERGE_INTO_SELF`, `MERGE_OTHER_PROJECT` (422), `MERGE_HAS_CHILDREN` (409), `CLONE_TOO_LARGE` (422), `PARENT_IN_TRASH` (409). The detail DTO gains `mergedInto` and `access.canClone|canMove|canMerge`.

Activity actions added: `issue.cloned|moved|merged|restored|purged`. A worker job (`purge-trash`, daily) deletes issues that have been in the trash more than 30 days, and logs each as `issue.purged` with no actor.

## Phase 10 holidays

All under `/organizations/:orgId/holidays`. Reading needs only membership (`members.view`); writing needs `holidays.manage` (owner, admin). Another workspace's ids are 404.

| Method and path | What |
| --- | --- |
| `GET /calendars` | Calendars, workspace first, with holiday counts |
| `POST /calendars` | `{ name, teamId? }`. No `teamId` means the workspace calendar. 409 `HOLIDAY_CALENDAR_EXISTS` if that scope has one |
| `PATCH /calendars/:calendarId` | Rename |
| `DELETE /calendars/:calendarId` | Delete with its holidays |
| `GET /calendars/:calendarId/holidays?year=` | `{ calendar, holidays }`, by date |
| `POST /calendars/:calendarId/holidays` | `{ date, name, halfDay? }`. 409 `HOLIDAY_EXISTS` on a repeated date |
| `POST /calendars/:calendarId/holidays/import` | `{ holidays: [...] }`, at most 400, all or nothing. Known dates are updated. Answer `{ created, updated, holidays }` |
| `PATCH /holidays/:holidayId`, `DELETE /holidays/:holidayId` | Edit or remove |

Codes: `HOLIDAY_CALENDAR_NOT_FOUND`, `HOLIDAY_NOT_FOUND` (404), `HOLIDAY_LIMIT` (409, 800 per calendar). Activity actions: `holiday_calendar.created|updated|deleted`, `holiday.created|updated|deleted|imported`.

## Phase 10 time off

All under `/organizations/:orgId/time-off`. Entries a person may not see are 404, never 403.

| Method and path | What |
| --- | --- |
| `GET /?scope=mine\|review\|all&status=&memberId=&from=&to=` | `{ entries }`, newest first, at most 200. `mine` is the caller's own, `review` is entries the caller may decide (not their own), `all` is everything the caller may see |
| `POST /` | Request time off for yourself: `{ startDate, endDate, halfDay?, type?, reason? }`. Not for viewers. 409 `TIME_OFF_OVERLAP` on a shared day |
| `POST /:entryId/decision` | `{ decision: 'approved' \| 'rejected', note? }`. 403 for your own request unless you are owner or admin, 409 `TIME_OFF_DECIDED` if already decided |
| `DELETE /:entryId` | Withdraw your own entry or revoke one you may decide |

Each entry carries `canDecide` and `canCancel` for the caller. Who sees what: owner and admin everything; a team lead their own team; a reporting manager their reports (any role); everyone their own. Activity actions: `time_off.requested|approved|rejected|cancelled`.

## Phase 10 workload

Under `/organizations/:orgId/workload`. Another workspace's ids are never found.

| Method and path | Needs | What |
| --- | --- | --- |
| `GET /?range=week\|month&date=YYYY-MM-DD` | `workload.view` | `{ workload }`: the period (`from`, `to`), `scope`, `partialView`, `people[]`, `teams[]` and `assignees[]`. `date` is any day inside the period; omitted means today in the workspace time zone. A week is Monday to Sunday |
| `GET /assign-check?assigneeId=&issueId=&estimateHours=&dueDate=` | `issues.assign` | `{ check }`: the assignee's projected utilization for the week of the due date (this week without one). Advice only: it never blocks |

Each person has `scheduledHours`, `holidayHours`, `leaveHours`, `availableHours`, `remainingHours`, `utilization` (null when no hours are available), `label` (`under`, `balanced`, `near`, `over`, `on_leave`, `no_capacity`) and five issue lists. `counted` is open, estimated work due in the period that has no open children; `unestimated` is the same without an estimate (never counted as zero); `noDueDate` is open work with no due date; `overdue` is open, childless work due before the period started, with each issue's `estimateHours` (null when there is none), shown but never part of `remainingHours` or `utilization`; `withOpenChildren` is open issues whose open children carry the work, listed and never counted, so a parent and its children never count twice. People are in alphabetical order, never ranked.

Who is in `people`: owner and admin everyone who can hold work; a manager themselves and the people in projects they own, manage or belong to; a team lead themselves and the people in teams they lead; an employee only themselves. Viewers get 403. `teams` is filled only for owner, admin (all teams) and team lead (their teams), because a team total is shown only to someone who sees every member. Issues are limited to what the caller may see, so a private project's issues never appear to someone outside it (`partialView` says so).

An issue being assigned that has open children adds no hours: `assign-check` answers `counts: false, reason: 'has_open_children'`. `assign-check` returns the band without hours or percentages (`detailed: false`) when the caller may not see that person's workload. The existing `POST /issues/:id/assign` is unchanged for callers; it now also records the new assignee's projected band in the activity entry.

## Phase 8B notifications

Under `/organizations/:orgId/notifications`, all needing `notifications.use`. Every row is re-checked for access on every read, so another workspace's or a private project's notification is never returned or counted.

| Method and path | What |
| --- | --- |
| `GET /?page=&pageSize=&filter=all\|unread` | `{ items, page, pageSize, total, unread }`. `items[]`: `id`, `kind`, `summary`, `readAt`, `createdAt`, `actor`, `issue` (key, title, projectName) and `href`. Text is built at read time from the live issue. Trashed issues are hidden |
| `GET /unread-count` | `{ unread }`, visible rows only |
| `POST /:id/read` | `{ unread }`. A row the caller cannot see is a 404 |
| `POST /read-all` | `{ unread }`. Marks only rows the caller can see |
| `GET /preferences` | `{ preferences }`: per kind `{ inApp, email }`, `quietHours` `{ enabled, start, end, timezone }`, `digest` (`off`, `daily`, `weekly`) and `organizationTimezone` |
| `PUT /preferences` | Partial update of `kinds`, `quietHours` or `digest`; returns `{ preferences }` |

Public, rate limited (30 an hour): `POST /api/v1/notifications/unsubscribe { token }` returns `{ result: { target, label } }`. The token is single use, valid 30 days, stored only as a SHA-256 hash, and turns off email for one kind (or the digest). A used, expired or unknown token gives the same 400.

Socket.IO on the API origin, path `/socket.io`: the session cookie is the credential and the `Origin` must equal `WEB_ORIGIN`. A connection joins only the room `user:<userId>`. Events: `notification:new` (`{ organizationId, notification }`) and `notification:unread` (`{ organizationId, unread }`). The server re-checks access before each push. The web app polls the unread count every minute and on focus instead.

## Phase 13A: security and admin

All routes use the usual `{ success, data }` envelope unless noted. Codes are never logged or returned except the one-time lists below.

### Two-factor authentication (`/auth`)

| Method and path | Who | Body | Answer |
| --- | --- | --- | --- |
| `POST /auth/login` | anyone | `email`, `password` | `{ user }`, **or** `{ twoFactorRequired: true, challengeToken, expiresAt }` with no cookie when 2FA is on |
| `POST /auth/login/2fa` | anyone with a challenge | `challengeToken`, `code` (6 digits or a recovery code) | `{ user }` and the session cookie. `401 INVALID_CODE`, `401 INVALID_CHALLENGE` (unknown, used, expired or out of attempts), `429 TWO_FACTOR_LOCKED` |
| `GET /auth/2fa` | signed in | | `{ twoFactor: { enabled, pending, enabledAt, recoveryCodesRemaining } }` |
| `POST /auth/2fa/enroll` | signed in | `password` | `{ enrollment: { secret, otpauthUri, issuer, accountName } }`. `400 INVALID_PASSWORD`, `409 TWO_FACTOR_ALREADY_ENABLED` |
| `POST /auth/2fa/confirm` | signed in | `code` | `{ recoveryCodes: string[10] }`, shown once. Signs out the other sessions. `400 INVALID_CODE`, `409 NO_PENDING_ENROLLMENT` |
| `POST /auth/2fa/disable` | signed in | `password`, `code` | `{ message }`. Signs out the other sessions. `409 TWO_FACTOR_NOT_ENABLED` |
| `POST /auth/2fa/recovery-codes` | signed in | `password`, `code` | `{ recoveryCodes: string[10] }`, replaces every old code |

A TOTP code is accepted one 30-second step either side of now, and never twice. Five wrong codes lock the person for 15 minutes (`429 TWO_FACTOR_LOCKED`). Per-address limits: `/login/2fa` 30 per 15 minutes; the other four 20 per 15 minutes per person.

### Sessions (`/auth/sessions`, signed in, own sessions only)

- `GET /auth/sessions` returns `{ sessions: [{ id, device, ipAddress, createdAt, lastSeenAt, current }] }`. `device` reads like "Chrome on Windows". No token hash.
- `DELETE /auth/sessions/:sessionId` revokes one. Revoking the current one also clears the cookie. Another person's id, an unknown id and a revoked id are all `404 SESSION_NOT_FOUND`.
- `POST /auth/sessions/revoke-others` returns `{ revoked, message }`.

A revoked session is refused on its next request.

### Personal data export

`POST /auth/me/data-export` (signed in, 3 per day) answers `200` with the JSON file itself (`Content-Disposition: attachment`, `Cache-Control: no-store`), not the envelope: `format`, `exportedAt`, `account`, `sessions`, and per workspace `organization`, `role`, `profile`, `teams`, `skills`, `capacity`, `timeOff`, `issuesReported`, `issuesAssigned`, `comments` and `truncated`.

### Audit log (`/organizations/:orgId/activity`)

| Method and path | Permission | Notes |
| --- | --- | --- |
| `GET /activity` | `audit.read` | Now also takes `from`, `to` (`YYYY-MM-DD`, workspace time zone, both included), `actorId` (user id), `action`, `resourceType`. `422` for a backwards range or unknown type |
| `GET /activity/export` | `audit.export` | Same filters. CSV, newest first, at most 100,000 rows. Headers `X-Export-Rows`, `X-Export-Total`, `X-Export-Truncated`. A truncated file ends with a line saying so. Writes an `audit.exported` entry |
| `GET /activity/retention` | `audit.retention` | `{ retention: { days: number \| null, minDays: 365 } }` |
| `PUT /activity/retention` | `audit.retention` | `{ days: null }` keeps forever; otherwise an integer from 365 to 36500. Writes `audit.retention_changed` with `from` and `to` |

A stranger from another workspace gets `404` on all of these. New action labels: `security.two_factor_enabled`, `security.two_factor_disabled`, `security.recovery_codes_regenerated`, `security.recovery_code_used`, `security.session_revoked`, `security.sessions_revoked`, `security.data_exported`, `audit.exported`, `audit.retention_changed`, `audit.purged`.

## Phase 9 accountability and time

All under `/organizations/:orgId`. Cross-organization and private-project access answers 404.

- `GET /issues/:ref/reviews` panel (state, access, history); `POST /issues/:ref/reviews/submit` `{reviewerIds?, comment?}`; `POST /issues/:ref/reviews/decision` `{decision: approved|changes_requested, comment}` (comment required for changes).
- `GET /issues/:ref/blockers`; `POST /issues/:ref/blockers` `{reason, blockingIssueId?}`; `POST /issues/:ref/blockers/:id/resolve` `{note}`.
- `GET /blockers/summary?groupBy=project|person&...filters`; `GET /blockers?...filters` (paged drill-down).
- `GET|POST /issues/:ref/work-logs`; `GET /work-logs/:id/history`; `PATCH /work-logs/:id` (`reason` for an admin correction, `confirm` to confirm a flagged log); `DELETE /work-logs/:id`.
- `GET /timer`; `POST /timer` `{issueId}` (409 `TIMER_RUNNING` if one runs); `POST /timer/stop`; `DELETE /timer` (discard).
- `GET /timesheets?memberId=&week=` weekly grid.
- `GET|PUT /daily-updates/me?date=`; `GET /daily-updates?date=&teamId=` feed.
- `PATCH /projects/:id` accepts `allowSelfApproval` (owner/admin only).
Events: see the Phase 9 section of decisions.md.

## Phase 13B: offboarding and two-factor reset

### Offboarding (`/organizations/:orgId/members/:memberId`, `members.offboard`)

- `GET /offboarding` returns `{ preview }`: open issues by project, pending reviews, blockers, timer, time off, projects they run, teams, sessions, `blockedBy`.
- `POST /offboard` with `{ issues: { default?, perProject: [{ projectId, assigneeId|null }] }, reviews?: { to: memberId | 'project_manager' }, projects: [{ projectId, newRunnerId }] }` returns `{ result }` with counts. One transaction. Errors: 403 `OFFBOARD_SELF`/`OFFBOARD_OWNER`/`FORBIDDEN`, 404 `MEMBER_NOT_FOUND`, 409 `MEMBER_RUNS_PROJECTS`/`TOO_MANY_ISSUES`, 422 `CHOICE_REQUIRED`/`REVIEWER_INVALID`/`PROJECT_RUNNER_NOT_ELIGIBLE`.

### Two-factor reset (`members.reset_2fa`)

- `GET /organizations/:orgId/members/:memberId/two-factor-reset` returns `{ reset: { memberId, twoFactorEnabled, pending, delayHours } }`.
- `POST` same path starts a reset (201, `{ reset }`). 409 `RESET_PENDING` / `TWO_FACTOR_NOT_ENABLED`, 403 `RESET_SELF`/`FORBIDDEN`.
- `DELETE` same path cancels the waiting reset (404 `NO_PENDING_RESET` if none).
- `POST /api/v1/two-factor-resets/cancel` `{ token }` is public (rate limited); 400 `INVALID_TOKEN` for an unknown or used token. Tokens and hashes are never returned.

## Phase 12B-3: owner data export

All under `/organizations/:orgId/data-exports`, permission `data.export` (owner only).

- `GET /` returns `{ exports, canRequest, blockedReason: 'in_progress' | 'daily_limit' | null, nextRequestAt }` (the 20 most recent). Each export: `{ id, status, requestedById, sizeBytes, startedAt, finishedAt, expiresAt, error, createdAt }`. Status is queued, running, done, failed or expired.
- `POST /` requests an export (202, `{ export }`). 409 `EXPORT_IN_PROGRESS`, 429 `DATA_EXPORT_LIMIT` (two per rolling 24 hours).
- `GET /:exportId` returns `{ export }`; 404 for an unknown id or another workspace's export.
- `POST /:exportId/download` returns `{ url, expiresAt, filename }`, a signed link valid up to 24 hours. 409 `EXPORT_NOT_READY`, 410 `EXPORT_EXPIRED`. Audited as `data_export.downloaded`.
- Storage keys are never returned.

## Phase 11A: search and the issue filter

### `GET /organizations/:orgId/search`

Any member may search (`members.view`). Everything returned is limited to what the caller may already see, with the same visibility the lists use, so something hidden is not in a result, a total or any count. A stranger gets 404.

| Parameter | Meaning |
| --- | --- |
| `q` | Required, 1 to 100 characters. Words are reduced to letters, digits and underscores, so quotes and operators in the text are ignored. |
| `kind` | `issues`, `projects`, `people` or `comments`. Left out, every kind returns its first 5 results and its exact total. With a kind, results are paged. |
| `page`, `pageSize` | Default 20, hard cap 50 (422 above it). |
| `projectId` | Only this project's issues and comments. Choosing a project includes it even if archived. |
| `includeArchived` | `1` includes archived projects. |
| `filter` | An issue filter tree as JSON (see below). Narrows issues and comments. 400 when it is not valid, whatever `kind` is. |

Response: `{ query, page, pageSize, jump, issues?, projects?, people?, comments? }`. Each group is `{ total, items }`.

- `jump`: when `q` is an issue key (`WEB-12`, any case, or a key the issue had before a move) that the caller can open: `{ id, key, title, matchedKey }`. `key` is the current key. A key that does not exist and one the caller may not see both give `null`, and the whole response is otherwise identical.
- Text that matches is returned as parts, `{ text, match }[]`, never as HTML (`title`, `snippet`, a project or person's `name`).
- Issues: the issue with the typed key first (`exact: 'key'`), then an identical title (`exact: 'title'`), then titles containing the words, then descriptions. Merged-away issues, trashed issues and issues of archived projects are not listed.
- Comments: the plain-text body. Deleted comments and comments of merged-away or hidden issues never appear.
- Projects: key and name, exact match first.
- People: name, designation, skills. `email` is searchable and returned only to people who may manage members (`members.manage`), and is `null` for everyone else.

Matching: words of three letters or more (not stop words) use the full-text indexes, each word required and matched as a prefix ("logi" finds "login"). Shorter or very common words fall back to a substring match.

### `GET /organizations/:orgId/issues?filter=<json>`

The existing issue list, plus a `filter` parameter. All of the list's own parameters (`q`, `status`, `assignee`, `sort`, `page`, ...) still apply, and the filter tree is applied on top of them and on top of visibility. Without `filter` the request is handled exactly as before.

Filter tree (JSON, at most 4000 characters): a group is `{ "type": "group", "op": "and" | "or", "children": [...] }` and a condition is `{ "type": "condition", "field": "...", "operator": "...", "value": ... }`. Groups nest at most 3 levels (the root counts), with at most 25 conditions and 60 nodes. An empty group asks for nothing.

| Field | Operators (value) |
| --- | --- |
| `status`, `type`, `project` | `is_any_of`, `is_none_of` (ids) |
| `statusCategory` | `is_any_of`, `is_none_of` (`backlog`, `todo`, `in_progress`, `in_review`, `testing`, `done`) |
| `priority` | `is_any_of`, `is_none_of` (`low`, `medium`, `high`, `urgent`) |
| `assignee` | `is_any_of`, `is_none_of` (ids or `"me"`), `is_empty` (unassigned), `is_not_empty` |
| `reporter` | `is_any_of`, `is_none_of` (ids or `"me"`) |
| `reviewer` | as `assignee` |
| `labels` | `has_any`, `has_all`, `has_none` (ids), `is_empty` |
| `parent` | `is_any_of` (issue ids), `is_empty`, `is_not_empty` |
| `epic` | `is_any_of`, `is_none_of` (epic ids, at any depth) |
| `dueDate` | `before`, `after` (a day), `between` (`{from,to}`), `today`, `overdue`, `is_empty`, `is_not_empty` |
| `startDate` | as `dueDate` without `overdue` |
| `created`, `updated` | `before`, `after`, `between`, `today`, `within_days` (a number of days). Days are in the organization's timezone. |
| `estimate` | `range` (`{min?, max?}`), `is_empty`, `is_not_empty` |
| `title` | `contains`, `not_contains` (text) |
| `text` | `contains` (title or description) |
| `cf:<fieldId>` | by type: text and link `contains`; number `range`; date `before`, `after`, `between`; single select `is_any_of`, `is_none_of`; multi select `has_any`, `has_all`, `has_none`; checkbox `is` (true or false); person `is_any_of` (ids or `"me"`). All also have `is_empty` and `is_not_empty` except checkbox. |

Days are `YYYY-MM-DD`. Overdue means due before today in the organization's timezone and not in a Done category; it never changes a status. Ids that do not exist match nothing, so a filter cannot be used to probe for hidden items.

Errors: any problem with the filter is `400` with code `INVALID_FILTER`. `errors` has one entry per problem keyed by its place in the tree, for example `filter.children.1.operator`. The messages do not depend on whether an id exists.

## Phase 11B: reports

All under `/organizations/:orgId/reports`. Answers use the usual `{ success, data }` envelope, with `Cache-Control: no-store`. Nothing is cached between people.

| Route | Permission | Answer |
| --- | --- | --- |
| `GET /scopes` | `reports.view` | `{ scopes }`: what the caller may pick (`canOrganization`, `canTeam`, projects, teams) |
| `GET /organization` | `reports.organization` | `{ report }` for the whole organization |
| `GET /projects/:projectId` | `reports.view` | `{ report }` for one project (404 if the caller cannot open it) |
| `GET /teams/:teamId` | `reports.team` | `{ report }` with flow and capacity per day |
| `GET /mine` | `reports.view` | `{ report }` with only the caller's numbers |

Each has a `/export` twin that returns CSV (`Content-Disposition: attachment`, audit `report.exported`, 5 per hour per user). Views are 60 per 5 minutes per user.

Query: `from`, `to` (`YYYY-MM-DD`, at most 366 days; default the last 90 days), `groupBy` (`week` or `month`), `filter` (Phase 11A JSON). The organization report also takes `projectId` and `teamId`; "mine" takes `projectId`. Unknown parameters are refused (422), so there is no way to ask for a person.

Errors: bad range or parameters `422`; a bad filter `422 INVALID_FILTER` (the issue list uses 400); a filter on a person in a non-personal report `422 REPORT_FILTER_PERSON`; `memberId` other than your own on "mine" `403 REPORT_OWN_ONLY`; another organization's ids `404`.

A figure over fewer than 5 issues or people comes with its `count` and `suppressed: true`, and null values.

## Gaps job 1: blocked flag and timeline kinds

- Every issue summary (`GET /issues`, the issue detail and its subtasks, saved-filter results) has `blocked: boolean`: true while the issue has an open blocker. Derived, one query per page, only for issues the caller may open.
- `GET /issues/:issueRef/timeline?kinds=` accepts `comment, status, field, activity, review, blocker`. Entries of kind `review` have `decision` (`requested|approved|changes_requested`) and `note` (the comment); entries of kind `blocker` have `decision` (`raised|resolved`), `note` (the reason, or the resolution note) and `blockedBy` (`{id, key, title}` or null; null when the viewer may not open the blocking issue). Entry ids: `review:<id>`, `blocker:<id>:raised`, `blocker:<id>:resolved`.
- `GET /exports/issues` is unchanged; the web app now sends the list's `q, state, category, priority, assignee, labelId, overdue, topLevel, cf` and `filter`.
