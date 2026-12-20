# Permissions

One source of truth: `packages/shared/src/permissions.ts`. The API enforces it and the web app uses it to decide what to show. The matrix is tested row by row against `project.md` in `permissions.test.ts`.

## Roles

| Role      | For                                               |
| --------- | ------------------------------------------------- |
| Owner     | Full control, billing, ownership. Exactly one     |
| Admin     | Members, settings, workflows                      |
| Manager   | Creates projects, approves work in their projects |
| Team lead | Leads a team, assigns its work                    |
| Employee  | Creates issues and does the work                  |
| Viewer    | Read-only access to shared reports                |

Six fixed roles first; custom roles come later (Phase 14).

## Matrix

`all` means everywhere in the workspace. The narrower scopes are applied by the modules that own those objects, in later phases. "-" means no access.

| Permission             | Owner | Admin | Manager | Team lead | Employee | Viewer |
| ---------------------- | ----- | ----- | ------- | --------- | -------- | ------ |
| `org.settings`         | all   | all   | -       | -         | -        | -      |
| `members.view`         | all   | all   | all     | all       | all      | all    |
| `members.manage`       | all   | all   | -       | -         | -        | -      |
| `ownership.transfer`   | all   | -     | -       | -         | -        | -      |
| `audit.read`           | all   | all   | -       | -         | -        | -      |
| `teams.manage`         | all   | all   | -       | team      | -        | -      |
| `teams.administer`     | all   | all   | -       | -         | -        | -      |
| `departments.manage`   | all   | all   | -       | -         | -        | -      |
| `people.manage`        | all   | all   | -       | -         | -        | -      |
| `capacity.view`        | all   | all   | all     | team      | self     | -      |
| `capacity.manage`      | all   | all   | -       | team      | -        | -      |
| `projects.create`      | all   | all   | all     | -         | -        | -      |
| `projects.archive`     | all   | all   | own     | -         | -        | -      |
| `projects.manage`      | all   | all   | own     | -         | -        | -      |
| `issues.create`        | all   | all   | all     | all       | all      | -      |
| `issues.assign`        | all   | all   | project | team      | self     | -      |
| `labels.manage`        | all   | all   | all     | all       | -        | -      |
| `work.approve`         | all   | all   | project | team      | reviewer | -      |
| `reports.view`         | all   | all   | project | team      | own      | shared |
| `workflows.manage`     | all   | all   | -       | -         | -        | -      |
| `custom_fields.manage` | all   | all   | -       | -         | -        | -      |
| `issues.bulk`          | all   | all   | project | team      | own      | -      |
| `issues.restore`       | all   | all   | project | -         | own      | -      |
| `holidays.manage`      | all   | all   | -       | -         | -        | -      |
| `timeoff.request`      | all   | all   | self    | self      | self     | -      |
| `timeoff.approve`      | all   | all   | own     | team      | own      | -      |
| `workload.view`        | all   | all   | project | team      | self     | -      |
| `billing.manage`       | all   | -     | -       | -         | -        | -      |

The `custom_fields.manage`, `issues.bulk` and `issues.restore` rows are Phase 6 (v2 section 3). `issues.bulk` and `issues.restore` are checked for every single issue, never for the batch. Bulk: "project" means the project the caller owns, manages or belongs to; "team" means issues assigned to someone the caller leads, or their own; "own" means issues they reported or are assigned. Trash and restore: "project" is the same project rule; "own" means issues they reported or deleted.

The `holidays.manage` row is Phase 10: everyone who can see people can read the holiday calendars (`members.view`); only owners and admins add, change, remove or import holidays.

`members.view`, `ownership.transfer`, `audit.read` and (Phase 5) `labels.manage` are additions to the plan's table. `issues.create` also covers editing an issue's fields, labels, subtasks and links; see the issue rules below. In Phase 3 the plan's single "Manage teams: team lead, own team" row is split in two: `teams.manage` (what a team lead may do in a team they lead) and `teams.administer` (what only owners and admins may). The `departments.manage`, `people.manage`, `capacity.view` and `capacity.manage` rows are additions.

## Member and invitation rules

- **Only the owner grants admin.** `assignableRoles(actor)`: the owner can give admin, manager, team lead, employee, viewer; an admin can give manager, team lead, employee, viewer; nobody else gives roles.
- **Nobody becomes owner by role change or invitation.** Ownership moves only through `transfer-ownership`, which demotes the owner to admin and promotes the target in one transaction. An organization always has exactly one owner.
- **Who can manage whom** (`canManageRole(actor, target)`): the owner manages everyone else. An admin manages everyone below admin, not other admins and not the owner. Others manage nobody.
- **You cannot change your own role.**
- **Removing and leaving:** anyone except the owner can leave. The owner must transfer ownership first. Removal follows `canManageRole`.
- **Invitations** follow the same rules: you can only invite roles you can assign, and only revoke or resend invitations for roles you can manage.
- **Email visibility:** people without `members.manage` see names and roles but no email addresses, and cannot search by email.
- **Activity log** is read by owners and admins only.

Rules that depend on the target (above) are enforced in the services. Rules that only depend on the role are enforced by `requirePermission`.

## Team and people rules (Phase 3)

- **A team lead runs only the teams they lead.** Being a "Team lead" by role is not enough; they must also be a lead of that team. They may edit its description and add or remove ordinary members. They may not create, rename, move or delete teams, appoint or remove leads, or touch other teams.
- **Only people who can lead may lead.** `canLeadTeam(role)` is true for owner, admin and team lead. Changing someone's role to anything else turns their lead rows into ordinary memberships in the same transaction, and the check also reads the current role, so a stale row never grants authority.
- **Capacity.** Owners and admins set anyone's. A team lead sets it for people in teams they lead, never their own. Managers and the person themselves can see it but not change it. Peers and viewers cannot see it.
- **Profiles.** A person edits their own designation and skills. Department and reporting manager are owner and admin only.
- **Visibility.** Every member of the workspace sees teams, departments and the people directory (`members.view`). Emails stay hidden from people who cannot manage members.

## Project rules (Phase 4)

- **Who creates.** Owners, admins and managers. The creator becomes the project owner. Only an owner or admin can name someone else as owner.
- **Who runs a project.** A project has an owner and an optional manager, and both must be able to create projects (owner, admin or manager role). A manager's scope is `own`: they edit and archive only projects they own or manage. Owners and admins manage every project. `projects.manage` covers the project's details, people, teams and milestones; `projects.archive` covers archiving and restoring.
- **Handing over.** Only an owner or admin changes the project owner. Someone who owns or manages a live project cannot be removed from the workspace, or moved to a role that cannot run projects, until it has been handed over (409 `MEMBER_RUNS_PROJECTS`). Archived projects do not block this.
- **Visibility.** A public project is visible to every member, viewers included. A private project is visible only to its owner, its manager, people added to it, members of its assigned teams, and workspace owners and admins. Everyone else gets **404**, the same answer as for a project that does not exist, on every route.
- **One definition.** `visibleProjects(role, membershipId)` in `projects.repository.ts` is the single source of that rule. Any later module that reads projects (issues, search, reports, notifications) must put it in its query. Do not re-implement it.
- **Archived projects** are read-only apart from restoring (409 `PROJECT_ARCHIVED`).

## Issue rules (Phase 5)

- **Visibility.** An issue is visible when it is not deleted and its project is visible to the viewer (`visibleIssues` in `issues.repository.ts`, built on `visibleProjects`). Everyone else gets **404** on every route. Links to issues the viewer cannot see are left out of the issue they open. Later modules (search, reports, notifications) must use `visibleIssues` too.
- **Creating and editing.** `issues.create` (everyone but viewers) also covers editing fields, labels, subtasks and links of any issue in a project they can see. The plan only says who creates; this keeps small teams moving. Assigning is stricter.
- **Assigning** (`issues.assign`): owners and admins anyone; managers anyone, in projects they own, manage or belong to; team leads themselves and people in a team they lead; employees themselves only (and they may unassign only themselves). The assignee must not be a viewer and must be able to see the project, so a private project needs the person added first.
- **Reviewer** is set with the other fields. It must be someone who can approve work (not a viewer) and can see the project. Approving arrives in Phase 8.
- **Deleting.** The reporter, the project's owner or manager, owners and admins. It is a soft delete; the number is never reused.
- **Labels.** Owners, admins, managers and team leads create, rename and delete them (`labels.manage`); everyone who can edit an issue can apply them.
- **Archived projects** make their issues read-only.

## Adding a permission

1. Add it to `PERMISSIONS` with a scope per role.
2. Add its row to `table` in `permissions.test.ts`.
3. Guard the route with `requirePermission('...')`.
4. Add a test that a role without it gets 403.
5. Update the matrix above.

## Phase 8A permissions

| Permission | Owner | Admin | Manager | Team lead | Employee | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `comments.create` (write, edit own, delete own) | all | all | all | all | all | - |
| `comments.moderate` (delete anyone's) | all | all | own project | - | - | - |
| `reactions.create` | all | all | all | all | all | - |
| `attachments.upload` (add, remove own) | all | all | all | all | all | - |
| `attachments.moderate` (remove anyone's) | all | all | own project | - | - | - |

Reading comments, the timeline and files, and following an issue, need only `members.view` and the right to see the project. Only the author edits a comment.


## Phase 8B notifications

| Permission | owner | admin | manager | team lead | employee | viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `notifications.use` (own inbox, own preferences) | all | all | all | all | all | all |

The permission only opens a person's own inbox. What a notification may show is decided separately, every time it is created, listed, pushed or emailed: the person must still be an active member, and must still be able to open the issue's project (`visibleProjects`, the same rule as everywhere). A time-off notification is shown only while the person still reaches the requester (owner, admin, the reporting manager, or a lead of the requester's team). A person who loses access keeps the old rows in the database but never sees them, and no email or push is sent for them. The unsubscribe endpoint is public: the single-use token is the credential.
## Phase 13A permissions

| Permission | Owner | Admin | Manager | Team lead | Employee | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `audit.read` (screen and filters, from Phase 2) | all | all | - | - | - | - |
| `audit.export` (CSV export of the filtered log) | all | all | - | - | - | - |
| `audit.retention` (see and change how long entries are kept) | all | all | - | - | - | - |

Security, sessions and the personal data export are about the signed-in person only, so they have no permission: any signed-in person manages their own two-factor settings and sessions and nobody else's. The server returns `404` for another person's session id and for any other workspace's audit data.

## Phase 9 permissions

| Permission | Owner | Admin | Manager | Team lead | Employee | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `reviews.request` | all | all | all | all | all | - |
| `blockers.view` | all | all | all | all | all | all |
| `blockers.raise` | all | all | all | all | all | - |
| `blockers.resolve` | all | all | own | own | own | - |
| `worklogs.log` (own time only) | self | self | self | self | self | - |
| `worklogs.correct` (someone else's, with a reason) | all | all | - | - | - | - |
| `timesheets.view` | all | all | own project | own team | self | - |
| `daily_updates.write` | self | self | self | self | self | - |
| `daily_updates.view` | all | all | team | team | team | - |

Deciding a review uses `work.approve` plus the rules in decisions.md (nobody approves their own work unless the project allows it; an employee only when named reviewer). Everything is also filtered by project visibility: private-project issues never appear in dashboards, timesheets or feeds for non-members.

## Phase 13B permissions

| Permission | Owner | Admin | Manager | Team lead | Employee | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `members.offboard` | all | all | - | - | - | - |
| `members.reset_2fa` | all | all | - | - | - | - |

Both also check the target: nobody acts on themselves, an admin cannot act on an admin or the owner, only the owner can offboard an admin, and the owner cannot be offboarded. Another workspace's member is a `404`.

## Phase 12B-1 permissions

No new permission. `GET /organizations/:orgId/exports/issues` needs `members.view`, the same permission as reading the issue list, so every role may export what it can see (viewers included). What a person sees is decided per row by the issue visibility rule, never by the route. The "Assignee email" column follows `members.manage` (owner and admin), as emails do everywhere else. The route is rate limited to five exports an hour per person.

## Phase 12B-2a permissions

| Permission | Owner | Admin | Manager | Team lead | Employee | Viewer |
| --- | --- | --- | --- | --- | --- | --- |
| `import.manage` | all | all | own | - | - | - |

`own` for a manager means projects they own or manage (the service checks it the way it checks `projects.manage`). The permission covers uploading a CSV, saving the mapping, checking the file and deleting a draft. A project the person cannot open is 404, not 403. Only owners and admins (`members.manage`) are told, in the check, whether an email belongs to the workspace; a manager gets one general message. Creating labels during the later import needs `labels.manage` as well, and the check reports when the person lacks it.

## Phase 12B-2b permissions

No new permission. Confirm, progress, cancel and the report all need `import.manage` (owner and admin everywhere, a manager in projects they own or manage). The run acts as the person who confirmed: before every batch the worker checks again that they are still a member, still hold `import.manage` for the project, and can still open it; otherwise the job stops as `failed` with that reason. Issues, labels and notifications are written under the same rules as a normal create.


## Platform permissions (staff of the product owner)

Separate from the organization roles above; defined in `packages/shared/src/platform-permissions.ts`.

| Permission | viewer | operator |
| --- | --- | --- |
| `platform.view` (organizations, health, usage, audit) | yes | yes |
| `platform.suspend` (suspend and reactivate) | no | yes |

Staff are made only by the `platform-staff` command and need two-factor. Platform staff have no access to any organization's content through the normal API: being staff grants nothing there.
