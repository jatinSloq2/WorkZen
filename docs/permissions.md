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
| `projects.create`    | all   | all   | all     | -         | -        | -      |
| `projects.archive`   | all   | all   | own     | -         | -        | -      |
| `issues.create`      | all   | all   | all     | all       | all      | -      |
| `issues.assign`      | all   | all   | project | team      | self     | -      |
| `work.approve`       | all   | all   | project | team      | reviewer | -      |
| `reports.view`       | all   | all   | project | team      | own      | shared |
| `workflows.manage`   | all   | all   | -       | -         | -        | -      |
| `billing.manage`     | all   | -     | -       | -         | -        | -      |

`members.view`, `ownership.transfer` and `audit.read` are additions to the plan's table.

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

## Adding a permission

1. Add it to `PERMISSIONS` with a scope per role.
2. Add its row to `table` in `permissions.test.ts`.
3. Guard the route with `requirePermission('...')`.
4. Add a test that a role without it gets 403.
5. Update the matrix above.
