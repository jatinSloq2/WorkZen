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
| `PUT /people/:memberId/capacity`                | `capacity.manage` in scope | `{ hoursPerWeek, effectiveFrom }`. Same date replaces that entry                                        |
| `DELETE /people/:memberId/capacity/:capacityId` | `capacity.manage` in scope | Returns the new capacity                                                                                |

Profile edits: owners and admins change everything for anyone. A person changes their own `designation` and `skills` only (viewers cannot edit). Sending `departmentId` or `reportingManagerId` for yourself without `people.manage` is `FIELD_NOT_ALLOWED` (403). A reporting manager must be in the workspace, cannot be the person, and cannot create a loop (`REPORTING_CYCLE`, 422). Skills are trimmed, de-duplicated ignoring case, at most 20, 40 characters each.

Capacity: `hoursPerWeek` is 0 to 168 with at most two decimals; `effectiveFrom` is a calendar date `YYYY-MM-DD`. `current` is the latest entry on or before today **in the workspace time zone**; `next` is the soonest later one.

Activity actions added: `department.created|updated|deleted`, `team.created|updated|deleted`, `team.member_added|member_removed|member_role_changed`, `profile.updated`, `capacity.set|removed`.

## Issues and labels (Phase 5)

Mounted under `/organizations/:orgId`. `:issueRef` is an issue id or a key such as `WEB-12`. An issue in a project the caller cannot see answers **404** (`ISSUE_NOT_FOUND`). Mutations return the whole fresh issue.

| Method and path                          | Permission                                   | Notes                                                                                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /issues/meta`                       | `members.view`                               | `{ types, statuses, labels }`                                                                                                                                                                                             |
| `GET /issues`                            | `members.view`                               | `q`, `projectId`, `statusId`, `category`, `typeId`, `priority`, `assignee` (`me`, `none`, id), `reporter`, `labelId`, `state` (`open`, `closed`), `overdue=1`, `topLevel=1`, `sort`, `order`, paging. Only visible issues |
| `POST /issues`                           | `issues.create`                              | `{ projectId or parentId, title, description?, typeId?, statusId?, priority?, assigneeId?, reviewerId?, startDate?, dueDate?, estimateHours?, labelIds? }`. `parentId` makes a subtask                                    |
| `GET /issues/:issueRef`                  | `members.view`                               | Adds `description`, `parent`, `subtasks`, `links`, `access`                                                                                                                                                               |
| `PATCH /issues/:issueRef`                | `issues.create`                              | Fields above except project, parent, status, assignee. `labelIds` replaces the set                                                                                                                                        |
| `POST /issues/:issueRef/assign`          | `issues.create` + assign scope               | `{ assigneeId }`, null unassigns                                                                                                                                                                                          |
| `DELETE /issues/:issueRef`               | reporter, project owner or manager, admins   | Soft delete, subtasks included                                                                                                                                                                                            |
| `POST /issues/:issueRef/links`           | `issues.create`                              | `{ issue, type }`, type `blocks`, `blocked_by` or `relates`                                                                                                                                                               |
| `DELETE /issues/:issueRef/links/:linkId` | `issues.create`                              |                                                                                                                                                                                                                           |
| `GET/POST/PATCH/DELETE /labels`          | read: `members.view`; write: `labels.manage` | `{ name, color }`                                                                                                                                                                                                         |

Codes: `ISSUE_NOT_FOUND`, `SUBTASK_OF_SUBTASK`, `SUBTASK_LIMIT`, `ASSIGNEE_NOT_ELIGIBLE`, `ASSIGNEE_CANNOT_SEE_PROJECT`, `REVIEWER_NOT_ELIGIBLE`, `LINK_EXISTS`, `LINK_CYCLE`, `LINK_TO_SELF`, `LABEL_NAME_TAKEN`, `PROJECT_ARCHIVED` (409).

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

Mounted under `/organizations/:orgId/issues`. `:issueRef` is an issue id or a key such as `WZ-12` (any case). An issue in a project the caller cannot see answers **404** (`ISSUE_NOT_FOUND`) on every route, exactly like one that does not exist. Mutations return the whole fresh issue.

| Method and path                      | Permission      | Notes                                                                                                                                                                                                           |
| ------------------------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /issues/meta`                   | `members.view`  | `{ types, statuses, labels }` for forms and filters                                                                                                                                                             |
| `GET /issues`                        | `members.view`  | `q` (title or key), `projectId`, `statusId`, `category`, `typeId`, `priority`, `assignee` (`me`, `none` or an id), `reporter`, `labelId`, `state` (`open`, `closed`), `overdue=1`, `topLevel=1`, `sort`, paging |
| `POST /issues`                       | `issues.create` | `{ projectId or parentId, title, description?, typeId?, statusId?, priority?, assigneeId?, reviewerId?, startDate?, dueDate?, estimateHours?, labelIds? }`                                                      |
| `GET /issues/:issueRef`              | `members.view`  | Summary plus `description`, `parent`, `subtasks`, `links`, `projectArchived` and `access`                                                                                                                       |
| `PATCH /issues/:issueRef`            | `issues.create` | `title`, `description`, `typeId`, `priority`, `reviewerId`, `startDate`, `dueDate`, `estimateHours`, `labelIds` (replaces the set). Assignee has its own route                                                  |
| `POST /issues/:issueRef/assign`      | `issues.create` | `{ assigneeId }` or `null`. The scope rule (below) is applied by the service                                                                                                                                    |
| `DELETE /issues/:issueRef`           | `issues.create` | Soft delete, subtasks included. Reporter, the project's owner or manager, owners and admins only                                                                                                                |
| `POST /issues/:issueRef/links`       | `issues.create` | `{ issue, type }`: `issue` is an id or key; `type` is `blocks`, `blocked_by` or `relates`                                                                                                                       |
| `DELETE /issues/:issueRef/links/:id` | `issues.create` | From either end                                                                                                                                                                                                 |
| `GET /labels`                        | `members.view`  | With `issueCount`                                                                                                                                                                                               |
| `POST /labels`                       | `labels.manage` | `{ name, color? }`. Names are unique ignoring case                                                                                                                                                              |
| `PATCH /labels/:labelId`             | `labels.manage` | `{ name?, color? }`                                                                                                                                                                                             |
| `DELETE /labels/:labelId`            | `labels.manage` | Removes the label from every issue                                                                                                                                                                              |

New issues start in Backlog or To Do (`statusId` may name either). Moving an issue to other statuses is Phase 6. A subtask is created with `parentId`; it lives in its parent's project and cannot have subtasks of its own (`SUBTASK_OF_SUBTASK`, 422), at most 50 per issue (`SUBTASK_LIMIT`). Writes in an archived project are 409 `PROJECT_ARCHIVED`.

Other codes: `ASSIGNEE_NOT_ELIGIBLE`, `ASSIGNEE_CANNOT_SEE_PROJECT`, `REVIEWER_NOT_ELIGIBLE`, `REVIEWER_CANNOT_SEE_PROJECT` (422); `LINK_TO_SELF` (422); `LINK_EXISTS`, `LINK_CYCLE`, `LINK_LIMIT` (409); `LINK_NOT_FOUND`, `LABEL_NOT_FOUND` (404); `LABEL_NAME_TAKEN`, `LABEL_LIMIT` (409).

## Issues (Phase 5)

Mounted under `/organizations/:orgId/issues`. `:issueRef` is an issue id or a key such as `WEB-12` (any case). An issue in a project the caller cannot see answers **404** (`ISSUE_NOT_FOUND`) on every route, exactly like one that does not exist. Mutations return the whole fresh issue.

| Method and path                          | Permission      | Notes                                                                                                                                                                                                                                     |
| ---------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /issues/meta`                       | `members.view`  | `{ types, statuses, labels }` for forms and filters                                                                                                                                                                                       |
| `GET /issues`                            | `members.view`  | `q` (title or key), `projectId`, `statusId`, `category`, `typeId`, `priority`, `assignee` (`me`, `none` or id), `reporter`, `labelId`, `state` (`open`/`closed`), `overdue=1`, `topLevel=1`, `sort`, `order`, paging. Visible issues only |
| `POST /issues`                           | `issues.create` | `{ projectId or parentId, title, description?, typeId?, statusId?, priority?, assigneeId?, reviewerId?, startDate?, dueDate?, estimateHours?, labelIds? }`. `parentId` makes a subtask in the parent's project                            |
| `GET /issues/:issueRef`                  | `members.view`  | Summary plus `description`, `parent`, `subtasks`, `links`, `projectArchived` and `access` (`canEdit`, `canAssign`, `assignSelfOnly`, `canDelete`)                                                                                         |
| `PATCH /issues/:issueRef`                | `issues.create` | `title`, `description`, `typeId`, `priority`, `reviewerId`, `startDate`, `dueDate`, `estimateHours`, `labelIds` (replaces the set). Not the assignee or status                                                                            |
| `POST /issues/:issueRef/assign`          | `issues.create` | `{ assigneeId }` or `null` to unassign. The service applies the `issues.assign` scope                                                                                                                                                     |
| `DELETE /issues/:issueRef`               | `issues.create` | Soft delete, with its subtasks. Reporter, the project's owner or manager, owners and admins                                                                                                                                               |
| `POST /issues/:issueRef/links`           | `issues.create` | `{ issue, type }`, `type` is `blocks`, `blocked_by` or `relates`; `issue` is an id or key                                                                                                                                                 |
| `DELETE /issues/:issueRef/links/:linkId` | `issues.create` |                                                                                                                                                                                                                                           |

Labels, under `/organizations/:orgId/labels`: `GET` (`members.view`, with `issueCount`), `POST {name, color?}`, `PATCH /:labelId`, `DELETE /:labelId` (all `labels.manage`).

Codes: `ISSUE_NOT_FOUND` (404), `PROJECT_ARCHIVED` (409), `SUBTASK_OF_SUBTASK` (422), `SUBTASK_LIMIT` (409, 50), `ASSIGNEE_NOT_ELIGIBLE`, `ASSIGNEE_CANNOT_SEE_PROJECT`, `REVIEWER_NOT_ELIGIBLE`, `REVIEWER_CANNOT_SEE_PROJECT` (422), `LINK_TO_SELF` (422), `LINK_EXISTS`, `LINK_CYCLE`, `LINK_LIMIT` (409), `LINK_NOT_FOUND` (404), `LABEL_NAME_TAKEN` (409), `LABEL_NOT_FOUND` (404), `LABEL_LIMIT` (409).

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

Codes: `ISSUE_NOT_FOUND` (404), `PROJECT_ARCHIVED` (409), `SUBTASK_OF_SUBTASK` (422), `SUBTASK_LIMIT` (409), `ASSIGNEE_NOT_ELIGIBLE`, `ASSIGNEE_CANNOT_SEE_PROJECT`, `REVIEWER_NOT_ELIGIBLE`, `REVIEWER_CANNOT_SEE_PROJECT` (422), `LINK_TO_SELF` (422), `LINK_EXISTS`, `LINK_CYCLE`, `LINK_LIMIT` (409), `LINK_NOT_FOUND` (404), `LABEL_NAME_TAKEN`, `LABEL_LIMIT` (409), `LABEL_NOT_FOUND` (404). Projects and the overview now also report issue counts (`issueCount`, `issuesDone`, `myOpenIssueCount`).
