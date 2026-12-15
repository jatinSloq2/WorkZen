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

| Permission           | Owner | Admin | Manager | Team lead | Employee | Viewer |
| -------------------- | ----- | ----- | ------- | --------- | -------- | ------ |
| `org.settings`       | all   | all   | -       | -         | -        | -      |
| `members.view`       | all   | all   | all     | all       | all      | all    |
| `members.manage`     | all   | all   | -       | -         | -        | -      |
| `ownership.transfer` | all   | -     | -       | -         | -        | -      |
| `audit.read`         | all   | all   | -       | -         | -        | -      |
| `teams.manage`       | all   | all   | -       | team      | -        | -      |
| `teams.administer`   | all   | all   | -       | -         | -        | -      |
| `departments.manage` | all   | all   | -       | -         | -        | -      |
| `people.manage`      | all   | all   | -       | -         | -        | -      |
| `capacity.view`      | all   | all   | all     | team      | self     | -      |
| `capacity.manage`    | all   | all   | -       | team      | -        | -      |
| `projects.create`    | all   | all   | all     | -         | -        | -      |
| `projects.archive`   | all   | all   | own     | -         | -        | -      |
| `projects.manage`    | all   | all   | own     | -         | -        | -      |
| `issues.create`      | all   | all   | all     | all       | all      | -      |
| `issues.assign`      | all   | all   | project | team      | self     | -      |
| `work.approve`       | all   | all   | project | team      | reviewer | -      |
| `reports.view`       | all   | all   | project | team      | own      | shared |
| `workflows.manage`   | all   | all   | -       | -         | -        | -      |
| `billing.manage`     | all   | -     | -       | -         | -        | -      |

`members.view`, `ownership.transfer` and `audit.read` are additions to the plan's table. In Phase 3 the plan's single "Manage teams: team lead, own team" row is split in two: `teams.manage` (what a team lead may do in a team they lead) and `teams.administer` (what only owners and admins may). The `departments.manage`, `people.manage`, `capacity.view` and `capacity.manage` rows are additions.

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

## Issue rules (Phase 5)

- **Visibility.** An issue is visible when it is not deleted and its project is visible: `visibleIssues` in `issues.repository.ts` wraps `visibleProjects`. A hidden issue answers **404** on every route, links to it are left out of other issues, and counts never include it. Later modules (search, reports, notifications) must use `visibleIssues`.
- **Create and edit.** `issues.create` (everyone but viewers) also covers editing fields, labels, subtasks and links of any issue they can see. Nothing is editable in an archived project (409).
- **Assign.** The `issues.assign` scope is applied by the service. Owners and admins: anyone. Managers: in projects they own, manage or belong to. Team leads: themselves and people in teams they lead. Employees: themselves only, and they can remove only themselves. The assignee must not be a viewer and must be able to see the project; the same goes for a reviewer, who must also be able to approve work.
- **Delete.** Soft delete by the reporter, the project's owner or manager, or an owner or admin. Subtasks go with the parent. Numbers are never reused.
- **Labels.** Everyone can read and apply labels. `labels.manage` (owner, admin, manager, team lead) creates, renames, recolours and deletes them.

## Issue rules (Phase 5)

- **Visibility.** An issue is visible when its project is (`visibleIssues` wraps `visibleProjects`). Everyone else gets 404. A link to a hidden issue is not shown.
- **Create and edit.** Anyone but a viewer who can see the project. Archived projects are read-only.
- **Assign** (`issues.assign`): owners and admins anyone; managers inside projects they belong to; team leads themselves and people in teams they lead; employees themselves only. The assignee must not be a viewer and must be able to see the project.
- **Delete.** The reporter, the project's owner or manager, and admins. Soft delete.
- **Labels.** Owners, admins, managers and team leads create and change them; everyone applies them.

## Issue rules (Phase 5)

- **Visibility.** An issue is visible when its project is (`visibleIssues` wraps `visibleProjects`). Everything else gets **404**, including links to such issues, which are simply left out.
- **Create and edit.** `issues.create` (everyone but viewers) also covers editing fields, labels, subtasks and links, in any project the person can see. Archived projects are read-only (409).
- **Assign** (`issues.assign`): owners and admins anyone; managers within projects they own, manage or belong to; team leads themselves and people in teams they lead; employees themselves only (and they can only unassign themselves). Viewers cannot be assigned work, and the assignee must be able to see the project.
- **Reviewer.** Anyone who can approve work (`work.approve`, so not a viewer) and can see the project.
- **Delete.** Owners, admins, the project's owner or manager, and the issue's reporter.
- **Labels** (`labels.manage`): owner, admin, manager, team lead. Everyone applies them.

## Adding a permission

1. Add it to `PERMISSIONS` with a scope per role.
2. Add its row to `table` in `permissions.test.ts`.
3. Guard the route with `requirePermission('...')`.
4. Add a test that a role without it gets 403.
5. Update the matrix above.
